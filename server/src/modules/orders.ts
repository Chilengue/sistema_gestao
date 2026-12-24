// server/src/modules/orders.ts — /orders: snack bar / takeaway. Each sale is an order with a number of the day.
//   preparing → ready (call the number / name at the counter) → delivered
// Anyone at the counter or the kitchen can move an order; only today's orders are shown.
import { z } from 'zod';
import { q, q1, run, today } from '../db/database';
import { conflict, notFound } from '../http/errors';
import { idParam, Routes, validateBody } from '../http/router';

const r = new Routes('/orders');

/** Today's orders: the ones still being prepared or waiting at the counter, then the last ones delivered. */
r.get('/', async (req) => {
    const s = req.session;
    const rows = await q<any>(
        `SELECT v.id, v.number, v.order_number, v.order_type, v.order_name, v.order_status, v.total, v.created_at, v.ready_at, v.delivered_at,
                u.name AS seller
         FROM sales v JOIN users u ON u.id = v.user_id
         WHERE v.company_id = ? AND v.status = 'completed' AND v.order_status IS NOT NULL AND local_day(v.created_at) = ?
         ORDER BY CASE v.order_status WHEN 'ready' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,
                  CASE WHEN v.order_status = 'delivered' THEN -UNIX_TIMESTAMP(v.delivered_at) ELSE v.order_number END
         LIMIT 200`, s.companyId, today());
    const active = rows.filter((o) => o.order_status !== 'delivered');
    const delivered = rows.filter((o) => o.order_status === 'delivered').slice(0, 15);
    const list = [...active, ...delivered];
    if (list.length) {
        const items = await q<{ sale_id: number; name: string; sale_qty: number; sale_unit: string }>(
            `SELECT sale_id, name, sale_qty, sale_unit FROM sale_items WHERE sale_id IN (${list.map(() => '?').join(',')}) ORDER BY id`, ...list.map((o) => o.id));
        for (const o of list) o.items = items.filter((i) => i.sale_id === o.id);
    }
    return list;
});

const STATUS = ['preparing', 'ready', 'delivered'] as const;
r.post('/:id/status', validateBody(z.object({ status: z.enum(STATUS, { error: 'Estado inválido.' }) })), async (req) => {
    const s = req.session;
    const id = idParam(req.params.id);
    const o = await q1<{ order_status: string | null; status: string }>('SELECT order_status, status FROM sales WHERE id = ? AND company_id = ?', id, s.companyId);
    if (!o || !o.order_status) throw notFound('Pedido não encontrado.');
    if (o.status !== 'completed') throw conflict('Este pedido foi cancelado.');
    const st = req.body.status as typeof STATUS[number];
    await run(`UPDATE sales SET order_status = ?,
                   ready_at = CASE WHEN ? = 'preparing' THEN NULL WHEN ? = 'ready' THEN ? ELSE COALESCE(ready_at, ?) END,
                   delivered_at = CASE WHEN ? = 'delivered' THEN ? ELSE NULL END
               WHERE id = ?`, st, st, st, new Date(), new Date(), st, new Date(), id);
    return { id, order_status: st };
});
