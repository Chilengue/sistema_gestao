// modules/orcamentos/orcamentos.routes.ts — /api/orcamentos (todas as empresas; na farmácia servem como proforma): cotações que não mexem no stock.
// Dentro da validade o preço fica garantido; ao vender, envia-se orcamento_id em POST /api/vendas.
import { StatusCodes } from 'http-status-codes';
import { routerCompany } from '../../middleware/tenant';
import { z } from 'zod';
import { query, nextNumber, transaction, um } from '../../db/connection';
import { conflict, notFound, badRequest } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { date, money, idOptional, r2, text } from '../../shared/utils/validation';
import { calculateIva, configFull } from '../company/defaults';
import { itemSchema, purchaseType } from '../sales/sales.schema';
import { calculateLine, type ProductPrice } from '../sales/prices';

const r = routerCompany();

const schema = z.object({
    customer_id: idOptional.default(null),
    customer_name: text(120),
    items: z.array(itemSchema).min(1, 'Junte pelo menos um produto.').max(200),
    discount: money.default(0),
    obs: text(500),
    expiry: z.union([z.literal(''), date]).default(''), // vazio = hoje + dias das definições
    purchase_type: purchaseType,
    with_vat: z.boolean().optional(),
});

r.get('/', async (req, res) => {
    res.json(
        await query(
            `SELECT o.id, o.number, o.customer_name, o.total, o.expiry, o.created_at, o.sale_id,
                CASE WHEN o.status = 'aberto' AND o.expiry < CURRENT_DATE THEN 'expirado' ELSE o.status END AS status,
                u.name AS "user"
         FROM quotes o LEFT JOIN users u ON u.id = o.user_id
         WHERE o.company_id = $1 ORDER BY o.created_at DESC LIMIT 300`,
            [req.session.eid],
        ),
    );
});

r.get('/:id', async (req, res) => {
    const o = await um(
        `SELECT o.*, (o.expiry >= CURRENT_DATE) AS valid, c.phone AS customer_phone, c.nuit AS customer_nuit
        FROM quotes o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = $1 AND o.company_id = $2`,
        [idParam(req.params.id), req.session.eid],
    );
    if (!o) throw notFound('Orçamento não encontrado.');
    o.items = await query(
        `SELECT oi.*, COALESCE(NULLIF(p.icon, ''), cat.icon, '') AS icon
         FROM quote_items oi LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories cat ON cat.id = p.category_id
         WHERE oi.quote_id = $1 ORDER BY oi.id`,
        [o.id],
    );
    res.json(o);
});

r.post('/', validateBody(schema), async (req, res) => {
    const s = req.session;
    const d = req.body as z.infer<typeof schema>;
    const id = await transaction(async (c) => {
        let name = d.customer_name;
        if (d.customer_id) {
            const cl = await um<{ name: string }>(
                'SELECT name FROM customers WHERE id = $1 AND company_id = $2',
                [d.customer_id, s.eid],
                c,
            );
            if (!cl) throw notFound('Cliente não encontrado.');
            name = cl.name;
        }
        if (!name) throw badRequest('Escolha o cliente ou escreva o nome.', { customer_name: 'Obrigatório.' });
        const ids = [...new Set(d.items.map((i) => i.product_id))];
        const { rows } = await c.query<ProductPrice>(
            `SELECT id, name, unidade, allow_fraction, embalagem, pack_units, pack_price, sale_price, wholesale_price, wholesale_qty, cost_price
             FROM products WHERE company_id = $1 AND id = ANY($2) AND active`,
            [s.eid, ids],
        );
        const mapa = new Map(rows.map((p) => [p.id, p]));
        const lines = d.items.map((i) => {
            const p = mapa.get(i.product_id);
            if (!p) throw notFound(`Produto ${i.product_id} não encontrado.`);
            return calculateLine(p, i.mode, i.qty);
        });
        const subtotal = r2(lines.reduce((t, l) => t + l.total, 0));
        if (d.discount > subtotal) throw badRequest('O desconto não pode ser maior que o total.');
        const config = configFull((await c.query('SELECT config FROM companies WHERE id = $1', [s.eid])).rows[0].config);
        const {
            rows: [{ expiry, today }],
        } = await c.query<{ expiry: string; today: string }>(
            `SELECT COALESCE($1::date, CURRENT_DATE + $2::int) AS expiry, CURRENT_DATE AS today`,
            [d.expiry || null, config.quote_validity],
        );
        if (expiry < today) throw badRequest('A data de validade não pode ser antes de hoje.', { expiry: 'Data no passado.' });
        const iva = calculateIva(subtotal - d.discount, d.with_vat ?? config.receipt.show_vat, config.receipt);
        const number = await nextNumber(c, s.eid, 'orcamento');
        const {
            rows: [o],
        } = await c.query<{ id: number }>(
            `INSERT INTO quotes (company_id, number, customer_id, customer_name, expiry, subtotal, discount, total, obs, user_id,
                                     purchase_type, vat_rate, vat_amount, vat_added)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
            [
                s.eid,
                number,
                d.customer_id,
                name,
                expiry,
                subtotal,
                d.discount,
                iva.total,
                d.obs,
                s.uid,
                d.purchase_type,
                iva.vat_rate,
                iva.vat_amount,
                iva.vat_added,
            ],
        );
        for (const l of lines) {
            await c.query(
                `INSERT INTO quote_items (quote_id, product_id, name, mode, sale_unit, sale_qty, quantity, unit_price, total)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [o.id, l.product_id, l.name, l.mode, l.sale_unit, l.sale_qty, l.quantity, l.unit_price, l.total],
            );
        }
        return o.id;
    });
    res.status(StatusCodes.CREATED).json({ id });
});

r.post('/:id/cancel', async (req, res) => {
    const o = await um(`UPDATE quotes SET status = 'cancelado' WHERE id = $1 AND company_id = $2 AND status = 'aberto' RETURNING id`, [
        idParam(req.params.id),
        req.session.eid,
    ]);
    if (!o) throw conflict('Só se pode cancelar um orçamento em aberto.');
    res.json(o);
});

export default r;
