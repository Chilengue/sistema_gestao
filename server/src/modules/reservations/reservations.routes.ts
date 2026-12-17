// modules/reservas/reservas.routes.ts — /api/reservas: o cliente paga um sinal e o material fica separado (fora do stock)
// até à data limite. "Levantar" faz a venda com o sinal já descontado. Se o prazo passar, expira e volta ao stock.
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { query, nextNumber, transaction, um } from '../../db/connection';
import { routerCompany } from '../../middleware/tenant';
import { conflict, ErrorApp, notFound, badRequest } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { date, money, idOptional, r2, phone, text } from '../../shared/utils/validation';
import { give_back, take_out, type Allocation } from '../stock/stock.service';
import { openCashRegister, movement } from '../cash-register/cash-register.service';
import { itemSchema, paymentsSchema } from '../sales/sales.schema';
import { calculateLine } from '../sales/prices';
import { companyConfig, persistSale, getSale, productsToSale, type LineSale } from '../sales/sales.service';
import type { Session } from '../../middleware/auth';
import { todayMore, todayNoCountry } from '../../shared/utils/dates';

const r = routerCompany();

/** Reservas com o prazo passado: expiram e o material volta ao stock. */
export async function expireReservations(s: Session) {
    const overdue_count = await query<{ id: number }>(`SELECT id FROM reservations WHERE status = 'ativa' AND expiry < CURRENT_DATE`);
    for (const { id } of overdue_count) await transaction((c) => release(c, s, id, 'expirada'));
}

async function release(c: any, s: Session, id: number, status: 'cancelada' | 'expirada') {
    const res = await um<{ number: number; status: string }>('SELECT number, status FROM reservations WHERE id = $1 FOR UPDATE', [id], c);
    if (!res || res.status !== 'ativa') return;
    const items = await query<{ product_id: number; quantity: number; batches: Allocation[] }>(
        `SELECT ri.product_id, ri.quantity, ri.batches FROM reservation_items ri JOIN products p ON p.id = ri.product_id
         WHERE ri.reservation_id = $1 AND p.track_stock ORDER BY ri.product_id`,
        [id],
        c,
    );
    for (const i of items)
        await give_back(c, s.eid, i.product_id, i.quantity, i.batches, `Reserva nº ${res.number} ${status}`, s.uid, 'reserva_devolvida');
    await c.query('UPDATE reservations SET status = $1 WHERE id = $2', [status, id]);
}

const createSchema = z.object({
    customer_id: idOptional.default(null),
    customer_name: text(120),
    phone,
    items: z.array(itemSchema).min(1, 'Junte pelo menos um produto.').max(200),
    expiry: z.union([z.literal(''), date]).default(''),
    sinal: money.default(0),
    deposit_method: z.enum(['numerario', 'mpesa', 'emola', 'cartao', 'transferencia']).default('numerario'),
    obs: text(300),
});

r.get('/', async (req, res) => {
    await expireReservations(req.session);
    res.json(
        await query(
            `SELECT r.id, r.number, r.customer_name, r.phone, r.expiry, r.status, r.total, r.sinal, r.created_at, r.sale_id,
                (r.expiry - CURRENT_DATE) AS days, u.name AS "user"
         FROM reservations r LEFT JOIN users u ON u.id = r.user_id ORDER BY (r.status = 'ativa') DESC, r.expiry, r.created_at DESC LIMIT 300`,
        ),
    );
});

r.get('/:id', async (req, res) => {
    const o = await um(
        `SELECT r.*, (r.expiry - CURRENT_DATE) AS days, u.name AS "user" FROM reservations r
        LEFT JOIN users u ON u.id = r.user_id WHERE r.id = $1`,
        [idParam(req.params.id)],
    );
    if (!o) throw notFound('Reserva não encontrada.');
    o.items = await query('SELECT * FROM reservation_items WHERE reservation_id = $1 ORDER BY id', [o.id]);
    res.json(o);
});

r.post('/', validateBody(createSchema), async (req, res) => {
    const s = req.session;
    const d = req.body as z.infer<typeof createSchema>;
    const id = await transaction(async (c) => {
        const config = await companyConfig(c, s.eid);
        let name = d.customer_name,
            tel = d.phone;
        if (d.customer_id) {
            const cl = await um<{ name: string; phone: string }>('SELECT name, phone FROM customers WHERE id = $1', [d.customer_id], c);
            if (!cl) throw notFound('Cliente não encontrado.');
            name = cl.name;
            tel = tel || cl.phone;
        }
        if (!name) throw badRequest('Escolha o cliente ou escreva o nome.', { customer_name: 'Obrigatório.' });
        const expiry = d.expiry || todayMore(config.reservation_validity);
        if (expiry < todayNoCountry()) throw badRequest('A data limite não pode ser no passado.');

        const products = await productsToSale(
            c,
            s.eid,
            d.items.map((i) => i.product_id),
        );
        const lines = d.items.map((i) => ({
            ...calculateLine(products.get(i.product_id)!, i.mode, i.qty),
            unit_cost: products.get(i.product_id)!.cost_price,
        }));
        const total = r2(lines.reduce((t, l) => t + l.total, 0));
        if (d.sinal > total) throw badRequest('O sinal não pode ser maior que o total da reserva.');
        const cx = await openCashRegister(s.uid, c);
        if (d.sinal > 0 && config.require_cash_register && !cx)
            throw new ErrorApp(StatusCodes.CONFLICT, 'Abra o caixa para receber o sinal.', { cash_register: 'fechado' });

        const number = await nextNumber(c, s.eid, 'reserva');
        const {
            rows: [rsv],
        } = await c.query<{ id: number }>(
            `INSERT INTO reservations (number, customer_id, customer_name, phone, expiry, total, sinal, deposit_method, obs, user_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
            [number, d.customer_id, name, tel, expiry, total, d.sinal, d.sinal > 0 ? d.deposit_method : null, d.obs, s.uid],
        );
        const doc = `Reserva nº ${number}`;
        for (const l of lines) {
            const batches = await take_out(c, s.eid, products.get(l.product_id)!, l.quantity, doc, s.uid, 'reserva');
            await c.query(
                `INSERT INTO reservation_items (reservation_id, product_id, name, mode, sale_unit, sale_qty, quantity, unit_price, total, unit_cost, batches)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
                [
                    rsv.id,
                    l.product_id,
                    l.name,
                    l.mode,
                    l.sale_unit,
                    l.sale_qty,
                    l.quantity,
                    l.unit_price,
                    l.total,
                    l.unit_cost,
                    JSON.stringify(batches),
                ],
            );
        }
        if (d.sinal > 0 && cx)
            await movement(c, {
                cash_register_id: cx.id,
                type: 'sinal',
                method: d.deposit_method,
                value: d.sinal,
                reference: doc,
                uid: s.uid,
            });
        return rsv.id;
    });
    res.status(StatusCodes.CREATED).json({ id });
});

const pickUpSchema = z.object({
    payments: paymentsSchema.or(z.array(z.any()).length(0)).default([]),
    discount: money.default(0),
    due_date: z.union([z.literal(''), date]).default(''),
});

r.post('/:id/pick-up', validateBody(pickUpSchema), async (req, res) => {
    const s = req.session;
    const id = idParam(req.params.id);
    const saleId = await transaction(async (c) => {
        const rsv = await um<any>('SELECT * FROM reservations WHERE id = $1 FOR UPDATE', [id], c);
        if (!rsv) throw notFound('Reserva não encontrada.');
        if (rsv.status !== 'ativa') throw conflict(`Esta reserva está ${rsv.status}.`);
        const items = await query<any>('SELECT * FROM reservation_items WHERE reservation_id = $1 ORDER BY id', [id], c);
        const lines: LineSale[] = items.map((i) => ({
            product_id: i.product_id,
            name: i.name,
            mode: i.mode,
            sale_unit: i.sale_unit,
            sale_qty: i.sale_qty,
            quantity: i.quantity,
            unit_price: i.unit_price,
            total: i.total,
            unit_cost: i.unit_cost,
            batches: i.batches,
            from_reservation: true,
        }));
        const payments = [...(req.body.payments || []), ...(rsv.sinal > 0 ? [{ method: 'sinal', value: rsv.sinal }] : [])];
        const vid = await persistSale(c, s, await companyConfig(c, s.eid), {
            lines,
            products: new Map(),
            takeOutStock: false,
            customer_id: rsv.customer_id,
            discount: req.body.discount,
            payments,
            due_date: req.body.due_date,
            reservation_id: id,
            obs: `Levantamento da reserva nº ${rsv.number}`,
        });
        await c.query(`UPDATE reservations SET status = 'levantada', sale_id = $1 WHERE id = $2`, [vid, id]);
        return vid;
    });
    res.json(await getSale(s, saleId));
});

r.post('/:id/cancel', validateBody(z.object({ give_back_deposit: z.boolean().default(false) })), async (req, res) => {
    const s = req.session;
    const id = idParam(req.params.id);
    await transaction(async (c) => {
        const rsv = await um<any>('SELECT number, status, sinal, deposit_method FROM reservations WHERE id = $1', [id], c);
        if (!rsv) throw notFound('Reserva não encontrada.');
        if (rsv.status !== 'ativa') throw conflict('Só se pode cancelar uma reserva activa.');
        await release(c, s, id, 'cancelada');
        if (req.body.give_back_deposit && rsv.sinal > 0) {
            const cx = await openCashRegister(s.uid, c);
            if (!cx) throw new ErrorApp(StatusCodes.CONFLICT, 'Abra o caixa para devolver o sinal.', { cash_register: 'fechado' });
            await movement(c, {
                cash_register_id: cx.id,
                type: 'sinal',
                method: rsv.deposit_method || 'numerario',
                value: -rsv.sinal,
                reference: `Devolução sinal reserva nº ${rsv.number}`,
                uid: s.uid,
            });
        }
    });
    res.json({ ok: true });
});

export default r;
