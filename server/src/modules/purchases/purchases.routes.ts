// modules/compras/compras.routes.ts — /api/compras: encomendas a fornecedores e recepção da mercadoria.
// "Receber" dá entrada no stock (custo médio, lotes na farmácia) e, se for a prazo, cria a conta a pagar.
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { query, nextNumber, transaction, um } from '../../db/connection';
import { requireRole } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { conflict, notFound, badRequest } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { date, money, id, quantity, r2, r3, text } from '../../shared/utils/validation';
import { entryWith } from '../stock/stock.service';
import { todayNoCountry } from '../../shared/utils/dates';

const r = routerCompany();
r.use(requireRole('gerente'));

const createSchema = z.object({
    supplier_id: id,
    items: z
        .array(
            z.object({
                product_id: id,
                quantity,
                mode: z.enum(['unidade', 'embalagem']).default('unidade'),
                unit_cost: money.default(0),
            }),
        )
        .min(1, 'Junte pelo menos um produto.')
        .max(300),
    obs: text(300),
});

const receiveSchema = z.object({
    document: text(60),
    items: z.array(
        z.object({
            id,
            quantity: z.coerce.number().min(0),
            unit_cost: money,
            batch: text(40),
            expiry: z.union([z.literal(''), date]).default(''),
        }),
    ),
    pagamento: z.enum(['pago', 'prazo']),
    method: z.enum(['numerario', 'mpesa', 'emola', 'cartao', 'transferencia']).default('transferencia'),
    due_date: z.union([z.literal(''), date]).default(''),
});

r.get('/', async (_req, res) => {
    res.json(
        await query(
            `SELECT c.id, c.number, c.status, c.total, c.document, c.pagamento, c.created_at, c.received_at, f.name AS supplier,
                (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = c.id) AS lines
         FROM purchases c JOIN suppliers f ON f.id = c.supplier_id ORDER BY c.created_at DESC LIMIT 300`,
        ),
    );
});

// "Encomendar o que falta": produtos no mínimo ou abaixo, agrupados pelo fornecedor habitual
r.get('/suggestion', async (_req, res) => {
    res.json(
        await query(
            `SELECT p.id AS product_id, p.name, p.unidade, p.stock, p.min_stock, p.cost_price, p.supplier_id, f.name AS supplier,
                GREATEST(p.min_stock * 2 - p.stock, 1) AS suggested
         FROM products p LEFT JOIN suppliers f ON f.id = p.supplier_id
         WHERE p.active AND p.track_stock AND p.stock <= p.min_stock ORDER BY f.name NULLS LAST, p.name`,
        ),
    );
});

r.get('/:id', async (req, res) => {
    const c = await um(
        `SELECT c.*, f.name AS supplier, f.phone AS supplier_phone, f.nuit AS supplier_nuit
        FROM purchases c JOIN suppliers f ON f.id = c.supplier_id WHERE c.id = $1`,
        [idParam(req.params.id)],
    );
    if (!c) throw notFound('Compra não encontrada.');
    c.items = await query(
        `SELECT ci.*, p.unidade, p.track_batches FROM purchase_items ci JOIN products p ON p.id = ci.product_id
        WHERE ci.purchase_id = $1 ORDER BY ci.id`,
        [c.id],
    );
    res.json(c);
});

r.post('/', validateBody(createSchema), async (req, res) => {
    const s = req.session;
    const d = req.body as z.infer<typeof createSchema>;
    const new_one = await transaction(async (c) => {
        if (!(await um('SELECT 1 FROM suppliers WHERE id = $1', [d.supplier_id], c))) throw notFound('Fornecedor não encontrado.');
        const { rows: prods } = await c.query(`SELECT id, name, embalagem, pack_units FROM products WHERE id = ANY($1)`, [
            d.items.map((i) => i.product_id),
        ]);
        const mapa = new Map(prods.map((p: any) => [p.id, p]));
        const number = await nextNumber(c, s.eid, 'compra');
        let total = 0;
        const {
            rows: [cp],
        } = await c.query<{ id: number }>(`INSERT INTO purchases (number, supplier_id, obs, user_id) VALUES ($1,$2,$3,$4) RETURNING id`, [
            number,
            d.supplier_id,
            d.obs,
            s.uid,
        ]);
        for (const i of d.items) {
            const p: any = mapa.get(i.product_id);
            if (!p) throw notFound(`Produto ${i.product_id} não encontrado.`);
            const pack = i.mode === 'embalagem' && p.pack_units > 0;
            const qty = r3(pack ? i.quantity * p.pack_units : i.quantity);
            const cost = r2(pack ? i.unit_cost / p.pack_units : i.unit_cost);
            total += qty * cost;
            await c.query('INSERT INTO purchase_items (purchase_id, product_id, name, quantity, unit_cost) VALUES ($1,$2,$3,$4,$5)', [
                cp.id,
                p.id,
                p.name,
                qty,
                cost,
            ]);
        }
        await c.query('UPDATE purchases SET total = $1 WHERE id = $2', [r2(total), cp.id]);
        return cp.id;
    });
    res.status(StatusCodes.CREATED).json({ id: new_one });
});

r.post('/:id/receive', validateBody(receiveSchema), async (req, res) => {
    const s = req.session;
    const cid = idParam(req.params.id);
    const d = req.body as z.infer<typeof receiveSchema>;
    await transaction(async (c) => {
        const cp = await um<any>('SELECT number, status, supplier_id FROM purchases WHERE id = $1 FOR UPDATE', [cid], c);
        if (!cp) throw notFound('Compra não encontrada.');
        if (cp.status !== 'encomendada') throw conflict('Esta compra já foi recebida ou cancelada.');
        if (d.pagamento === 'prazo' && !d.due_date)
            throw badRequest('Indique a data de pagamento ao fornecedor.', { due_date: 'Obrigatório.' });
        const items = await query<any>('SELECT id, product_id FROM purchase_items WHERE purchase_id = $1', [cid], c);
        let total = 0;
        for (const it of items) {
            const received = d.items.find((x) => x.id === it.id);
            if (!received) continue;
            await c.query('UPDATE purchase_items SET quantity = $1, unit_cost = $2, batch = $3, expiry = $4 WHERE id = $5', [
                received.quantity,
                received.unit_cost,
                received.batch,
                received.expiry || null,
                it.id,
            ]);
            if (received.quantity <= 0) continue;
            total += received.quantity * received.unit_cost;
            await entryWith(
                c,
                s.eid,
                s.uid,
                {
                    product_id: it.product_id,
                    quantity: received.quantity,
                    mode: 'unidade',
                    unit_cost: received.unit_cost,
                    batch: received.batch,
                    expiry: received.expiry,
                    document: `Compra nº ${cp.number}${d.document ? ' · ' + d.document : ''}`,
                },
                'compra',
            );
        }
        total = r2(total);
        await c.query(
            `UPDATE purchases SET status = 'recebida', received_at = now(), total = $1, document = $2, pagamento = $3 WHERE id = $4`,
            [total, d.document, d.pagamento, cid],
        );
        await c.query(
            `INSERT INTO payables (supplier_id, purchase_id, description, category, value, due_date, status, paid_at, method)
            VALUES ($1,$2,$3,'Fornecedores',$4,$5,$6,$7,$8)`,
            [
                cp.supplier_id,
                cid,
                `Compra nº ${cp.number}${d.document ? ' (' + d.document + ')' : ''}`,
                total,
                d.pagamento === 'prazo' ? d.due_date : todayNoCountry(),
                d.pagamento === 'prazo' ? 'aberta' : 'paga',
                d.pagamento === 'pago' ? new Date() : null,
                d.pagamento === 'pago' ? d.method : null,
            ],
        );
    });
    res.json({ ok: true });
});

r.post('/:id/cancel', async (req, res) => {
    const c = await um(`UPDATE purchases SET status = 'cancelada' WHERE id = $1 AND status = 'encomendada' RETURNING id`, [
        idParam(req.params.id),
    ]);
    if (!c) throw conflict('Só se pode cancelar uma compra ainda não recebida.');
    res.json(c);
});

export default r;
