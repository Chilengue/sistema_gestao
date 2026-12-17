// modules/produtos/produtos.schema.ts — validação de produtos (medicamentos na farmácia, materiais na ferragem).
import { z } from 'zod';
import { date, money, idOptional, nameRequired, text } from '../../shared/utils/validation';

/** Ícone: um emoji (até 16 caracteres) ou uma foto da empresa ("img:123"). */
const icon = text(16).refine((v) => !v.startsWith('img:') || /^img:\d{1,10}$/.test(v), 'Ícone inválido.');

const number = z.coerce.number({ error: 'Número inválido.' }).min(0, 'Não pode ser negativo.').max(1e9);

export const productSchema = z
    .object({
        name: nameRequired('O nome do produto', 2, 150),
        code: text(40),
        barcode: z.preprocess(
            (v) => (typeof v === 'string' ? v.replace(/\s/g, '') : (v ?? '')),
            z.union([z.literal(''), z.string().regex(/^[0-9A-Za-z-]{4,40}$/, 'Código de barras inválido.')]),
        ),
        category_id: idOptional,
        supplier_id: idOptional,
        unidade: nameRequired('A unidade', 1, 20),
        allow_fraction: z.boolean().default(false),
        embalagem: text(20),
        pack_units: number.default(0),
        pack_price: money.default(0),
        sale_price: money.refine((v) => v > 0, 'O preço de venda deve ser maior que zero.'),
        cost_price: money.default(0),
        wholesale_price: money.default(0),
        wholesale_qty: number.default(0),
        min_stock: number.default(0),
        track_stock: z.boolean().default(true),
        // farmácia
        active_ingredient: text(120),
        dosage: text(60),
        method: text(40),
        requires_prescription: z.boolean().default(false),
        track_batches: z.boolean().default(false),
        // restaurante (cardápio)
        icon,
        description: text(300),
        available: z.boolean().default(true),
        // ferragem
        brand: text(80),
        location: text(60),
        // stock inicial (só ao criar)
        initial_stock: number.default(0),
        batch_initial: text(40),
        expiry_initial: z.union([z.literal(''), date]).default(''),
    })
    .superRefine((p, ctx) => {
        if (p.embalagem && p.pack_units <= 0)
            ctx.addIssue({ code: 'custom', path: ['pack_units'], message: `Indique quantos(as) ${p.unidade} tem cada ${p.embalagem}.` });
        if (!p.embalagem && p.pack_units > 0)
            ctx.addIssue({ code: 'custom', path: ['embalagem'], message: 'Indique o nome da embalagem (ex.: caixa, saco).' });
        if (p.wholesale_price > 0 && p.wholesale_qty <= 0)
            ctx.addIssue({
                code: 'custom',
                path: ['wholesale_qty'],
                message: 'Indique a partir de que quantidade se aplica o preço de grosso.',
            });
        if (p.wholesale_price > 0 && p.wholesale_price >= p.sale_price)
            ctx.addIssue({ code: 'custom', path: ['wholesale_price'], message: 'O preço de grosso deve ser menor que o preço normal.' });
        if (!p.allow_fraction && p.initial_stock % 1 !== 0)
            ctx.addIssue({ code: 'custom', path: ['initial_stock'], message: 'Este produto não aceita quantidades com casas decimais.' });
        // (o lote/validade do stock inicial é verificado no serviço, depois de ajustar os campos ao tipo de empresa)
    });
export type ProductData = z.infer<typeof productSchema>;

export const categorySchema = z.object({
    name: nameRequired('O nome da categoria', 2, 60),
    icon,
    sort_order: z.coerce.number().int().min(0).max(999).default(0),
    color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida.')
        .default('#64748b'),
});
