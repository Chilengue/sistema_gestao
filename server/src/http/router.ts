// server/src/http/router.ts — /api request router (same route registry as the desktop version, now async).
//
// Each route registers like in Express: r.get('/:id', requireRole('manager'), validateBody(schema), async (req) => result).
// The handlers all run inside ONE MySQL transaction: either everything is saved or nothing is.
//
// Sessions: "sid" cookie (httpOnly, SameSite=Strict) holding a random token; the database (sessions table)
// only stores the token's SHA-256 hash. Each request checks that the user is still active and that the password/role
// did not change (session_version), and ends the session after SESSION_IDLE_MINUTES minutes without activity.
import { createHash, randomBytes } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ZodType } from 'zod';
import { config } from '../config/env';
import { withConnection, minutesAgo, q1, run, transaction } from '../db/database';
import { notAuthenticated, toResponse, invalidRequest, forbidden, retryable } from './errors';

export type Role = 'admin' | 'manager' | 'operator';
export interface Session { userId: number; companyId: number; role: Role; type: 'retail'; name: string; version: number }

export interface Request {
    method: string; path: string;
    params: Record<string, string>;
    query: Record<string, string>;
    body: any;
    session: Session;
}
export type Step = (req: Request) => unknown | Promise<unknown>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
interface Route { method: Method; parts: string[]; steps: Step[]; publicValue: boolean }

const ROUTES: Route[] = [];

// ---------------------------------------------------------------- session (per request)
/** Minutes without activity before the session ends. */
export const INACTIVITY_MIN = config.inactivityMin;
export const COOKIE = 'sid';

/** Who made the request (cookie, IP) and what the response must do with the cookie. */
interface RequestState { token: string | null; ip: string; device: string; newToken?: string; clearCookie?: boolean; session?: Session | null }
const currentRequest = new AsyncLocalStorage<RequestState>();
const status = () => {
    const e = currentRequest.getStore();
    if (!e) throw new Error('Fora de um pedido.');
    return e;
};

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Creates the session in the database and asks the response to send the cookie. */
export async function startSession(s: Session) {
    const e = status();
    if (e.token) await run('DELETE FROM sessions WHERE id = ?', hash(e.token));   // previous session of this browser
    const token = randomBytes(32).toString('base64url');
    await run('INSERT INTO sessions (id, user_id, company_id, version, last_seen_at, ip, device) VALUES (?, ?, ?, ?, ?, ?, ?)',
        hash(token), s.userId, s.companyId, s.version, new Date(), e.ip.slice(0, 64), e.device.slice(0, 255));
    // cleanup: sessions abandoned for more than a day
    await run('DELETE FROM sessions WHERE last_seen_at < ?', minutesAgo(Math.max(INACTIVITY_MIN, 24 * 60)));
    e.token = token;
    e.newToken = token;
    e.session = s;
}

export async function endSession() {
    const e = status();
    if (e.token) await run('DELETE FROM sessions WHERE id = ?', hash(e.token));
    e.token = null;
    e.session = null;
    e.clearCookie = true;
}

/** The session of this request (or null): checks inactivity, active user and unchanged password/role. */
export async function readSession(): Promise<Session | null> {
    const e = status();
    if (e.session !== undefined) return e.session;
    e.session = null;
    if (!e.token) return null;
    const id = hash(e.token);
    const l = await q1<{ userId: number; companyId: number; version: number; last_seen_at: string; active: boolean; current_version: number; role: Role; name: string }>(
        `SELECT s.user_id AS userId, s.company_id AS companyId, s.version, s.last_seen_at, u.active, u.session_version AS current_version, u.role, u.name
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`, id);
    if (!l) { e.clearCookie = true; return null; }
    const end = async () => { await run('DELETE FROM sessions WHERE id = ?', id); e.clearCookie = true; };
    if (Date.now() - Date.parse(l.last_seen_at) > INACTIVITY_MIN * 60_000) { await end(); return null; }
    if (!l.active || l.version !== l.current_version) { await end(); return null; }
    // activity: at most one write per minute
    if (Date.now() - Date.parse(l.last_seen_at) > 60_000) await run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', new Date(), id);
    e.session = { userId: l.userId, companyId: l.companyId, role: l.role, type: 'retail', name: l.name, version: l.version };
    return e.session;
}

async function validSession(): Promise<Session> {
    const s = await readSession();
    if (!s) throw notAuthenticated('Sessão terminada. Entre novamente.');
    return s;
}

// ---------------------------------------------------------------- route registry
export class Routes {
    constructor(private prefix: string, private publicValue = false) {}
    private add(method: Method, path: string, steps: Step[]) {
        const complete = (this.prefix + (path === '/' ? '' : path)) || '/';
        ROUTES.push({ method, parts: complete.split('/').filter(Boolean), steps, publicValue: this.publicValue });
        return this;
    }
    get(c: string, ...p: Step[]) { return this.add('GET', c, p); }
    post(c: string, ...p: Step[]) { return this.add('POST', c, p); }
    put(c: string, ...p: Step[]) { return this.add('PUT', c, p); }
    patch(c: string, ...p: Step[]) { return this.add('PATCH', c, p); }
    delete(c: string, ...p: Step[]) { return this.add('DELETE', c, p); }
}

/** Only lets the given roles through (the administrator always passes). */
export const requireRole = (...roles: Role[]): Step => (req) => {
    if (req.session.role === 'admin' || roles.includes(req.session.role)) return;
    throw forbidden();
};
export const isManager = (s: Session) => s.role === 'admin' || s.role === 'manager';

/** Validates the body with a zod schema and replaces it with the clean data. */
export const validateBody = (schema: ZodType): Step => (req) => { req.body = schema.parse(req.body ?? {}); };

/** Reads and validates an id (:id, ?product_id=…). */
export function idParam(v: unknown): number {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw invalidRequest('ID inválido.');
    return n;
}

// ---------------------------------------------------------------- handling a request
function find(method: string, parts: string[]) {
    for (const r of ROUTES) {
        if (r.method !== method || r.parts.length !== parts.length) continue;
        const params: Record<string, string> = {};
        let ok = true;
        for (let i = 0; i < parts.length; i++) {
            const p = r.parts[i];
            if (p.startsWith(':')) {
                try { params[p.slice(1)] = decodeURIComponent(parts[i]); } catch { ok = false; break; }
            } else if (p !== parts[i]) { ok = false; break; }
        }
        if (ok) return { route: r, params };
    }
    return null;
}

export interface Response { status: number; body: unknown; newToken?: string; clearCookie?: boolean }
export interface Origin { token: string | null; ip: string; device: string }

/** Runs an /api request: finds the route, opens the transaction, validates the session and runs the handlers. */
export async function handleRequest(method: string, url: string, body: unknown, origin: Origin): Promise<Response> {
    const i = url.indexOf('?');
    const path = (i < 0 ? url : url.slice(0, i)).replace(/^\/api(?=\/|$)/, '') || '/';
    const query = Object.fromEntries(new URLSearchParams(i < 0 ? '' : url.slice(i + 1)));
    const m = method.toUpperCase();
    const found = find(m, path.split('/').filter(Boolean));
    if (!found) return { status: 404, body: { error: 'Endereço não encontrado.' } };

    const original = body && typeof body === 'object' ? body : {};
    // writing requests: one at a time (like the desktop app); reads: in parallel
    const write = m !== 'GET';
    for (let attempt = 1; ; attempt++) {
        const est: RequestState = { token: origin.token, ip: origin.ip, device: origin.device };
        try {
            const result = await currentRequest.run(est, () => withConnection(write, () => transaction(async () => {
                const req: Request = {
                    method: m, path, params: found.params, query,
                    body: structuredClone(original),
                    session: undefined as unknown as Session,
                };
                if (!found.route.publicValue) req.session = await validSession();
                let r: unknown;
                for (const step of found.route.steps) r = await step(req);
                return r;
            })));
            // null is a valid response (e.g. "no open cash register"); only a missing response becomes {}
            return { status: 200, body: result === undefined ? {} : result, newToken: est.newToken, clearCookie: est.clearCookie && !est.newToken };
        } catch (e) {
            if (retryable(e) && attempt < 3) continue;   // deadlock: MySQL rolled everything back, the request is retried
            const r = toResponse(e);
            return { ...r, clearCookie: (r.status === 401 || est.clearCookie) && !est.newToken };
        }
    }
}

/** Session from the cookie, outside the normal /api routes (photos, backup). */
export async function sessionFromToken(origin: Origin): Promise<Session | null> {
    const est: RequestState = { token: origin.token, ip: origin.ip, device: origin.device };
    return currentRequest.run(est, () => withConnection(false, () => readSession()));
}
