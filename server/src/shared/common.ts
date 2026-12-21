// server/src/shared/common.ts — helpers shared by the modules: audit log, icons/photos and user codes.
import { randomInt } from 'node:crypto';
import { insert, q1 } from '../db/database';
import { AppError, invalidRequest } from '../http/errors';

/** Records an action in the audit log (Settings → Access and audit). */
export async function audit(companyId: number, userId: number | null, action: string, details = '') {
    await insert('audit_logs', { company_id: companyId, user_id: userId, action, details });
}

/** The "img:123" icon must be a photo that exists. */
export async function validateIcon(icon: string | undefined) {
    const m = /^img:(\d{1,10})$/.exec(icon || '');
    if (!m) return;
    if (!await q1('SELECT 1 FROM files WHERE id = ?', Number(m[1]))) throw invalidRequest('A foto escolhida já não existe. Escolha outra.', { icon: 'Foto não encontrada.' });
}

// ---------------------------------------------------------------- user codes: COM-XXXX-XXXX
// Alphabet without I, O, 0 and 1 (they are not confused when dictating/writing).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const FORMAT_CODE = /^COM-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** "com xopr zftw", "COMXOPRZFTW" → "COM-XOPR-ZFTW" */
export function normalizeCode(v: string): string {
    const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length === 11 ? `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}` : v.trim().toUpperCase();
}

/** A new code that nobody uses yet. */
export async function newCode(): Promise<string> {
    for (let i = 0; i < 20; i++) {
        const c = `COM-${block()}-${block()}`;
        if (!await q1('SELECT 1 FROM users WHERE username = ?', c)) return c;
    }
    throw new AppError(500, 'Não foi possível gerar um código de utilizador. Tente novamente.');
}

// ---------------------------------------------------------------- failed sign-in attempts
const WINDOW = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const failures = new Map<string, { n: number; since: number }>();

export function checkLock(key: string) {
    const f = failures.get(key);
    if (!f) return;
    if (Date.now() - f.since > WINDOW) { failures.delete(key); return; }
    if (f.n >= MAX_ATTEMPTS) {
        const min = Math.ceil((WINDOW - (Date.now() - f.since)) / 60000);
        throw new AppError(429, `Demasiadas tentativas erradas. Tente de novo dentro de ${min} minuto(s).`);
    }
}
export function registerFailure(key: string) {
    const f = failures.get(key);
    if (!f || Date.now() - f.since > WINDOW) failures.set(key, { n: 1, since: Date.now() });
    else f.n++;
}
export const clearFailures = (key: string) => failures.delete(key);
