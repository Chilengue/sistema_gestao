// server/src/modules/returns.ts — /returns: the customer brings products back.
//   exchange → the products go back to stock and the customer gets an exchange voucher (spent on a new sale: payment "exchange")
//   refund   → the products go back to stock and the money comes out of the cash register
// The cashier (operator) can only take back what they sold themselves; the manager takes back any sale.
import { z } from 'zod';
import { insert, nextNumber, q, q1 } from '../db/database';
import { conflict, invalidRequest, notFound, forbidden } from '../http/errors';
import { isManager, idParam, Routes, validateBody, type Session } from '../http/router';
import { id, quantity, r2, r3 } from '../shared/validation';
import { audit } from '../shared/common';
import { METHODS_CASH_REGISTER, expected, findOpenCashRegister, movement } from './cashRegister';
import { refund } from './stock';

interface SaleRow { id: number; number: number; user_id: number; status: string; subtotal: number; total: number; created_at: string; customer: string | null; seller: string }
interface ItemRow { id: number; product_id: number; name: string; sale_unit: string; sale_qty: number; quantity: number; total: number; returned_qty: number; tracks_stock: boolean }

/** What each sale line is worth per sale unit, after the sale's discount (and with the VAT that was added). */
const factor = (v: SaleRow) => (v.subtotal > 0 ? v.total / v.subtotal : 1);
const unitValue = (i: ItemRow, v: SaleRow) => (i.sale_qty > 0 ? (i.total / i.sale_qty) * factor(v) : 0);

async function saleForReturn(s: Session, where: string, value: number) {
    const v = await q1<SaleRow>(
        `SELECT v.id, v.number, v.user_id, v.status, v.subtotal, v.total, v.created_at, cl.name AS customer, u.name AS seller
         FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         WHERE v.company_id = ? AND ${where} = ?`, s.companyId, value);
    if (!v) throw notFound('Venda não encontrada. Confira o número no recibo.');
    if (!isManager(s) && v.user_id !== s.userId) throw forbidden(`A venda nº ${v.number} foi feita por ${v.seller}: só quem vendeu (ou o gerente) pode aceitar a devolução.`);
    if (v.status !== 'completed') throw conflict(`A venda nº ${v.number} foi cancelada.`);
    const items = await q<ItemRow>(
        `SELECT vi.id, vi.product_id, vi.name, vi.sale_unit, vi.sale_qty, vi.quantity, vi.total, p.tracks_stock,
                COALESCE((SELECT SUM(ri.sale_qty) FROM return_items ri WHERE ri.sale_item_id = vi.id), 0) AS returned_qty
         FROM sale_items vi JOIN products p ON p.id = vi.product_id WHERE vi.sale_id = ? ORDER BY vi.id`, v.id);
    const credit = await q1<{ n: number }>(`SELECT COUNT(*) AS n FROM sale_payments WHERE sale_id = ? AND method = 'credit'`, v.id);
    return { v, items, onCredit: (credit?.n || 0) > 0 };
}

export async function getReturn(s: Session, rid: number) {
    const rv = await q1<any>(
        `SELECT rv.*, v.number AS sale_number, u.name AS user_name, cl.name AS customer
         FROM returns rv JOIN sales v ON v.id = rv.sale_id JOIN users u ON u.id = rv.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         WHERE rv.id = ? AND rv.company_id = ?`, rid, s.companyId);
    if (!rv) throw notFound('Devolução não encontrada.');
    if (!isManager(s) && rv.user_id !== s.userId) throw forbidden();
    rv.items = await q('SELECT name, sale_unit, sale_qty, unit_price, total FROM return_items WHERE return_id = ? ORDER BY id', rid);
    rv.credit_left = rv.type === 'exchange' ? r2(rv.total - rv.credit_used) : 0;
    return rv;
}

// ---------------------------------------------------------------- routes
const r = new Routes('/returns');

/** The sale (by its receipt number) with what can still be returned from each line. */
r.get('/sale/:number', async (req) => {
    const { v, items, onCredit } = await saleForReturn(req.session, 'v.number', idParam(req.params.number));
    return {
        ...v, on_credit: onCredit,
        items: items.map((i) => ({
            id: i.id, name: i.name, sale_unit: i.sale_unit, sale_qty: i.sale_qty, returned_qty: r3(i.returned_qty),
            returnable: r3(Math.max(0, i.sale_qty - i.returned_qty)), unit_value: r2(unitValue(i, v)),
        })),
    };
});

/** Exchange voucher: how much is left to spend. */
r.get('/voucher/:number', async (req) => {
    const rv = await q1<{ id: number; number: number; total: number; credit_used: number; type: string }>(
        'SELECT id, number, total, credit_used, type FROM returns WHERE company_id = ? AND number = ?', req.session.companyId, idParam(req.params.number));
    if (!rv || rv.type !== 'exchange') throw notFound('Vale de troca não encontrado.');
    return { number: rv.number, total: rv.total, credit_left: r2(rv.total - rv.credit_used) };
});

r.get('/:id', async (req) => await getReturn(req.session, idParam(req.params.id)));

const returnSchema = z.object({
    sale_id: id,
    type: z.enum(['exchange', 'refund'], { error: 'Escolha troca ou devolução do dinheiro.' }),
    reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string({ error: 'Indique o motivo.' }).min(3, 'Indique o motivo da devolução.').max(300)),
    refund_method: z.enum(METHODS_CASH_REGISTER).default('cash'),
    items: z.array(z.object({ sale_item_id: id, qty: quantity })).min(1, 'Escolha o que o cliente devolve.').max(200),
});

r.post('/', validateBody(returnSchema), async (req) => {
    const s = req.session;
    const d = req.body as z.infer<typeof returnSchema>;
    const { v, items, onCredit } = await saleForReturn(s, 'v.id', d.sale_id);
    if (d.type === 'refund' && onCredit) throw conflict('Esta venda foi a crédito: faça troca, ou peça ao gerente para cancelar a venda.');

    const lines = d.items.map((x) => {
        const i = items.find((it) => it.id === x.sale_item_id);
        if (!i) throw invalidRequest('Esse produto não pertence a esta venda.');
        const left = r3(i.sale_qty - i.returned_qty);
        if (x.qty > left + 1e-9) throw invalidRequest(left > 0 ? `De "${i.name}" só pode devolver ${left} ${i.sale_unit}.` : `"${i.name}" já foi todo devolvido.`);
        const value = r2(unitValue(i, v) * x.qty);
        return { i, qty: r3(x.qty), base: r3((i.quantity / i.sale_qty) * x.qty), value };
    });
    // never more than the sale was worth (rounding of several partial returns)
    const already = (await q1<{ t: number }>('SELECT COALESCE(SUM(total), 0) AS t FROM returns WHERE sale_id = ?', v.id))!.t;
    const total = r2(Math.min(lines.reduce((t, l) => t + l.value, 0), v.total - already));
    if (!(total > 0)) throw conflict('Esta venda já foi toda devolvida.');

    // refund: the money comes out of the open cash register of whoever hands it over
    const cx = await findOpenCashRegister(s.userId);
    if (d.type === 'refund') {
        if (!cx) throw conflict('Abra o caixa para devolver dinheiro.', { cash_register: 'closed' });
        const e = await expected(cx.id);
        if (total > (e[d.refund_method] || 0) + 1e-9)
            throw invalidRequest(`No caixa só há ${(e[d.refund_method] || 0).toFixed(2)} em ${d.refund_method === 'cash' ? 'numerário' : d.refund_method}.`);
    }

    const number = await nextNumber(s.companyId, 'return');
    const rid = await insert('returns', {
        company_id: s.companyId, number, sale_id: v.id, type: d.type, reason: d.reason, total,
        refund_method: d.type === 'refund' ? d.refund_method : null, cash_register_id: cx?.id ?? null, user_id: s.userId,
    });
    const doc = `Devolução nº ${number} (venda nº ${v.number})`;
    for (const l of lines) {
        await insert('return_items', {
            company_id: s.companyId, return_id: rid, sale_item_id: l.i.id, product_id: l.i.product_id, name: l.i.name,
            sale_unit: l.i.sale_unit, sale_qty: l.qty, quantity: l.base, unit_price: r2(unitValue(l.i, v)), total: l.value,
        });
        if (l.i.tracks_stock) await refund(s.companyId, l.i.product_id, l.base, [], doc, s.userId, 'return');
    }
    if (d.type === 'refund' && cx)
        await movement(s.companyId, { cash_register_id: cx.id, type: 'refund', method: d.refund_method, amount: -total, reason: d.reason, reference: doc, userId: s.userId });
    await audit(s.companyId, s.userId, d.type === 'refund' ? 'return.refund' : 'return.exchange', `${doc}: ${total.toFixed(2)} · ${d.reason}`);
    return await getReturn(s, rid);
});
