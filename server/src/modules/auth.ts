// server/src/modules/auth.ts — /auth: create the store (first time only), sign in with the user code, sign out and session data.
// One installation = one store, always "retail", with no plans or licences (same as the desktop version).
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config/env';
import { insert, q, q1, run, transaction } from '../db/database';
import { conflict, AppError } from '../http/errors';
import { INACTIVITY_MIN, startSession, readSession, Routes, endSession, validateBody, type Session } from '../http/router';
import { email, requiredName, personName, taxId, password, requiredPhone, text } from '../shared/validation';
import { audit, newCode, FORMAT_CODE, clearFailures, normalizeCode, registerFailure, checkLock } from '../shared/common';
import { DEFAULT_CATEGORIES, DEFAULT_CONFIG, DEFAULT_COLORS, CATEGORY_ICONS, UNITS, completeConfig, SUPPORTED_TYPES, supportedType, type SupportedType } from '../shared/defaults';

export const BCRYPT_COST = 11;
let dummyHash: Promise<string> | null = null;
const DUMMY_HASH = () => (dummyHash ||= bcrypt.hash('nao-existe', BCRYPT_COST));

/** Id of this installation's company (the first and only one). */
export const findCompanyId = async () => (await q1<{ id: number }>('SELECT id FROM companies ORDER BY id LIMIT 1'))?.id ?? null;

/** Data the client needs: user, company and (for compatibility) a licence with no expiry. */
export async function sessionData(s: Session) {
    const user = await q1('SELECT id, username, name, email, role, photo FROM users WHERE id = ? AND active = 1', s.userId);
    if (!user) throw new AppError(401, 'Sessão inválida. Entre novamente.');
    const company = await q1<any>('SELECT id, name, type, tax_id, phone, email, address, currency, colors, config FROM companies WHERE id = ?', s.companyId);
    company.type = supportedType(company.type);
    company.colors = { ...DEFAULT_COLORS[company.type as SupportedType], ...company.colors };
    company.config = completeConfig(company.config);
    company.plan = 'web';
    company.license_until = null;
    company.slug = '';
    return {
        user, company, units: UNITS[company.type as SupportedType],
        license: { status: 'active', plan: 'web', license_until: null, days: null, grace_days: 0, blocked_at: null },
        support: { phone: '', whatsapp: '', email: '', hours: '', mpesa: '', emola: '', bank_account: '', account_holder: '' },
        prices: { basic: 0, professional: 0, enterprise: 0 },
        storage: { used: 0, limit: 0, limit_mb: 0, from_plan: false, percent: 0, exceeded: false, calculated_at: null },
    };
}

const registerSchema = z.object({
    company: z.object({
        name: requiredName('O nome da empresa', 2, 120),
        type: z.enum(SUPPORTED_TYPES, { error: 'Escolha o tipo de negócio.' }).default('retail'),   // shop or snack bar / takeaway
        tax_id: taxId,
        phone: requiredPhone,
        email,
        address: text(250),
    }),
    admin: z.object({
        name: personName,
        email,
        password,
        confirm: z.string(),
    }).refine((a) => a.password === a.confirm, { message: 'As palavras-passe não coincidem.', path: ['confirm'] }),
    device: z.any().optional(),
});

const signInSchema = z.object({
    username: z.preprocess((v) => (typeof v === 'string' ? normalizeCode(v) : v),
        z.string({ error: 'Escreva o seu utilizador.' }).regex(FORMAT_CODE, 'Utilizador inválido. Ex.: COM-XOPR-ZFTW')),
    password: z.string().min(1, 'Escreva a palavra-passe.').max(200),
    device: z.any().optional(),
});

const r = new Routes('/auth', true);   // public routes (no session)

r.get('/options', async () => ({
    inactivity_min: INACTIVITY_MIN,
    // the store is created only once: afterwards the sign-in screen no longer shows "Create account"
    public_signup: (await findCompanyId()) === null,
    trial_days: 0,
    support: { phone: '', whatsapp: '', email: '', hours: '', mpesa: '', emola: '', bank_account: '', account_holder: '' },
    types: SUPPORTED_TYPES,
    desktop: true,
}));

/**
 * Sign-in screen: the store logo and name. The list of who can sign in (pick with one click) only appears
 * with LOGIN_SHOW_USERS=true — on the Internet it would be visible to anyone. Never sends passwords.
 */
r.get('/welcome', async () => {
    const e = await q1<{ name: string; type: string; config: any; colors: any }>('SELECT name, type, config, colors FROM companies ORDER BY id LIMIT 1');
    if (!e) return { store: null, users: [] };
    return {
        store: { name: e.name, type: supportedType(e.type), logo: completeConfig(e.config).receipt.icon || '', colors: { ...DEFAULT_COLORS[supportedType(e.type)], ...e.colors } },
        users: config.loginUsersList
            ? await q(`SELECT username, name, photo, role FROM users WHERE active = 1
                       ORDER BY CASE role WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, name LIMIT 30`)
            : [],
    };
});

/** First use: creates the store, the administrator and the usual categories. */
r.post('/register', validateBody(registerSchema), async (req) => {
    if ((await findCompanyId()) !== null) throw conflict('A loja já está criada. Entre com o seu utilizador.');
    const d = req.body as z.infer<typeof registerSchema>;
    const passwordHash = await bcrypt.hash(d.admin.password, BCRYPT_COST);
    const { companyId, userId, code } = await transaction(async () => {
        const companyId = await insert('companies', {
            name: d.company.name, type: d.company.type, tax_id: d.company.tax_id, phone: d.company.phone, email: d.company.email,
            address: d.company.address, currency: 'MZN', colors: DEFAULT_COLORS[d.company.type], config: DEFAULT_CONFIG,
        });
        const code = await newCode();
        const userId = await insert('users', {
            company_id: companyId, username: code, name: d.admin.name, email: d.admin.email, password_hash: passwordHash, role: 'admin',
        });
        let i = 0;
        for (const [name, color] of DEFAULT_CATEGORIES[d.company.type])
            await insert('categories', { company_id: companyId, name, color, icon: CATEGORY_ICONS[name] || '', sort_order: i++ });
        await audit(companyId, userId, 'company.created', `${d.company.type === 'snackbar' ? 'lanchonete' : 'comercio'}: ${d.company.name}`);
        return { companyId, userId, code };
    });
    const session: Session = { userId, companyId, role: 'admin', type: 'retail', name: d.admin.name, version: 1 };
    await startSession(session);
    // returns the generated code: the client shows it so the person can keep it
    return { ...(await sessionData(session)), credentials: { username: code } };
});

r.post('/login', validateBody(signInSchema), async (req) => {
    const code: string = req.body.username;
    checkLock(code);
    const u = await q1<{ id: number; name: string; password_hash: string; role: Session['role']; active: boolean; company_id: number; version: number }>(
        `SELECT id, name, password_hash, role, active, company_id, session_version AS version FROM users WHERE username = ?`, code);
    // same message (and same timing) for an unknown user and a wrong password
    let right = false;
    if (u) right = await bcrypt.compare(req.body.password, u.password_hash);
    else await bcrypt.compare(req.body.password, await DUMMY_HASH());
    if (!u || !right) {
        registerFailure(code);
        throw new AppError(401, 'Utilizador ou palavra-passe incorrectos.');
    }
    clearFailures(code);
    if (!u.active) throw new AppError(403, 'Este utilizador está desactivado. Fale com o administrador.');
    await run(`UPDATE users SET last_login_at = ? WHERE id = ?`, new Date(), u.id);
    await audit(u.company_id, u.id, 'login');
    const s: Session = { userId: u.id, companyId: u.company_id, role: u.role, type: 'retail', name: u.name, version: u.version };
    await startSession(s);
    return await sessionData(s);
});

r.post('/logout', async () => {
    const s = await readSession();
    if (s) await audit(s.companyId, s.userId, 'logout');
    await endSession();
    return { ok: true };
});

r.get('/me', async () => {
    const s = await readSession();
    if (!s) throw new AppError(401, 'Sessão terminada. Entre novamente.');
    return await sessionData(s);
});

new Routes('', true).get('/health', () => ({ ok: true }));

/** How many active users the store has (used by tests). */
export const countUsers = async () => (await q('SELECT id FROM users WHERE active = 1')).length;
