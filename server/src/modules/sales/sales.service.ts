// modules/vendas/vendas.service.ts — registar, consultar e cancelar vendas (com caixa, crédito e reservas).
import { StatusCodes } from 'http-status-codes';
import type { Tx } from '../../db/connection';
import { query, nextNumber, transaction, um } from '../../db/connection';
import { conflict, ErrorApp, notFound, badRequest, forbidden } from '../../shared/errors';
import { isManager, type Session } from '../../middleware/auth';
import { r2 } from '../../shared/utils/validation';
import { calculateIva, configFull, type ConfigCompany } from '../company/defaults';
import { give_back, take_out, type Allocation, type ProductStock } from '../stock/stock.service';
import { openCashRegister, movement, registerDrawer } from '../cash-register/cash-register.service';
import { calculateLine, type Line, type ProductPrice } from './prices';
import { exchangeCredit, closeExchange } from '../sale-returns/sale-returns.service';
import type { SaleData } from './sales.schema';
import { todayMore } from '../../shared/utils/dates';

type ProductSale = ProductStock & ProductPrice & { requires_prescription: boolean };
export type LineSale = Line & { unit_cost: number; batches?: Allocation[]; from_reservation?: boolean };
export interface Payment {
    method: string;
    value: number;
}

export async function companyConfig(c: Tx, eid: number): Promise<ConfigCompany> {
    return configFull((await c.query('SELECT config FROM companies WHERE id = $1', [eid])).rows[0]?.config);
}

/** Bloqueia e devolve os produtos (por ordem de id, para evitar bloqueios cruzados entre caixas). */
export async function productsToSale(c: Tx, eid: number, ids: number[]) {
    const unique = [...new Set(ids)].sort((a, b) => a - b);
    const { rows } = await c.query<ProductSale>(
        `SELECT id, name, unidade, allow_fraction, embalagem, pack_units, pack_price, sale_price, wholesale_price, wholesale_qty,
                cost_price, stock, track_stock, track_batches, requires_prescription
         FROM products WHERE company_id = $1 AND id = ANY($2) AND active ORDER BY id FOR UPDATE`,
        [eid, unique],
    );
    const mapa = new Map(rows.map((p) => [p.id, p]));
    for (const pid of unique) if (!mapa.has(pid)) throw notFound(`Produto ${pid} não encontrado ou inactivo.`);
    return mapa;
}

interface Persist {
    lines: LineSale[];
    products: Map<number, ProductSale>;
    takeOutStock: boolean;
    customer_id: number | null;
    discount: number;
    payments: Payment[];
    due_date?: string;
    prescription_number?: string;
    prescription_doctor?: string;
    quote_id?: number | null;
    reservation_id?: number | null;
    obs?: string;
    purchase_type?: 'individual' | 'empresa';
    /** troca: crédito de uma devolução a usar nesta venda */
    troca?: { sale_return_id: number; credito: number };
    /** venda feita offline: identificador do aparelho (nunca grava duas vezes) e hora em que foi feita */
    client_uuid?: string;
    made_at?: string;
    /** offline: grava mesmo sem stock suficiente (a venda já aconteceu) */
    forceStock?: boolean;
    /** IVA neste documento. Vazio: só o modo "incluído" das definições (nunca muda o total de reservas e pedidos já combinados). */
    with_vat?: boolean;
}

/** Grava a venda: valida pagamentos, crédito e caixa; retira stock; regista no caixa. Devolve o id. */
export async function persistSale(c: Tx, s: Session, config: ConfigCompany, g: Persist): Promise<number> {
    const cx = await openCashRegister(s.uid, c);
    if (config.require_cash_register && !cx && !g.made_at)
        throw new ErrorApp(StatusCodes.CONFLICT, 'Abra o caixa antes de vender (menu Caixa).', { cash_register: 'fechado' });

    const subtotal = r2(g.lines.reduce((t, l) => t + l.total, 0));
    const discount = r2(g.discount);
    if (discount > subtotal) throw badRequest('O desconto não pode ser maior que o valor da venda.');
    if (!isManager(s) && subtotal > 0 && (discount / subtotal) * 100 > config.max_operator_discount + 1e-9)
        throw forbidden(`O desconto máximo para o seu perfil é ${config.max_operator_discount}%. Peça ao gerente.`);
    const withVat = g.with_vat ?? (config.receipt.show_vat && config.receipt.vat_mode !== 'acrescido');
    const iva = calculateIva(subtotal - discount, withVat, config.receipt);
    const total = iva.total;

    // troca: o crédito da devolução paga (parte d)a venda; se sobrar, a diferença volta ao cliente
    const usedExchange = g.troca ? r2(Math.min(g.troca.credito, total)) : 0;
    const payments: Payment[] = usedExchange > 0 ? [...g.payments, { method: 'troca', value: usedExchange }] : g.payments;
    if (!payments.length) throw badRequest('Indique como o cliente paga.');

    const paid = r2(payments.reduce((t, p) => t + p.value, 0));
    if (paid + 1e-9 < total) throw badRequest(`Falta pagar ${(total - paid).toFixed(2)}.`);
    const change_due = r2(paid - total);
    const cash = r2(payments.filter((p) => p.method === 'numerario').reduce((t, p) => t + p.value, 0));
    if (change_due > cash + 1e-9) throw badRequest('Só se dá troco de pagamentos em numerário. Corrija os valores.');

    // crédito ("fiado"): só a clientes registados, dentro do limite
    const credit = r2(payments.filter((p) => p.method === 'credito').reduce((t, p) => t + p.value, 0));
    if (credit > 0) {
        if (!g.customer_id) throw badRequest('Para vender a crédito escolha o cliente.', { customer_id: 'Obrigatório no crédito.' });
        const cl = await um<{ name: string; credit_limit: number; debt: number }>(
            `SELECT name, credit_limit, (SELECT COALESCE(SUM(value - amount_paid),0) FROM receivables
                 WHERE customer_id = $1 AND status = 'aberta') AS debt FROM customers WHERE id = $1`,
            [g.customer_id],
            c,
        );
        if (!cl) throw notFound('Cliente não encontrado.');
        if (!isManager(s)) {
            if (cl.credit_limit <= 0) throw forbidden(`${cl.name} não tem crédito aprovado. Peça ao gerente para definir o limite.`);
            if (cl.debt + credit > cl.credit_limit + 1e-9)
                throw forbidden(
                    `Ultrapassa o limite de crédito de ${cl.name} (limite ${cl.credit_limit.toFixed(2)}, já deve ${cl.debt.toFixed(2)}).`,
                );
        }
    }

    const totalCost = r2(g.lines.reduce((t, l) => t + l.quantity * l.unit_cost, 0));
    const number = await nextNumber(c, s.eid, 'venda');
    const {
        rows: [v],
    } = await c.query<{ id: number }>(
        `INSERT INTO sales (company_id, number, user_id, customer_id, subtotal, discount, total, total_cost, received, change_due,
                             prescription_number, prescription_doctor, quote_id, reservation_id, cash_register_id, obs,
                             purchase_type, vat_rate, vat_amount, vat_added, sale_return_id, client_uuid, made_offline_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id`,
        [
            s.eid,
            number,
            s.uid,
            g.customer_id,
            subtotal,
            discount,
            total,
            totalCost,
            paid,
            change_due,
            g.prescription_number || '',
            g.prescription_doctor || '',
            g.quote_id ?? null,
            g.reservation_id ?? null,
            cx?.id ?? null,
            g.obs || '',
            g.purchase_type || 'individual',
            iva.vat_rate,
            iva.vat_amount,
            iva.vat_added,
            g.troca?.sale_return_id ?? null,
            g.client_uuid ?? null,
            g.made_at ?? null,
        ],
    );

    const doc = `Venda nº ${number}`;
    for (const l of g.lines) {
        const batches = g.takeOutStock
            ? await take_out(c, s.eid, g.products.get(l.product_id)!, l.quantity, doc, s.uid, 'venda', !!g.forceStock)
            : l.batches || [];
        await c.query(
            `INSERT INTO sale_items (sale_id, product_id, name, mode, sale_unit, sale_qty, quantity, unit_price, total, unit_cost, batches, from_reservation)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            [
                v.id,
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
                !!l.from_reservation,
            ],
        );
    }
    for (const p of payments) {
        await c.query('INSERT INTO sale_payments (sale_id, method, value) VALUES ($1,$2,$3)', [v.id, p.method, p.value]);
        // o caixa recebe tudo menos crédito e sinal de reserva (o sinal já entrou quando se reservou)
        if (cx && p.method !== 'credito' && p.method !== 'sinal' && p.method !== 'troca') {
            const value = p.method === 'numerario' ? p.value - Math.min(change_due, p.value) : p.value;
            await movement(c, { cash_register_id: cx.id, type: 'venda', method: p.method, value, reference: doc, uid: s.uid });
        }
    }
    // a gaveta abre (pela impressora de talões) quando entra numerário: fica registado
    if (cash > 0) await registerDrawer(s, false, 'Venda em numerário', v.id, c);
    if (credit > 0) {
        const due = g.due_date || todayMore(config.credit_term);
        await c.query(`INSERT INTO receivables (customer_id, sale_id, description, value, due_date) VALUES ($1,$2,$3,$4,$5)`, [
            g.customer_id,
            v.id,
            doc,
            credit,
            due,
        ]);
    }
    if (g.quote_id) await c.query(`UPDATE quotes SET status = 'convertido', sale_id = $1 WHERE id = $2`, [v.id, g.quote_id]);
    if (g.troca) await closeExchange(c, s, g.troca.sale_return_id, v.id, r2(g.troca.credito - usedExchange));
    return v.id;
}

export async function createSale(s: Session, d: SaleData) {
    // venda offline reenviada: se já foi gravada, devolve a mesma (nunca grava duas vezes)
    if (d.client_uuid) {
        const ja = await um<{ id: number }>('SELECT id FROM sales WHERE client_uuid = $1', [d.client_uuid]);
        if (ja) return getSale(s, ja.id);
    }
    const offline = !!d.made_at;
    const saleId = await transaction(async (c) => {
        const config = await companyConfig(c, s.eid);
        // offline: a venda já aconteceu ao balcão; grava-se mesmo que o caixa esteja fechado agora
        if (!offline && config.require_cash_register && !(await openCashRegister(s.uid, c)))
            throw new ErrorApp(StatusCodes.CONFLICT, 'Abra o caixa antes de vender (menu Caixa).', { cash_register: 'fechado' });
        if (d.customer_id && !(await um('SELECT 1 FROM customers WHERE id = $1 AND active', [d.customer_id], c)))
            throw notFound('Cliente não encontrado.');

        // orçamento: dentro da validade, os preços combinados ficam garantidos
        const pricesQuo = new Map<string, number>();
        if (d.quote_id) {
            const o = await um<{ status: string; valid: boolean }>(
                `SELECT status, expiry >= CURRENT_DATE AS valid FROM quotes WHERE id = $1 FOR UPDATE`,
                [d.quote_id],
                c,
            );
            if (!o) throw notFound('Orçamento não encontrado.');
            if (o.status !== 'aberto') throw conflict('Este orçamento já foi convertido em venda ou cancelado.');
            if (o.valid)
                for (const i of await query('SELECT product_id, mode, unit_price FROM quote_items WHERE quote_id = $1', [d.quote_id], c))
                    pricesQuo.set(`${i.product_id}:${i.mode}`, i.unit_price);
        }

        const products = await productsToSale(
            c,
            s.eid,
            d.items.map((i) => i.product_id),
        );
        const lines: LineSale[] = d.items.map((i) => {
            const p = products.get(i.product_id)!;
            return { ...calculateLine(p, i.mode, i.qty, pricesQuo.get(`${p.id}:${i.mode}`)), unit_cost: p.cost_price };
        });

        if (s.type === 'farmacia') {
            const withPrescription = [...products.values()].filter((p) => p.requires_prescription).map((p) => p.name);
            if (withPrescription.length && !d.prescription_number)
                throw badRequest(`Precisa do número da receita médica para: ${withPrescription.join(', ')}.`, {
                    prescription_number: 'Obrigatório.',
                });
        }
        const exchange = d.sale_return_id ? await exchangeCredit(c, d.sale_return_id) : null;
        return persistSale(c, s, config, {
            ...d,
            lines,
            products,
            takeOutStock: true,
            forceStock: offline,
            troca: exchange ? { sale_return_id: exchange.id, credito: exchange.available } : undefined,
        });
    });
    return getSale(s, saleId);
}

export async function getSale(s: Session, id: number, c?: Tx) {
    const v = await um(
        `SELECT v.*, u.name AS seller, cl.name AS customer, cl.phone AS customer_phone, cl.nuit AS customer_nuit, cl.type AS customer_type,
                cr.due_date AS credit_due_date
         FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         LEFT JOIN receivables cr ON cr.sale_id = v.id AND cr.status <> 'anulada'
         WHERE v.id = $1`,
        [id],
        c,
    );
    if (!v) throw notFound('Venda não encontrada.');
    if (!isManager(s) && v.user_id !== s.uid) throw forbidden('Só pode ver as suas vendas.');
    // o ícone vem do produto (ou da categoria dele) para aparecer no recibo
    v.items = await query(
        `SELECT vi.*, COALESCE(NULLIF(p.icon, ''), cat.icon, '') AS icon
         FROM sale_items vi LEFT JOIN products p ON p.id = vi.product_id LEFT JOIN categories cat ON cat.id = p.category_id
         WHERE vi.sale_id = $1 ORDER BY vi.id`,
        [id],
        c,
    );
    v.payments = await query('SELECT method, value FROM sale_payments WHERE sale_id = $1 ORDER BY id', [id], c);
    v.sale_returns = await query(
        `SELECT d.id, d.number, d.type, d.reason, d.value, d.refunded, d.credit_deducted, d.credito, d.credit_used,
            d.method, d.created_at, u.name AS "user" FROM sale_returns d JOIN users u ON u.id = d.user_id
         WHERE d.sale_id = $1 ORDER BY d.id`,
        [id],
        c,
    );
    if (!isManager(s)) delete v.total_cost;
    return v;
}

export async function listSales(s: Session, f: { from?: string; until?: string; q?: string; status?: string }) {
    return query(
        `SELECT v.id, v.number, v.total, v.discount, v.status, v.created_at, v.prescription_number, u.name AS seller, cl.name AS customer,
                (SELECT string_agg(DISTINCT method, ', ') FROM sale_payments WHERE sale_id = v.id) AS methods,
                (SELECT COUNT(*) FROM sale_items WHERE sale_id = v.id) AS lines
         FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         WHERE ($1::int IS NULL OR v.user_id = $1)
           AND ($2::date IS NULL OR v.created_at >= $2::date)
           AND ($3::date IS NULL OR v.created_at < $3::date + 1)
           AND ($4 = '' OR v.number::text = $4 OR lower(cl.name) LIKE '%' || lower($4) || '%')
           AND ($5 = '' OR v.status = $5)
         ORDER BY v.created_at DESC LIMIT 500`,
        [isManager(s) ? null : s.uid, f.from || null, f.until || null, (f.q || '').trim(), f.status || ''],
    );
}

export async function cancelSale(s: Session, id: number, reason: string) {
    await transaction(async (c) => {
        const v = await um<{ number: number; status: string; cash_register_id: number | null; reservation_id: number | null }>(
            'SELECT number, status, cash_register_id, reservation_id FROM sales WHERE id = $1 FOR UPDATE',
            [id],
            c,
        );
        if (!v) throw notFound('Venda não encontrada.');
        if (v.status === 'cancelada') throw conflict('Esta venda já foi cancelada.');
        const cr = await um<{ id: number; amount_paid: number }>(
            `SELECT id, amount_paid FROM receivables WHERE sale_id = $1 AND status <> 'anulada'`,
            [id],
            c,
        );
        if (cr && cr.amount_paid > 0) throw conflict('Já recebeu pagamentos desta venda a crédito. Não é possível cancelar.');
        if (cr) await c.query(`UPDATE receivables SET status = 'anulada' WHERE id = $1`, [cr.id]);

        const doc = `Cancelamento venda nº ${v.number}`;
        const items = await query<{ product_id: number; quantity: number; batches: Allocation[] }>(
            `SELECT vi.product_id, vi.quantity, vi.batches FROM sale_items vi JOIN products p ON p.id = vi.product_id
             WHERE vi.sale_id = $1 AND p.track_stock ORDER BY vi.product_id`,
            [id],
            c,
        );
        for (const i of items) await give_back(c, s.eid, i.product_id, i.quantity, i.batches, doc, s.uid);

        // devolver o dinheiro: sai do caixa da venda (se ainda aberto) ou do caixa aberto de quem cancela
        const cxSale = v.cash_register_id
            ? await um<{ id: number }>(`SELECT id FROM cash_registers WHERE id = $1 AND status = 'aberto'`, [v.cash_register_id], c)
            : null;
        const cx = cxSale || (await openCashRegister(s.uid, c));
        if (cx) {
            const mov = await query<{ method: string; value: number }>(
                `SELECT method, SUM(value) AS value FROM cash_movements WHERE type = 'venda' AND reference = $1 GROUP BY method`,
                [`Venda nº ${v.number}`],
                c,
            );
            for (const m of mov)
                await movement(c, {
                    cash_register_id: cx.id,
                    type: 'cancelamento',
                    method: m.method,
                    value: -m.value,
                    reference: doc,
                    uid: s.uid,
                });
        }
        await c.query(`UPDATE sales SET status = 'cancelada', cancel_reason = $1, cancelled_by = $2, cancelled_at = now() WHERE id = $3`, [
            reason,
            s.uid,
            id,
        ]);
        await c.query(`UPDATE quotes SET status = 'aberto', sale_id = NULL WHERE sale_id = $1`, [id]);
        await c.query(`INSERT INTO audit (user_id, action, detail) VALUES ($1,'venda.cancelada',$2)`, [
            s.uid,
            `Venda nº ${v.number}: ${reason}`,
        ]);
    });
    return getSale(s, id);
}
