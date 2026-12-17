// modules/stock/stock.service.ts — movimentos de stock, entradas (custo médio), lotes com validade (FEFO) e ajustes.
// Regra: o stock está sempre na unidade base do produto (kg, m, comprimido, un…).
import type { Tx } from '../../db/connection';
import { query, transaction, um } from '../../db/connection';
import { conflict, notFound, badRequest } from '../../shared/errors';
import { r2, r3 } from '../../shared/utils/validation';

export interface ProductStock {
    id: number;
    name: string;
    unidade: string;
    stock: number;
    cost_price: number;
    track_stock: boolean;
    track_batches: boolean;
    allow_fraction: boolean;
    embalagem: string;
    pack_units: number;
}

export type TypeMov = 'entrada' | 'ajuste' | 'venda' | 'cancelamento' | 'perda' | 'reserva' | 'reserva_devolvida' | 'compra' | 'devolucao';

export interface Allocation {
    batch_id: number;
    number: string;
    expiry: string;
    quantity: number;
}

interface Movement {
    companyId: number;
    productId: number;
    delta: number;
    type: TypeMov;
    batchId?: number | null;
    cost?: number | null;
    document?: string;
    reason?: string;
    uid: number;
}

/** Bloqueia e devolve o produto (dentro de uma transacção). */
export async function productToStock(c: Tx, companyId: number, productId: number): Promise<ProductStock> {
    const {
        rows: [p],
    } = await c.query<ProductStock>(
        `SELECT id, name, unidade, stock, cost_price, track_stock, track_batches, allow_fraction, embalagem, pack_units
         FROM products WHERE id = $1 AND company_id = $2 AND active FOR UPDATE`,
        [productId, companyId],
    );
    if (!p) throw notFound('Produto não encontrado.');
    return p;
}

/** Aplica um movimento: actualiza o stock do produto e regista no histórico. */
export async function move_stock(c: Tx, m: Movement): Promise<number> {
    const {
        rows: [p],
    } = await c.query<{ stock: number }>(
        `UPDATE products SET stock = stock + $1, updated_at = now() WHERE id = $2 AND company_id = $3 RETURNING stock`,
        [r3(m.delta), m.productId, m.companyId],
    );
    await c.query(
        `INSERT INTO stock_movements (company_id, product_id, batch_id, type, quantity, balance_after, unit_cost, document, reason, user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
            m.companyId,
            m.productId,
            m.batchId ?? null,
            m.type,
            r3(m.delta),
            p.stock,
            m.cost ?? null,
            m.document ?? '',
            m.reason ?? '',
            m.uid,
        ],
    );
    return p.stock;
}

/**
 * Retira stock para uma venda. Produtos com lote: sai primeiro o que expira primeiro (FEFO)
 * e nunca se vende um lote expirado.
 */
export async function take_out(
    c: Tx,
    companyId: number,
    p: ProductStock,
    qty: number,
    document: string,
    uid: number,
    type: TypeMov = 'venda',
    /** venda feita offline: já aconteceu ao balcão, por isso grava-se mesmo sem stock (fica negativo, para acertar) */
    force = false,
): Promise<Allocation[]> {
    if (!p.track_stock) return [];
    if (!p.track_batches || force) {
        if (!force && p.stock + 1e-9 < qty)
            throw conflict(`Stock insuficiente de "${p.name}": há ${fmtQty(p.stock)} ${p.unidade}, pediu ${fmtQty(qty)}.`);
        await move_stock(c, { companyId, productId: p.id, delta: -qty, type, document, uid, cost: p.cost_price });
        p.stock = r3(p.stock - qty);
        return [];
    }
    const { rows: batches } = await c.query<{ id: number; number: string; expiry: string; quantity: number }>(
        `SELECT id, number, expiry, quantity FROM batches
         WHERE product_id = $1 AND company_id = $2 AND quantity > 0 AND expiry >= CURRENT_DATE
         ORDER BY expiry, id FOR UPDATE`,
        [p.id, companyId],
    );
    const available = batches.reduce((s, l) => s + l.quantity, 0);
    if (available + 1e-9 < qty) {
        const expired = r3(p.stock - available);
        throw conflict(
            `Stock válido insuficiente de "${p.name}": há ${fmtQty(available)} ${p.unidade} dentro da validade` +
                (expired > 0 ? ` (${fmtQty(expired)} ${p.unidade} estão expirados e não podem ser vendidos).` : '.'),
        );
    }
    const allocations: Allocation[] = [];
    let missing = qty;
    for (const l of batches) {
        if (missing <= 1e-9) break;
        const tira = r3(Math.min(missing, l.quantity));
        await c.query('UPDATE batches SET quantity = quantity - $1 WHERE id = $2', [tira, l.id]);
        await move_stock(c, { companyId, productId: p.id, delta: -tira, type, batchId: l.id, document, uid, cost: p.cost_price });
        allocations.push({ batch_id: l.id, number: l.number, expiry: l.expiry, quantity: tira });
        missing = r3(missing - tira);
    }
    p.stock = r3(p.stock - qty);
    return allocations;
}

/** Devolve ao stock (cancelamento de venda), aos mesmos lotes de onde saiu. */
export async function give_back(
    c: Tx,
    companyId: number,
    productId: number,
    qty: number,
    batches: Allocation[],
    document: string,
    uid: number,
    type: TypeMov = 'cancelamento',
) {
    if (batches.length) {
        for (const l of batches) {
            await c.query('UPDATE batches SET quantity = quantity + $1 WHERE id = $2 AND company_id = $3', [
                l.quantity,
                l.batch_id,
                companyId,
            ]);
            await move_stock(c, { companyId, productId, delta: l.quantity, type, batchId: l.batch_id, document, uid });
        }
    } else {
        await move_stock(c, { companyId, productId, delta: qty, type, document, uid });
    }
}

export interface EntryData {
    product_id: number;
    quantity: number;
    mode: 'unidade' | 'embalagem';
    unit_cost: number;
    batch: string;
    expiry: string;
    document: string;
}

/** Entrada de mercadoria: soma ao stock, recalcula o custo médio e (farmácia) cria/actualiza o lote. */
export async function entryWith(c: Tx, companyId: number, uid: number, d: EntryData, type: TypeMov = 'entrada') {
    const p = await productToStock(c, companyId, d.product_id);
    if (!p.track_stock) throw badRequest('Este produto não controla stock.');
    const byPack = d.mode === 'embalagem';
    if (byPack && !(p.embalagem && p.pack_units > 0)) throw badRequest('Este produto não tem embalagem definida.');
    const qty = r3(byPack ? d.quantity * p.pack_units : d.quantity);
    const costBase = d.unit_cost > 0 ? r2(byPack ? d.unit_cost / p.pack_units : d.unit_cost) : p.cost_price;
    if (!p.allow_fraction && qty % 1 !== 0) throw badRequest(`"${p.name}" não aceita quantidades com casas decimais.`);

    let batchId: number | null = null;
    if (p.track_batches) {
        if (!d.batch || !d.expiry)
            throw badRequest('Indique o número do lote e a data de validade.', { batch: 'Obrigatório para este produto.' });
        const {
            rows: [l],
        } = await c.query<{ id: number; expiry: string }>(
            `INSERT INTO batches (company_id, product_id, number, expiry, quantity) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (product_id, number) DO UPDATE SET quantity = batches.quantity + EXCLUDED.quantity
             RETURNING id, expiry`,
            [companyId, p.id, d.batch.toUpperCase(), d.expiry, qty],
        );
        if (l.expiry !== d.expiry) throw conflict(`O lote ${d.batch} já existe com a validade ${l.expiry}. Verifique a data.`);
        batchId = l.id;
    }
    // custo médio ponderado
    const stockBefore = Math.max(p.stock, 0);
    const newOneCost = stockBefore + qty > 0 ? r2((stockBefore * p.cost_price + qty * costBase) / (stockBefore + qty)) : costBase;
    await c.query('UPDATE products SET cost_price = $1 WHERE id = $2', [newOneCost, p.id]);
    const saldo = await move_stock(c, { companyId, productId: p.id, delta: qty, type, batchId, cost: costBase, document: d.document, uid });
    return { product_id: p.id, quantity: qty, saldo, cost_price: newOneCost, batch_id: batchId };
}

export const entry = (companyId: number, uid: number, d: EntryData) => transaction((c) => entryWith(c, companyId, uid, d));

/** Contagem/inventário: põe o stock (ou o lote) na quantidade contada. */
export async function adjust(
    companyId: number,
    uid: number,
    d: { product_id: number; batch_id: number | null; quantity: number; reason: string; perda: boolean },
) {
    return transaction(async (c) => {
        const p = await productToStock(c, companyId, d.product_id);
        if (!p.allow_fraction && d.quantity % 1 !== 0) throw badRequest(`"${p.name}" não aceita quantidades com casas decimais.`);
        let delta: number;
        if (p.track_batches) {
            if (!d.batch_id) throw badRequest('Escolha o lote a ajustar.');
            const {
                rows: [l],
            } = await c.query<{ quantity: number }>('SELECT quantity FROM batches WHERE id = $1 AND product_id = $2 FOR UPDATE', [
                d.batch_id,
                p.id,
            ]);
            if (!l) throw notFound('Lote não encontrado.');
            delta = r3(d.quantity - l.quantity);
            await c.query('UPDATE batches SET quantity = $1 WHERE id = $2', [d.quantity, d.batch_id]);
        } else {
            delta = r3(d.quantity - p.stock);
        }
        if (delta === 0) return { saldo: p.stock, delta: 0 };
        const saldo = await move_stock(c, {
            companyId,
            productId: p.id,
            delta,
            type: d.perda ? 'perda' : 'ajuste',
            batchId: d.batch_id,
            reason: d.reason,
            uid,
            cost: p.cost_price,
        });
        return { saldo, delta };
    });
}

/** Abate um lote expirado (sai do stock como perda). */
export async function writeOffBatch(companyId: number, uid: number, batchId: number) {
    const l = await um<{ product_id: number; quantity: number }>(
        'SELECT product_id, quantity FROM batches WHERE id = $1 AND company_id = $2',
        [batchId, companyId],
    );
    if (!l) throw notFound('Lote não encontrado.');
    return adjust(companyId, uid, {
        product_id: l.product_id,
        batch_id: batchId,
        quantity: 0,
        reason: 'Lote expirado abatido',
        perda: true,
    });
}

export function movements(companyId: number, productId: number | null, limit = 200) {
    return query(
        `SELECT m.*, p.name AS product, p.unidade, l.number AS batch, u.name AS "user"
         FROM stock_movements m JOIN products p ON p.id = m.product_id
         LEFT JOIN batches l ON l.id = m.batch_id LEFT JOIN users u ON u.id = m.user_id
         WHERE m.company_id = $1 AND ($2::int IS NULL OR m.product_id = $2)
         ORDER BY m.created_at DESC, m.id DESC LIMIT $3`,
        [companyId, productId, limit],
    );
}

/** Farmácia: lotes com stock, ordenados por validade, com o estado (expirado / a expirar / ok). */
export function expiries(companyId: number, days: number) {
    return query(
        `SELECT l.id, l.number, l.expiry, l.quantity, p.id AS product_id, p.name, p.unidade, p.cost_price,
                (l.expiry - CURRENT_DATE) AS days_left,
                CASE WHEN l.expiry < CURRENT_DATE THEN 'expirado'
                     WHEN l.expiry <= CURRENT_DATE + $2::int THEN 'a_expirar' ELSE 'ok' END AS status
         FROM batches l JOIN products p ON p.id = l.product_id
         WHERE l.company_id = $1 AND l.quantity > 0
         ORDER BY l.expiry, p.name`,
        [companyId, days],
    );
}

export function productBatches(companyId: number, productId: number) {
    return query(
        `SELECT id, number, expiry, quantity, (expiry < CURRENT_DATE) AS expired FROM batches
        WHERE company_id = $1 AND product_id = $2 ORDER BY expiry`,
        [companyId, productId],
    );
}

export const fmtQty = (n: number) => Number(n).toLocaleString('pt-PT', { maximumFractionDigits: 3 });
