// modules/reports/accounting.service.ts — relatórios de contabilidade (página Contabilidade e grupo "Contabilidade" dos Relatórios).
//
// Regras das contas:
//   · o IVA cobrado não é receita: sai das vendas (esteja incluído no preço ou somado no fim);
//   · as devoluções descontam nas vendas no dia em que são feitas; o custo só volta se o produto voltou ao stock;
//   · a mercadoria comprada não é despesa do período: entra como custo quando é vendida. Por isso as contas da categoria
//     "Fornecedores" (compras) não aparecem nas despesas;
//   · as despesas contam pela data de vencimento, estejam pagas ou não.
import { query, um } from '../../db/connection';
import { r2 } from '../../shared/utils/validation';
import type { Report } from './reports.routes';

const GROUP = 'Contabilidade';
const IN = (col: string) => `${col} >= $1::date AND ${col} < $2::date + 1`;
const NOT_GOODS = `cp.purchase_id IS NULL AND cp.category <> 'Fornecedores'`;
/** Parte de IVA de uma devolução: a mesma proporção da venda. */
const RETURN_VAT = `ROUND(d.value * COALESCE(v.vat_amount, 0) / NULLIF(v.total, 0), 2)`;

interface Line {
    label: string;
    value: number;
    share?: number | null;
    bold?: boolean;
}

async function incomeStatement(from: string, until: string): Promise<Line[]> {
    const p = [from, until];
    const s = (await um<any>(
        `SELECT COALESCE(SUM(v.total), 0) AS total, COALESCE(SUM(v.vat_amount), 0) AS vat, COALESCE(SUM(v.total_cost), 0) AS cost
         FROM sales v WHERE v.status = 'concluida' AND ${IN('v.created_at')}`,
        p,
    ))!;
    const d = (await um<any>(
        `SELECT COALESCE(SUM(d.value), 0) AS total, COALESCE(SUM(${RETURN_VAT}), 0) AS vat
         FROM sale_returns d JOIN sales v ON v.id = d.sale_id WHERE v.status = 'concluida' AND ${IN('d.created_at')}`,
        p,
    ))!;
    const back = (await um<any>(
        `SELECT COALESCE(SUM(i.quantity * vi.unit_cost), 0) AS cost
         FROM sale_return_items i JOIN sale_returns d ON d.id = i.sale_return_id JOIN sale_items vi ON vi.id = i.sale_item_id
         JOIN sales v ON v.id = d.sale_id WHERE i.restock AND v.status = 'concluida' AND ${IN('d.created_at')}`,
        p,
    ))!;
    const lost = (await um<any>(
        `SELECT COALESCE(-SUM(m.quantity * COALESCE(m.unit_cost, 0)), 0) AS cost
         FROM stock_movements m WHERE m.type IN ('perda', 'ajuste') AND ${IN('m.created_at')}`,
        p,
    ))!;
    const expenses = await query<any>(
        `SELECT cp.category, SUM(cp.value) AS total FROM payables cp
         WHERE cp.status <> 'anulada' AND ${NOT_GOODS} AND cp.due_date BETWEEN $1::date AND $2::date
         GROUP BY cp.category ORDER BY total DESC`,
        p,
    );

    const n = (v: unknown) => r2(Number(v) || 0);
    const vat = r2(n(s.vat) - n(d.vat));
    const net = r2(n(s.total) - n(d.total) - vat);
    const cost = r2(n(s.cost) - n(back.cost));
    const gross = r2(net - cost - n(lost.cost));
    const running = expenses.filter((e) => e.category !== 'Impostos');
    const taxes = n(expenses.find((e) => e.category === 'Impostos')?.total);
    const beforeTax = r2(gross - running.reduce((t, e) => t + n(e.total), 0));
    const minus = (v: number) => (v === 0 ? 0 : -v);

    const lines: Line[] = [
        { label: 'Vendas (com IVA)', value: n(s.total) },
        { label: '(−) Devoluções', value: minus(n(d.total)) },
        { label: '(−) IVA cobrado aos clientes', value: minus(vat) },
        { label: 'Vendas líquidas', value: net, bold: true },
        { label: '(−) Custo das mercadorias vendidas', value: minus(cost) },
        { label: '(−) Quebras e acertos de stock', value: minus(n(lost.cost)) },
        { label: 'Lucro bruto', value: gross, bold: true },
        ...running.map((e) => ({ label: `(−) ${e.category}`, value: minus(n(e.total)) })),
        { label: 'Resultado antes de impostos', value: beforeTax, bold: true },
        { label: '(−) Impostos', value: minus(taxes) },
        { label: 'Resultado líquido', value: r2(beforeTax - taxes), bold: true },
    ];
    return lines.map((l) => ({ ...l, share: net > 0 ? (l.value / net) * 100 : null }));
}

async function position(): Promise<Line[]> {
    const x = (await um<any>(
        `SELECT (SELECT COALESCE(SUM(GREATEST(stock, 0) * cost_price), 0) FROM products WHERE active AND track_stock) AS stock,
                (SELECT COALESCE(SUM(value - amount_paid), 0) FROM receivables WHERE status = 'aberta') AS receivable,
                (SELECT COALESCE(SUM(value), 0) FROM payables WHERE status = 'aberta' AND (purchase_id IS NOT NULL OR category = 'Fornecedores')) AS suppliers,
                (SELECT COALESCE(SUM(value), 0) FROM payables WHERE status = 'aberta' AND purchase_id IS NULL AND category <> 'Fornecedores') AS expenses,
                (SELECT COALESCE(SUM(credito - credit_used), 0) FROM sale_returns WHERE type = 'troca') AS vouchers,
                (SELECT COALESCE(SUM(sinal), 0) FROM reservations WHERE status = 'ativa') AS deposits`,
    ))!;
    const n = (v: unknown) => r2(Number(v) || 0);
    const has = r2(n(x.stock) + n(x.receivable));
    const owes = r2(n(x.suppliers) + n(x.expenses) + n(x.vouchers) + n(x.deposits));
    return [
        { label: 'Mercadoria em stock (a preço de custo)', value: n(x.stock) },
        { label: 'Clientes que devem (crédito)', value: n(x.receivable) },
        { label: 'Total a favor da empresa', value: has, bold: true },
        { label: 'Dívidas a fornecedores', value: n(x.suppliers) },
        { label: 'Outras contas por pagar', value: n(x.expenses) },
        { label: 'Créditos de troca por usar', value: n(x.vouchers) },
        { label: 'Sinais de reservas activas', value: n(x.deposits) },
        { label: 'Total que a empresa deve', value: owes, bold: true },
        { label: 'Diferença (sem contar caixa e banco)', value: r2(has - owes), bold: true },
    ];
}

export const ACCOUNTING_REPORTS: Report[] = [
    {
        id: 'income-statement',
        group: GROUP,
        title: 'Demonstração de resultados',
        period: true,
        description: 'Vendas sem IVA, menos o custo da mercadoria e as despesas: o que a empresa ganhou ou perdeu no período.',
        columns: [
            { k: 'label', label: 'Rubrica', type: 'text' },
            { k: 'value', label: 'Valor', type: 'money' },
            { k: 'share', label: '% das vendas', type: 'pct' },
        ],
        build: incomeStatement,
    },
    {
        id: 'financial-position',
        group: GROUP,
        title: 'Situação patrimonial',
        description: 'O que a empresa tem a favor e o que deve, hoje. Não inclui o dinheiro em caixa e no banco.',
        columns: [
            { k: 'label', label: 'Rubrica', type: 'text' },
            { k: 'value', label: 'Valor', type: 'money' },
        ],
        build: position,
    },
    {
        id: 'vat-summary',
        group: GROUP,
        title: 'Mapa de IVA',
        period: true,
        description: 'IVA cobrado nas vendas por mês e taxa, já sem as devoluções. O IVA pago nas compras não é registado no sistema.',
        columns: [
            { k: 'month', label: 'Mês', type: 'text' },
            { k: 'rate', label: 'Taxa', type: 'pct' },
            { k: 'base', label: 'Valor sem IVA', type: 'money', total: true },
            { k: 'vat', label: 'IVA', type: 'money', total: true },
            { k: 'total', label: 'Total com IVA', type: 'money', total: true },
        ],
        sql: `SELECT to_char(x.at, 'YYYY-MM') AS month, x.rate, SUM(x.total - x.vat) AS base, SUM(x.vat) AS vat, SUM(x.total) AS total
              FROM (SELECT v.created_at AS at, COALESCE(v.vat_rate, 0) AS rate, COALESCE(v.vat_amount, 0) AS vat, v.total
                      FROM sales v WHERE v.status = 'concluida' AND ${IN('v.created_at')}
                    UNION ALL
                    SELECT d.created_at, COALESCE(v.vat_rate, 0), -COALESCE(${RETURN_VAT}, 0), -d.value
                      FROM sale_returns d JOIN sales v ON v.id = d.sale_id WHERE v.status = 'concluida' AND ${IN('d.created_at')}) x
              GROUP BY 1, 2 ORDER BY 1, 2`,
    },
    {
        id: 'sales-journal',
        group: GROUP,
        title: 'Diário de vendas',
        period: true,
        description: 'Cada venda e devolução com cliente, NUIT, valor sem IVA e IVA. É o que o contabilista pede.',
        columns: [
            { k: 'date', label: 'Data', type: 'datahora' },
            { k: 'document', label: 'Documento', type: 'text' },
            { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'nuit', label: 'NUIT', type: 'text' },
            { k: 'base', label: 'Valor sem IVA', type: 'money', total: true },
            { k: 'vat', label: 'IVA', type: 'money', total: true },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT x.date, x.document, COALESCE(c.name, '—') AS customer, COALESCE(NULLIF(c.nuit, ''), '—') AS nuit,
                     x.total - x.vat AS base, x.vat, x.total
              FROM (SELECT v.created_at AS date, 'Venda nº ' || v.number AS document, v.customer_id, COALESCE(v.vat_amount, 0) AS vat, v.total
                      FROM sales v WHERE v.status = 'concluida' AND ${IN('v.created_at')}
                    UNION ALL
                    SELECT d.created_at, 'Devolução nº ' || d.number || ' (venda nº ' || v.number || ')', v.customer_id,
                           -COALESCE(${RETURN_VAT}, 0), -d.value
                      FROM sale_returns d JOIN sales v ON v.id = d.sale_id WHERE v.status = 'concluida' AND ${IN('d.created_at')}) x
              LEFT JOIN customers c ON c.id = x.customer_id ORDER BY x.date`,
    },
    {
        id: 'purchases-journal',
        group: GROUP,
        title: 'Diário de compras',
        period: true,
        description: 'Cada compra recebida, com o fornecedor, o NUIT e o número da factura.',
        columns: [
            { k: 'date', label: 'Recebida', type: 'date' },
            { k: 'number', label: 'Compra nº', type: 'whole' },
            { k: 'supplier', label: 'Fornecedor', type: 'text' },
            { k: 'nuit', label: 'NUIT', type: 'text' },
            { k: 'document', label: 'Factura', type: 'text' },
            { k: 'status', label: 'Pagamento', type: 'text' },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT c.received_at::date AS date, c.number, f.name AS supplier, COALESCE(NULLIF(f.nuit, ''), '—') AS nuit,
                     COALESCE(NULLIF(c.document, ''), '—') AS document,
                     CASE (SELECT cp.status FROM payables cp WHERE cp.purchase_id = c.id ORDER BY cp.id LIMIT 1)
                          WHEN 'paga' THEN 'Paga' WHEN 'aberta' THEN 'Por pagar' ELSE '—' END AS status, c.total
              FROM purchases c JOIN suppliers f ON f.id = c.supplier_id
              WHERE c.status = 'recebida' AND ${IN('c.received_at')} ORDER BY c.received_at`,
    },
    {
        id: 'expenses-journal',
        group: GROUP,
        title: 'Diário de despesas',
        period: true,
        description:
            'Renda, salários, energia e outras despesas, pela data de vencimento. As compras de mercadoria estão no diário de compras.',
        columns: [
            { k: 'date', label: 'Data', type: 'date' },
            { k: 'description', label: 'Descrição', type: 'text' },
            { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'status', label: 'Estado', type: 'text' },
            { k: 'paid', label: 'Paga em', type: 'date' },
            { k: 'value', label: 'Valor', type: 'money', total: true },
        ],
        sql: `SELECT cp.due_date AS date, cp.description, cp.category, CASE cp.status WHEN 'paga' THEN 'Paga' ELSE 'Por pagar' END AS status,
                     cp.paid_at::date AS paid, cp.value
              FROM payables cp WHERE cp.status <> 'anulada' AND ${NOT_GOODS} AND cp.due_date BETWEEN $1::date AND $2::date
              ORDER BY cp.due_date, cp.id`,
    },
    {
        id: 'money-by-method',
        group: GROUP,
        title: 'Recebimentos e pagamentos',
        period: true,
        description: 'Dinheiro que entrou e saiu em cada forma de pagamento: vendas, dívidas cobradas, sinais, devoluções e contas pagas.',
        columns: [
            { k: 'method', label: 'Forma', type: 'text' },
            { k: 'received', label: 'Entrou', type: 'money', total: true },
            { k: 'paid', label: 'Saiu', type: 'money', total: true },
            { k: 'balance', label: 'Saldo', type: 'money', total: true },
        ],
        sql: `SELECT CASE x.method WHEN 'numerario' THEN 'Numerário' WHEN 'mpesa' THEN 'M-Pesa' WHEN 'emola' THEN 'e-Mola' WHEN 'cartao' THEN 'Cartão'
                     WHEN 'transferencia' THEN 'Transferência' ELSE COALESCE(x.method, '—') END AS method,
                     SUM(GREATEST(x.value, 0)) AS received, SUM(GREATEST(-x.value, 0)) AS paid, SUM(x.value) AS balance
              FROM (SELECT vp.method, SUM(vp.value) - CASE WHEN vp.method = 'numerario' THEN v.change_due ELSE 0 END AS value
                      FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
                     WHERE v.status = 'concluida' AND vp.method NOT IN ('credito', 'sinal', 'troca') AND ${IN('v.created_at')}
                     GROUP BY v.id, v.change_due, vp.method
                    UNION ALL SELECT cb.method, cb.value FROM collections cb WHERE ${IN('cb.created_at')}
                    UNION ALL SELECT m.method, m.value FROM cash_movements m WHERE m.type = 'sinal' AND ${IN('m.created_at')}
                    UNION ALL SELECT d.method, -d.refunded FROM sale_returns d WHERE d.refunded > 0 AND ${IN('d.created_at')}
                    UNION ALL SELECT cp.method, -cp.value FROM payables cp WHERE cp.status = 'paga' AND ${IN('cp.paid_at')}) x
              GROUP BY 1 ORDER BY received DESC`,
    },
];
