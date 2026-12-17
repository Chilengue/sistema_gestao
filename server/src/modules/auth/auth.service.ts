// modules/auth/auth.service.ts — criar empresa (com o administrador), entrar com o código de utilizador e dados da sessão.
import bcrypt from 'bcryptjs';
import { StatusCodes } from 'http-status-codes';
import { withCompany, withPlatform, transaction, um } from '../../db/connection';
import { ErrorApp } from '../../shared/errors';
import type { Session, CompanyType } from '../../middleware/auth';
import { env } from '../../config/env';
import { Audit, Category, Company, User } from '../../models';
import { withCodeUnique } from '../../shared/utils/codes';
import { checkBlock, registerFailure, clearFailures } from '../../shared/utils/attempts';
import { calculateLicense, configPlatform } from '../subscription/subscription.service';
import { DEFAULT_CATEGORIES, DEFAULT_CONFIG, DEFAULT_COLORS, CATEGORY_ICONS, UNITS, configFull } from '../company/defaults';
import { conflict } from '../../shared/errors';
import { query } from '../../db/connection';
import type { Register } from './auth.schema';
import { storage } from '../storage/storage.service';
import { todayMore } from '../../shared/utils/dates';

export const COST_BCRYPT = 11;
let hashFake = '';
const HASH_FAKE = () => (hashFake ||= bcrypt.hashSync('nao-existe', COST_BCRYPT));

/** "Restaurante Sabor da Terra" → "restaurante-sabor-da-terra" (sem acentos), único entre empresas. */
async function generateSlug(name: string) {
    const base =
        name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 40) || 'empresa';
    for (let i = 1; i < 500; i++) {
        const s = i === 1 ? base : `${base}-${i}`;
        if (!(await um('SELECT 1 FROM companies WHERE slug = $1', [s]))) return s;
    }
    return `${base}-${Date.now()}`;
}

/**
 * Impede registar a mesma empresa duas vezes (o erro de "4 empresas com os mesmos dados"):
 * o telefone, o email e o NUIT da empresa — e o email do administrador — não podem já pertencer a outra empresa.
 * pg_advisory_xact_lock: dois registos ao mesmo tempo esperam um pelo outro, por isso não passam os dois.
 */
export async function checkDuplicates(d: Register) {
    await query(`SELECT pg_advisory_xact_lock(hashtext('gestao-web:registo-empresa'))`);
    const fields: Record<string, string> = {};
    const tel = await um<{ name: string }>('SELECT name FROM companies WHERE phone = $1 LIMIT 1', [d.company.phone]);
    if (tel) fields['company.phone'] = `Este telefone já está registado na empresa "${tel.name}".`;
    if (d.company.nuit) {
        const n = await um<{ name: string }>('SELECT name FROM companies WHERE nuit = $1 LIMIT 1', [d.company.nuit]);
        if (n) fields['company.nuit'] = `Este NUIT já está registado na empresa "${n.name}".`;
    }
    for (const [key, email] of [
        ['company.email', d.company.email],
        ['admin.email', d.admin.email],
    ] as const) {
        if (!email) continue;
        const e = await um<{ name: string }>(
            `SELECT e.name FROM companies e WHERE lower(e.email) = $1
             UNION ALL SELECT e.name FROM users u JOIN companies e ON e.id = u.company_id WHERE lower(u.email) = $1 AND u.role = 'admin'
             LIMIT 1`,
            [email.toLowerCase()],
        );
        if (e) fields[key] = `Este email já está registado na empresa "${e.name}".`;
    }
    if (Object.keys(fields).length)
        throw conflict(
            `Esta empresa já está registada. ${Object.values(fields)[0]} Se é sua, entre com o seu utilizador ou contacte o suporte.`,
            fields,
        );
}

/**
 * Ao ALTERAR os dados de uma empresa (pela própria empresa ou no painel da plataforma): o nome pode repetir-se,
 * mas o NUIT, o email e o telefone não podem ser os de outra empresa. Procura com acesso de plataforma
 * (numa transacção à parte), porque dentro de uma empresa o RLS esconde as outras.
 */
export async function checkCompanySingle(d: { nuit: string; phone: string; email: string }, excludeId: number) {
    const others = await withPlatform(() =>
        query<{ name: string; nuit: string; phone: string; email: string }>(
            `SELECT name, nuit, phone, lower(email) AS email FROM companies
         WHERE id <> $1 AND ((nuit <> '' AND nuit = $2) OR (phone <> '' AND phone = $3) OR (email <> '' AND lower(email) = $4))
         LIMIT 5`,
            [excludeId, d.nuit || '', d.phone || '', (d.email || '').toLowerCase()],
        ),
    );
    const fields: Record<string, string> = {};
    for (const o of others) {
        if (d.nuit && o.nuit === d.nuit) fields.nuit ??= `Este NUIT já pertence à empresa "${o.name}".`;
        if (d.phone && o.phone === d.phone) fields.phone ??= `Este telefone já pertence à empresa "${o.name}".`;
        if (d.email && o.email === d.email.toLowerCase()) fields.email ??= `Este email já pertence à empresa "${o.name}".`;
    }
    if (Object.keys(fields).length)
        throw conflict(Object.values(fields)[0] + ' O NUIT, o email e o telefone identificam cada empresa.', fields);
}

/** Cria a empresa, o administrador (com código aleatório) e as categorias típicas. Usado no registo e no painel da plataforma. */
export async function createCompanyWith(
    d: Register,
    extra: { plan?: string; license_until?: string | null; allowDuplicate?: boolean } = {},
) {
    return transaction(async () => {
        if (!extra.allowDuplicate) await checkDuplicates(d);
        const e: any = await Company.create({
            slug: await generateSlug(d.company.name),
            name: d.company.name,
            type: d.company.type,
            nuit: d.company.nuit,
            phone: d.company.phone,
            email: d.company.email,
            address: d.company.address,
            currency: env.CURRENCY,
            colors: DEFAULT_COLORS[d.company.type],
            config: DEFAULT_CONFIG,
            plan: extra.plan || 'teste',
            license_until: extra.license_until ?? null,
        });
        const hash = await bcrypt.hash(d.admin.password, COST_BCRYPT);
        const u: any = await withCodeUnique(d.company.type, (code) =>
            User.create({
                company_id: e.id,
                user: code,
                name: d.admin.name,
                email: d.admin.email,
                password_hash: hash,
                role: 'admin',
            }),
        );
        await Category.bulkCreate(
            DEFAULT_CATEGORIES[d.company.type].map(([name, color], i) => ({
                company_id: e.id,
                name,
                color,
                icon: CATEGORY_ICONS[name] || '',
                sort_order: i,
            })),
        );
        await Audit.create({ company_id: e.id, user_id: u.id, action: 'company.created', detail: `${d.company.type}: ${d.company.name}` });
        return { companyId: e.id as number, userId: u.id as number, user: u.user as string };
    });
}

/** Registo público: começa com o período grátis (por omissão 2 meses). */
export async function registerCompany(d: Register) {
    if (!env.PUBLIC_SIGNUP)
        throw new ErrorApp(StatusCodes.FORBIDDEN, 'O registo de novas empresas está fechado. Contacte o fornecedor do sistema.');
    const { licencas: licenses } = await configPlatform();
    const r = await withPlatform(() =>
        createCompanyWith(d, { plan: 'teste', license_until: licenses.trial_days ? todayMore(licenses.trial_days) : null }),
    );
    const session: Session = { uid: r.userId, eid: r.companyId, role: 'admin', type: d.company.type, name: d.admin.name, ver: 1 };
    return { session, user: r.user };
}

export async function sign_in(code: string, password: string): Promise<Session> {
    checkBlock(code);
    // procurar o utilizador em todas as empresas (é a única consulta da empresa que precisa de ver todas)
    const u = await withPlatform(() =>
        um<{
            id: number;
            name: string;
            password_hash: string;
            role: Session['role'];
            active: boolean;
            company_id: number;
            type: CompanyType;
            company_active: boolean;
            reason: string;
            version: number;
        }>(
            `SELECT u.id, u.name, u.password_hash, u.role, u.active, u.company_id, u.session_version AS version, e.type, e.active AS company_active,
               e.block_reason AS reason
        FROM users u JOIN companies e ON e.id = u.company_id WHERE u."user" = $1`,
            [code],
        ),
    );
    // mesma mensagem (e mesmo tempo) para utilizador inexistente e senha errada
    if (!u || !(await bcrypt.compare(password, u.password_hash))) {
        if (!u) await bcrypt.compare(password, HASH_FAKE());
        registerFailure(code);
        throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Utilizador ou palavra-passe incorrectos.');
    }
    clearFailures(code);
    if (!u.active) throw new ErrorApp(StatusCodes.FORBIDDEN, 'Este utilizador está desactivado. Fale com o administrador da empresa.');
    if (!u.company_active)
        throw new ErrorApp(
            StatusCodes.FORBIDDEN,
            'Esta empresa está suspensa' + (u.reason ? `: ${u.reason}` : '.') + ' Contacte o suporte.',
        );
    // a licença expirada NÃO impede a entrada: o sistema mostra a cobrança e bloqueia só algumas funções
    await withCompany(u.company_id, async () => {
        await User.update({ last_login: new Date() }, { where: { id: u.id } });
        await Company.update({ last_access: new Date() }, { where: { id: u.company_id } });
        await Audit.create({ company_id: u.company_id, user_id: u.id, action: 'login' });
    });
    return { uid: u.id, eid: u.company_id, role: u.role, type: u.type, name: u.name, ver: u.version };
}

/** Dados que a interface precisa (dentro do contexto da empresa): utilizador, empresa, licença e contactos de suporte. */
export async function dataSession(s: Session) {
    const user: any = await User.findOne({
        where: { id: s.uid, active: true },
        attributes: ['id', 'user', 'name', 'email', 'role', 'photo'],
        raw: true,
    });
    if (!user) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Sessão inválida. Entre novamente.');
    const company: any = await Company.findByPk(s.eid, {
        attributes: [
            'id',
            'name',
            'type',
            'nuit',
            'phone',
            'email',
            'address',
            'currency',
            'colors',
            'config',
            'plan',
            'license_until',
            'slug',
        ],
        raw: true,
    });
    company.colors = { ...DEFAULT_COLORS[company.type as CompanyType], ...company.colors };
    company.config = configFull(company.config);
    const cfg = await configPlatform();
    return {
        user,
        company,
        units: UNITS[company.type as CompanyType],
        license: calculateLicense(company.plan, company.license_until, cfg.licencas),
        support: cfg.contactos,
        precos: cfg.precos,
        clock: { now: new Date().toISOString(), timezone: env.TIME_ZONE }, // a interface usa a hora do país, não a do PC
        armazenamento: await storage(s.eid),
    };
}
