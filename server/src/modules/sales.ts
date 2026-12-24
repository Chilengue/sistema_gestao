// server/src/modules/sales.ts — /sales: record, look up and cancel sales (with cash register, credit, quotes and reservations).
import { z } from 'zod';
import { today, todayPlus, insert, nextNumber, q, q1, run, transaction, localDay } from '../db/database';
import { conflict, AppError, notFound, invalidRequest, forbidden } from '../http/errors';
import { isManager, requireRole, idParam, Routes, validateBody, type Session } from '../http/router';
import { date, money, id, optionalId, quantity, r2, r3, text } from '../shared/validation';
import { audit } from '../shared/common';
import { computeVat, completeConfig, type CompanyConfig } from '../shared/defaults';
import { refund, withdraw, type Allocation, type ProductStock } from './stock';
import { findOpenCashRegister, movement } from './cashRegister';
import { openDrawer } from '../shared/drawer';

// ---------------------------------------------------------------- prices
//   mode 'unit' → sells in the base unit (2.5 kg of nails); applies the wholesale price
//   mode 'pack' → sells the whole pack (1 box, 3 bags of cement)
export interface ProductPrice {
    id: number; name: string; unit: string; allows_fraction: boolean;
    pack: string; units_per_pack: number; pack_price: number;
    sale_price: number; wholesale_price: number; wholesale_min_qty: number; cost_price: number;
}
export interface Line {
    product_id: number; name: string; mode: 'unit' | 'pack'; sale_unit: string;
    sale_qty: number; quantity: number; unit_price: number; total: number;
}

export const packPrice = (p: ProductPrice) => (p.pack_price > 0 ? p.pack_price : r2(p.sale_price * p.units_per_pack));

export function computeLine(p: ProductPrice, mode: 'unit' | 'pack', qty: number, fixedPrice?: number): Line {
    if (!(qty > 0)) throw invalidRequest(`Quantidade inválida para "${p.name}".`);
    if (mode === 'pack') {
        if (!p.pack || !(p.units_per_pack > 0)) throw invalidRequest(`"${p.name}" não se vende por embalagem.`);
        if (qty % 1 !== 0) throw invalidRequest(`Embalagens de "${p.name}" só em números inteiros (ex.: 1, 2, 3 ${p.pack}s).`);
        const price = fixedPrice ?? packPrice(p);
        return { product_id: p.id, name: p.name, mode, sale_unit: p.pack, sale_qty: qty, quantity: r3(qty * p.units_per_pack), unit_price: price, total: r2(price * qty) };
    }
    if (!p.allows_fraction && qty % 1 !== 0) throw invalidRequest(`"${p.name}" vende-se em ${p.unit} inteiros (sem casas decimais).`);
    const wholesale = p.wholesale_price > 0 && p.wholesale_min_qty > 0 && qty >= p.wholesale_min_qty;
    const price = fixedPrice ?? (wholesale ? p.wholesale_price : p.sale_price);
    return { product_id: p.id, name: p.name, mode, sale_unit: p.unit, sale_qty: r3(qty), quantity: r3(qty), unit_price: price, total: r2(price * qty) };
}

// ---------------------------------------------------------------- validation
export const BUYER_TYPES = ['individual', 'company'] as const;
export const buyerType = z.enum(BUYER_TYPES, { error: 'Tipo de compra inválido.' }).default('individual');
export const PAYMENT_METHODS = ['cash', 'mpesa', 'emola', 'card', 'transfer', 'credit', 'exchange'] as const;

export const itemSchema = z.object({ product_id: id, mode: z.enum(['unit', 'pack']).default('unit'), qty: quantity });
export const paymentsSchema = z.array(z.object({
    method: z.enum(PAYMENT_METHODS, { error: 'Forma de pagamento inválida.' }),
    amount: money.refine((v) => v > 0, 'O valor pago deve ser maior que zero.'),
    /** exchange: number of the exchange voucher (return) */
    voucher: z.coerce.number().int().positive().optional(),
})).min(1, 'Indique como o cliente paga.');

const saleSchema = z.object({
    customer_id: optionalId.default(null),
    items: z.array(itemSchema).min(1, 'O carrinho está vazio.').max(200, 'Demasiadas linhas numa só venda.'),
    discount: money.default(0),
    payments: paymentsSchema,
    due_date: z.union([z.literal(''), date]).default(''),
    prescription_number: text(60),
    prescription_doctor: text(120),
    quote_id: optionalId.default(null),
    notes: text(300),
    buyer_type: buyerType,
    with_vat: z.boolean().optional(),
    /** sale made without connection: the browser's id (sending it again returns the same sale) and when it happened */
    client_uuid: z.string().regex(/^[0-9a-f-]{36}$/i, 'Identificador inválido.').optional(),
    offline_at: z.string().datetime({ offset: true }).optional(),
    /** open the drawer plugged into the server's printer (DRAWER_DEVICE) */
    open_drawer: z.boolean().default(false),
    /** snack bar: eat in or take away, and the name called when the order is ready */
    order_type: z.enum(['eat_in', 'takeaway']).default('takeaway'),
    order_name: text(60),
});
type SaleData = z.infer<typeof saleSchema>;

const cancelSchema = z.object({
    reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string({ error: 'Indique o motivo.' }).min(5, 'Explique o motivo do cancelamento (mínimo 5 letras).').max(300)),
});

// ---------------------------------------------------------------- service
export type ProductSale = ProductStock & ProductPrice & { requires_prescription: boolean };
export type SaleLine = Line & { unit_cost: number; batches?: Allocation[]; from_reservation?: boolean };
export interface Payment { method: string; amount: number; voucher?: number; return_id?: number }

export const companyConfig = async (companyId: number): Promise<CompanyConfig> => completeConfig((await q1<{ config: any }>('SELECT config FROM companies WHERE id = ?', companyId))?.config);

/** The (active) products of the lines, in a map by id. */
export async function productsForSale(companyId: number, ids: number[]) {
    const unique = [...new Set(ids)].sort((a, b) => a - b);
    const rows = await q<ProductSale>(
        `SELECT id, name, unit, allows_fraction, pack, units_per_pack, pack_price, sale_price, wholesale_price, wholesale_min_qty,
                cost_price, stock, tracks_stock, tracks_batches, requires_prescription
         FROM products WHERE company_id = ? AND id IN (${unique.map(() => '?').join(',')}) AND active = 1 ORDER BY id`, companyId, ...unique);
    const map = new Map(rows.map((p) => [p.id, p]));
    for (const pid of unique) if (!map.has(pid)) throw notFound(`Produto ${pid} não encontrado ou inactivo.`);
    return map;
}

interface Save {
    lines: SaleLine[]; products: Map<number, ProductSale>; withdrawStock: boolean;
    customer_id: number | null; discount: number; payments: Payment[]; due_date?: string;
    prescription_number?: string; prescription_doctor?: string; quote_id?: number | null; reservation_id?: number | null; notes?: string;
    buyer_type?: 'individual' | 'company';
    /** sale made offline and sent later: its id in the browser and when it happened (stock may go negative: the goods already left) */
    client_uuid?: string; offline_at?: Date | null;
    /** snack bar: the sale is an order (number of the day, eat in / take away, name to call) */
    order?: { type: 'eat_in' | 'takeaway'; name: string } | null;
    /** VAT on this document. Empty: only the "included" mode from the settings (never changes the total of reservations already agreed). */
    with_vat?: boolean;
}

/** Saves the sale: validates payments, credit and cash register; takes stock out; records it in the cash register. Returns the id. */
export async function saveSale(s: Session, config: CompanyConfig, g: Save): Promise<number> {
    const cx = await findOpenCashRegister(s.userId);
    // an offline sale already happened (the money is in the drawer): it is recorded even if the cash register has been closed since
    if (config.require_cash_register && !cx && !g.client_uuid) throw new AppError(409, 'Abra o caixa antes de vender (menu Caixa).', { cash_register: 'closed' });

    const subtotal = r2(g.lines.reduce((t, l) => t + l.total, 0));
    const discount = r2(g.discount);
    if (discount > subtotal) throw invalidRequest('O desconto não pode ser maior que o valor da venda.');
    if (!isManager(s) && subtotal > 0 && (discount / subtotal) * 100 > config.operator_max_discount + 1e-9)
        throw forbidden(`O desconto máximo para o seu perfil é ${config.operator_max_discount}%. Peça ao gerente.`);
    const withVat = g.with_vat ?? (config.receipt.show_vat && config.receipt.vat_mode !== 'added');
    const vat = computeVat(subtotal - discount, withVat, config.receipt);
    const total = vat.total;

    const paid = r2(g.payments.reduce((t, p) => t + p.amount, 0));
    if (paid + 1e-9 < total) throw invalidRequest(`Falta pagar ${(total - paid).toFixed(2)}.`);
    const changeDue = r2(paid - total);
    const cash = r2(g.payments.filter((p) => p.method === 'cash').reduce((t, p) => t + p.amount, 0));
    if (changeDue > cash + 1e-9) throw invalidRequest('Só se dá troco de pagamentos em numerário. Corrija os valores.');

    // credit ("on account"): only for registered customers, within their limit
    const credit = r2(g.payments.filter((p) => p.method === 'credit').reduce((t, p) => t + p.amount, 0));
    if (credit > 0) {
        if (!g.customer_id) throw invalidRequest('Para vender a crédito escolha o cliente.', { customer_id: 'Obrigatório no crédito.' });
        const cl = await q1<{ name: string; credit_limit: number; debt: number }>(
            `SELECT name, credit_limit, (SELECT COALESCE(SUM(amount - amount_paid), 0) FROM receivables
                 WHERE customer_id = customers.id AND status = 'open') AS debt FROM customers WHERE id = ?`, g.customer_id);
        if (!cl) throw notFound('Cliente não encontrado.');
        if (!isManager(s)) {
            if (cl.credit_limit <= 0) throw forbidden(`${cl.name} não tem crédito aprovado. Peça ao gerente para definir o limite.`);
            if (cl.debt + credit > cl.credit_limit + 1e-9)
                throw forbidden(`Ultrapassa o limite de crédito de ${cl.name} (limite ${cl.credit_limit.toFixed(2)}, já deve ${cl.debt.toFixed(2)}).`);
        }
    }

    // exchange voucher: spends the credit left by an "exchange" return
    for (const p of g.payments.filter((x) => x.method === 'exchange')) {
        if (!p.voucher) throw invalidRequest('Indique o número do vale de troca.');
        const rv = await q1<{ id: number; total: number; credit_used: number }>(
            `SELECT id, total, credit_used FROM returns WHERE company_id = ? AND number = ? AND type = 'exchange' FOR UPDATE`, s.companyId, p.voucher);
        if (!rv) throw notFound(`Vale de troca nº ${p.voucher} não encontrado.`);
        const left = r2(rv.total - rv.credit_used);
        if (p.amount > left + 1e-9) throw invalidRequest(left > 0 ? `O vale de troca nº ${p.voucher} só tem ${left.toFixed(2)}.` : `O vale de troca nº ${p.voucher} já foi usado.`);
        await run('UPDATE returns SET credit_used = ROUND(credit_used + ?, 2) WHERE id = ?', p.amount, rv.id);
        p.return_id = rv.id;
    }

    const totalCost = r2(g.lines.reduce((t, l) => t + l.quantity * l.unit_cost, 0));
    const number = await nextNumber(s.companyId, 'sale');
    // order of the day: starts again at 1 every day. An offline order is sent after it was served: it arrives as delivered.
    const order = g.order ? {
        order_number: await nextNumber(s.companyId, `order:${localDay(g.offline_at || new Date())}`),
        order_type: g.order.type, order_name: g.order.name || '',
        order_status: g.client_uuid ? 'delivered' : 'preparing', delivered_at: g.client_uuid ? new Date() : null,
    } : {};
    const vid = await insert('sales', {
        company_id: s.companyId, number, user_id: s.userId, customer_id: g.customer_id, subtotal, discount, total, total_cost: totalCost,
        received: paid, change_due: changeDue, prescription_number: g.prescription_number || '', prescription_doctor: g.prescription_doctor || '',
        quote_id: g.quote_id ?? null, reservation_id: g.reservation_id ?? null, cash_register_id: cx?.id ?? null, notes: g.notes || '',
        buyer_type: g.buyer_type || 'individual', vat_rate: vat.vat_rate, vat_amount: vat.vat_amount, vat_added: vat.vat_added,
        client_uuid: g.client_uuid ?? null, ...(g.offline_at ? { created_at: g.offline_at } : {}), ...order,
    });

    const doc = `Venda nº ${number}`;
    for (const l of g.lines) {
        const batches = g.withdrawStock ? await withdraw(s.companyId, g.products.get(l.product_id)!, l.quantity, doc, s.userId, 'sale', !!g.client_uuid) : (l.batches || []);
        await insert('sale_items', {
            company_id: s.companyId, sale_id: vid, product_id: l.product_id, name: l.name, mode: l.mode, sale_unit: l.sale_unit,
            sale_qty: l.sale_qty, quantity: l.quantity, unit_price: l.unit_price, total: l.total, unit_cost: l.unit_cost,
            batches, from_reservation: !!l.from_reservation,
        });
    }
    for (const p of g.payments) {
        await insert('sale_payments', { company_id: s.companyId, sale_id: vid, method: p.method, amount: p.amount, return_id: p.return_id ?? null });
        // the cash register receives everything except credit, the exchange voucher and the reservation down payment (that came in when reserving)
        if (cx && p.method !== 'credit' && p.method !== 'down_payment' && p.method !== 'exchange') {
            const amount = p.method === 'cash' ? p.amount - Math.min(changeDue, p.amount) : p.amount;
            await movement(s.companyId, { cash_register_id: cx.id, type: 'sale', method: p.method, amount, reference: doc, userId: s.userId });
        }
    }
    if (credit > 0) {
        await insert('receivables', {
            company_id: s.companyId, customer_id: g.customer_id, sale_id: vid, description: doc, amount: credit,
            due_date: g.due_date || todayPlus(config.credit_term_days),
        });
    }
    if (g.quote_id) await run(`UPDATE quotes SET status = 'converted', sale_id = ? WHERE id = ?`, vid, g.quote_id);
    return vid;
}

export async function getSale(s: Session, id: number) {
    const v = await q1<any>(
        `SELECT v.*, u.name AS seller, cl.name AS customer, cl.phone AS customer_phone, cl.tax_id AS customer_tax_id, cl.type AS customer_type,
                cr.due_date AS credit_due_date
         FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         LEFT JOIN receivables cr ON cr.sale_id = v.id AND cr.status <> 'voided'
         WHERE v.id = ? AND v.company_id = ?`, id, s.companyId);
    if (!v) throw notFound('Venda não encontrada.');
    if (!isManager(s) && v.user_id !== s.userId) throw forbidden('Só pode ver as suas vendas.');
    // the icon comes from the product (or its category) so it shows on the receipt
    v.items = await q(`SELECT vi.*, COALESCE(NULLIF(p.icon, ''), cat.icon, '') AS icon
                 FROM sale_items vi LEFT JOIN products p ON p.id = vi.product_id LEFT JOIN categories cat ON cat.id = p.category_id
                 WHERE vi.sale_id = ? ORDER BY vi.id`, id);
    v.payments = await q(`SELECT vp.method, vp.amount, rv.number AS voucher FROM sale_payments vp LEFT JOIN returns rv ON rv.id = vp.return_id
                          WHERE vp.sale_id = ? ORDER BY vp.id`, id);
    v.returns = await q('SELECT id, number, type, total, reason, created_at FROM returns WHERE sale_id = ? ORDER BY id', id);
    if (!isManager(s)) delete v.total_cost;
    return v;
}

// ---------------------------------------------------------------- routes
const r = new Routes('/sales');
const validDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

r.get('/', async (req) => {
    const s = req.session;
    // the cashier (operator) only sees what they sold today: yesterday's sales are not shown
    const from = isManager(s) ? validDate(req.query.from) : today(), to = isManager(s) ? validDate(req.query.to) : today();
    const term = String(req.query.q || '').trim();
    const userId = isManager(s) ? null : s.userId;
    return await q(
        `SELECT v.id, v.number, v.total, v.discount, v.status, v.created_at, v.prescription_number, u.name AS seller, cl.name AS customer,
                (SELECT COALESCE(SUM(total), 0) FROM returns WHERE sale_id = v.id) AS returned,
                (SELECT GROUP_CONCAT(DISTINCT method ORDER BY method SEPARATOR ', ') FROM sale_payments WHERE sale_id = v.id) AS methods,
                (SELECT COUNT(*) FROM sale_items WHERE sale_id = v.id) AS line_count
         FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         WHERE v.company_id = ? AND (? IS NULL OR v.user_id = ?)
           AND (? IS NULL OR local_day(v.created_at) >= ?)
           AND (? IS NULL OR local_day(v.created_at) <= ?)
           AND (? = '' OR CAST(v.number AS CHAR) = ? OR LOWER(cl.name) LIKE CONCAT('%', LOWER(?), '%'))
           AND (? = '' OR v.status = ?)
         ORDER BY v.created_at DESC LIMIT 500`,
        s.companyId, userId, userId, from, from, to, to, term, term, term, String(req.query.status || ''), String(req.query.status || ''));
});

r.get('/:id', async (req) => await getSale(req.session, idParam(req.params.id)));

r.post('/', validateBody(saleSchema), async (req) => {
    const s = req.session;
    const d = req.body as SaleData;
    // offline sale sent again (the connection fell before the answer): the same sale, never two
    if (d.client_uuid) {
        const ex = await q1<{ id: number }>('SELECT id FROM sales WHERE company_id = ? AND client_uuid = ?', s.companyId, d.client_uuid);
        if (ex) return await getSale(s, ex.id);
    }
    const offlineAt = d.client_uuid && d.offline_at ? new Date(d.offline_at) : null;
    if (offlineAt && (offlineAt.getTime() > Date.now() + 10 * 60_000 || offlineAt.getTime() < Date.now() - 30 * 864e5))
        throw invalidRequest('Data da venda offline inválida (mais de 30 dias ou no futuro).');
    const vid = await transaction(async () => {
        const config = await companyConfig(s.companyId);
        if (config.require_cash_register && !d.client_uuid && !await findOpenCashRegister(s.userId)) throw new AppError(409, 'Abra o caixa antes de vender (menu Caixa).', { cash_register: 'closed' });
        if (d.customer_id && !await q1('SELECT 1 FROM customers WHERE id = ? AND company_id = ? AND active = 1', d.customer_id, s.companyId))
            throw notFound('Cliente não encontrado.');

        // quote: while valid, the agreed prices are guaranteed
        const pricesQuote = new Map<string, number>();
        if (d.quote_id) {
            const o = await q1<{ status: string; valid_until: string }>('SELECT status, valid_until FROM quotes WHERE id = ? AND company_id = ?', d.quote_id, s.companyId);
            if (!o) throw notFound('Cotação não encontrada.');
            if (o.status !== 'open') throw conflict('Esta cotação já foi convertida em venda ou cancelada.');
            if (o.valid_until >= today())
                for (const i of await q('SELECT product_id, mode, unit_price FROM quote_items WHERE quote_id = ?', d.quote_id))
                    pricesQuote.set(`${i.product_id}:${i.mode}`, i.unit_price);
        }

        const products = await productsForSale(s.companyId, d.items.map((i) => i.product_id));
        const lines: SaleLine[] = d.items.map((i) => {
            const p = products.get(i.product_id)!;
            return { ...computeLine(p, i.mode, i.qty, pricesQuote.get(`${p.id}:${i.mode}`)), unit_cost: p.cost_price };
        });
        const snackbar = (await q1<{ type: string }>('SELECT type FROM companies WHERE id = ?', s.companyId))?.type === 'snackbar';
        return await saveSale(s, config, { ...d, offline_at: offlineAt, lines, products, withdrawStock: true,
            order: snackbar ? { type: d.order_type, name: d.order_name || '' } : null });
    });
    // the drawer opens only because a sale was made (never for an offline sale that is only being sent now)
    if (d.open_drawer && !d.client_uuid) openDrawer();
    return await getSale(s, vid);
});

r.post('/:id/cancel', requireRole('manager'), validateBody(cancelSchema), async (req) => {
    const s = req.session;
    const id = idParam(req.params.id);
    const reason: string = req.body.reason;
    const v = await q1<{ number: number; status: string; cash_register_id: number | null }>('SELECT number, status, cash_register_id FROM sales WHERE id = ? AND company_id = ?', id, s.companyId);
    if (!v) throw notFound('Venda não encontrada.');
    if (v.status === 'cancelled') throw conflict('Esta venda já foi cancelada.');
    if (await q1('SELECT 1 FROM returns WHERE sale_id = ? LIMIT 1', id))
        throw conflict('Esta venda tem devoluções: não pode ser cancelada. Faça a devolução dos restantes produtos.');
    const cr = await q1<{ id: number; amount_paid: number }>(`SELECT id, amount_paid FROM receivables WHERE sale_id = ? AND status <> 'voided'`, id);
    if (cr && cr.amount_paid > 0) throw conflict('Já recebeu pagamentos desta venda a crédito. Não é possível cancelar.');
    if (cr) await run(`UPDATE receivables SET status = 'voided' WHERE id = ?`, cr.id);

    const doc = `Cancelamento venda nº ${v.number}`;
    const items = await q<{ product_id: number; quantity: number; batches: Allocation[] }>(
        `SELECT vi.product_id, vi.quantity, vi.batches FROM sale_items vi JOIN products p ON p.id = vi.product_id
         WHERE vi.sale_id = ? AND p.tracks_stock = 1 ORDER BY vi.product_id`, id);
    for (const i of items) await refund(s.companyId, i.product_id, i.quantity, i.batches, doc, s.userId);

    // refund: comes out of the sale's cash register (if still open) or from the canceller's open cash register
    const cxSale = v.cash_register_id ? await q1<{ id: number }>(`SELECT id FROM cash_registers WHERE id = ? AND status = 'open'`, v.cash_register_id) : null;
    const cx = cxSale || await findOpenCashRegister(s.userId);
    if (cx) {
        const mov = await q<{ method: string; amount: number }>(
            `SELECT method, SUM(amount) AS amount FROM cash_movements WHERE type = 'sale' AND reference = ? GROUP BY method`, `Venda nº ${v.number}`);
        for (const m of mov) await movement(s.companyId, { cash_register_id: cx.id, type: 'cancellation', method: m.method, amount: -m.amount, reference: doc, userId: s.userId });
    }
    // exchange voucher used in this sale: its credit comes back
    for (const p of await q<{ return_id: number; amount: number }>('SELECT return_id, amount FROM sale_payments WHERE sale_id = ? AND return_id IS NOT NULL', id))
        await run('UPDATE returns SET credit_used = GREATEST(ROUND(credit_used - ?, 2), 0) WHERE id = ?', p.amount, p.return_id);
    await run(`UPDATE sales SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ?`, reason, s.userId, new Date(), id);
    await run(`UPDATE quotes SET status = 'open', sale_id = NULL WHERE sale_id = ?`, id);
    await audit(s.companyId, s.userId, 'sale.cancelled', `Venda nº ${v.number}: ${reason}`);
    return await getSale(s, id);
});
