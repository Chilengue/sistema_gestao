// modules/restaurante/restaurante.service.ts — menu do dia e pedidos (mesa / levar / entrega).
//
// Fluxo de um pedido:  novo → preparação (cozinha) → pronto → entregue
// "Cobrar" faz a VENDA (caixa, recibo, relatórios, stock das bebidas…). Um pedido entregue e pago sai do quadro.
// Os pedidos podem vir do balcão (trabalhadores) ou da página online, feitos pelo próprio cliente.
import { env } from '../../config/env';
import { query, nextNumber, transaction, um } from '../../db/connection';
import { conflict, notFound, badRequest } from '../../shared/errors';
import type { Session } from '../../middleware/auth';
import { r2 } from '../../shared/utils/validation';
import { companyConfig, persistSale, getSale, productsToSale, type LineSale, type Payment } from '../sales/sales.service';

/** Data de hoje no fuso horário configurado (AAAA-MM-DD). */
export const today = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: env.TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// ---------------------------------------------------------------- menu do dia
export function dailyMenu(date: string) {
    return query(
        `SELECT m.id, m.product_id, m.special_price, m.highlight, m.sort_order, p.name, p.icon, p.description, p.sale_price, p.unidade,
                p.available, p.active, COALESCE(m.special_price, p.sale_price) AS price, c.name AS category, c.icon AS category_icon
         FROM daily_menu m JOIN products p ON p.id = m.product_id LEFT JOIN categories c ON c.id = p.category_id
         WHERE m.date = $1 ORDER BY m.highlight DESC, m.sort_order, p.name`,
        [date],
    );
}

export async function setDailyMenu(
    companyId: number,
    date: string,
    items: { product_id: number; special_price: number | null; highlight: boolean }[],
) {
    await transaction(async () => {
        await query('DELETE FROM daily_menu WHERE date = $1', [date]);
        let sort_order = 0;
        for (const i of items) {
            if (!(await um('SELECT 1 FROM products WHERE id = $1 AND active', [i.product_id])))
                throw notFound(`Prato ${i.product_id} não encontrado.`);
            await query(
                `INSERT INTO daily_menu (company_id, date, product_id, special_price, highlight, sort_order) VALUES ($1,$2,$3,$4,$5,$6)`,
                [companyId, date, i.product_id, i.special_price, i.highlight, sort_order++],
            );
        }
    });
    return dailyMenu(date);
}

/** Copia o menu de outro dia (ex.: de ontem) para a data indicada. */
export async function copyMenu(companyId: number, from: string, to: string) {
    const origin = await query<{ product_id: number; special_price: number | null; highlight: boolean }>(
        'SELECT product_id, special_price, highlight FROM daily_menu WHERE date = $1 ORDER BY sort_order',
        [from],
    );
    if (!origin.length) throw badRequest('Não há menu nesse dia para copiar.');
    return setDailyMenu(companyId, to, origin);
}

// ---------------------------------------------------------------- pedidos
export interface NewOneOrder {
    type: 'mesa' | 'levar' | 'entrega';
    mesa: string;
    customer_id: number | null;
    customer_name: string;
    phone: string;
    address: string;
    obs: string;
    items: { product_id: number; qty: number; obs: string }[];
}

/** Cria o pedido com os preços de hoje (o preço especial do menu do dia, se houver). */
export async function createOrder(companyId: number, d: NewOneOrder, origin: 'balcao' | 'online', uid: number | null) {
    if (d.type === 'mesa' && !d.mesa) throw badRequest('Indique o número da mesa.', { mesa: 'Obrigatório.' });
    if (d.type === 'entrega' && !d.address) throw badRequest('Indique o endereço de entrega.', { address: 'Obrigatório.' });
    return transaction(async (c) => {
        const ids = [...new Set(d.items.map((i) => i.product_id))];
        const prods = await query<any>(
            `SELECT p.id, p.name, p.icon, p.available, COALESCE(m.special_price, p.sale_price) AS price
             FROM products p LEFT JOIN daily_menu m ON m.product_id = p.id AND m.date = $2
             WHERE p.id = ANY($1) AND p.active`,
            [ids, today()],
        );
        const mapa = new Map(prods.map((p) => [p.id, p]));
        const lines = d.items.map((i) => {
            const p = mapa.get(i.product_id);
            if (!p) throw notFound('Um dos pratos já não está no cardápio. Actualize a página.');
            if (!p.available) throw conflict(`"${p.name}" está esgotado hoje.`);
            return { ...i, name: p.name, icon: p.icon, price: p.price, total: r2(p.price * i.qty) };
        });
        const total = r2(lines.reduce((t, l) => t + l.total, 0));
        const number = await nextNumber(c, companyId, 'pedido');
        const {
            rows: [p],
        } = await c.query<{ id: number }>(
            `INSERT INTO orders (company_id, number, origin, type, mesa, customer_id, customer_name, phone, address, obs, total, user_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
            [companyId, number, origin, d.type, d.mesa, d.customer_id, d.customer_name, d.phone, d.address, d.obs, total, uid],
        );
        for (const l of lines)
            await c.query(
                `INSERT INTO order_items (company_id, order_id, product_id, name, icon, qty, unit_price, total, obs) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
                [companyId, p.id, l.product_id, l.name, l.icon, l.qty, l.price, l.total, l.obs],
            );
        return p.id;
    });
}

export async function getOrder(id: number) {
    const p = await um(
        `SELECT p.*, u.name AS attendant, (p.sale_id IS NOT NULL) AS paid FROM orders p
        LEFT JOIN users u ON u.id = p.user_id WHERE p.id = $1`,
        [id],
    );
    if (!p) throw notFound('Pedido não encontrado.');
    p.items = await query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [id]);
    return p;
}

/** Pedidos em curso (quadro e cozinha), ou o histórico de um dia. */
export async function listOrders(f: { active_ones?: boolean; date?: string; customer_id?: number }) {
    const orders = await query(
        `SELECT p.*, (p.sale_id IS NOT NULL) AS paid, u.name AS attendant,
                EXTRACT(EPOCH FROM (now() - p.created_at))::int / 60 AS minutes
         FROM orders p LEFT JOIN users u ON u.id = p.user_id
         WHERE ($1::int IS NULL OR p.customer_id = $1)
           AND (CASE WHEN $2 THEN p.status <> 'cancelado' AND NOT (p.status = 'entregue' AND p.sale_id IS NOT NULL)
                     ELSE ($3::date IS NULL OR p.created_at::date = $3::date) END)
         ORDER BY p.created_at ${f.active_ones ? 'ASC' : 'DESC'} LIMIT 300`,
        [f.customer_id ?? null, !!f.active_ones, f.date ?? null],
    );
    if (!orders.length) return [];
    const items = await query('SELECT * FROM order_items WHERE order_id = ANY($1) ORDER BY id', [orders.map((p) => p.id)]);
    return orders.map((p) => ({ ...p, items: items.filter((i) => i.order_id === p.id) }));
}

const NEXT_ONE: Record<string, string[]> = {
    novo: ['preparacao', 'pronto', 'entregue'],
    preparacao: ['pronto', 'entregue'],
    pronto: ['entregue', 'preparacao'],
    entregue: ['pronto'],
};

export async function changeStatus(id: number, status: string) {
    const p = await um<{ status: string }>('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!p) throw notFound('Pedido não encontrado.');
    if (!(NEXT_ONE[p.status] || []).includes(status)) throw conflict(`Não é possível passar de "${p.status}" para "${status}".`);
    await query('UPDATE orders SET status = $1, updated_at = now() WHERE id = $2', [status, id]);
    return getOrder(id);
}

export async function cancelOrder(id: number, reason: string, soSeNewOne = false) {
    const p = await um<{ status: string; sale_id: number | null }>('SELECT status, sale_id FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (!p) throw notFound('Pedido não encontrado.');
    if (p.sale_id) throw conflict('Este pedido já foi cobrado. Cancele a venda em "Vendas feitas".');
    if (p.status === 'cancelado') throw conflict('Este pedido já foi cancelado.');
    if (soSeNewOne && p.status !== 'novo') throw conflict('A cozinha já começou o seu pedido. Fale com o restaurante.');
    await query(`UPDATE orders SET status = 'cancelado', cancel_reason = $1, updated_at = now() WHERE id = $2`, [reason, id]);
    return getOrder(id);
}

/** Cobrar: transforma o pedido numa venda (com caixa, troco, crédito, recibo e relatórios). */
export async function chargeOrder(s: Session, id: number, payments: Payment[], discount: number) {
    const saleId = await transaction(async (c) => {
        const p = await um<any>('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id], c);
        if (!p) throw notFound('Pedido não encontrado.');
        if (p.status === 'cancelado') throw conflict('Este pedido foi cancelado.');
        if (p.sale_id) throw conflict('Este pedido já foi cobrado.');
        const items = await query<any>('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id', [id], c);
        const products = await productsToSale(
            c,
            s.eid,
            items.map((i) => i.product_id),
        );
        const lines: LineSale[] = items.map((i) => {
            const pr = products.get(i.product_id)!;
            return {
                product_id: i.product_id,
                name: i.name,
                mode: 'unidade',
                sale_unit: pr.unidade,
                sale_qty: i.qty,
                quantity: i.qty,
                unit_price: i.unit_price,
                total: i.total,
                unit_cost: pr.cost_price,
            };
        });
        const vid = await persistSale(c, s, await companyConfig(c, s.eid), {
            lines,
            products,
            takeOutStock: true,
            customer_id: p.customer_id,
            discount,
            payments,
            obs: `Pedido nº ${p.number}${p.mesa ? ` · mesa ${p.mesa}` : ''}`,
        });
        await c.query('UPDATE sales SET order_id = $1 WHERE id = $2', [id, vid]);
        await c.query('UPDATE orders SET sale_id = $1, updated_at = now() WHERE id = $2', [vid, id]);
        return vid;
    });
    return getSale(s, saleId);
}
