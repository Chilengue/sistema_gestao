// utils/tentativas.ts — bloqueia temporariamente um email depois de várias palavras-passe erradas
// (além do limite por endereço IP). Fica em memória: reiniciar o servidor limpa os bloqueios.
import { StatusCodes } from 'http-status-codes';
import { env } from '../../config/env';
import { ErrorApp } from '../errors';

const POPUP = 15 * 60 * 1000;
const failures = new Map<string, { n: number; since: number }>();

export function checkBlock(key: string) {
    const f = failures.get(key.toLowerCase());
    if (!f) return;
    if (Date.now() - f.since > POPUP) {
        failures.delete(key.toLowerCase());
        return;
    }
    if (f.n >= env.LOGIN_MAX_ATTEMPTS) {
        const min = Math.ceil((POPUP - (Date.now() - f.since)) / 60000);
        throw new ErrorApp(StatusCodes.TOO_MANY_REQUESTS, `Demasiadas tentativas erradas. Tente de novo dentro de ${min} minuto(s).`);
    }
}

export function registerFailure(key: string) {
    const k = key.toLowerCase();
    const f = failures.get(k);
    if (!f || Date.now() - f.since > POPUP) failures.set(k, { n: 1, since: Date.now() });
    else f.n++;
}

export const clearFailures = (key: string) => failures.delete(key.toLowerCase());

// limpeza periódica
setInterval(() => {
    const t = Date.now();
    for (const [k, f] of failures) if (t - f.since > POPUP) failures.delete(k);
}, POPUP).unref();
