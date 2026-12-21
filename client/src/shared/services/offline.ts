// shared/services/offline.ts — selling without connection.
//
//   - Copy of what the point of sale needs (products, categories, the cash register, the session), saved on every answer
//     of the server. Without connection the app uses that copy.
//   - Sales made without connection wait in this browser ("por enviar") and are sent as soon as the server answers.
//     Each one carries an id (client_uuid): sending it twice never records it twice.
//   - Sign-in without connection: only for someone who already signed in on this computer with the same password
//     (the browser keeps a PBKDF2 hash of it, never the password).
// Everything lives in localStorage, so it also works on http:// in the shop network (the service worker needs https or localhost).

const PREFIX = 'offline:';
const OUTBOX = PREFIX + 'vendas';
const LOGINS = PREFIX + 'entradas';
const ME = PREFIX + 'me';

/** GET routes whose answer is kept for when there is no connection. */
const CACHEABLE = [/^\/products$/, /^\/categories$/, /^\/cash-register\/current$/, /^\/cash-register\/drawer$/, /^\/auth\/options$/];

const read = <T>(k: string, s: Storage = localStorage): T | null => { try { const v = s.getItem(k); return v ? JSON.parse(v) as T : null; } catch { return null; } };
const write = (k: string, v: unknown, s: Storage = localStorage) => { try { s.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };
const emit = () => window.dispatchEvent(new Event('offline-mudou'));

// ---------------------------------------------------------------- connection state
let offline = false;
export const isOffline = () => offline;
export function setOffline(v: boolean) { if (offline !== v) { offline = v; emit(); } }

// ---------------------------------------------------------------- copy of the answers
let user = 0;
/** Who is signed in: each person has their own copy (their cash register). */
export function setUser(id: number | null) { user = id || 0; }

export function storeGet(url: string, data: unknown) {
    if (url === '/auth/me') { write(ME, data, sessionStorage); return; }
    if (user && CACHEABLE.some((r) => r.test(url))) write(`${PREFIX}${user}:${url}`, data);
}
/** The saved answer, or undefined (null is a valid answer: "no open cash register"). */
export function cachedGet(url: string): unknown {
    if (url === '/auth/me') return read(ME, sessionStorage) ?? undefined;
    if (!user || !CACHEABLE.some((r) => r.test(url))) return undefined;
    try {
        const v = localStorage.getItem(`${PREFIX}${user}:${url}`);
        return v === null ? undefined : JSON.parse(v);
    } catch { return undefined; }
}
/** Changes the saved copy (e.g. stock after a sale made offline). */
export function changeCached<T>(url: string, fn: (v: T) => T) {
    const v = cachedGet(url);
    if (v !== undefined) storeGet(url, fn(v as T));
}

// ---------------------------------------------------------------- id
export function uuid(): string {
    if (typeof crypto.randomUUID === 'function' && window.isSecureContext) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// ---------------------------------------------------------------- sales waiting to be sent
export interface PendingSale {
    id: string;              // client_uuid
    userId: number; companyId: number;
    at: string;              // when it was made (ISO)
    body: any;               // the POST /sales request
    preview: any;            // what the receipt showed (provisional number, total)
    error?: string;          // the server refused it: someone has to look at it
}
export const pending = () => read<PendingSale[]>(OUTBOX) || [];
const savePending = (l: PendingSale[]) => { write(OUTBOX, l); emit(); };
export function addPending(p: PendingSale) { savePending([...pending(), p]); }
export function removePending(id: string) { savePending(pending().filter((p) => p.id !== id)); }
export function retryPending(id: string) { savePending(pending().map((p) => (p.id === id ? { ...p, error: undefined } : p))); }

let sending = false;
/**
 * Sends this user's sales that are waiting. Stops at the first lack of connection or ended session.
 * `post` is the API (passed in to avoid a circular import).
 */
export async function sendPending(userId: number, post: (url: string, body: unknown) => Promise<any>): Promise<{ sent: number; failed: number }> {
    if (sending) return { sent: 0, failed: 0 };
    sending = true;
    let sent = 0, failed = 0;
    try {
        for (const p of pending().filter((x) => x.userId === userId && !x.error)) {
            try {
                await post('/sales', { ...p.body, client_uuid: p.id, offline_at: p.at });
                removePending(p.id);
                sent++;
            } catch (e: any) {
                if (!e?.status || e.status === 401 || e.status >= 500) break;   // no connection / session ended / server busy: try later
                savePending(pending().map((x) => (x.id === p.id ? { ...x, error: e.message || 'Recusada pelo servidor.' } : x)));
                failed++;
            }
        }
    } finally { sending = false; }
    return { sent, failed };
}

// ---------------------------------------------------------------- sign-in without connection
interface SavedLogin { salt: string; hash: string; session: any; at: string }
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const canHash = () => !!(window.isSecureContext && crypto.subtle);

async function pbkdf2(password: string, salt: string) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150_000 }, key, 256);
    return hex(bits);
}

/** After a normal sign-in: remembers the password hash and the session, for a sign-in without connection. */
export async function rememberLogin(username: string, password: string, session: any) {
    if (!canHash()) return;
    try {
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const all = read<Record<string, SavedLogin>>(LOGINS) || {};
        all[username.toUpperCase()] = { salt, hash: await pbkdf2(password, salt), session, at: new Date().toISOString() };
        write(LOGINS, all);
    } catch { /* without offline sign-in */ }
}
/** Keeps the saved session up to date (prices, settings) without touching the password. */
export function refreshLogin(session: any) {
    const all = read<Record<string, SavedLogin>>(LOGINS) || {};
    const k = session?.user?.username?.toUpperCase();
    if (k && all[k]) { all[k] = { ...all[k], session }; write(LOGINS, all); }
}
/** Sign-in without connection: the saved session if the password matches, otherwise null. */
export async function offlineLogin(username: string, password: string): Promise<any | null> {
    if (!canHash()) return null;
    const l = (read<Record<string, SavedLogin>>(LOGINS) || {})[username.toUpperCase()];
    if (!l) return null;
    // a copy of more than 30 days is not trusted (the user may have been removed meanwhile)
    if (Date.now() - Date.parse(l.at) > 30 * 864e5) return null;
    return (await pbkdf2(password, l.salt)) === l.hash ? l.session : null;
}
export const offlineLoginAvailable = () => canHash();
