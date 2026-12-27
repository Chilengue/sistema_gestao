// modules/publico/publico.routes.ts — /api/publico/:slug — a página do restaurante para os CLIENTES.
//
// Sem login: ver o cardápio e o menu do dia.
// Com conta de cliente (telefone + palavra-passe): fazer pedidos e acompanhar o estado.
// A conta de cliente fica na tabela "clientes" da empresa: um cliente regista-se UMA vez em cada negócio
// (o telefone é único por empresa). Se já era cliente do balcão, a conta online liga-se à mesma ficha.
// A sessão do cliente é um cookie próprio (audience "cliente"), separado das sessões dos trabalhadores.
import { StatusCodes } from 'http-status-codes';
import express, { Router, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env, secureCookie } from '../../config/env';
import { withCompany, withPlatform, query, um } from '../../db/connection';
import { ErrorApp, conflict, notFound } from '../../shared/errors';
import { wrapResponse } from '../../middleware/tenant';
import { isFood } from '../../middleware/auth';
import { idParam, validateBody } from '../../middleware/validate';
import { email, namePerson, password, phoneRequired, text } from '../../shared/utils/validation';
import { clearFailures, registerFailure, checkBlock } from '../../shared/utils/attempts';
import { calculateLicense, configPlatform } from '../subscription/subscription.service';
import { DEFAULT_COLORS, configFull } from '../company/defaults';
import { orderSchema } from '../restaurant/restaurant.routes';
import * as restaurant from '../restaurant/restaurant.service';
import { sendPhoto } from '../files/files.routes';

const COOKIE = 'customer';
interface SessionCustomer {
    cid: number;
    eid: number;
    ver: number;
}
interface CompanyPublic {
    id: number;
    name: string;
    type: string;
    phone: string;
    address: string;
    colors: any;
    config: any;
}

declare global {
    namespace Express {
        interface Request {
            companyPublic: CompanyPublic;
            customer?: SessionCustomer;
        }
    }
}

const r = Router({ mergeParams: true });
const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { erro: 'Demasiadas tentativas. Aguarde alguns minutos.' },
});

// ---------------------------------------------------------------- empresa pelo endereço (slug)
const cacheSlug = new Map<string, { e: CompanyPublic | null; until: number }>();

async function companyBySlug(slug: string): Promise<CompanyPublic> {
    const k = slug.toLowerCase();
    const c = cacheSlug.get(k);
    if (c && c.until > Date.now()) {
        if (!c.e) throw notFound('Restaurante não encontrado.');
        return c.e;
    }
    // o slug é público: procura-se fora do contexto de uma empresa (com o papel da plataforma)
    const e = await withPlatform(() =>
        um<any>(`SELECT id, name, type, phone, address, colors, config, active, plan, license_until FROM companies WHERE slug = $1`, [k]),
    );
    let pub: CompanyPublic | null = null;
    if (e && isFood(e.type)) {
        if (!e.active)
            throw new ErrorApp(StatusCodes.SERVICE_UNAVAILABLE, 'Este restaurante não está a aceitar pedidos online de momento.');
        const lic = calculateLicense(e.plan, e.license_until, (await configPlatform()).licencas);
        if (lic.status === 'blocked')
            throw new ErrorApp(StatusCodes.SERVICE_UNAVAILABLE, 'Este restaurante não está a aceitar pedidos online de momento.');
        pub = {
            id: e.id,
            name: e.name,
            type: e.type,
            phone: e.phone,
            address: e.address,
            colors: e.colors || DEFAULT_COLORS[e.type as 'restaurante' | 'lanchonete'],
            config: configFull(e.config),
        };
    }
    cacheSlug.set(k, { e: pub, until: Date.now() + 30_000 });
    if (!pub) throw notFound('Restaurante não encontrado.');
    return pub;
}

/** Corre a rota DENTRO da empresa do endereço (RLS), com a resposta enviada depois do COMMIT. */
const naCompany =
    (h: (req: express.Request, res: Response) => Promise<void>): RequestHandler =>
    async (req, res) => {
        const e = await companyBySlug(String(req.params.slug || ''));
        req.companyPublic = e;
        if (!e.config.online_orders && req.method !== 'GET')
            throw conflict('O restaurante desligou os pedidos online. Ligue para fazer o seu pedido.');
        await wrapResponse(
            res,
            () => h(req, res),
            (fn) => withCompany(e.id, fn),
        );
    };

// ---------------------------------------------------------------- sessão do cliente
function start(res: Response, s: SessionCustomer) {
    const token = jwt.sign(s, env.JWT_SECRET, { expiresIn: '30d', audience: 'customer', issuer: 'gestao-web' });
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secureCookie, maxAge: 30 * 864e5, path: '/' });
}

/** Lê o cookie do cliente (só vale para a empresa deste endereço). */
function readCustomer(req: express.Request): SessionCustomer | undefined {
    const t = req.cookies?.[COOKIE];
    if (!t) return;
    try {
        const d = jwt.verify(t, env.JWT_SECRET, { audience: 'customer', issuer: 'gestao-web' }) as SessionCustomer;
        return d.eid === req.companyPublic.id ? { cid: d.cid, eid: d.eid, ver: d.ver } : undefined;
    } catch {
        return;
    }
}

async function customerCurrent(req: express.Request) {
    const s = readCustomer(req);
    if (!s) return null;
    const c = await um<any>(
        `SELECT id, name, phone, email, address, session_version, active FROM customers WHERE id = $1 AND password_hash IS NOT NULL`,
        [s.cid],
    );
    if (!c || !c.active || c.session_version !== s.ver) return null;
    return c as { id: number; name: string; phone: string; email: string; address: string };
}

async function requireCustomer(req: express.Request) {
    const c = await customerCurrent(req);
    if (!c) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Entre na sua conta (ou crie uma) para fazer o pedido.');
    return c;
}

const withoutData = (c: any) => c && { id: c.id, name: c.name, phone: c.phone, email: c.email, address: c.address };

// ---------------------------------------------------------------- cardápio
r.get(
    '/',
    naCompany(async (req, res) => {
        const e = req.companyPublic;
        // em sequência: estamos dentro de uma única transacção (uma ligação)
        const categories = await query(`SELECT id, name, icon FROM categories ORDER BY sort_order, name`);
        const products =
            await query(`SELECT p.id, p.name, p.icon, p.description, p.sale_price AS price, p.unidade, p.available, p.category_id
                   FROM products p WHERE p.active ORDER BY p.name`);
        const menu = await restaurant.dailyMenu(restaurant.today());
        const customer = await customerCurrent(req);
        res.json({
            company: {
                name: e.name,
                phone: e.phone,
                address: e.address,
                colors: e.colors,
                online_orders: e.config.online_orders,
                deliveries: e.config.deliveries,
            },
            date: restaurant.today(),
            daily_menu: menu.filter((m: any) => m.active),
            categories: categories
                .map((c: any) => ({ ...c, products: products.filter((p: any) => p.category_id === c.id) }))
                .filter((c: any) => c.products.length)
                .concat(
                    products.some((p: any) => !p.category_id)
                        ? [{ id: 0, name: 'Outros', icon: '🍽️', products: products.filter((p: any) => !p.category_id) }]
                        : [],
                ),
            customer: withoutData(customer),
        });
    }),
);

// ---------------------------------------------------------------- conta do cliente
const registerSchema = z.object({ name: namePerson, phone: phoneRequired, email, password, address: text(250) });

r.post(
    '/register',
    limit,
    validateBody(registerSchema),
    naCompany(async (req, res) => {
        const d = req.body;
        const existing = await um<{ id: number; password_hash: string | null }>(
            `SELECT id, password_hash FROM customers WHERE phone = $1`,
            [d.phone],
        );
        if (existing?.password_hash)
            throw conflict('Este telefone já tem conta neste restaurante. Entre com a sua palavra-passe.', { phone: 'Já tem conta.' });
        if (d.email && (await um(`SELECT 1 FROM customers WHERE email = $1 AND id <> $2`, [d.email, existing?.id ?? 0])))
            throw conflict('Este email já está registado neste restaurante.', { email: 'Já registado.' });
        const hash = await bcrypt.hash(d.password, 11);
        let cid: number;
        if (existing) {
            // já era cliente do balcão: activa a conta online na mesma ficha
            await query(
                `UPDATE customers SET password_hash = $1, email = CASE WHEN email = '' THEN $2 ELSE email END,
                         address = CASE WHEN address = '' THEN $3 ELSE address END, session_version = session_version + 1 WHERE id = $4`,
                [hash, d.email, d.address, existing.id],
            );
            cid = existing.id;
        } else {
            cid = (await um<{ id: number }>(
                `INSERT INTO customers (company_id, name, phone, email, address, password_hash, obs)
            VALUES ($1,$2,$3,$4,$5,$6,'Conta criada na página online') RETURNING id`,
                [req.companyPublic.id, d.name, d.phone, d.email, d.address, hash],
            ))!.id;
        }
        const c = await um<any>('SELECT id, name, phone, email, address, session_version FROM customers WHERE id = $1', [cid]);
        start(res, { cid, eid: req.companyPublic.id, ver: c.session_version });
        res.status(StatusCodes.CREATED).json({ customer: withoutData(c) });
    }),
);

r.post(
    '/login',
    limit,
    validateBody(z.object({ phone: phoneRequired, password: z.string().min(1, 'Escreva a palavra-passe.') })),
    naCompany(async (req, res) => {
        const key = `cliente:${req.companyPublic.id}:${req.body.phone}`;
        checkBlock(key);
        const c = await um<any>(
            `SELECT id, name, phone, email, address, password_hash, session_version, active FROM customers WHERE phone = $1`,
            [req.body.phone],
        );
        if (!c?.password_hash || !c.active || !(await bcrypt.compare(req.body.password, c.password_hash))) {
            registerFailure(key);
            throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Telefone ou palavra-passe incorrectos.');
        }
        clearFailures(key);
        await query('UPDATE customers SET last_login = now() WHERE id = $1', [c.id]);
        start(res, { cid: c.id, eid: req.companyPublic.id, ver: c.session_version });
        res.json({ customer: withoutData(c) });
    }),
);

/** Fotos do cardápio (só as usadas num prato/bebida activo ou numa categoria deste restaurante). */
r.get(
    '/files/:id',
    naCompany(async (req, res) => {
        const id = idParam(req.params.id);
        sendPhoto(
            res,
            await um(
                `SELECT f.mime, f.data FROM files f WHERE f.id = $1
        AND (EXISTS (SELECT 1 FROM products p WHERE p.icon = 'img:' || f.id AND p.active) OR EXISTS (SELECT 1 FROM categories c WHERE c.icon = 'img:' || f.id)
             OR EXISTS (SELECT 1 FROM order_items i WHERE i.icon = 'img:' || f.id))`,
                [id],
            ),
        );
    }),
);

r.post('/logout', (_req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
});

r.get(
    '/me',
    naCompany(async (req, res) => {
        const c = await customerCurrent(req);
        res.json({ customer: withoutData(c), orders: c ? await restaurant.listOrders({ customer_id: c.id }) : [] });
    }),
);

// ---------------------------------------------------------------- pedidos do cliente
r.post(
    '/orders',
    limit,
    validateBody(orderSchema),
    naCompany(async (req, res) => {
        const c = await requireCustomer(req);
        if (req.body.type === 'entrega' && !req.companyPublic.config.deliveries)
            throw conflict('Este restaurante não faz entregas. Escolha "levantar" ou "na mesa".');
        // o cliente não escolhe outra ficha: o pedido fica sempre na conta dele
        const d = {
            ...req.body,
            customer_id: c.id,
            customer_name: c.name,
            phone: req.body.phone || c.phone,
            address: req.body.address || (req.body.type === 'entrega' ? c.address : ''),
        };
        // no máximo 5 pedidos por abrir ao mesmo tempo (evita brincadeiras)
        const open_ones = await um<{ n: number }>(
            `SELECT count(*)::int AS n FROM orders WHERE customer_id = $1 AND status IN ('novo','preparacao','pronto')`,
            [c.id],
        );
        if ((open_ones?.n ?? 0) >= 5) throw conflict('Tem muitos pedidos em curso. Aguarde que fiquem prontos.');
        const id = await restaurant.createOrder(req.companyPublic.id, d, 'online', null);
        if (d.type === 'entrega' && !c.address)
            await query(`UPDATE customers SET address = $1 WHERE id = $2 AND address = ''`, [d.address, c.id]);
        res.status(StatusCodes.CREATED).json(await restaurant.getOrder(id));
    }),
);

r.get(
    '/orders',
    naCompany(async (req, res) => {
        const c = await requireCustomer(req);
        res.json(await restaurant.listOrders({ customer_id: c.id }));
    }),
);

r.post(
    '/orders/:id/cancel',
    naCompany(async (req, res) => {
        const c = await requireCustomer(req);
        const id = idParam(req.params.id);
        if (!(await um('SELECT 1 FROM orders WHERE id = $1 AND customer_id = $2', [id, c.id]))) throw notFound('Pedido não encontrado.');
        res.json(await restaurant.cancelOrder(id, 'Cancelado pelo cliente', true));
    }),
);

export default r;
