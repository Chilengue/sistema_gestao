// modules/devolucoes/devolucoes.schema.ts — validação de devoluções e trocas.
import { z } from 'zod';
import { id, quantity } from '../../shared/utils/validation';

export const saleReturnSchema = z.object({
    items: z
        .array(
            z.object({
                sale_item_id: id,
                qty: quantity, // na unidade de venda (1 caixa, 2,5 kg)
                restock: z.boolean().default(true), // false = produto estragado: não volta ao stock
            }),
        )
        .min(1, 'Escolha o que o cliente devolve.')
        .max(200),
    type: z.enum(['reembolso', 'troca'], { error: 'Escolha: devolver o dinheiro ou trocar por outro produto.' }),
    method: z.enum(['numerario', 'mpesa', 'emola', 'cartao', 'transferencia']).default('numerario'),
    reason: z.preprocess(
        (v) => (typeof v === 'string' ? v.trim() : v),
        z.string({ error: 'Indique o motivo.' }).min(3, 'Indique o motivo da devolução (ex.: produto errado).').max(300),
    ),
});
export type SaleReturnData = z.infer<typeof saleReturnSchema>;
