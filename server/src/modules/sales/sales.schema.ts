// modules/vendas/vendas.schema.ts — validação de vendas.
import { z } from 'zod';
import { date, money, id, idOptional, quantity, text } from '../../shared/utils/validation';

export const TYPES_PURCHASE = ['individual', 'empresa'] as const;
export const purchaseType = z.enum(TYPES_PURCHASE, { error: 'Tipo de compra inválido.' }).default('individual');

export const METHODS_PAYMENT = ['numerario', 'mpesa', 'emola', 'cartao', 'transferencia', 'credito'] as const;

export const itemSchema = z.object({
    product_id: id,
    mode: z.enum(['unidade', 'embalagem']).default('unidade'),
    qty: quantity,
});

export const paymentsSchema = z
    .array(
        z.object({
            method: z.enum(METHODS_PAYMENT, { error: 'Forma de pagamento inválida.' }),
            value: money.refine((v) => v > 0, 'O valor pago deve ser maior que zero.'),
        }),
    )
    .min(1, 'Indique como o cliente paga.');

export const saleSchema = z.object({
    customer_id: idOptional.default(null),
    items: z.array(itemSchema).min(1, 'O carrinho está vazio.').max(200, 'Demasiadas linhas numa só venda.'),
    discount: money.default(0),
    // vazio só numa troca em que o crédito da devolução paga tudo (o servidor confirma "falta pagar")
    payments: paymentsSchema.or(z.array(z.any()).length(0)).default([]),
    due_date: z.union([z.literal(''), date]).default(''), // venda a crédito: data em que o cliente paga
    prescription_number: text(60),
    prescription_doctor: text(120),
    quote_id: idOptional.default(null),
    obs: text(300),
    purchase_type: purchaseType,
    with_vat: z.boolean().optional(), // vazio = o que está nas definições do recibo
    sale_return_id: idOptional.default(null), // troca: usa o crédito desta devolução
    client_uuid: z
        .string()
        .regex(/^[0-9a-f-]{20,40}$/i, 'Identificador inválido.')
        .optional(), // venda feita offline
    made_at: z.string().datetime({ offset: true }).optional(), // offline: hora em que foi feita no aparelho
});
export type SaleData = z.infer<typeof saleSchema>;

export const cancelSchema = z.object({
    reason: z.preprocess(
        (v) => (typeof v === 'string' ? v.trim() : v),
        z.string({ error: 'Indique o motivo.' }).min(5, 'Explique o motivo do cancelamento (mínimo 5 letras).').max(300),
    ),
});
