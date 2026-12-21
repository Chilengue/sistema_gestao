// server/src/modules/stock.ts — /stock: entries (average cost), counts/adjustments and movement history.
// Rule: stock is always in the product's base unit (kg, m, un…). The store does not use batches or expiry dates.
import { z } from 'zod';
import { q, q1, run, transaction } from '../db/database';
import { conflict, notFound, invalidRequest } from '../http/errors';
import { requireRole, idParam, Routes, validateBody } from '../http/router';
import { money, id, quantity, r2, r3, text } from '../shared/validation';

export interface ProductStock {
    id: number; name: string; unit: string; stock: number; cost_price: number;
    tracks_stock: boolean; tracks_batches: boolean; allows_fraction: boolean;
    pack: string; units_per_pack: number;
}
export type MovType = 'entry' | 'adjustment' | 'sale' | 'cancellation' | 'loss' | 'reservation' | 'reservation_return' | 'purchase' | 'return';
export interface Allocation { batch_id: number; number: string; valid_until: string; quantity: number }

interface Movement {
    companyId: number; productId: number; delta: number; type: MovType;
    cost?: number | null; document?: string; reason?: string; userId: number;
}

export const fmtQty = (n: number) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 3 });

/** The active product, locked until the end of the transaction (FOR UPDATE): no other request touches its stock at the same time. */
export async function productForStock(companyId: number, productId: number): Promise<ProductStock> {
    const p = await q1<ProductStock>(
        `SELECT id, name, unit, stock, cost_price, tracks_stock, tracks_batches, allows_fraction, pack, units_per_pack
         FROM products WHERE id = ? AND company_id = ? AND active = 1 FOR UPDATE`, productId, companyId);
    if (!p) throw notFound('Produto não encontrado.');
    return p;
}

/** Applies a movement: updates the product stock and records it in the history. Returns the balance. */
export async function move(m: Movement): Promise<number> {
    await run(`UPDATE products SET stock = round(stock + ?, 3), updated_at = ? WHERE id = ? AND company_id = ?`,
        r3(m.delta), new Date(), m.productId, m.companyId);
    const p = (await q1<{ stock: number }>('SELECT stock FROM products WHERE id = ?', m.productId))!;
    await run(`INSERT INTO stock_movements (company_id, product_id, type, quantity, balance_after, unit_cost, document, reason, user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        m.companyId, m.productId, m.type, r3(m.delta), p.stock, m.cost ?? null, m.document ?? '', m.reason ?? '', m.userId);
    return p.stock;
}

/** Takes stock out (sale, reservation). Never lets stock go negative, except for a sale made offline (the goods already left). */
export async function withdraw(companyId: number, p: ProductStock, qty: number, document: string, userId: number, type: MovType = 'sale', allowNegative = false): Promise<Allocation[]> {
    if (!p.tracks_stock) return [];
    if (!allowNegative && p.stock + 1e-9 < qty) throw conflict(`Stock insuficiente de "${p.name}": há ${fmtQty(p.stock)} ${p.unit}, pediu ${fmtQty(qty)}.`);
    await move({ companyId, productId: p.id, delta: -qty, type, document, userId, cost: p.cost_price });
    p.stock = r3(p.stock - qty);
    return [];
}

/** Puts stock back (cancelled sale, cancelled reservation). */
export async function refund(companyId: number, productId: number, qty: number, _batches: Allocation[], document: string, userId: number, type: MovType = 'cancellation') {
    await move({ companyId, productId, delta: qty, type, document, userId });
}

export interface EntryData {
    product_id: number; quantity: number; mode: 'unit' | 'pack'; unit_cost: number;
    batch?: string; valid_until?: string; document: string;
}

/** Goods entry: adds to stock and recomputes the average cost. */
export async function entryWith(companyId: number, userId: number, d: EntryData, type: MovType = 'entry') {
    const p = await productForStock(companyId, d.product_id);
    if (!p.tracks_stock) throw invalidRequest('Este produto não controla stock.');
    const byPack = d.mode === 'pack';
    if (byPack && !(p.pack && p.units_per_pack > 0)) throw invalidRequest('Este produto não tem embalagem definida.');
    const qty = r3(byPack ? d.quantity * p.units_per_pack : d.quantity);
    const baseCost = d.unit_cost > 0 ? r2(byPack ? d.unit_cost / p.units_per_pack : d.unit_cost) : p.cost_price;
    if (!p.allows_fraction && qty % 1 !== 0) throw invalidRequest(`"${p.name}" não aceita quantidades com casas decimais.`);
    // weighted average cost
    const stockBefore = Math.max(p.stock, 0);
    const newCost = stockBefore + qty > 0 ? r2((stockBefore * p.cost_price + qty * baseCost) / (stockBefore + qty)) : baseCost;
    await run('UPDATE products SET cost_price = ? WHERE id = ?', newCost, p.id);
    const balance = await move({ companyId, productId: p.id, delta: qty, type, cost: baseCost, document: d.document, userId });
    return { product_id: p.id, quantity: qty, balance, cost_price: newCost, batch_id: null };
}

/** Count/inventory: sets the stock to the counted quantity. */
export async function adjust(companyId: number, userId: number, d: { product_id: number; quantity: number; reason: string; loss: boolean }) {
    return await transaction(async () => {
        const p = await productForStock(companyId, d.product_id);
        if (!p.allows_fraction && d.quantity % 1 !== 0) throw invalidRequest(`"${p.name}" não aceita quantidades com casas decimais.`);
        const delta = r3(d.quantity - p.stock);
        if (delta === 0) return { balance: p.stock, delta: 0 };
        const balance = await move({ companyId, productId: p.id, delta, type: d.loss ? 'loss' : 'adjustment', reason: d.reason, userId, cost: p.cost_price });
        return { balance, delta };
    });
}

// ---------------------------------------------------------------- routes
const r = new Routes('/stock');
const manager = requireRole('manager');

const entrySchema = z.object({
    product_id: id,
    quantity,
    mode: z.enum(['unit', 'pack']).default('unit'),
    unit_cost: money.default(0),
    batch: text(40),
    valid_until: z.string().default(''),
    document: text(60),
});

const adjustmentSchema = z.object({
    product_id: id,
    batch_id: z.coerce.number().int().positive().nullable().default(null),
    quantity: z.coerce.number().min(0, 'A quantidade contada não pode ser negativa.'),
    reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(3, 'Indique o motivo do ajuste.').max(200)),
    loss: z.boolean().default(false),
});

r.post('/entries', manager, validateBody(entrySchema), async (req) => await entryWith(req.session.companyId, req.session.userId, req.body));

r.post('/adjustments', manager, validateBody(adjustmentSchema), async (req) => adjust(req.session.companyId, req.session.userId, req.body));

r.get('/movements', manager, async (req) => {
    const p = req.query.product_id ? idParam(req.query.product_id) : null;
    return await q(`SELECT m.*, p.name AS product, p.unit, NULL AS batch, u.name AS user_name
              FROM stock_movements m JOIN products p ON p.id = m.product_id
              LEFT JOIN users u ON u.id = m.user_id
              WHERE m.company_id = ? AND (? IS NULL OR m.product_id = ?)
              ORDER BY m.created_at DESC, m.id DESC LIMIT 200`, req.session.companyId, p, p);
});

// batches and expiry dates belong to pharmacies: the store does not use them
r.get('/batches/:productId', manager, () => []);
