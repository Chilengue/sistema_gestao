// server/src/modules/purchases.ts — /purchases: orders to suppliers and receiving the goods.
// "Receive" adds to stock (average cost) and, when bought on credit, creates the payable.
import { z } from 'zod';
import { today, insert, nextNumber, q, q1, run, transaction } from '../db/database';
import { conflict, notFound, invalidRequest } from '../http/errors';
import { requireRole, idParam, Routes, validateBody } from '../http/router';
import { date, money, id, quantity, r2, r3, text } from '../shared/validation';
import { entryWith } from './stock';

const r = new Routes('/purchases');
const manager = requireRole('manager');

const createSchema = z.object({
    supplier_id: id,
    items: z.array(z.object({
        product_id: id, quantity, mode: z.enum(['unit', 'pack']).default('unit'), unit_cost: money.default(0),
    })).min(1, 'Junte pelo menos um produto.').max(300),
    notes: text(300),
});

const receiveSchema = z.object({
    document: text(60),
    items: z.array(z.object({ id, quantity: z.coerce.number().min(0), unit_cost: money, batch: text(40), valid_until: z.union([z.literal(''), date]).default('') })),
    payment: z.enum(['paid', 'credit']),
    method: z.enum(['cash', 'mpesa', 'emola', 'card', 'transfer']).default('transfer'),
    due_date: z.union([z.literal(''), date]).default(''),
});

r.get('/', manager, async (req) => await q(
    `SELECT c.id, c.number, c.status, c.total, c.document, c.payment, c.created_at, c.received_at, f.name AS supplier,
            (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = c.id) AS line_count
     FROM purchases c JOIN suppliers f ON f.id = c.supplier_id WHERE c.company_id = ? ORDER BY c.created_at DESC LIMIT 300`, req.session.companyId));

// "Order what is missing": products at or below the minimum, grouped by their usual supplier
r.get('/suggestion', manager, async (req) => await q(
    `SELECT p.id AS product_id, p.name, p.unit, p.stock, p.min_stock, p.cost_price, p.supplier_id, f.name AS supplier,
            GREATEST(p.min_stock * 2 - p.stock, 1) AS suggested
     FROM products p LEFT JOIN suppliers f ON f.id = p.supplier_id
     WHERE p.company_id = ? AND p.active = 1 AND p.tracks_stock = 1 AND p.stock <= p.min_stock
     ORDER BY f.name IS NULL, f.name, p.name`, req.session.companyId));

r.get('/:id', manager, async (req) => {
    const c = await q1<any>(`SELECT c.*, f.name AS supplier, f.phone AS supplier_phone, f.tax_id AS supplier_tax_id
        FROM purchases c JOIN suppliers f ON f.id = c.supplier_id WHERE c.id = ? AND c.company_id = ?`, idParam(req.params.id), req.session.companyId);
    if (!c) throw notFound('Compra não encontrada.');
    c.items = await q(`SELECT ci.*, p.unit, p.tracks_batches FROM purchase_items ci JOIN products p ON p.id = ci.product_id
        WHERE ci.purchase_id = ? ORDER BY ci.id`, c.id);
    return c;
});

r.post('/', manager, validateBody(createSchema), async (req) => {
    const s = req.session;
    const d = req.body as z.infer<typeof createSchema>;
    const createdId = await transaction(async () => {
        if (!await q1('SELECT 1 FROM suppliers WHERE id = ? AND company_id = ?', d.supplier_id, s.companyId)) throw notFound('Fornecedor não encontrado.');
        const ids = [...new Set(d.items.map((i) => i.product_id))];
        const prods = await q<any>(`SELECT id, name, pack, units_per_pack FROM products WHERE company_id = ? AND id IN (${ids.map(() => '?').join(',')})`, s.companyId, ...ids);
        const map = new Map(prods.map((p) => [p.id, p]));
        const number = await nextNumber(s.companyId, 'purchase');
        const cid = await insert('purchases', { company_id: s.companyId, number, supplier_id: d.supplier_id, notes: d.notes, user_id: s.userId });
        let total = 0;
        for (const i of d.items) {
            const p = map.get(i.product_id);
            if (!p) throw notFound(`Produto ${i.product_id} não encontrado.`);
            const pack = i.mode === 'pack' && p.units_per_pack > 0;
            const qty = r3(pack ? i.quantity * p.units_per_pack : i.quantity);
            const cost = r2(pack ? i.unit_cost / p.units_per_pack : i.unit_cost);
            total += qty * cost;
            await insert('purchase_items', { company_id: s.companyId, purchase_id: cid, product_id: p.id, name: p.name, quantity: qty, unit_cost: cost });
        }
        await run('UPDATE purchases SET total = ? WHERE id = ?', r2(total), cid);
        return cid;
    });
    return { id: createdId };
});

r.post('/:id/receive', manager, validateBody(receiveSchema), async (req) => {
    const s = req.session;
    const cid = idParam(req.params.id);
    const d = req.body as z.infer<typeof receiveSchema>;
    await transaction(async () => {
        const cp = await q1<any>('SELECT number, status, supplier_id FROM purchases WHERE id = ? AND company_id = ?', cid, s.companyId);
        if (!cp) throw notFound('Compra não encontrada.');
        if (cp.status !== 'ordered') throw conflict('Esta compra já foi recebida ou cancelada.');
        if (d.payment === 'credit' && !d.due_date) throw invalidRequest('Indique a data de pagamento ao fornecedor.', { due_date: 'Obrigatório.' });
        const items = await q<any>('SELECT id, product_id FROM purchase_items WHERE purchase_id = ?', cid);
        let total = 0;
        for (const it of items) {
            const received = d.items.find((x) => x.id === it.id);
            if (!received) continue;
            await run('UPDATE purchase_items SET quantity = ?, unit_cost = ?, batch = ?, valid_until = ? WHERE id = ?',
                received.quantity, received.unit_cost, received.batch, received.valid_until || null, it.id);
            if (received.quantity <= 0) continue;
            total += received.quantity * received.unit_cost;
            await entryWith(s.companyId, s.userId, {
                product_id: it.product_id, quantity: received.quantity, mode: 'unit', unit_cost: received.unit_cost,
                document: `Compra nº ${cp.number}${d.document ? ' · ' + d.document : ''}`,
            }, 'purchase');
        }
        total = r2(total);
        await run(`UPDATE purchases SET status = 'received', received_at = ?, total = ?, document = ?, payment = ? WHERE id = ?`,
            new Date(), total, d.document, d.payment, cid);
        await insert('payables', {
            company_id: s.companyId, supplier_id: cp.supplier_id, purchase_id: cid,
            description: `Compra nº ${cp.number}${d.document ? ' (' + d.document + ')' : ''}`, category: 'Fornecedores', amount: total,
            due_date: d.payment === 'credit' ? d.due_date : today(),
            status: d.payment === 'credit' ? 'open' : 'paid',
            paid_at: d.payment === 'paid' ? new Date() : null, method: d.payment === 'paid' ? d.method : null,
        });
    });
    return { ok: true };
});

r.post('/:id/cancel', manager, async (req) => {
    const id = idParam(req.params.id);
    const c = (await run(`UPDATE purchases SET status = 'cancelled' WHERE id = ? AND company_id = ? AND status = 'ordered'`, id, req.session.companyId)).changes ? { id } : null;
    if (!c) throw conflict('Só se pode cancelar uma compra ainda não recebida.');
    return c;
});
