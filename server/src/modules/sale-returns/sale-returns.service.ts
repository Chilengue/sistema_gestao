// modules/devolucoes/devolucoes.service.ts — devoluções e trocas de produtos de uma venda.
//
// O valor de cada produto devolvido é o que o cliente PAGOU por ele: o desconto (e o IVA acrescentado) da venda
// repartem-se pelos produtos. Esse valor:
//   1) abate primeiro a dívida da venda, se foi a crédito e ainda está em aberto;
//   2) o resto volta ao cliente (sai do caixa: reembolso) ou fica como crédito para levar outro produto (troca).
// O produto em bom estado volta ao stock (aos mesmos lotes, na farmácia); o estragado não volta (fica como perda).
import { query, nextNumber, transaction, um, type Tx } from '../../db/connection';
import { conflict, ErrorApp, notFound, badRequest, forbidden } from '../../shared/errors';
import { isManager, type Session } from '../../middleware/auth';
import { r2, r3 } from '../../shared/utils/validation';
import { give_back, type Allocation } from '../stock/stock.service';
import { openCashRegister, movement, registerDrawer } from '../cash-register/cash-register.service';
import type { SaleReturnData } from './sale-returns.schema';

interface ItemSale {
    id: number;
    product_id: number;
    name: string;
    sale_unit: string;
    sale_qty: number;
    quantity: number;
    total: number;
    returned_qty: number;
    batches: Allocation[];
    track_stock: boolean;
}

/** Devolve ao stock os lotes de onde saiu (farmácia), na quantidade devolvida. */
function batchesToGiveBack(batches: Allocation[], qty: number): Allocation[] {
    const r: Allocation[] = [];
    let missing = qty;
    for (const l of batches) {
        if (missing <= 1e-9) break;
        const q = r3(Math.min(missing, l.quantity));
        r.push({ ...l, quantity: q });
        missing = r3(missing - q);
    }
    return r;
}

export async function createSaleReturn(s: Session, saleId: number, d: SaleReturnData) {
    const id = await transaction(async (c) => {
        const v = await um<{ number: number; status: string; total: number; user_id: number }>(
            'SELECT number, status, total, user_id FROM sales WHERE id = $1 FOR UPDATE',
            [saleId],
            c,
        );
        if (!v) throw notFound('Venda não encontrada.');
        if (v.status !== 'concluida') throw conflict('Esta venda foi cancelada: não há nada para devolver.');
        if (!isManager(s) && v.user_id !== s.uid) throw forbidden('Só pode devolver produtos das suas vendas. Peça ao gerente.');

        const items = await query<ItemSale>(
            `SELECT vi.id, vi.product_id, vi.name, vi.sale_unit, vi.sale_qty, vi.quantity, vi.total, vi.returned_qty, vi.batches, p.track_stock
             FROM sale_items vi JOIN products p ON p.id = vi.product_id WHERE vi.sale_id = $1 FOR UPDATE OF vi`,
            [saleId],
            c,
        );
        const mapa = new Map(items.map((i) => [i.id, i]));
        // o que o cliente pagou por cada unidade: total da venda (com desconto/IVA) repartido pelos produtos
        const sumItems = items.reduce((t, i) => t + Number(i.total), 0);
        const factor = sumItems > 0 ? Number(v.total) / sumItems : 0;

        const number = await nextNumber(c, s.eid, 'devolucao');
        const doc = `Devolução nº ${number} (venda nº ${v.number})`;
        let value = 0;
        const lines: { item: ItemSale; qty: number; base: number; value: number; restore: boolean }[] = [];
        for (const order of d.items) {
            const item = mapa.get(order.sale_item_id);
            if (!item) throw notFound('Esse produto não faz parte desta venda.');
            const remaining = r3(item.sale_qty - item.returned_qty);
            if (order.qty > remaining + 1e-9)
                throw badRequest(`De "${item.name}" só pode devolver ${remaining} ${item.sale_unit} (o resto já foi devolvido).`);
            const base = r3((item.quantity / item.sale_qty) * order.qty);
            const val = r2((item.total / item.sale_qty) * order.qty * factor);
            value = r2(value + val);
            lines.push({ item, qty: order.qty, base, value: val, restore: order.restock });
        }
        if (value <= 0) throw badRequest('Escolha o que o cliente devolve.');

        // 1) abate a dívida desta venda a crédito, se ainda houver
        const cr = await um<{ id: number; missing: number }>(
            `SELECT id, value - amount_paid AS missing FROM receivables WHERE sale_id = $1 AND status = 'aberta' FOR UPDATE`,
            [saleId],
            c,
        );
        const deducted = cr ? r2(Math.min(value, Number(cr.missing))) : 0;
        if (cr && deducted > 0) {
            await c.query(
                `UPDATE receivables SET value = value - $1,
                status = CASE WHEN value - $1 <= amount_paid + 0.001 THEN 'paga' ELSE status END WHERE id = $2`,
                [deducted, cr.id],
            );
        }
        const rest = r2(value - deducted);

        // 2) o resto: dinheiro de volta (sai do caixa) ou crédito para a troca
        const cx = await openCashRegister(s.uid, c);
        const refund = d.type === 'reembolso' ? rest : 0;
        if (refund > 0 && !cx) throw new ErrorApp(409, 'Abra o caixa para devolver o dinheiro ao cliente.', { cash_register: 'fechado' });

        const {
            rows: [dev],
        } = await c.query<{ id: number }>(
            `INSERT INTO sale_returns (number, sale_id, type, reason, value, credit_deducted, refunded, method, credito, cash_register_id, user_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
            [
                number,
                saleId,
                d.type,
                d.reason,
                value,
                deducted,
                refund,
                refund > 0 ? d.method : null,
                d.type === 'troca' ? rest : 0,
                cx?.id ?? null,
                s.uid,
            ],
        );

        for (const l of lines) {
            await c.query(
                `INSERT INTO sale_return_items (sale_return_id, sale_item_id, product_id, name, sale_unit, sale_qty, quantity, value, restock)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [dev.id, l.item.id, l.item.product_id, l.item.name, l.item.sale_unit, l.qty, l.base, l.value, l.restore],
            );
            await c.query('UPDATE sale_items SET returned_qty = returned_qty + $1 WHERE id = $2', [l.qty, l.item.id]);
            if (l.item.track_stock && l.restore) {
                await give_back(
                    c,
                    s.eid,
                    l.item.product_id,
                    l.base,
                    batchesToGiveBack(l.item.batches || [], l.base),
                    doc,
                    s.uid,
                    'devolucao',
                );
            }
        }
        if (refund > 0 && cx) {
            await movement(c, {
                cash_register_id: cx.id,
                type: 'devolucao',
                method: d.method,
                value: -refund,
                reason: d.reason,
                reference: doc,
                uid: s.uid,
            });
            if (d.method === 'numerario') await registerDrawer(s, false, doc, saleId, c);
        }
        await c.query(`INSERT INTO audit (user_id, action, detail) VALUES ($1, 'venda.devolucao', $2)`, [
            s.uid,
            `${doc}: ${value.toFixed(2)} (${d.type}) — ${d.reason}`,
        ]);
        return dev.id;
    });
    return getSaleReturn(id);
}

export async function getSaleReturn(id: number, c?: Tx) {
    const d = await um(
        `SELECT d.*, v.number AS sale_number, u.name AS "user", cl.name AS customer,
                               (d.credito - d.credit_used) AS credit_available, vt.number AS exchange_sale_number
        FROM sale_returns d JOIN sales v ON v.id = d.sale_id JOIN users u ON u.id = d.user_id
        LEFT JOIN customers cl ON cl.id = v.customer_id LEFT JOIN sales vt ON vt.id = d.exchange_sale_id WHERE d.id = $1`,
        [id],
        c,
    );
    if (!d) throw notFound('Devolução não encontrada.');
    d.items = await query('SELECT * FROM sale_return_items WHERE sale_return_id = $1 ORDER BY id', [id], c);
    return d;
}

export function listSaleReturns(f: { from?: string; until?: string }) {
    return query(
        `SELECT d.id, d.number, d.type, d.reason, d.value, d.refunded, d.credit_deducted, d.credito, d.credit_used, d.method, d.created_at,
                v.number AS sale_number, u.name AS "user", cl.name AS customer,
                (SELECT string_agg(i.name || ' × ' || i.sale_qty::float || ' ' || i.sale_unit, ', ') FROM sale_return_items i WHERE i.sale_return_id = d.id) AS products
         FROM sale_returns d JOIN sales v ON v.id = d.sale_id JOIN users u ON u.id = d.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         WHERE ($1::date IS NULL OR d.created_at >= $1::date) AND ($2::date IS NULL OR d.created_at < $2::date + 1)
         ORDER BY d.created_at DESC LIMIT 500`,
        [f.from || null, f.until || null],
    );
}

/**
 * Troca: a venda nova usa o crédito da devolução. Devolve o pagamento "troca" a juntar aos pagamentos
 * e, se o crédito for maior que a venda nova, quanto sobra (a sair do caixa para o cliente).
 */
export async function exchangeCredit(c: Tx, saleReturnId: number) {
    const d = await um<{ id: number; number: number; type: string; available: number; exchange_sale_id: number | null }>(
        `SELECT id, number, type, credito - credit_used AS available, exchange_sale_id FROM sale_returns WHERE id = $1 FOR UPDATE`,
        [saleReturnId],
        c,
    );
    if (!d) throw notFound('Devolução não encontrada.');
    if (d.type !== 'troca' || d.exchange_sale_id || Number(d.available) <= 0) throw conflict('O crédito desta devolução já foi usado.');
    return { id: d.id, number: d.number, available: Number(d.available) };
}

/** Marca o crédito como usado na venda nova e, se sobrar, devolve a diferença ao cliente (sai do caixa). */
export async function closeExchange(c: Tx, s: Session, saleReturnId: number, saleId: number, leftover: number) {
    await c.query(
        `UPDATE sale_returns SET credit_used = credito, exchange_sale_id = $1, refunded = refunded + $2,
                   method = CASE WHEN $2 > 0 THEN 'numerario' ELSE method END WHERE id = $3`,
        [saleId, leftover, saleReturnId],
    );
    if (leftover > 0) {
        const cx = await openCashRegister(s.uid, c);
        if (!cx) throw new ErrorApp(409, 'Abra o caixa para devolver a diferença ao cliente.', { cash_register: 'fechado' });
        await movement(c, {
            cash_register_id: cx.id,
            type: 'devolucao',
            method: 'numerario',
            value: -leftover,
            reference: `Diferença da troca (devolução ${saleReturnId})`,
            uid: s.uid,
        });
    }
}
