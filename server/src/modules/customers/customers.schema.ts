// modules/clientes/clientes.schema.ts — validação do cadastro de clientes.
import { z } from 'zod';
import {
    money,
    birthDate,
    document,
    email,
    nameRequired,
    namePerson,
    nuit,
    phoneRequired,
    text,
    phone,
} from '../../shared/utils/validation';

export const customerSchema = z
    .object({
        type: z.enum(['individual', 'empresa'], { error: 'Tipo de cliente inválido.' }).default('individual'),
        name: nameRequired('O nome', 2, 120), // pessoa: só letras (verificado em baixo); empresa: qualquer nome (Lda, &, números)
        phone: phoneRequired, // o telefone identifica o cliente: um registo por empresa
        email,
        nuit,
        document,
        birth_date: birthDate,
        address: text(250),
        obs: text(500),
        credit_limit: money.default(0), // 0 = sem crédito (só o gerente pode alterar)
    })
    .superRefine((d, ctx) => {
        if (d.type !== 'individual') return;
        const r = namePerson.safeParse(d.name);
        if (!r.success) ctx.addIssue({ code: 'custom', path: ['name'], message: r.error.issues[0]?.message || 'Nome inválido.' });
    });
export type CustomerData = z.infer<typeof customerSchema>;

/** Para a verificação "já existe?" enquanto se escreve no formulário. */
export const checkSchema = z.object({
    phone: phone.optional(),
    email: email.optional(),
    nuit: nuit.optional(),
    document: document.optional(),
    ignore: z.coerce.number().int().optional(),
});
