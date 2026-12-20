// modules/reports/analysis.service.ts — análise de vendas: mais e menos vendidos, nunca vendidos, parados, categorias,
// horas de movimento, produtos levados juntos e recomendações.
// Os valores por produto usam a mesma conta do relatório "Vendas por produto" (antes do desconto no total da venda).
import { query, um } from '../../db/connection';
import { addUpDays, daysBetween } from '../../shared/utils/dates';
import { r2, r3 } from '../../shared/utils/validation';
import type { Session } from '../../middleware/auth';

const LIST = 200; // linhas por lista (os totais contam sempre tudo)
const TOP = 10;
const TOP_CATEGORIES = 8;

export interface ProductLine {
    id: number;
    name: string;
    category: string;
    unidade: string;
    active: boolean;
    track_stock: boolean;
    stock: number;
    min_stock: number;
    stuck: number; // dinheiro parado: stock × custo
    created: string;
    last_sale: string | null;
    times: number; // em quantas vendas apareceu
    quantity: number;
    total: number;
    profit: number;
    margin: number | null; // null = sem custo registado: a margem seria falsa
    previous: number; // vendido no período anterior
    change: number;
}

export interface Advice {
    kind: 'restock' | 'promote' | 'low_margin' | 'no_cost' | 'never' | 'idle' | 'falling' | 'combo' | 'weak_day' | 'peak';
    names?: string[];
    count?: number;
    value?: number;
    weekday?: number; // 1 = segunda … 7 = domingo
    hour?: number;
}

interface Pair {
    a: string;
    b: string;
    times: number;
    share: number; // % das vendas do menos vendido dos dois em que o outro também vai
}
interface Heat {
    weekday: number;
    hour: number;
    sales: number;
    total: number;
}

/** Por dia até um mês, por semana até meio ano, depois por mês: o gráfico fica sempre legível. */
export const bucketFor = (days: number): 'day' | 'week' | 'month' => (days <= 31 ? 'day' : days <= 182 ? 'week' : 'month');

/** Classes ABC: A = os que fazem os primeiros 80% das vendas, B = até 95%, C = o resto. */
export function classesAbc(totals: number[]) {
    const sum = totals.reduce((a, b) => a + b, 0);
    const out = { A: { products: 0, total: 0 }, B: { products: 0, total: 0 }, C: { products: 0, total: 0 } };
    let before = 0;
    for (const t of [...totals].sort((a, b) => b - a)) {
        const c = out[before < sum * 0.8 ? 'A' : before < sum * 0.95 ? 'B' : 'C'];
        c.products++;
        c.total = r2(c.total + t);
        before += t;
    }
    return out;
}

/** Conselhos tirados das vendas. Só aparecem quando há vendas suficientes para dizer alguma coisa. */
export function recommend(d: {
    sold: ProductLine[];
    never: ProductLine[];
    idle: ProductLine[];
    falling: ProductLine[];
    pairs: Pair[];
    heat: Heat[];
    from: string;
    until: string;
    sales: number;
}): Advice[] {
    const out: Advice[] = [];
    const names = (l: ProductLine[]) => l.slice(0, 3).map((p) => p.name);
    const add = (kind: Advice['kind'], l: ProductLine[], value?: number) => {
        if (l.length) out.push({ kind, names: names(l), count: l.length, value });
    };
    const days = daysBetween(d.from, d.until) + 1;
    const enough = d.sales >= 20;
    const top = d.sold.slice(0, 20).filter((p) => p.active);

    // o stock não chega para mais 7 dias ao ritmo do período (ou já está no mínimo)
    add(
        'restock',
        top.filter((p) => p.track_stock && (p.stock <= p.min_stock || p.stock < (p.quantity / days) * 7)),
    );
    if (enough) {
        const sellers = d.sold.filter((p) => p.active);
        const middle = sellers[Math.floor(sellers.length / 2)]?.total ?? 0;
        // dão boa margem mas saem pouco: vale a pena mostrá-los mais
        add(
            'promote',
            sellers
                .filter((p) => p.total < middle && p.margin !== null && p.margin >= 40 && (!p.track_stock || p.stock > 0))
                .sort((a, b) => b.margin! - a.margin!),
        );
        add(
            'low_margin',
            top.filter((p) => p.margin !== null && p.margin < 10),
        );
        add(
            'falling',
            d.falling.filter((p) => p.active && p.previous >= 1 && p.change <= -p.previous * 0.5),
        );
    }
    add(
        'no_cost',
        top.filter((p) => p.margin === null),
    );
    const stuck = (l: ProductLine[]) => r2(l.reduce((s, p) => s + p.stuck, 0));
    // os registados há pouco ainda não tiveram tempo de vender
    const old = d.never.filter((p) => daysBetween(p.created, d.until) >= 30);
    add('never', old, stuck(old));
    add('idle', d.idle, stuck(d.idle));

    const pair = d.pairs.find((p) => p.times >= 5 && p.share >= 30);
    if (pair) out.push({ kind: 'combo', names: [pair.a, pair.b], count: pair.times, value: pair.share });

    if (enough && d.heat.length) {
        const best = d.heat.reduce((a, b) => (b.sales > a.sales ? b : a));
        out.push({ kind: 'peak', weekday: best.weekday, hour: best.hour, count: best.sales });
    }
    if (enough && days >= 28) {
        // média por dia da semana, só entre os dias em que a loja costuma vender
        const first = new Date(`${d.from}T00:00:00Z`).getUTCDay() || 7;
        const average = [1, 2, 3, 4, 5, 6, 7]
            .map((w) => {
                const offset = (w - first + 7) % 7;
                const n = Math.floor((days - 1 - offset) / 7) + 1;
                return { w, avg: d.heat.filter((h) => h.weekday === w).reduce((s, h) => s + h.total, 0) / n };
            })
            .filter((x) => x.avg > 0);
        if (average.length >= 3) {
            const mean = average.reduce((s, x) => s + x.avg, 0) / average.length;
            const weak = average.reduce((a, b) => (b.avg < a.avg ? b : a));
            if (weak.avg < mean * 0.7) out.push({ kind: 'weak_day', weekday: weak.w, value: Math.round((1 - weak.avg / mean) * 100) });
        }
    }
    return out;
}

export async function analysis(s: Session, from: string, until: string) {
    const days = daysBetween(from, until) + 1;
    const prevFrom = addUpDays(from, -days);
    const unit = bucketFor(days);
    const IN = `v.company_id = $1 AND v.status = 'concluida' AND v.created_at >= $2::date AND v.created_at < $3::date + 1`;
    const P = [s.eid, from, until];

    const PROFIT = `v.total - CASE WHEN v.vat_added THEN v.vat_amount ELSE 0 END - v.total_cost`;
    const totals = (await um<Record<string, number>>(
        `SELECT COUNT(*) FILTER (WHERE v.created_at >= $2::date) AS sales,
                COALESCE(SUM(v.total) FILTER (WHERE v.created_at >= $2::date), 0) AS revenue,
                COALESCE(SUM(${PROFIT}) FILTER (WHERE v.created_at >= $2::date), 0) AS profit,
                COUNT(*) FILTER (WHERE v.created_at < $2::date) AS sales_prev,
                COALESCE(SUM(v.total) FILTER (WHERE v.created_at < $2::date), 0) AS revenue_prev,
                COALESCE(SUM(${PROFIT}) FILTER (WHERE v.created_at < $2::date), 0) AS profit_prev
         FROM sales v WHERE v.company_id = $1 AND v.status = 'concluida' AND v.created_at >= $4::date AND v.created_at < $3::date + 1`,
        [...P, prevFrom],
    ))!;
    const returned = (await um<{ total: number }>(
        `SELECT COALESCE(SUM(value), 0) AS total FROM sale_returns
         WHERE company_id = $1 AND created_at >= $2::date AND created_at < $3::date + 1`,
        P,
    ))!.total;

    const trend = await query(
        `SELECT to_char(GREATEST(b, $2::date), 'YYYY-MM-DD') AS day, COUNT(v.id) AS sales, COALESCE(SUM(v.total), 0) AS revenue,
                COALESCE(SUM(${PROFIT}), 0) AS profit
         FROM generate_series(date_trunc('${unit}', $2::date::timestamp), $3::date::timestamp, interval '1 ${unit}') b
         LEFT JOIN sales v ON ${IN} AND v.created_at >= b AND v.created_at < b + interval '1 ${unit}'
         GROUP BY b ORDER BY b`,
        P,
    );

    const heat = await query<Heat>(
        `SELECT EXTRACT(ISODOW FROM v.created_at)::int AS weekday, EXTRACT(HOUR FROM v.created_at)::int AS hour,
                COUNT(*)::int AS sales, SUM(v.total) AS total
         FROM sales v WHERE ${IN} GROUP BY 1, 2 ORDER BY 1, 2`,
        P,
    );

    // todos os produtos activos, e os desactivados que ainda venderam neste período ou no anterior
    const rows = await query<any>(
        `SELECT p.id, p.name, p.unidade, p.active, p.track_stock, p.stock, p.min_stock, p.cost_price,
                to_char(p.created_at, 'YYYY-MM-DD') AS created, COALESCE(c.name, 'Sem categoria') AS category,
                to_char(x.last_sale, 'YYYY-MM-DD') AS last_sale, COALESCE(x.times, 0) AS times, COALESCE(x.quantity, 0) AS quantity,
                COALESCE(x.total, 0) AS total, COALESCE(x.profit, 0) AS profit, COALESCE(x.no_cost, false) AS no_cost,
                COALESCE(x.previous, 0) AS previous
         FROM products p LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN (
             SELECT vi.product_id, MAX(v.created_at) AS last_sale,
                    COUNT(DISTINCT v.id) FILTER (WHERE v.created_at >= $2::date) AS times,
                    SUM(vi.quantity) FILTER (WHERE v.created_at >= $2::date) AS quantity,
                    SUM(vi.total) FILTER (WHERE v.created_at >= $2::date) AS total,
                    SUM(vi.total - vi.quantity * vi.unit_cost) FILTER (WHERE v.created_at >= $2::date) AS profit,
                    bool_or(vi.unit_cost <= 0) FILTER (WHERE v.created_at >= $2::date) AS no_cost,
                    SUM(vi.total) FILTER (WHERE v.created_at >= $4::date AND v.created_at < $2::date) AS previous
             FROM sale_items vi JOIN sales v ON v.id = vi.sale_id
             WHERE v.company_id = $1 AND v.status = 'concluida' AND v.created_at < $3::date + 1 GROUP BY vi.product_id
         ) x ON x.product_id = p.id
         WHERE p.company_id = $1 AND p.created_at < $3::date + 1 AND (p.active OR x.times > 0 OR x.previous > 0)`,
        [...P, prevFrom],
    );
    const all: ProductLine[] = rows.map(({ cost_price, no_cost, ...p }) => ({
        ...p,
        stuck: p.track_stock ? r2(Math.max(p.stock, 0) * cost_price) : 0,
        quantity: r3(p.quantity),
        total: r2(p.total),
        profit: r2(p.profit),
        margin: no_cost || p.total <= 0 ? null : r2((p.profit / p.total) * 100),
        previous: r2(p.previous),
        change: r2(p.total - p.previous),
    }));

    // dois produtos na mesma venda
    const pairRows = await query<{ a: number; b: number; times: number }>(
        `WITH i AS (SELECT DISTINCT vi.sale_id, vi.product_id FROM sale_items vi JOIN sales v ON v.id = vi.sale_id WHERE ${IN})
         SELECT x.product_id AS a, y.product_id AS b, COUNT(*)::int AS times
         FROM i x JOIN i y ON y.sale_id = x.sale_id AND y.product_id > x.product_id
         GROUP BY 1, 2 HAVING COUNT(*) >= 3 ORDER BY times DESC, a, b LIMIT 8`,
        P,
    );
    const byId = new Map(all.map((p) => [p.id, p]));
    const pairs: Pair[] = pairRows.map((r) => {
        const a = byId.get(r.a)!;
        const b = byId.get(r.b)!;
        return { a: a.name, b: b.name, times: r.times, share: Math.round((r.times / Math.min(a.times, b.times)) * 100) };
    });

    const by = (k: 'total' | 'quantity' | 'profit' | 'times') => (a: ProductLine, b: ProductLine) =>
        b[k] - a[k] || a.name.localeCompare(b.name);
    const sold = all.filter((p) => p.times > 0).sort(by('total'));
    const active = all.filter((p) => p.active);
    const byStuck = (a: ProductLine, b: ProductLine) => b.stuck - a.stuck || a.name.localeCompare(b.name);
    const never = active.filter((p) => !p.last_sale).sort(byStuck);
    const idle = active.filter((p) => p.last_sale && !p.times).sort(byStuck);
    const compared = totals.sales_prev > 0;
    const rising = compared ? all.filter((p) => p.change > 0).sort((a, b) => b.change - a.change) : [];
    const falling = compared ? all.filter((p) => p.change < 0).sort((a, b) => a.change - b.change) : [];

    const groups = new Map<string, { name: string; total: number; profit: number; products: number }>();
    for (const p of sold) {
        const g = groups.get(p.category) ?? { name: p.category, total: 0, profit: 0, products: 0 };
        g.total = r2(g.total + p.total);
        g.profit = r2(g.profit + p.profit);
        g.products++;
        groups.set(p.category, g);
    }
    const ranked = (k: 'total' | 'profit') => {
        const l = [...groups.values()].sort((a, b) => b[k] - a[k]);
        const rest = l.slice(TOP_CATEGORIES);
        if (rest.length < 2) return l;
        const sum = (f: 'total' | 'profit' | 'products') => r2(rest.reduce((t, g) => t + g[f], 0));
        return [...l.slice(0, TOP_CATEGORIES), { name: '', total: sum('total'), profit: sum('profit'), products: sum('products') }];
    };

    const list = (l: ProductLine[]) => ({ count: l.length, stuck: r2(l.reduce((t, p) => t + p.stuck, 0)), lines: l.slice(0, LIST) });
    const ticket = (v: number, n: number) => (n ? r2(v / n) : 0);
    return {
        from,
        until,
        days,
        unit,
        previous: { from: prevFrom, until: addUpDays(from, -1) },
        totals: {
            sales: totals.sales,
            revenue: r2(totals.revenue),
            profit: r2(totals.profit),
            ticket: ticket(totals.revenue, totals.sales),
            returned: r2(returned),
            products_sold: sold.length,
            products: active.length,
        },
        before: compared
            ? {
                  sales: totals.sales_prev,
                  revenue: r2(totals.revenue_prev),
                  profit: r2(totals.profit_prev),
                  ticket: ticket(totals.revenue_prev, totals.sales_prev),
              }
            : null,
        trend,
        heat,
        pairs,
        top: {
            total: sold.slice(0, TOP),
            quantity: [...sold].sort(by('quantity')).slice(0, TOP),
            profit: [...sold].sort(by('profit')).slice(0, TOP),
            times: [...sold].sort(by('times')).slice(0, TOP),
        },
        categories: { total: ranked('total'), profit: ranked('profit'), sum: r2(sold.reduce((t, p) => t + p.total, 0)) },
        abc: classesAbc(sold.map((p) => p.total)),
        lists: {
            sold: list(sold),
            low: list([...sold].filter((p) => p.active).reverse()),
            never: list(never),
            idle: list(idle),
            rising: list(rising),
            falling: list(falling),
        },
        advice: recommend({ sold, never, idle, falling, pairs, heat, from, until, sales: totals.sales }),
    };
}
