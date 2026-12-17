// modules/painel/painel.service.ts — dashboard: ganhos do dia, mês, trimestre e ano, KPIs e gráficos.
// Comparação justa: cada período compara com o período anterior ATÉ À MESMA ALTURA
// (ex.: dia 1 a 23 deste mês contra dia 1 a 23 do mês passado).
import { query, um } from '../../db/connection';
import { isManager, type Session } from '../../middleware/auth';
import { r2 } from '../../shared/utils/validation';
import { configFull } from '../company/defaults';

export async function dashboard(s: Session) {
    const manager = isManager(s);
    const uid = manager ? null : s.uid; // o operador vê só as suas vendas
    const P = [s.eid, uid];
    const filter = `v.company_id = $1 AND v.status = 'concluida' AND ($2::int IS NULL OR v.user_id = $2)`;

    const periods = await query<{
        k: string;
        sales: number;
        revenue: number;
        profit: number;
        sales_prev: number;
        revenue_prev: number;
        profit_prev: number;
        home: string;
    }>(
        `SELECT per.k, to_char(i.ini, 'YYYY-MM-DD') AS home,
                cur.sales, cur.revenue, cur.profit, prev.sales AS sales_prev, prev.revenue AS revenue_prev, prev.profit AS profit_prev
         FROM (VALUES (1, 'dia', 'day', '1 day'), (2, 'mes', 'month', '1 month'), (3, 'trimestre', 'quarter', '3 months'), (4, 'ano', 'year', '1 year'))
              AS per(sort_order, k, unidade, interval)
         CROSS JOIN LATERAL (SELECT date_trunc(per.unidade, now()) AS ini) i
         CROSS JOIN LATERAL (SELECT COUNT(*) AS sales, COALESCE(SUM(v.total),0) AS revenue, COALESCE(SUM(v.total - CASE WHEN v.vat_added THEN v.vat_amount ELSE 0 END - v.total_cost),0) AS profit
                             FROM sales v WHERE ${filter} AND v.created_at >= i.ini AND v.created_at <= now()) cur
         CROSS JOIN LATERAL (SELECT COUNT(*) AS sales, COALESCE(SUM(v.total),0) AS revenue, COALESCE(SUM(v.total - CASE WHEN v.vat_added THEN v.vat_amount ELSE 0 END - v.total_cost),0) AS profit
                             FROM sales v WHERE ${filter} AND v.created_at >= i.ini - per.interval::interval
                               AND v.created_at <= now() - per.interval::interval) prev
         ORDER BY per.sort_order`,
        P,
    );

    const variation = (a: number, b: number) => (b > 0 ? r2(((a - b) / b) * 100) : a > 0 ? 100 : 0);
    const earnings = Object.fromEntries(
        periods.map((p) => [
            p.k,
            {
                home: p.home,
                revenue: r2(p.revenue),
                profit: manager ? r2(p.profit) : null,
                margin: manager && p.revenue > 0 ? r2((p.profit / p.revenue) * 100) : null,
                sales: p.sales,
                ticket: p.sales ? r2(p.revenue / p.sales) : 0,
                previous: { revenue: r2(p.revenue_prev), profit: manager ? r2(p.profit_prev) : null, sales: p.sales_prev },
                variation_revenue: variation(p.revenue, p.revenue_prev),
                variation_profit: manager ? variation(p.profit, p.profit_prev) : null,
            },
        ]),
    );

    const days = await query(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(SUM(v.total),0) AS revenue,
                COALESCE(SUM(v.total - CASE WHEN v.vat_added THEN v.vat_amount ELSE 0 END - v.total_cost),0) AS profit, COUNT(v.id) AS sales
         FROM generate_series(CURRENT_DATE - 29, CURRENT_DATE, interval '1 day') d
         LEFT JOIN sales v ON ${filter} AND v.created_at >= d AND v.created_at < d + interval '1 day'
         GROUP BY d ORDER BY d`,
        P,
    );

    const months = await query(
        `SELECT to_char(m, 'YYYY-MM') AS month, COALESCE(SUM(v.total),0) AS revenue, COALESCE(SUM(v.total - CASE WHEN v.vat_added THEN v.vat_amount ELSE 0 END - v.total_cost),0) AS profit, COUNT(v.id) AS sales
         FROM generate_series(date_trunc('year', now()), date_trunc('year', now()) + interval '11 months', interval '1 month') m
         LEFT JOIN sales v ON ${filter} AND v.created_at >= m AND v.created_at < m + interval '1 month'
         GROUP BY m ORDER BY m`,
        P,
    );

    const doMonth = `${filter} AND v.created_at >= date_trunc('month', now())`;

    // Quanto se vendeu em cada unidade: kg, m, sacos (ferragem) / comprimidos, caixas (farmácia)
    const units = await query(
        `SELECT vi.sale_unit AS unidade, SUM(vi.sale_qty) AS quantity, SUM(vi.total) AS total, COUNT(DISTINCT vi.product_id) AS products
         FROM sale_items vi JOIN sales v ON v.id = vi.sale_id WHERE ${doMonth}
         GROUP BY vi.sale_unit ORDER BY total DESC`,
        P,
    );

    const top = await query(
        `SELECT vi.product_id, MAX(vi.name) AS name, p.unidade, SUM(vi.quantity) AS quantity, SUM(vi.total) AS total,
                SUM(vi.total - vi.quantity * vi.unit_cost) AS profit
         FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
         WHERE ${doMonth} GROUP BY vi.product_id, p.unidade ORDER BY total DESC LIMIT 8`,
        P,
    );

    const methods = await query(
        `SELECT vp.method, SUM(vp.value) AS total FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
         WHERE ${doMonth} GROUP BY vp.method ORDER BY total DESC`,
        P,
    );

    const categories = await query(
        `SELECT COALESCE(c.name, 'Sem categoria') AS name, COALESCE(c.color, '#94a3b8') AS color, SUM(vi.total) AS total
         FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
         LEFT JOIN categories c ON c.id = p.category_id WHERE ${doMonth}
         GROUP BY c.name, c.color ORDER BY total DESC LIMIT 8`,
        P,
    );

    const sellers = manager
        ? await query(
              `SELECT u.name, COUNT(v.id) AS sales, SUM(v.total) AS total FROM sales v JOIN users u ON u.id = v.user_id
         WHERE ${doMonth} GROUP BY u.name ORDER BY total DESC`,
              P,
          )
        : [];

    const customers = await um(
        `SELECT (SELECT COUNT(*) FROM customers WHERE company_id = $1 AND active) AS total,
                (SELECT COUNT(*) FROM customers WHERE company_id = $1 AND created_at >= date_trunc('month', now())) AS new_this_month,
                (SELECT COUNT(DISTINCT customer_id) FROM sales v WHERE ${doMonth} AND customer_id IS NOT NULL) AS bought_this_month`,
        P,
    );

    const stock = manager
        ? await um(
              `SELECT COUNT(*) FILTER (WHERE active) AS products,
                COUNT(*) FILTER (WHERE active AND track_stock AND stock <= min_stock) AS low,
                COALESCE(SUM(GREATEST(stock,0) * cost_price) FILTER (WHERE active AND track_stock),0) AS cost_value,
                COALESCE(SUM(GREATEST(stock,0) * sale_price) FILTER (WHERE active AND track_stock),0) AS sale_value
         FROM products WHERE company_id = $1`,
              [s.eid],
          )
        : null;

    const low_stock = await query(
        `SELECT id, name, unidade, stock, min_stock FROM products
         WHERE company_id = $1 AND active AND track_stock AND stock <= min_stock
         ORDER BY stock - min_stock, name LIMIT 8`,
        [s.eid],
    );

    // --------------------------------------------- indicadores próprios de cada negócio
    let pharmacy = null,
        hardware = null;
    if (s.type === 'farmacia') {
        const { config } = (await um('SELECT config FROM companies WHERE id = $1', [s.eid]))!;
        const alert_days = configFull(config).expiry_alert_days;
        pharmacy = {
            alert_days,
            ...(await um(
                `SELECT COUNT(*) FILTER (WHERE expiry < CURRENT_DATE) AS expired_batches,
                        COALESCE(SUM(l.quantity * p.cost_price) FILTER (WHERE expiry < CURRENT_DATE),0) AS expired_value,
                        COUNT(*) FILTER (WHERE expiry >= CURRENT_DATE AND expiry <= CURRENT_DATE + $2::int) AS expiring_batches,
                        COALESCE(SUM(l.quantity * p.cost_price) FILTER (WHERE expiry >= CURRENT_DATE AND expiry <= CURRENT_DATE + $2::int),0) AS expiring_value
                 FROM batches l JOIN products p ON p.id = l.product_id WHERE l.company_id = $1 AND l.quantity > 0`,
                [s.eid, alert_days],
            )),
            prescriptions_this_month: (await um(`SELECT COUNT(*) AS n FROM sales v WHERE ${doMonth} AND v.prescription_number <> ''`, P))!
                .n,
            upcoming_expiries: await query(
                `SELECT l.id, l.number, l.expiry, l.quantity, p.name, p.unidade, (l.expiry - CURRENT_DATE) AS days
                 FROM batches l JOIN products p ON p.id = l.product_id
                 WHERE l.company_id = $1 AND l.quantity > 0 AND l.expiry <= CURRENT_DATE + $2::int
                 ORDER BY l.expiry LIMIT 8`,
                [s.eid, alert_days],
            ),
        };
    }
    {
        hardware = await um(
            `SELECT COUNT(*) FILTER (WHERE status = 'aberto' AND expiry >= CURRENT_DATE) AS open_quotes,
                    COALESCE(SUM(total) FILTER (WHERE status = 'aberto' AND expiry >= CURRENT_DATE),0) AS quotes_value,
                    COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now())) AS quotes_this_month,
                    COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now()) AND status = 'convertido') AS converted_this_month
             FROM quotes WHERE company_id = $1`,
            [s.eid],
        );
        hardware!.conversion_rate = hardware!.quotes_this_month
            ? r2((hardware!.converted_this_month / hardware!.quotes_this_month) * 100)
            : 0;
    }

    // restaurante: pedidos de hoje, por estado, ticket médio e pratos mais pedidos
    let restaurant = null;
    if (s.type === 'restaurante') {
        restaurant = {
            ...(await um(
                `SELECT COUNT(*) FILTER (WHERE status <> 'cancelado') AS orders_today,
                        COUNT(*) FILTER (WHERE origin = 'online' AND status <> 'cancelado') AS online_today,
                        COUNT(*) FILTER (WHERE status = 'novo') AS new_ones,
                        COUNT(*) FILTER (WHERE status = 'preparacao') AS at_preparation,
                        COUNT(*) FILTER (WHERE status = 'pronto') AS ready,
                        COUNT(*) FILTER (WHERE status = 'entregue' AND sale_id IS NULL) AS by_charge,
                        COALESCE(SUM(total) FILTER (WHERE status <> 'cancelado'),0) AS value_today,
                        COALESCE(AVG(total) FILTER (WHERE status <> 'cancelado'),0) AS ticket_average,
                        COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at - created_at)) / 60) FILTER (WHERE status IN ('pronto','entregue')),0) AS minutes_average
                 FROM orders WHERE company_id = $1 AND created_at::date = CURRENT_DATE`,
                [s.eid],
            )),
            dishes_today: await query(
                `SELECT i.name, MAX(i.icon) AS icon, SUM(i.qty) AS qty, SUM(i.total) AS total FROM order_items i JOIN orders p ON p.id = i.order_id
                 WHERE p.company_id = $1 AND p.created_at::date = CURRENT_DATE AND p.status <> 'cancelado'
                 GROUP BY i.name ORDER BY SUM(i.qty) DESC LIMIT 8`,
                [s.eid],
            ),
        };
    }

    const operation = await um(
        `SELECT (SELECT COUNT(*) FROM reservations WHERE company_id = $1 AND status = 'ativa') AS active_reservations,
                (SELECT COALESCE(SUM(total - sinal),0) FROM reservations WHERE company_id = $1 AND status = 'ativa') AS reservations_to_collect,
                (SELECT COALESCE(SUM(value - amount_paid),0) FROM receivables WHERE company_id = $1 AND status = 'aberta') AS open_receivables,
                (SELECT COALESCE(SUM(value - amount_paid),0) FROM receivables WHERE company_id = $1 AND status = 'aberta' AND due_date < CURRENT_DATE) AS overdue_receivables,
                (SELECT COALESCE(SUM(value),0) FROM payables WHERE company_id = $1 AND status = 'aberta' AND due_date <= CURRENT_DATE + 7) AS payables_this_week,
                (SELECT COUNT(*) FROM purchases WHERE company_id = $1 AND status = 'encomendada') AS purchases_to_receive,
                (SELECT id FROM cash_registers WHERE company_id = $1 AND user_id = $2 AND status = 'aberto') AS my_cash_register`,
        [s.eid, s.uid],
    );
    if (!manager && operation) {
        operation.open_receivables = null;
        operation.overdue_receivables = null;
        operation.payables_this_week = null;
    }

    return {
        manager,
        earnings,
        days,
        months,
        units,
        top,
        methods,
        categories,
        sellers,
        customers,
        stock,
        low_stock,
        farmacia: pharmacy,
        quotes: hardware,
        restaurante: restaurant,
        operation,
    };
}
