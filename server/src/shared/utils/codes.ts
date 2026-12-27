// utils/codigos.ts — códigos de utilizador aleatórios e sem conflitos.
//   farmácia FAR-XXXX-XXXX · ferragem FER-XXXX-XXXX · comércio COM-XXXX-XXXX · restaurante RES-XXXX-XXXX · lanchonete LAN-XXXX-XXXX
// Alfabeto sem I, O, 0 e 1 (não se confundem ao ditar/escrever). 32^8 ≈ 1 bilião de combinações;
// mesmo assim, a base de dados tem índice único e, se calhar repetido, gera-se outro.
import { StatusCodes } from 'http-status-codes';
import { randomInt } from 'node:crypto';
import { ErrorApp } from '../errors';
import { transaction } from '../../db/connection';
import type { CompanyType } from '../../middleware/auth';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PREFIX: Record<CompanyType, string> = { farmacia: 'FAR', ferragem: 'FER', comercio: 'COM', restaurante: 'RES', lanchonete: 'LAN' };
export const FORMAT_CODE = /^(FAR|FER|COM|RES|LAN)-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const generateCode = (type: CompanyType) => `${PREFIX[type]}-${block()}-${block()}`;

/** "fer xopr zftw", "FERXOPRZFTW" → "FER-XOPR-ZFTW" */
export function normalizeCode(v: string): string {
    const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return s.length === 11 ? `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}` : v.trim().toUpperCase();
}

/** Corre fn com um código novo; se colidir com outro (índice único), tenta outro código. */
export async function withCodeUnique<T>(type: CompanyType, fn: (code: string) => Promise<T>): Promise<T> {
    for (let i = 0; i < 5; i++) {
        try {
            // SAVEPOINT: se o código colidir, só esta tentativa é desfeita
            const code = generateCode(type);
            return await transaction(() => fn(code));
        } catch (e: any) {
            const constraint = e?.parent?.constraint || e?.constraint || e?.original?.constraint;
            if (constraint !== 'ux_users_code') throw e;
        }
    }
    throw new ErrorApp(StatusCodes.INTERNAL_SERVER_ERROR, 'Não foi possível gerar um código de utilizador. Tente novamente.');
}
