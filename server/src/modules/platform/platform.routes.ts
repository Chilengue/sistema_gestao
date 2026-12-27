// modules/plataforma/plataforma.routes.ts — /api/plataforma: painel do DONO do sistema.
// Empresas (criar, activar/desactivar, licenças, repor senhas), pagamentos de licença (confirmar/rejeitar),
// pedidos de suporte, definições de cobrança (contactos, preços, dias grátis), administradores e auditoria.
// Sessão separada (cookie "plataforma"); todas as consultas correm com acesso de plataforma.
import express, { type RequestHandler } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { StatusCodes } from 'http-status-codes';
import { fn, col, where } from 'sequelize';
import { z } from 'zod';
import { env } from '../../config/env';
import { withPlatform, query, transaction, um } from '../../db/connection';
import { authenticatePlatform, startSessionPlatform, endSessionPlatform } from '../../middleware/auth';
import { wrapResponse } from '../../middleware/tenant';
import { ErrorApp, notFound, conflict, badRequest } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { checkBlock, registerFailure, clearFailures } from '../../shared/utils/attempts';
import {
    date,
    money,
    email,
    emailRequired,
    nameRequired,
    namePerson,
    nuit,
    password,
    phone,
    text,
    id,
} from '../../shared/utils/validation';
import { Company, LicensePayment, SupportRequest, PlatformAdmin, PlatformConfig, User } from '../../models';
import { registerSchema } from '../auth/auth.schema';
import { COST_BCRYPT, createCompanyWith, checkCompanySingle } from '../auth/auth.service';
import { calculateLicense, configPlatform, clearCacheConfig } from '../subscription/subscription.service';
import { storage, limitMb } from '../storage/storage.service';
import { todayNoCountry } from '../../shared/utils/dates';

const r = express.Router();
const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { erro: 'Demasiadas tentativas. Aguarde alguns minutos.' },
});

/** Cria o primeiro administrador a partir do .env (PLATFORM_EMAIL / PLATFORM_PASSWORD), se ainda não houver nenhum. */
export async function createFirstAdmin() {
    await withPlatform(async () => {
        if (await PlatformAdmin.count()) return;
        if (!env.PLATFORM_EMAIL || !env.PLATFORM_PASSWORD) {
            console.warn('  ! Painel da plataforma sem administrador: defina PLATFORM_EMAIL e PLATFORM_PASSWORD no .env e reinicie.');
            return;
        }
        await PlatformAdmin.create({
            name: 'Administrador',
            email: env.PLATFORM_EMAIL,
            password_hash: await bcrypt.hash(env.PLATFORM_PASSWORD, COST_BCRYPT),
        });
        console.log(`  ✔ administrador da plataforma criado: ${env.PLATFORM_EMAIL} (mude a palavra-passe no painel)`);
    });
}

const audit = (req: any, action: string, detail = '', companyId: number | null = null) =>
    um(`INSERT INTO platform_audit (admin_id, company_id, action, detail, ip) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [
        req.platform?.aid ?? null,
        companyId,
        action,
        detail,
        req.ip || '',
    ]);

/** Corre a rota com acesso de plataforma (resposta depois do COMMIT), confirmando que o administrador continua activo. */
const h =
    (fn: RequestHandler): RequestHandler =>
    (req, res, next) =>
        wrapResponse(
            res,
            async () => {
                const a: any = await PlatformAdmin.findByPk(req.platform.aid, { raw: true });
                if (!a || !a.active || a.session_version !== req.platform.ver)
                    throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Sessão da plataforma terminada. Entre novamente.');
                await fn(req, res, next);
            },
            withPlatform,
        );

const addUpMonths = (base: string | null, months: number) => {
    const today = todayNoCountry();
    const d = new Date((base && base > today ? base : today) + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------- sessão
r.post('/login', limit, validateBody(z.object({ email: emailRequired, password: z.string().min(1) })), async (req, res) => {
    checkBlock('plat:' + req.body.email);
    const a: any = await withPlatform(() =>
        PlatformAdmin.scope('withPassword').findOne({ where: where(fn('lower', col('email')), req.body.email.toLowerCase()), raw: true }),
    );
    if (!a || !a.active || !(await bcrypt.compare(req.body.password, a.password_hash))) {
        registerFailure('plat:' + req.body.email);
        throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Email ou palavra-passe incorrectos.');
    }
    clearFailures('plat:' + req.body.email);
    req.platform = { aid: a.id, name: a.name, ver: a.session_version };
    await withPlatform(async () => {
        await PlatformAdmin.update({ last_login: new Date() }, { where: { id: a.id } });
        await audit(req, 'login');
    });
    startSessionPlatform(res, req.platform);
    res.json({ id: a.id, name: a.name, email: a.email });
});

r.post('/logout', (_req, res) => {
    endSessionPlatform(res);
    res.json({ ok: true });
});

r.use(authenticatePlatform);

r.get(
    '/me',
    h(async (req, res) => {
        res.json(await PlatformAdmin.findByPk(req.platform.aid, { attributes: ['id', 'name', 'email'], raw: true }));
    }),
);

r.put(
    '/my-password',
    validateBody(z.object({ current: z.string().min(1), new_one: password })),
    h(async (req, res) => {
        const a: any = await PlatformAdmin.scope('withPassword').findByPk(req.platform.aid);
        if (!(await bcrypt.compare(req.body.current, a.password_hash)))
            throw badRequest('A palavra-passe actual está errada.', { current: 'Errada.' });
        await a.update({ password_hash: await bcrypt.hash(req.body.new_one, COST_BCRYPT), session_version: a.session_version + 1 });
        await audit(req, 'password.alterada');
        endSessionPlatform(res);
        res.json({ ok: true });
    }),
);

// ---------------------------------------------------------------- visão geral
r.get(
    '/dashboard',
    h(async (_req, res) => {
        const totals = await um(
            `SELECT COUNT(*) AS companies,
                COUNT(*) FILTER (WHERE active) AS active_ones,
                COUNT(*) FILTER (WHERE NOT active) AS suspended,
                COUNT(*) FILTER (WHERE plan = 'teste' AND (license_until IS NULL OR license_until >= CURRENT_DATE)) AS at_test,
                COUNT(*) FILTER (WHERE license_until < CURRENT_DATE) AS expired_items,
                COUNT(*) FILTER (WHERE license_until >= CURRENT_DATE AND license_until <= CURRENT_DATE + 15) AS a_expire,
                COUNT(*) FILTER (WHERE last_access >= now() - interval '7 days') AS active_ones_7d,
                COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now())) AS new_ones_month,
                COUNT(*) FILTER (WHERE type = 'farmacia') AS pharmacies,
                COUNT(*) FILTER (WHERE type = 'ferragem') AS hardware_stores,
                COUNT(*) FILTER (WHERE type = 'comercio') AS retail_stores,
                COUNT(*) FILTER (WHERE type = 'restaurante') AS restaurants,
                COUNT(*) FILTER (WHERE type = 'lanchonete') AS snack_bars,
                (SELECT COUNT(*) FROM users WHERE active) AS users,
                (SELECT COUNT(*) FROM license_payments WHERE status = 'pendente') AS payments_pending,
                (SELECT COALESCE(SUM(value),0) FROM license_payments WHERE status = 'confirmado' AND decided_at >= date_trunc('month', now())) AS prescription_month,
                (SELECT COUNT(*) FROM support_requests WHERE status = 'aberto') AS support_open_ones
         FROM companies`,
        );
        const sales = await um(
            `SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM sales WHERE status = 'concluida' AND created_at >= date_trunc('month', now())`,
        );
        const records = await query(
            `SELECT to_char(m, 'YYYY-MM') AS month, (SELECT COUNT(*) FROM companies WHERE date_trunc('month', created_at) = m) AS new_ones,
                (SELECT COALESCE(SUM(value),0) FROM license_payments WHERE status = 'confirmado' AND date_trunc('month', decided_at) = m) AS prescription
         FROM generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m ORDER BY m`,
        );
        const top = await query(
            `SELECT e.id, e.name, e.type, COUNT(v.id) AS sales, COALESCE(SUM(v.total),0) AS total
         FROM companies e LEFT JOIN sales v ON v.company_id = e.id AND v.status = 'concluida' AND v.created_at >= date_trunc('month', now())
         GROUP BY e.id ORDER BY total DESC LIMIT 8`,
        );
        const alerts = await query(
            `SELECT id, name, type, plan, license_until, active, (license_until - CURRENT_DATE) AS days FROM companies
         WHERE NOT active OR (license_until IS NOT NULL AND license_until <= CURRENT_DATE + 15) ORDER BY license_until NULLS LAST LIMIT 30`,
        );
        res.json({ totals, sales, records, top, alerts });
    }),
);

// ---------------------------------------------------------------- empresas
r.get(
    '/companies',
    h(async (req, res) => {
        const q = `%${String(req.query.q || '')
            .trim()
            .toLowerCase()}%`;
        const cfg = (await configPlatform()).licencas;
        const list = await query(
            `SELECT e.id, e.name, e.type, e.nuit, e.phone, e.email, e.plan, e.license_until, e.active, e.block_reason, e.created_at, e.last_access,
                (SELECT COUNT(*) FROM users u WHERE u.company_id = e.id AND u.active) AS users,
                (SELECT COUNT(*) FROM products p WHERE p.company_id = e.id AND p.active) AS products,
                (SELECT COALESCE(SUM(total),0) FROM sales v WHERE v.company_id = e.id AND v.status = 'concluida' AND v.created_at >= date_trunc('month', now())) AS sales_month,
                (SELECT COUNT(*) FROM license_payments pl WHERE pl.company_id = e.id AND pl.status = 'pendente') AS payments_pending,
                (SELECT u."user" FROM users u WHERE u.company_id = e.id AND u.role = 'admin' ORDER BY u.id LIMIT 1) AS admin_code,
                e.slug, e.disk_limit_mb, e.disk_usage_bytes, e.usage_calculated_at,
                -- possíveis duplicadas: outra empresa com o mesmo telefone, email ou NUIT
                (SELECT COUNT(*) FROM companies e2 WHERE e2.id <> e.id AND (e2.phone = e.phone
                    OR (e.email <> '' AND lower(e2.email) = lower(e.email)) OR (e.nuit <> '' AND e2.nuit = e.nuit))) AS duplicates
         FROM companies e
         WHERE ($1 = '%%' OR lower(e.name) LIKE $1 OR e.nuit LIKE $1 OR e.phone LIKE $1 OR lower(e.email) LIKE $1
                OR EXISTS (SELECT 1 FROM users u WHERE u.company_id = e.id AND lower(u."user") LIKE $1))
           AND ($2 = '' OR e.type = $2)
         ORDER BY e.created_at DESC`,
            [q, String(req.query.type || '')],
        );
        // espaço em disco: recalcula os valores com mais de 1 hora (no máximo 30 por pedido, para a lista abrir depressa)
        let recalc = 0;
        for (const e of list as any[]) {
            if (recalc < 30 && (!e.usage_calculated_at || Date.now() - new Date(e.usage_calculated_at).getTime() > 3600_000)) {
                const a = await storage(e.id, true);
                e.disk_usage_bytes = a.used;
                recalc++;
            }
            const { mb, doPlan } = await limitMb(e.plan, e.disk_limit_mb);
            e.disk = { used: Number(e.disk_usage_bytes) || 0, limit_mb: mb, do_plan: doPlan };
        }
        res.json(list.map((e: any) => ({ ...e, license: calculateLicense(e.plan, e.license_until, cfg) })));
    }),
);

r.post(
    '/companies/:id/storage',
    h(async (req, res) => {
        const eid = idParam(req.params.id);
        if (!(await Company.findByPk(eid))) throw notFound('Empresa não encontrada.');
        res.json(await storage(eid, true));
    }),
);

r.get(
    '/companies/:id',
    h(async (req, res) => {
        const eid = idParam(req.params.id);
        const e: any = await Company.findByPk(eid, { raw: true });
        if (!e) throw notFound('Empresa não encontrada.');
        e.license = calculateLicense(e.plan, e.license_until, (await configPlatform()).licencas);
        e.armazenamento = await storage(eid);
        e.users = await User.findAll({
            where: { company_id: eid },
            attributes: ['id', 'user', 'name', 'email', 'role', 'active', 'last_login'],
            order: [
                ['role', 'ASC'],
                ['name', 'ASC'],
            ],
            raw: true,
        });
        e.payments = await LicensePayment.findAll({ where: { company_id: eid }, order: [['created_at', 'DESC']], limit: 20, raw: true });
        e.months = await query(
            `SELECT to_char(m, 'YYYY-MM') AS month, COALESCE(SUM(v.total),0) AS total, COUNT(v.id) AS sales
         FROM generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') m
         LEFT JOIN sales v ON v.company_id = $1 AND v.status = 'concluida' AND v.created_at >= m AND v.created_at < m + interval '1 month'
         GROUP BY m ORDER BY m`,
            [eid],
        );
        e.counts = await um(
            `SELECT (SELECT COUNT(*) FROM products WHERE company_id = $1) AS products, (SELECT COUNT(*) FROM customers WHERE company_id = $1) AS customers,
        (SELECT COUNT(*) FROM sales WHERE company_id = $1) AS sales, (SELECT COALESCE(SUM(total),0) FROM sales WHERE company_id = $1 AND status = 'concluida') AS revenue_total`,
            [eid],
        );
        e.audit = await query(
            `SELECT a.action, a.detail, a.created_at, u.name AS "user" FROM audit a LEFT JOIN users u ON u.id = a.user_id
        WHERE a.company_id = $1 ORDER BY a.created_at DESC LIMIT 30`,
            [eid],
        );
        res.json(e);
    }),
);

const planSchema = z.enum(['teste', 'basico', 'profissional', 'empresarial']);
const license = z.union([z.literal(''), z.null(), date]).transform((v) => v || null);

r.post(
    '/companies',
    validateBody(registerSchema.and(z.object({ plan: planSchema.default('teste'), license_until: license.default(null) }))),
    h(async (req, res) => {
        const d = req.body;
        // o nome pode repetir-se, mas o NUIT, o email e o telefone têm de ser únicos (identificam a empresa)
        const new_one = await createCompanyWith(d, { plan: d.plan, license_until: d.license_until });
        await audit(req, 'company.created', `${d.company.type}: ${d.company.name} (admin ${new_one.user})`, new_one.companyId);
        res.status(StatusCodes.CREATED).json({ id: new_one.companyId, user: new_one.user });
    }),
);

r.put(
    '/companies/:id',
    validateBody(
        z.object({
            name: nameRequired('O nome', 2, 120),
            nuit,
            phone,
            email,
            plan: planSchema,
            license_until: license,
            active: z.boolean(),
            block_reason: text(200),
            disk_limit_mb: z
                .union([z.literal(''), z.null(), z.coerce.number().int().min(10, 'Mínimo 10 MB.').max(1_000_000)])
                .optional()
                .transform((v) => (v === undefined ? undefined : v === '' || v == null ? null : v)),
        }),
    ),
    h(async (req, res) => {
        const e: any = await Company.findByPk(idParam(req.params.id));
        if (!e) throw notFound('Empresa não encontrada.');
        const d = req.body;
        await checkCompanySingle(d, e.id);
        const mud = [];
        if (d.disk_limit_mb === undefined) delete d.disk_limit_mb;
        else if ((e.disk_limit_mb ?? null) !== d.disk_limit_mb) mud.push(`disco ${d.disk_limit_mb ? d.disk_limit_mb + ' MB' : 'do plano'}`);
        if (e.active !== d.active) mud.push(d.active ? 'reactivada' : `suspensa (${d.block_reason || 'sem motivo'})`);
        if ((e.license_until || null) !== d.license_until) mud.push(`licença até ${d.license_until || 'sem prazo'}`);
        if (e.plan !== d.plan) mud.push(`plano ${d.plan}`);
        await e.update({ ...d, block_reason: d.active ? '' : d.block_reason });
        await audit(req, 'company.alterada', mud.join(', ') || 'data', e.id);
        res.json({ ok: true });
    }),
);

/** Activar / desactivar com um clique (efeito imediato para todos os utilizadores da empresa). */
r.patch(
    '/companies/:id/status',
    validateBody(z.object({ active: z.boolean(), reason: text(200) })),
    h(async (req, res) => {
        const e: any = await Company.findByPk(idParam(req.params.id));
        if (!e) throw notFound('Empresa não encontrada.');
        await e.update({ active: req.body.active, block_reason: req.body.active ? '' : req.body.reason });
        await audit(req, req.body.active ? 'company.activada' : 'company.desactivada', req.body.reason, e.id);
        res.json({ id: e.id, active: e.active });
    }),
);

r.post(
    '/companies/:id/reset-password',
    validateBody(z.object({ user_id: id, password })),
    h(async (req, res) => {
        const eid = idParam(req.params.id);
        const u: any = await User.findOne({ where: { id: req.body.user_id, company_id: eid } });
        if (!u) throw notFound('Utilizador não encontrado nesta empresa.');
        await u.update({
            password_hash: await bcrypt.hash(req.body.password, COST_BCRYPT),
            session_version: u.session_version + 1,
            active: true,
        });
        await audit(req, 'password.reposta', u.user, eid);
        res.json({ ok: true, user: u.user });
    }),
);

r.post(
    '/companies/:id/terminate-sessions',
    h(async (req, res) => {
        const eid = idParam(req.params.id);
        await um('UPDATE users SET session_version = session_version + 1 WHERE company_id = $1 RETURNING id', [eid]);
        await audit(req, 'sessions.terminadas', '', eid);
        res.json({ ok: true });
    }),
);

/**
 * Apagar uma empresa e TODOS os seus dados (para limpar empresas duplicadas ou de teste).
 * Por segurança é preciso escrever o nome exacto da empresa. Não se pode desfazer.
 */
r.delete(
    '/companies/:id',
    validateBody(z.object({ confirm_name: z.string() })),
    h(async (req, res) => {
        const eid = idParam(req.params.id);
        const e: any = await Company.findByPk(eid, { raw: true });
        if (!e) throw notFound('Empresa não encontrada.');
        if (req.body.confirm_name.trim() !== e.name)
            throw badRequest('Escreva o nome exacto da empresa para confirmar.', { confirm_name: 'Não coincide.' });
        // as tabelas sem ON DELETE CASCADE na empresa primeiro (documentos que se referem uns aos outros)
        for (const t of [
            'order_items',
            'orders',
            'daily_menu',
            'collections',
            'receivables',
            'payables',
            'purchase_items',
            'purchases',
            'reservation_items',
            'cash_movements',
            'sale_payments',
            'sale_items',
            'quote_items',
            'stock_movements',
            'batches',
        ]) {
            await query(`DELETE FROM ${t} WHERE company_id = $1`, [eid]);
        }
        await query(
            'UPDATE sales SET reservation_id = NULL, quote_id = NULL, order_id = NULL, cash_register_id = NULL WHERE company_id = $1',
            [eid],
        );
        await query('UPDATE reservations SET sale_id = NULL WHERE company_id = $1', [eid]);
        for (const t of [
            'reservations',
            'sales',
            'quotes',
            'cash_registers',
            'products',
            'customers',
            'suppliers',
            'categories',
            'files',
            'license_payments',
            'support_requests',
            'audit',
            'counters',
            'users',
        ])
            await query(`DELETE FROM ${t} WHERE company_id = $1`, [eid]);
        await query('UPDATE platform_audit SET company_id = NULL WHERE company_id = $1', [eid]);
        await query('DELETE FROM companies WHERE id = $1', [eid]);
        await audit(req, 'company.apagada', `${e.type}: ${e.name} (id ${eid}, tel ${e.phone})`);
        res.json({ ok: true });
    }),
);

// ---------------------------------------------------------------- pagamentos de licença
const PLAN_PAID = z.enum(['basico', 'profissional', 'empresarial']);

async function confirmPayment(req: any, p: any) {
    const e: any = await Company.findByPk(p.company_id);
    const new_one = addUpMonths(e.license_until, p.months);
    await e.update({ plan: p.plan, license_until: new_one, active: true, block_reason: '' });
    await p.update({ status: 'confirmado', admin_id: req.platform.aid, decided_at: new Date() });
    await audit(
        req,
        'payment.confirmed',
        `${p.value} MZN · ${p.months} mês(es) · ${p.method} ${p.reference} → licença até ${new_one}`,
        e.id,
    );
    return new_one;
}

r.get(
    '/payments',
    h(async (req, res) => {
        const status = String(req.query.status || '');
        res.json(
            await query(
                `SELECT p.*, e.name AS company, e.type, e.license_until, u.name AS "user", a.name AS admin
         FROM license_payments p JOIN companies e ON e.id = p.company_id LEFT JOIN users u ON u.id = p.user_id
         LEFT JOIN platform_admins a ON a.id = p.admin_id
         WHERE ($1 = '' OR p.status = $1) ORDER BY (p.status = 'pendente') DESC, p.created_at DESC LIMIT 300`,
                [status],
            ),
        );
    }),
);

r.post(
    '/payments/:id/confirm',
    h(async (req, res) => {
        const p: any = await LicensePayment.findByPk(idParam(req.params.id));
        if (!p) throw notFound('Pagamento não encontrado.');
        if (p.status !== 'pendente') throw conflict('Este pagamento já foi tratado.');
        res.json({ ok: true, license_until: await confirmPayment(req, p) });
    }),
);

r.post(
    '/payments/:id/reject',
    validateBody(
        z.object({ reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(3, 'Indique o motivo.').max(300)) }),
    ),
    h(async (req, res) => {
        const p: any = await LicensePayment.findByPk(idParam(req.params.id));
        if (!p) throw notFound('Pagamento não encontrado.');
        if (p.status !== 'pendente') throw conflict('Este pagamento já foi tratado.');
        await p.update({ status: 'rejeitado', note: req.body.reason, admin_id: req.platform.aid, decided_at: new Date() });
        await audit(req, 'payment.rejected', `${p.reference}: ${req.body.reason}`, p.company_id);
        res.json({ ok: true });
    }),
);

/** Pagamento recebido directamente (balcão, transferência…): regista e prolonga logo a licença. */
r.post(
    '/companies/:id/payments',
    validateBody(
        z.object({
            plan: PLAN_PAID,
            months: z.coerce.number().int().min(1).max(36),
            value: money.refine((v) => v > 0, 'Valor inválido.'),
            method: z.enum(['mpesa', 'emola', 'transferencia', 'numerario']),
            reference: text(60),
            phone: text(20),
        }),
    ),
    h(async (req, res) => {
        const eid = idParam(req.params.id);
        if (!(await Company.findByPk(eid))) throw notFound('Empresa não encontrada.');
        const p = await LicensePayment.create({ ...req.body, company_id: eid, status: 'pendente' });
        res.status(StatusCodes.CREATED).json({ ok: true, license_until: await confirmPayment(req, p) });
    }),
);

// ---------------------------------------------------------------- suporte
r.get(
    '/support',
    h(async (req, res) => {
        res.json(
            await query(
                `SELECT s.*, e.name AS company, e.type, e.phone AS company_phone, u.name AS "user", u."user" AS code
         FROM support_requests s JOIN companies e ON e.id = s.company_id LEFT JOIN users u ON u.id = s.user_id
         WHERE ($1 = '' OR s.status = $1) ORDER BY (s.status = 'aberto') DESC, s.created_at DESC LIMIT 300`,
                [String(req.query.status || '')],
            ),
        );
    }),
);

r.post(
    '/support/:id/reply',
    validateBody(z.object({ response: z.string().trim().min(2, 'Escreva a resposta.').max(3000), close: z.boolean().default(false) })),
    h(async (req, res) => {
        const p: any = await SupportRequest.findByPk(idParam(req.params.id));
        if (!p) throw notFound('Pedido não encontrado.');
        await p.update({ response: req.body.response, status: req.body.close ? 'fechado' : 'respondido', answered_at: new Date() });
        await audit(req, 'support.answered', p.subject, p.company_id);
        res.json({ ok: true });
    }),
);

// ---------------------------------------------------------------- definições de cobrança
const configSchema = z.object({
    contactos: z.object({
        phone: z.string().trim().min(6, 'Indique o telefone central.').max(30),
        whatsapp: text(30),
        email: email,
        hours: text(120),
        mpesa: text(30),
        emola: text(30),
        account_bank: text(80),
        holder: text(120),
    }),
    licencas: z.object({
        trial_days: z.coerce.number().int().min(0).max(365),
        grace_days: z.coerce.number().int().min(0).max(90),
        warning_days: z.coerce.number().int().min(1).max(60),
    }),
    precos: z.object({ basico: money, profissional: money, empresarial: money }),
    // espaço em disco (MB) de cada plano
    armazenamento: z.object(
        Object.fromEntries(
            (['teste', 'basico', 'profissional', 'empresarial'] as const).map((p) => [
                p,
                z.coerce
                    .number({ error: 'Número inválido.' })
                    .int('Só números inteiros (MB).')
                    .min(10, 'Mínimo 10 MB.')
                    .max(1_000_000, 'Máximo 1 000 000 MB.'),
            ]),
        ) as Record<'teste' | 'basico' | 'profissional' | 'empresarial', z.ZodCoercedNumber>,
    ),
});

r.get(
    '/config',
    h(async (_req, res) => {
        clearCacheConfig();
        res.json(await configPlatform());
    }),
);

r.put(
    '/config',
    validateBody(configSchema),
    h(async (req, res) => {
        for (const key of ['contactos', 'licencas', 'precos', 'armazenamento'] as const)
            await PlatformConfig.upsert({ key, value: req.body[key] });
        clearCacheConfig();
        await audit(req, 'config.alterada', `central ${req.body.contactos.phone} · ${req.body.licencas.trial_days} dias grátis`);
        res.json(req.body);
    }),
);

// ---------------------------------------------------------------- administradores da plataforma e auditoria
r.get(
    '/admins',
    h(async (_req, res) => {
        res.json(
            await PlatformAdmin.findAll({
                attributes: ['id', 'name', 'email', 'active', 'last_login', 'created_at'],
                order: [['name', 'ASC']],
                raw: true,
            }),
        );
    }),
);

r.post(
    '/admins',
    validateBody(z.object({ name: namePerson, email: emailRequired, password })),
    h(async (req, res) => {
        const a: any = await PlatformAdmin.create({
            name: req.body.name,
            email: req.body.email,
            password_hash: await bcrypt.hash(req.body.password, COST_BCRYPT),
        });
        await audit(req, 'admin.created', req.body.email);
        res.status(StatusCodes.CREATED).json({ id: a.id, name: a.name, email: a.email, active: a.active });
    }),
);

r.put(
    '/admins/:id',
    validateBody(z.object({ active: z.boolean() })),
    h(async (req, res) => {
        const aid = idParam(req.params.id);
        if (aid === req.platform.aid) throw conflict('Não se pode desactivar a si próprio.');
        const a: any = await PlatformAdmin.findByPk(aid);
        if (!a) throw notFound();
        await a.update({ active: req.body.active, session_version: a.session_version + 1 });
        await audit(req, req.body.active ? 'admin.reactivado' : 'admin.desactivado', a.email);
        res.json({ ok: true });
    }),
);

r.get(
    '/audit',
    h(async (_req, res) => {
        res.json(
            await query(`SELECT a.*, ad.name AS admin, e.name AS company FROM platform_audit a
        LEFT JOIN platform_admins ad ON ad.id = a.admin_id LEFT JOIN companies e ON e.id = a.company_id ORDER BY a.created_at DESC LIMIT 300`),
        );
    }),
);

export default r;
