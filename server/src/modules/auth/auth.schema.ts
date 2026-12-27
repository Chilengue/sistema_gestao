// modules/auth/auth.schema.ts — validação do registo de empresa e do login.
import { z } from 'zod';
import { email, nameRequired, namePerson, nuit, password, phoneRequired, text } from '../../shared/utils/validation';
import { FORMAT_CODE, normalizeCode } from '../../shared/utils/codes';
import { deviceSchema } from '../access-logs/access-logs.service';

export const registerSchema = z.object({
    company: z.object({
        name: nameRequired('O nome da empresa', 2, 120),
        type: z.enum(['farmacia', 'ferragem', 'comercio', 'restaurante', 'lanchonete'], {
            error: 'Escolha o tipo de negócio: farmácia, ferragem, comércio, restaurante ou lanchonete.',
        }),
        nuit,
        phone: phoneRequired,
        email,
        address: text(250),
    }),
    admin: z
        .object({
            name: namePerson,
            email, // opcional: o login é feito com o código gerado (FAR-/FER-/COM-XXXX-XXXX)
            password,
            confirm: z.string(),
        })
        .refine((a) => a.password === a.confirm, { message: 'As palavras-passe não coincidem.', path: ['confirm'] }),
    device: deviceSchema,
});
export type Register = z.infer<typeof registerSchema>;

/** Código de utilizador: aceita minúsculas e sem hífens ("fer xopr zftw" → "FER-XOPR-ZFTW"). */
export const codeUser = z.preprocess(
    (v) => (typeof v === 'string' ? normalizeCode(v) : v),
    z.string({ error: 'Escreva o seu utilizador.' }).regex(FORMAT_CODE, 'Utilizador inválido. Ex.: FER-XOPR-ZFTW'),
);

export const signInSchema = z.object({
    user: codeUser,
    password: z.string().min(1, 'Escreva a palavra-passe.'),
    device: deviceSchema, // dispositivo (para o registo de acessos)
});
