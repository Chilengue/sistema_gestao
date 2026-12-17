// utils/validacoes.ts — regras de validação reutilizadas (zod): nomes, telefones, NUIT, email, documentos, datas.
import { z } from 'zod';

// mensagens genéricas do zod em português
z.config(z.locales.pt());

/** Remove espaços a mais. */
const clear = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v);
/** Converte null/undefined em '' para campos opcionais de texto. */
const empty = (v: unknown) => (v === null || v === undefined ? '' : v);

/**
 * Telefone: aceita "84 123 4567", "+258 84 123 4567", "258841234567", "21 123 456" (fixo)
 * ou números internacionais começados por + (8 a 15 dígitos). Guarda só dígitos.
 */
export function normalizePhone(v: string): string | null {
    const t = v.trim();
    if (!t) return '';
    const international = t.startsWith('+') || t.startsWith('00');
    let d = t.replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('258') && d.length >= 11) d = d.slice(3);
    if (/^8[2-7]\d{7}$/.test(d)) return d; // móvel Moçambique (Vodacom, Movitel, Tmcel)
    if (/^2\d{7,8}$/.test(d)) return d; // fixo Moçambique
    if (international && /^\d{8,15}$/.test(d)) return d;
    return null;
}

export const text = (max = 200) => z.preprocess((v) => clear(empty(v)), z.string().max(max, `Máximo de ${max} caracteres.`));

export const namePerson = z.preprocess(
    clear,
    z
        .string({ error: 'O nome é obrigatório.' })
        .min(3, 'O nome deve ter pelo menos 3 letras.')
        .max(120, 'O nome é demasiado longo.')
        .regex(/^[\p{L}][\p{L}\p{M}' .-]*$/u, 'O nome só pode ter letras, espaços, apóstrofo e hífen.'),
);

export const nameRequired = (label = 'O nome', min = 2, max = 150) =>
    z.preprocess(
        clear,
        z
            .string({ error: `${label} é obrigatório.` })
            .min(min, `${label} deve ter pelo menos ${min} caracteres.`)
            .max(max, `${label} é demasiado longo.`),
    );

export const phone = z.preprocess(empty, z.string()).transform((v, ctx) => {
    const n = normalizePhone(v);
    if (n === null) {
        ctx.addIssue({ code: 'custom', message: 'Telefone inválido. Ex.: 84 123 4567 ou +258 84 123 4567.' });
        return z.NEVER;
    }
    return n;
});

export const phoneRequired = phone.refine((v) => v !== '', 'O telefone é obrigatório.');

export const email = z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : empty(v)),
    z.union([z.literal(''), z.email('Email inválido. Ex.: nome@dominio.co.mz').max(160)]),
);
export const emailRequired = z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
    z.email({ error: 'Email inválido. Ex.: nome@dominio.co.mz' }).max(160),
);

/** NUIT moçambicano: 9 dígitos. */
export const nuit = z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\s/g, '') : empty(v)),
    z.union([z.literal(''), z.string().regex(/^\d{9}$/, 'O NUIT tem 9 dígitos.')]),
);

/** BI moçambicano (12 dígitos + 1 letra) ou passaporte/DIRE (6 a 15 letras e números). */
export const document = z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/[\s.-]/g, '').toUpperCase() : empty(v)),
    z.union([z.literal(''), z.string().regex(/^[A-Z0-9]{6,15}$/, 'Documento inválido. BI: 12 números e 1 letra (ex.: 110100123456A).')]),
);

export const password = z
    .string({ error: 'A palavra-passe é obrigatória.' })
    .min(8, 'A palavra-passe deve ter pelo menos 8 caracteres.')
    .max(72, 'A palavra-passe é demasiado longa.')
    .regex(/[A-Za-z]/, 'A palavra-passe deve ter pelo menos uma letra.')
    .regex(/\d/, 'A palavra-passe deve ter pelo menos um número.');

export const birthDate = z
    .preprocess(
        (v) => (v === '' || v === undefined ? null : v),
        z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD).')
            .nullable(),
    )
    .refine((v) => {
        if (!v) return true;
        const d = new Date(v + 'T00:00:00');
        if (isNaN(d.getTime())) return false;
        const years = (Date.now() - d.getTime()) / (365.25 * 864e5);
        return years >= 0 && years <= 120;
    }, 'Data de nascimento inválida (não pode ser no futuro nem há mais de 120 anos).');

export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD).');

export const money = z.coerce
    .number({ error: 'Valor inválido.' })
    .min(0, 'O valor não pode ser negativo.')
    .max(1e11, 'Valor demasiado alto.');
export const quantity = z.coerce.number({ error: 'Quantidade inválida.' }).positive('A quantidade deve ser maior que zero.').max(1e9);
export const id = z.coerce.number({ error: 'Escolha um registo.' }).int('ID inválido.').positive('Escolha um registo válido.');
export const idOptional = z.preprocess(
    (v) => (v === '' || v === 0 || v === undefined ? null : v),
    z.coerce.number().int('ID inválido.').positive('ID inválido.').nullable(),
);

export const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida (use o formato #RRGGBB).');

/** Arredondamentos. */
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
