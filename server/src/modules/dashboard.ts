// server/src/modules/dashboard.ts — /dashboard: earnings for the day, month, quarter and year, indicators and charts of the Home screen.
// Fair comparison: each period is compared with the previous period UP TO THE SAME POINT
// (e.g. days 1 to 23 of this month against days 1 to 23 of last month). Dates use the store time zone.
import { localDay, today, todayPlus, q, q1 } from '../db/database';
import { isManager, Routes, type Session } from '../http/router';
import { r2 } from '../shared/validation';

const PROFIT = `v.total - CASE WHEN v.vat_added = 1 THEN v.vat_amount ELSE 0 END - v.total_cost`;

/** Moves a date back n months (keeping the day, or the last day of the month). */
function minusMonths(d: Date, n: number) {
    const r = new Date(d);
    const day = r.getDate();
    r.setDate(1);
    r.setMonth(r.getMonth() - n);
    r.setDate(Math.min(day, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate()));
    return r;
}

export async function dashboard(s: Session) {
    const manager = isManager(s);
    const userId = manager ? null : s.userId;   // an operator only sees their own sales
    const companyId = s.companyId;
    const filter = `v.company_id = ? AND v.status = 'completed' AND (? IS NULL OR v.user_id = ?)`;
    const P = [companyId, userId, userId];

    const now = new Date();
    const start = {
        day: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
        month: new Date(now.getFullYear(), now.getMonth(), 1),
        quarter: new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1),
        year: new Date(now.getFullYear(), 0, 1),
    };
    const back = {
        day: (d: Date) => { const r = new Date(d); r.setDate(r.getDate() - 1); return r; },
        month: (d: Date) => minusMonths(d, 1),
        quarter: (d: Date) => minusMonths(d, 3),
        year: (d: Date) => minusMonths(d, 12),
    };
    const sum = async (from: Date, to: Date) => (await q1<{ sales: number; revenue: number; profit: number }>(
        `SELECT COUNT(*) AS sales, COALESCE(SUM(v.total), 0) AS revenue, COALESCE(SUM(${PROFIT}), 0) AS profit
         FROM sales v WHERE ${filter} AND v.created_at >= ? AND v.created_at <= ?`, ...P, from.toISOString(), to.toISOString()))!;

    const change = (a: number, b: number) => (b > 0 ? r2(((a - b) / b) * 100) : a > 0 ? 100 : 0);
    const earnings: Record<string, unknown> = {};
    for (const k of ['day', 'month', 'quarter', 'year'] as const) {
        const cur = await sum(start[k], now);
        const ant = await sum(back[k](start[k]), back[k](now));
        earnings[k] = {
            start: localDay(start[k]),
            revenue: r2(cur.revenue),
            profit: manager ? r2(cur.profit) : null,
            margin: manager && cur.revenue > 0 ? r2((cur.profit / cur.revenue) * 100) : null,
            sales: cur.sales,
            ticket: cur.sales ? r2(cur.revenue / cur.sales) : 0,
            previous: { revenue: r2(ant.revenue), profit: manager ? r2(ant.profit) : null, sales: ant.sales },
            revenue_change: change(cur.revenue, ant.revenue),
            profit_change: manager ? change(cur.profit, ant.profit) : null,
        };
    }

    // last 30 days, day by day
    const desde30 = todayPlus(-29);
    const byDay = new Map((await q<{ day: string; revenue: number; profit: number; sales: number }>(
        `SELECT local_day(v.created_at) AS day, SUM(v.total) AS revenue, SUM(${PROFIT}) AS profit, COUNT(*) AS sales
         FROM sales v WHERE ${filter} AND v.created_at >= ? GROUP BY 1`, ...P, new Date(`${desde30}T00:00:00`).toISOString())).map((l) => [l.day, l]));
    const days = [];
    for (let i = 29; i >= 0; i--) {
        const day = todayPlus(-i);
        const l = byDay.get(day);
        days.push({ day, revenue: l?.revenue ?? 0, profit: l?.profit ?? 0, sales: l?.sales ?? 0 });
    }

    // months of this year
    const year = now.getFullYear();
    const byMonth = new Map((await q<{ month: string; revenue: number; profit: number; sales: number }>(
        `SELECT local_month(v.created_at) AS month, SUM(v.total) AS revenue, SUM(${PROFIT}) AS profit, COUNT(*) AS sales
         FROM sales v WHERE ${filter} AND v.created_at >= ? GROUP BY 1`, ...P, start.year.toISOString())).map((l) => [l.month, l]));
    const months = Array.from({ length: 12 }, (_, m) => {
        const month = `${year}-${String(m + 1).padStart(2, '0')}`;
        const l = byMonth.get(month);
        return { month, revenue: l?.revenue ?? 0, profit: l?.profit ?? 0, sales: l?.sales ?? 0 };
    });

    const thisMonth = `${filter} AND v.created_at >= ?`;
    const PM = [...P, start.month.toISOString()];

    // how much was sold in each unit: un, kg, boxes, bales…
    const units = await q(`SELECT vi.sale_unit AS unit, SUM(vi.sale_qty) AS quantity, SUM(vi.total) AS total, COUNT(DISTINCT vi.product_id) AS products
        FROM sale_items vi JOIN sales v ON v.id = vi.sale_id WHERE ${thisMonth} GROUP BY vi.sale_unit ORDER BY total DESC`, ...PM);

    const top = await q(`SELECT vi.product_id, MAX(vi.name) AS name, p.unit, SUM(vi.quantity) AS quantity, SUM(vi.total) AS total,
                          SUM(vi.total - vi.quantity * vi.unit_cost) AS profit
        FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
        WHERE ${thisMonth} GROUP BY vi.product_id, p.unit ORDER BY total DESC LIMIT 8`, ...PM);

    const methods = await q(`SELECT vp.method, SUM(vp.amount) AS total FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
        WHERE ${thisMonth} GROUP BY vp.method ORDER BY total DESC`, ...PM);

    const categories = await q(`SELECT COALESCE(c.name, 'Sem categoria') AS name, COALESCE(c.color, '#94a3b8') AS color, SUM(vi.total) AS total
        FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
        LEFT JOIN categories c ON c.id = p.category_id WHERE ${thisMonth} GROUP BY c.name, c.color ORDER BY total DESC LIMIT 8`, ...PM);

    const sellers = manager ? await q(`SELECT u.name, COUNT(v.id) AS sales, SUM(v.total) AS total FROM sales v JOIN users u ON u.id = v.user_id
        WHERE ${thisMonth} GROUP BY u.name ORDER BY total DESC`, ...PM) : [];

    const customers = await q1(`SELECT (SELECT COUNT(*) FROM customers WHERE company_id = ? AND active = 1) AS total,
            (SELECT COUNT(*) FROM customers WHERE company_id = ? AND created_at >= ?) AS new_this_month,
            (SELECT COUNT(DISTINCT customer_id) FROM sales v WHERE ${thisMonth} AND customer_id IS NOT NULL) AS bought_this_month`,
        companyId, companyId, start.month.toISOString(), ...PM);

    const stock = manager ? await q1(`SELECT COUNT(CASE WHEN active = 1 THEN 1 END) AS products,
            COUNT(CASE WHEN active = 1 AND tracks_stock = 1 AND stock <= min_stock THEN 1 END) AS low,
            COALESCE(SUM(CASE WHEN active = 1 AND tracks_stock = 1 THEN GREATEST(stock, 0) * cost_price END), 0) AS cost_value,
            COALESCE(SUM(CASE WHEN active = 1 AND tracks_stock = 1 THEN GREATEST(stock, 0) * sale_price END), 0) AS sale_value
        FROM products WHERE company_id = ?`, companyId) : null;

    const low_stock = await q(`SELECT id, name, unit, stock, min_stock FROM products
        WHERE company_id = ? AND active = 1 AND tracks_stock = 1 AND stock <= min_stock
        ORDER BY stock - min_stock, name LIMIT 8`, companyId);

    const h = today();
    const quotes = await q1<any>(`SELECT COUNT(CASE WHEN status = 'open' AND valid_until >= ? THEN 1 END) AS open_quotes,
            COALESCE(SUM(CASE WHEN status = 'open' AND valid_until >= ? THEN total END), 0) AS open_quotes_value,
            COUNT(CASE WHEN created_at >= ? THEN 1 END) AS quotes_this_month,
            COUNT(CASE WHEN created_at >= ? AND status = 'converted' THEN 1 END) AS converted_this_month
        FROM quotes WHERE company_id = ?`, h, h, start.month.toISOString(), start.month.toISOString(), companyId)!;
    quotes.conversion_rate = quotes.quotes_this_month ? r2((quotes.converted_this_month / quotes.quotes_this_month) * 100) : 0;

    const operations = await q1<any>(`SELECT (SELECT COUNT(*) FROM reservations WHERE company_id = ? AND status = 'active') AS active_reservations,
            (SELECT COALESCE(SUM(total - down_payment), 0) FROM reservations WHERE company_id = ? AND status = 'active') AS reservations_outstanding,
            (SELECT COALESCE(SUM(amount - amount_paid), 0) FROM receivables WHERE company_id = ? AND status = 'open') AS receivable_open,
            (SELECT COALESCE(SUM(amount - amount_paid), 0) FROM receivables WHERE company_id = ? AND status = 'open' AND due_date < ?) AS receivable_overdue,
            (SELECT COALESCE(SUM(amount), 0) FROM payables WHERE company_id = ? AND status = 'open' AND due_date <= ?) AS payable_this_week,
            (SELECT COUNT(*) FROM purchases WHERE company_id = ? AND status = 'ordered') AS purchases_pending,
            (SELECT id FROM cash_registers WHERE company_id = ? AND user_id = ? AND status = 'open') AS my_cash_register`,
        companyId, companyId, companyId, companyId, h, companyId, todayPlus(7), companyId, companyId, s.userId)!;
    if (!manager) { operations.receivable_open = null; operations.receivable_overdue = null; operations.payable_this_week = null; }

    return { manager, earnings, days, months, units, top, methods, categories, sellers, customers, stock, low_stock, pharmacy: null,
        quotes, restaurant: null, operations };
}

new Routes('/dashboard').get('/', async (req) => await dashboard(req.session));
