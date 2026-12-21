// server/src/modules/quotes.ts — /quotes: quotes that do not touch stock.
// While valid the price is guaranteed; when selling, the client sends quote_id in POST /sales.
import { z } from 'zod';
import { today, todayPlus, insert, nextNumber, q, q1, run, transaction } from '../db/database';
import { conflict, notFound, invalidRequest } from '../http/errors';
import { idParam, Routes, validateBody } from '../http/router';
import { date, money, optionalId, r2, text } from '../shared/validation';
import { computeVat } from '../shared/defaults';
import { computeLine, companyConfig, itemSchema, buyerType, type ProductPrice } from './sales';

const r = new Routes('/quotes');

const schema = z.object({
    customer_id: optionalId.default(null),
    customer_name: text(120),
    items: z.array(itemSchema).min(1, 'Junte pelo menos um produto.').max(200),
    discount: money.default(0),
    notes: text(500),
    valid_until: z.union([z.literal(''), date]).default(''),   // vazio = hoje + dias das definições
    buyer_type: buyerType,
    with_vat: z.boolean().optional(),
});

r.get('/', async (req) => await q(
    `SELECT o.id, o.number, o.customer_name, o.total, o.valid_until, o.created_at, o.sale_id,
            CASE WHEN o.status = 'open' AND o.valid_until < ? THEN 'expired' ELSE o.status END AS status,
            u.name AS user_name
     FROM quotes o LEFT JOIN users u ON u.id = o.user_id
     WHERE o.company_id = ? ORDER BY o.created_at DESC LIMIT 300`, today(), req.session.companyId));

r.get('/:id', async (req) => {
    const o = await q1<any>(`SELECT o.*, (o.valid_until >= ?) AS is_valid, c.phone AS customer_phone, c.tax_id AS customer_tax_id
        FROM quotes o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = ? AND o.company_id = ?`, today(), idParam(req.params.id), req.session.companyId);
    if (!o) throw notFound('Cotação não encontrada.');
    o.items = await q(`SELECT oi.*, COALESCE(NULLIF(p.icon, ''), cat.icon, '') AS icon
                 FROM quote_items oi LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories cat ON cat.id = p.category_id
                 WHERE oi.quote_id = ? ORDER BY oi.id`, o.id);
    return o;
});

r.post('/', validateBody(schema), async (req) => {
    const s = req.session;
    const d = req.body as z.infer<typeof schema>;
    const id = await transaction(async () => {
        let name = d.customer_name;
        if (d.customer_id) {
            const cl = await q1<{ name: string }>('SELECT name FROM customers WHERE id = ? AND company_id = ?', d.customer_id, s.companyId);
            if (!cl) throw notFound('Cliente não encontrado.');
            name = cl.name;
        }
        if (!name) throw invalidRequest('Escolha o cliente ou escreva o nome.', { customer_name: 'Obrigatório.' });
        const ids = [...new Set(d.items.map((i) => i.product_id))];
        const rows = await q<ProductPrice>(
            `SELECT id, name, unit, allows_fraction, pack, units_per_pack, pack_price, sale_price, wholesale_price, wholesale_min_qty, cost_price
             FROM products WHERE company_id = ? AND id IN (${ids.map(() => '?').join(',')}) AND active = 1`, s.companyId, ...ids);
        const map = new Map(rows.map((p) => [p.id, p]));
        const lines = d.items.map((i) => {
            const p = map.get(i.product_id);
            if (!p) throw notFound(`Produto ${i.product_id} não encontrado.`);
            return computeLine(p, i.mode, i.qty);
        });
        const subtotal = r2(lines.reduce((t, l) => t + l.total, 0));
        if (d.discount > subtotal) throw invalidRequest('O desconto não pode ser maior que o total.');
        const config = await companyConfig(s.companyId);
        const validUntil = d.valid_until || todayPlus(config.quote_validity_days);
        if (validUntil < today()) throw invalidRequest('A data de validade não pode ser antes de hoje.', { valid_until: 'Data no passado.' });
        const vat = computeVat(subtotal - d.discount, d.with_vat ?? config.receipt.show_vat, config.receipt);
        const number = await nextNumber(s.companyId, 'quote');
        const oid = await insert('quotes', {
            company_id: s.companyId, number, customer_id: d.customer_id, customer_name: name, valid_until: validUntil, subtotal, discount: d.discount, total: vat.total,
            notes: d.notes, user_id: s.userId, buyer_type: d.buyer_type, vat_rate: vat.vat_rate, vat_amount: vat.vat_amount, vat_added: vat.vat_added,
        });
        for (const l of lines) {
            await insert('quote_items', {
                company_id: s.companyId, quote_id: oid, product_id: l.product_id, name: l.name, mode: l.mode, sale_unit: l.sale_unit,
                sale_qty: l.sale_qty, quantity: l.quantity, unit_price: l.unit_price, total: l.total,
            });
        }
        return oid;
    });
    return { id };
});

r.post('/:id/cancel', async (req) => {
    const id = idParam(req.params.id);
    const o = (await run(`UPDATE quotes SET status = 'cancelled' WHERE id = ? AND company_id = ? AND status = 'open'`, id, req.session.companyId)).changes ? { id } : null;
    if (!o) throw conflict('Só se pode cancelar uma cotação em aberto.');
    return o;
});
