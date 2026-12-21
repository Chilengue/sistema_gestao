// server/src/modules/reservations.ts — /reservations: the customer pays a down payment and the goods are set aside (out of stock)
// until the deadline. "Pick up" makes the sale with the down payment already deducted. If the deadline passes, it expires and goes back to stock.
import { z } from 'zod';
import { today, todayPlus, insert, nextNumber, q, q1, run, transaction } from '../db/database';
import { conflict, AppError, notFound, invalidRequest } from '../http/errors';
import { idParam, Routes, validateBody, type Session } from '../http/router';
import { date, money, optionalId, r2, phone, text } from '../shared/validation';
import { refund, withdraw, type Allocation } from './stock';
import { findOpenCashRegister, movement } from './cashRegister';
import { computeLine, companyConfig, saveSale, itemSchema, getSale, paymentsSchema, productsForSale, type SaleLine } from './sales';

/** Reservations past their deadline: they expire and the goods go back to stock. */
export async function expireReservations(s: Session) {
    for (const { id } of await q<{ id: number }>(`SELECT id FROM reservations WHERE company_id = ? AND status = 'active' AND valid_until < ?`, s.companyId, today()))
        await transaction(async () => await release(s, id, 'expired'));
}

async function release(s: Session, id: number, status: 'cancelled' | 'expired') {
    const res = await q1<{ number: number; status: string }>('SELECT number, status FROM reservations WHERE id = ?', id);
    if (!res || res.status !== 'active') return;
    if (!(await run(`UPDATE reservations SET status = ? WHERE id = ? AND status = 'active'`, status, id)).changes) return;
    const items = await q<{ product_id: number; quantity: number; batches: Allocation[] }>(
        `SELECT ri.product_id, ri.quantity, ri.batches FROM reservation_items ri JOIN products p ON p.id = ri.product_id
         WHERE ri.reservation_id = ? AND p.tracks_stock = 1 ORDER BY ri.product_id`, id);
    for (const i of items) await refund(s.companyId, i.product_id, i.quantity, i.batches, `Reserva nº ${res.number} ${status}`, s.userId, 'reservation_return');
    await run('UPDATE reservations SET status = ? WHERE id = ?', status, id);
}

const createSchema = z.object({
    customer_id: optionalId.default(null),
    customer_name: text(120),
    phone,
    items: z.array(itemSchema).min(1, 'Junte pelo menos um produto.').max(200),
    valid_until: z.union([z.literal(''), date]).default(''),
    down_payment: money.default(0),
    down_payment_method: z.enum(['cash', 'mpesa', 'emola', 'card', 'transfer']).default('cash'),
    notes: text(300),
});

const r = new Routes('/reservations');
/** Days until the deadline (negative = already passed). */
const DAYS = `DATEDIFF(r.valid_until, ?)`;

r.get('/', async (req) => {
    await expireReservations(req.session);
    return await q(`SELECT r.id, r.number, r.customer_name, r.phone, r.valid_until, r.status, r.total, r.down_payment, r.created_at, r.sale_id,
                     ${DAYS} AS days, u.name AS user_name
              FROM reservations r LEFT JOIN users u ON u.id = r.user_id WHERE r.company_id = ?
              ORDER BY (r.status = 'active') DESC, r.valid_until, r.created_at DESC LIMIT 300`, today(), req.session.companyId);
});

r.get('/:id', async (req) => {
    const o = await q1<any>(`SELECT r.*, ${DAYS} AS days, u.name AS user_name FROM reservations r
        LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ? AND r.company_id = ?`, today(), idParam(req.params.id), req.session.companyId);
    if (!o) throw notFound('Reserva não encontrada.');
    o.items = await q('SELECT * FROM reservation_items WHERE reservation_id = ? ORDER BY id', o.id);
    return o;
});

r.post('/', validateBody(createSchema), async (req) => {
    const s = req.session;
    const d = req.body as z.infer<typeof createSchema>;
    const id = await transaction(async () => {
        const config = await companyConfig(s.companyId);
        let name = d.customer_name, tel = d.phone;
        if (d.customer_id) {
            const cl = await q1<{ name: string; phone: string }>('SELECT name, phone FROM customers WHERE id = ? AND company_id = ?', d.customer_id, s.companyId);
            if (!cl) throw notFound('Cliente não encontrado.');
            name = cl.name; tel = tel || cl.phone;
        }
        if (!name) throw invalidRequest('Escolha o cliente ou escreva o nome.', { customer_name: 'Obrigatório.' });
        const validUntil = d.valid_until || todayPlus(config.reservation_validity_days);
        if (validUntil < today()) throw invalidRequest('A data limite não pode ser no passado.');

        const products = await productsForSale(s.companyId, d.items.map((i) => i.product_id));
        const lines = d.items.map((i) => ({ ...computeLine(products.get(i.product_id)!, i.mode, i.qty), unit_cost: products.get(i.product_id)!.cost_price }));
        const total = r2(lines.reduce((t, l) => t + l.total, 0));
        if (d.down_payment > total) throw invalidRequest('O sinal não pode ser maior que o total da reserva.');
        const cx = await findOpenCashRegister(s.userId);
        if (d.down_payment > 0 && config.require_cash_register && !cx) throw new AppError(409, 'Abra o caixa para receber o sinal.', { cash_register: 'closed' });

        const number = await nextNumber(s.companyId, 'reservation');
        const rid = await insert('reservations', {
            company_id: s.companyId, number, customer_id: d.customer_id, customer_name: name, phone: tel, valid_until: validUntil, total,
            down_payment: d.down_payment, down_payment_method: d.down_payment > 0 ? d.down_payment_method : null, notes: d.notes, user_id: s.userId,
        });
        const doc = `Reserva nº ${number}`;
        for (const l of lines) {
            const batches = await withdraw(s.companyId, products.get(l.product_id)!, l.quantity, doc, s.userId, 'reservation');
            await insert('reservation_items', {
                company_id: s.companyId, reservation_id: rid, product_id: l.product_id, name: l.name, mode: l.mode, sale_unit: l.sale_unit,
                sale_qty: l.sale_qty, quantity: l.quantity, unit_price: l.unit_price, total: l.total, unit_cost: l.unit_cost, batches,
            });
        }
        if (d.down_payment > 0 && cx) await movement(s.companyId, { cash_register_id: cx.id, type: 'down_payment', method: d.down_payment_method, amount: d.down_payment, reference: doc, userId: s.userId });
        return rid;
    });
    return { id };
});

const pickUpSchema = z.object({
    payments: paymentsSchema.or(z.array(z.any()).length(0)).default([]),
    discount: money.default(0),
    due_date: z.union([z.literal(''), date]).default(''),
});

r.post('/:id/pick-up', validateBody(pickUpSchema), async (req) => {
    const s = req.session;
    const id = idParam(req.params.id);
    const saleId = await transaction(async () => {
        const rv = await q1<any>('SELECT * FROM reservations WHERE id = ? AND company_id = ?', id, s.companyId);
        if (!rv) throw notFound('Reserva não encontrada.');
        if (rv.status !== 'active') throw conflict(`Esta reserva está ${rv.status}.`);
        const items = await q<any>('SELECT * FROM reservation_items WHERE reservation_id = ? ORDER BY id', id);
        const lines: SaleLine[] = items.map((i) => ({
            product_id: i.product_id, name: i.name, mode: i.mode, sale_unit: i.sale_unit, sale_qty: i.sale_qty,
            quantity: i.quantity, unit_price: i.unit_price, total: i.total, unit_cost: i.unit_cost, batches: i.batches, from_reservation: true,
        }));
        const payments = [...(req.body.payments || []), ...(rv.down_payment > 0 ? [{ method: 'down_payment', amount: rv.down_payment }] : [])];
        const vid = await saveSale(s, await companyConfig(s.companyId), {
            lines, products: new Map(), withdrawStock: false, customer_id: rv.customer_id, discount: req.body.discount,
            payments, due_date: req.body.due_date, reservation_id: id, notes: `Levantamento da reserva nº ${rv.number}`,
        });
        await run(`UPDATE reservations SET status = 'picked_up', sale_id = ? WHERE id = ?`, vid, id);
        return vid;
    });
    return await getSale(s, saleId);
});

r.post('/:id/cancel', validateBody(z.object({ refund_down_payment: z.boolean().default(false) })), async (req) => {
    const s = req.session;
    const id = idParam(req.params.id);
    const rv = await q1<any>('SELECT number, status, down_payment, down_payment_method FROM reservations WHERE id = ? AND company_id = ?', id, s.companyId);
    if (!rv) throw notFound('Reserva não encontrada.');
    if (rv.status !== 'active') throw conflict('Só se pode cancelar uma reserva activa.');
    await release(s, id, 'cancelled');
    if (req.body.refund_down_payment && rv.down_payment > 0) {
        const cx = await findOpenCashRegister(s.userId);
        if (!cx) throw new AppError(409, 'Abra o caixa para devolver o sinal.', { cash_register: 'closed' });
        await movement(s.companyId, { cash_register_id: cx.id, type: 'down_payment', method: rv.down_payment_method || 'cash', amount: -rv.down_payment, reference: `Devolução sinal reserva nº ${rv.number}`, userId: s.userId });
    }
    return { ok: true };
});
