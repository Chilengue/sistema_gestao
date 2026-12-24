// server/src/modules/reports.ts — /reports: each report is a definition (title, columns, SQL).
// The client shows the table, prints it on A4 (or PDF) and exports it to CSV/Excel.
// SQL parameters: ?1 = start date, ?2 = end date ("YYYY-MM-DD", local days), ?3 = user (operator) or NULL.
import { today, q, q1 } from '../db/database';
import { notFound, forbidden } from '../http/errors';
import { isManager, Routes, type Session } from '../http/router';
import { r2 } from '../shared/validation';
import { ACCOUNTING_REPORTS } from './accounting';

type ColType = 'text' | 'status' | 'money' | 'qty' | 'date' | 'datetime' | 'pct' | 'integer';
interface Column { k: string; label: string; type: ColType; total?: boolean }
export interface Report {
    id: string; group: string; title: string; description: string; columns: Column[];
    sql?: string;
    /** instead of SQL: computed report (accounting) */
    build?: (from: string, to: string) => Promise<object[]>;
    period?: boolean; operator?: boolean; chart?: { label: string; amount: string };
    /** can be filtered by seller / cashier (?3) */
    byUser?: boolean;
    /** only for these business types (empty = every type) */
    types?: string[];
}

const IN_PERIOD = (col: string) => `local_day(${col}) BETWEEN ?1 AND ?2`;
const BY_USER = (col: string) => `(?3 IS NULL OR ${col} = ?3)`;
const SALES_OK = `v.status = 'completed' AND ${IN_PERIOD('v.created_at')} AND ${BY_USER('v.user_id')}`;
const TODAY = '?4';   // today in the store time zone (parameter)
const PROFIT = `v.total - CASE WHEN v.vat_added = 1 THEN v.vat_amount ELSE 0 END - v.total_cost`;

const REPORTS: Report[] = [
    // ------------------------------------------------------------ sales
    {
        id: 'sales-by-day', byUser: true, group: 'Vendas', title: 'Vendas por dia', period: true, chart: { label: 'day', amount: 'total' },
        description: 'Quanto se vendeu e ganhou em cada dia do período.',
        columns: [{ k: 'day', label: 'Dia', type: 'date' }, { k: 'sales', label: 'Vendas', type: 'integer', total: true },
            { k: 'total', label: 'Faturação', type: 'money', total: true }, { k: 'discounts', label: 'Descontos', type: 'money', total: true },
            { k: 'profit', label: 'Ganho', type: 'money', total: true }, { k: 'ticket', label: 'Ticket médio', type: 'money' }],
        sql: `SELECT local_day(v.created_at) AS day, COUNT(*) AS sales, SUM(v.total) AS total, SUM(v.discount) AS discounts,
                     SUM(${PROFIT}) AS profit, AVG(v.total) AS ticket
              FROM sales v WHERE ${SALES_OK} GROUP BY 1 ORDER BY 1`,
    },
    {
        id: 'sales-by-product', byUser: true, group: 'Vendas', title: 'Vendas por produto', period: true, chart: { label: 'name', amount: 'total' },
        description: 'Quantidade vendida (na unidade base: kg, unidades…), faturação e ganho de cada produto.',
        columns: [{ k: 'name', label: 'Produto', type: 'text' }, { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'quantity', label: 'Quantidade', type: 'qty' }, { k: 'unit', label: 'Unid.', type: 'text' },
            { k: 'total', label: 'Faturação', type: 'money', total: true }, { k: 'profit', label: 'Ganho', type: 'money', total: true },
            { k: 'margin', label: 'Margem', type: 'pct' }],
        sql: `SELECT p.name, COALESCE(c.name, '—') AS category, SUM(vi.quantity) AS quantity, p.unit, SUM(vi.total) AS total,
                     SUM(vi.total - vi.quantity * vi.unit_cost) AS profit,
                     CASE WHEN SUM(vi.total) > 0 THEN SUM(vi.total - vi.quantity * vi.unit_cost) / SUM(vi.total) * 100 END AS margin
              FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
              LEFT JOIN categories c ON c.id = p.category_id WHERE ${SALES_OK}
              GROUP BY p.id, p.name, c.name, p.unit ORDER BY total DESC`,
    },
    {
        id: 'sales-by-unit', byUser: true, group: 'Vendas', title: 'Vendas por unidade de venda', period: true, chart: { label: 'unit', amount: 'total' },
        description: 'Unidades, caixas, fardos, quilos…',
        columns: [{ k: 'unit', label: 'Unidade', type: 'text' }, { k: 'quantity', label: 'Quantidade', type: 'qty' },
            { k: 'products', label: 'Produtos', type: 'integer' }, { k: 'total', label: 'Faturação', type: 'money', total: true }],
        sql: `SELECT vi.sale_unit AS unit, SUM(vi.sale_qty) AS quantity, COUNT(DISTINCT vi.product_id) AS products, SUM(vi.total) AS total
              FROM sale_items vi JOIN sales v ON v.id = vi.sale_id WHERE ${SALES_OK} GROUP BY 1 ORDER BY total DESC`,
    },
    {
        id: 'margin-by-category', byUser: true, group: 'Vendas', title: 'Margem por categoria', period: true, chart: { label: 'category', amount: 'profit' },
        description: 'Que categorias dão mais lucro.',
        columns: [{ k: 'category', label: 'Categoria', type: 'text' }, { k: 'total', label: 'Faturação', type: 'money', total: true },
            { k: 'cost', label: 'Custo', type: 'money', total: true }, { k: 'profit', label: 'Ganho', type: 'money', total: true }, { k: 'margin', label: 'Margem', type: 'pct' }],
        sql: `SELECT COALESCE(c.name, 'Sem categoria') AS category, SUM(vi.total) AS total, SUM(vi.quantity * vi.unit_cost) AS cost,
                     SUM(vi.total - vi.quantity * vi.unit_cost) AS profit,
                     CASE WHEN SUM(vi.total) > 0 THEN SUM(vi.total - vi.quantity * vi.unit_cost) / SUM(vi.total) * 100 END AS margin
              FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
              LEFT JOIN categories c ON c.id = p.category_id WHERE ${SALES_OK} GROUP BY 1 ORDER BY profit DESC`,
    },
    {
        id: 'sales-by-seller', byUser: true, group: 'Vendas', title: 'Vendas por vendedor', period: true, chart: { label: 'seller', amount: 'total' },
        description: 'Desempenho de cada vendedor / caixa.',
        columns: [{ k: 'seller', label: 'Vendedor', type: 'text' }, { k: 'sales', label: 'Vendas', type: 'integer', total: true },
            { k: 'total', label: 'Faturação', type: 'money', total: true }, { k: 'discounts', label: 'Descontos', type: 'money', total: true },
            { k: 'cancelled_count', label: 'Canceladas', type: 'integer', total: true }],
        sql: `SELECT u.name AS seller, COUNT(CASE WHEN v.status = 'completed' THEN 1 END) AS sales,
                     COALESCE(SUM(CASE WHEN v.status = 'completed' THEN v.total END), 0) AS total,
                     COALESCE(SUM(CASE WHEN v.status = 'completed' THEN v.discount END), 0) AS discounts,
                     COUNT(CASE WHEN v.status = 'cancelled' THEN 1 END) AS cancelled_count
              FROM sales v JOIN users u ON u.id = v.user_id
              WHERE ${IN_PERIOD('v.created_at')} AND ${BY_USER('v.user_id')} GROUP BY u.name ORDER BY total DESC`,
    },
    {
        id: 'payment-methods', byUser: true, group: 'Vendas', title: 'Formas de pagamento', period: true, chart: { label: 'method', amount: 'total' },
        description: 'Numerário, M-Pesa, e-Mola, cartão, transferência e crédito.',
        columns: [{ k: 'method', label: 'Forma', type: 'text' }, { k: 'sales', label: 'Vendas', type: 'integer', total: true }, { k: 'total', label: 'Valor', type: 'money', total: true }],
        sql: `SELECT CASE vp.method WHEN 'cash' THEN 'Numerário' WHEN 'mpesa' THEN 'M-Pesa' WHEN 'emola' THEN 'e-Mola' WHEN 'card' THEN 'Cartão'
                     WHEN 'transfer' THEN 'Transferência' WHEN 'credit' THEN 'Crédito' WHEN 'down_payment' THEN 'Sinal de reserva' ELSE vp.method END AS method,
                     COUNT(DISTINCT v.id) AS sales, SUM(vp.amount - CASE WHEN vp.method = 'cash' THEN v.change_due ELSE 0 END) AS total
              FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id WHERE ${SALES_OK} GROUP BY 1 ORDER BY total DESC`,
    },
    {
        id: 'sales-list', byUser: true, group: 'Vendas', title: 'Lista de vendas', period: true, operator: true,
        description: 'Todas as vendas do período, uma por linha.',
        columns: [{ k: 'number', label: 'Nº', type: 'integer' }, { k: 'date', label: 'Data', type: 'datetime' }, { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'seller', label: 'Vendedor', type: 'text' }, { k: 'status', label: 'Estado', type: 'status' }, { k: 'total', label: 'Total', type: 'money', total: true }],
        sql: `SELECT v.number, v.created_at AS date, COALESCE(c.name, '—') AS customer, u.name AS seller, v.status,
                     CASE WHEN v.status = 'completed' THEN v.total ELSE 0 END AS total
              FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers c ON c.id = v.customer_id
              WHERE ${IN_PERIOD('v.created_at')} AND (?3 IS NULL OR v.user_id = ?3) ORDER BY v.created_at`,
    },
    {
        id: 'top-customers', byUser: true, group: 'Vendas', title: 'Melhores clientes', period: true, chart: { label: 'customer', amount: 'total' },
        description: 'Clientes que mais compraram no período.',
        columns: [{ k: 'customer', label: 'Cliente', type: 'text' }, { k: 'phone', label: 'Telefone', type: 'text' },
            { k: 'purchases', label: 'Compras', type: 'integer', total: true }, { k: 'total', label: 'Total', type: 'money', total: true }],
        sql: `SELECT c.name AS customer, c.phone, COUNT(*) AS purchases, SUM(v.total) AS total
              FROM sales v JOIN customers c ON c.id = v.customer_id WHERE ${SALES_OK} GROUP BY c.id, c.name, c.phone ORDER BY total DESC LIMIT 100`,
    },
    // ------------------------------------------------------------ stock
    {
        id: 'stock-value', group: 'Stock', title: 'Stock e valor do armazém',
        description: 'Quantidade de cada produto e quanto vale a preço de custo e de venda.',
        columns: [{ k: 'name', label: 'Produto', type: 'text' }, { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'stock', label: 'Stock', type: 'qty' }, { k: 'unit', label: 'Unid.', type: 'text' }, { k: 'cost_price', label: 'Custo médio', type: 'money' },
            { k: 'cost_value', label: 'Valor (custo)', type: 'money', total: true }, { k: 'sale_value', label: 'Valor (venda)', type: 'money', total: true }],
        sql: `SELECT p.name, COALESCE(c.name, '—') AS category, p.stock, p.unit, p.cost_price,
                     GREATEST(p.stock, 0) * p.cost_price AS cost_value, GREATEST(p.stock, 0) * p.sale_price AS sale_value
              FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.active = 1 AND p.tracks_stock = 1
              ORDER BY c.name IS NULL, c.name, p.name`,
    },
    {
        id: 'restock-list', group: 'Stock', title: 'Lista de reposição',
        description: 'Produtos no stock mínimo ou abaixo, com a quantidade sugerida a encomendar.',
        columns: [{ k: 'name', label: 'Produto', type: 'text' }, { k: 'supplier', label: 'Fornecedor', type: 'text' },
            { k: 'stock', label: 'Stock', type: 'qty' }, { k: 'min_stock', label: 'Mínimo', type: 'qty' },
            { k: 'suggested', label: 'Encomendar', type: 'qty' }, { k: 'unit', label: 'Unid.', type: 'text' }, { k: 'cost', label: 'Custo estimado', type: 'money', total: true }],
        sql: `SELECT p.name, COALESCE(f.name, '—') AS supplier, p.stock, p.min_stock, GREATEST(p.min_stock * 2 - p.stock, 1) AS suggested,
                     p.unit, GREATEST(p.min_stock * 2 - p.stock, 1) * p.cost_price AS cost
              FROM products p LEFT JOIN suppliers f ON f.id = p.supplier_id
              WHERE p.active = 1 AND p.tracks_stock = 1 AND p.stock <= p.min_stock ORDER BY f.name IS NULL, f.name, p.name`,
    },
    {
        id: 'stock-movements', group: 'Stock', title: 'Movimentos de stock', period: true,
        description: 'Entradas, vendas, ajustes, perdas e reservas no período.',
        columns: [{ k: 'date', label: 'Data', type: 'datetime' }, { k: 'product', label: 'Produto', type: 'text' }, { k: 'type', label: 'Tipo', type: 'status' },
            { k: 'quantity', label: 'Quantidade', type: 'qty' }, { k: 'balance', label: 'Saldo', type: 'qty' }, { k: 'document', label: 'Documento / motivo', type: 'text' }],
        sql: `SELECT m.created_at AS date, p.name AS product, m.type, m.quantity, m.balance_after AS balance, TRIM(CONCAT(m.document, ' ', m.reason)) AS document
              FROM stock_movements m JOIN products p ON p.id = m.product_id
              WHERE ${IN_PERIOD('m.created_at')} ORDER BY m.created_at DESC LIMIT 2000`,
    },
    // ------------------------------------------------------------ point of sale
    {
        id: 'quotes', group: 'Balcão', title: 'Cotações', period: true, operator: true,
        description: 'Cotações feitas e quantas passaram a venda.',
        columns: [{ k: 'number', label: 'Nº', type: 'integer' }, { k: 'date', label: 'Data', type: 'date' }, { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'status', label: 'Estado', type: 'status' }, { k: 'total', label: 'Total', type: 'money', total: true }],
        sql: `SELECT number, local_day(created_at) AS date, customer_name AS customer,
                     CASE WHEN status = 'open' AND valid_until < ${TODAY} THEN 'expired' ELSE status END AS status, total
              FROM quotes WHERE ${IN_PERIOD('created_at')} ORDER BY created_at`,
    },
    {
        id: 'reservations', group: 'Balcão', title: 'Reservas', period: true, operator: true,
        description: 'Reservas de produtos, sinais recebidos e estado.',
        columns: [{ k: 'number', label: 'Nº', type: 'integer' }, { k: 'date', label: 'Data', type: 'date' }, { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'valid_until', label: 'Até', type: 'date' }, { k: 'status', label: 'Estado', type: 'status' },
            { k: 'total', label: 'Total', type: 'money', total: true }, { k: 'down_payment', label: 'Sinal', type: 'money', total: true }],
        sql: `SELECT number, local_day(created_at) AS date, customer_name AS customer, valid_until, status, total, down_payment
              FROM reservations WHERE ${IN_PERIOD('created_at')} ORDER BY created_at`,
    },
    {
        id: 'cash-sessions', byUser: true, group: 'Balcão', title: 'Caixas (aberturas e fechos)', period: true,
        description: 'Cada caixa com o fundo, vendas e quebra/sobra no fecho.',
        columns: [{ k: 'open', label: 'Aberto', type: 'datetime' }, { k: 'closed', label: 'Fechado', type: 'datetime' }, { k: 'user_name', label: 'Operador', type: 'text' },
            { k: 'opening_float', label: 'Fundo', type: 'money' }, { k: 'sales', label: 'Vendas', type: 'money', total: true }, { k: 'difference', label: 'Diferença', type: 'money', total: true }],
        sql: `SELECT c.opened_at AS open, c.closed_at AS closed, u.name AS user_name, c.opening_float,
                     (SELECT COALESCE(SUM(total), 0) FROM sales v WHERE v.cash_register_id = c.id AND v.status = 'completed') AS sales, COALESCE(c.difference, 0) AS difference
              FROM cash_registers c JOIN users u ON u.id = c.user_id WHERE ${IN_PERIOD('c.opened_at')} AND ${BY_USER('c.user_id')} ORDER BY c.opened_at`,
    },
    {
        id: 'cash-by-day', byUser: true, group: 'Balcão', title: 'Caixa por dia', period: true, operator: true, chart: { label: 'day', amount: 'net' },
        description: 'O que entrou e saiu do caixa em cada dia: vendas por forma de pagamento, devoluções, sangrias e o saldo do dia.',
        columns: [{ k: 'day', label: 'Dia', type: 'date' }, { k: 'sales_count', label: 'Vendas', type: 'integer', total: true },
            { k: 'cash', label: 'Numerário', type: 'money', total: true }, { k: 'mobile', label: 'M-Pesa / e-Mola', type: 'money', total: true },
            { k: 'bank', label: 'Cartão / transf.', type: 'money', total: true }, { k: 'refunds', label: 'Devoluções e anulações', type: 'money', total: true },
            { k: 'cash_out', label: 'Sangrias', type: 'money', total: true }, { k: 'other', label: 'Outros', type: 'money', total: true },
            { k: 'net', label: 'Saldo do dia', type: 'money', total: true }],
        sql: `SELECT local_day(m.created_at) AS day,
                     COUNT(DISTINCT CASE WHEN m.type = 'sale' THEN m.reference END) AS sales_count,
                     SUM(CASE WHEN m.type = 'sale' AND m.method = 'cash' THEN m.amount ELSE 0 END) AS cash,
                     SUM(CASE WHEN m.type = 'sale' AND m.method IN ('mpesa', 'emola') THEN m.amount ELSE 0 END) AS mobile,
                     SUM(CASE WHEN m.type = 'sale' AND m.method IN ('card', 'transfer') THEN m.amount ELSE 0 END) AS bank,
                     SUM(CASE WHEN m.type IN ('refund', 'cancellation') THEN m.amount ELSE 0 END) AS refunds,
                     SUM(CASE WHEN m.type = 'cash_out' THEN m.amount ELSE 0 END) AS cash_out,
                     SUM(CASE WHEN m.type IN ('cash_in', 'collection', 'down_payment', 'payment') THEN m.amount ELSE 0 END) AS other,
                     SUM(m.amount) AS net
              FROM cash_movements m JOIN cash_registers c ON c.id = m.cash_register_id
              WHERE ${IN_PERIOD('m.created_at')} AND ${BY_USER('c.user_id')} GROUP BY 1 ORDER BY 1`,
    },
    {
        id: 'orders-by-day', byUser: true, types: ['snackbar'], group: 'Balcão', title: 'Pedidos por dia', period: true, chart: { label: 'day', amount: 'orders' },
        description: 'Quantos pedidos, para comer aqui ou para levar, o valor e o tempo médio até ficar pronto.',
        columns: [{ k: 'day', label: 'Dia', type: 'date' }, { k: 'orders', label: 'Pedidos', type: 'integer', total: true },
            { k: 'eat_in', label: 'Comer aqui', type: 'integer', total: true }, { k: 'takeaway', label: 'Para levar', type: 'integer', total: true },
            { k: 'total', label: 'Valor', type: 'money', total: true }, { k: 'ticket', label: 'Ticket médio', type: 'money' },
            { k: 'minutes', label: 'Minutos até pronto', type: 'integer' }],
        sql: `SELECT local_day(v.created_at) AS day, COUNT(*) AS orders,
                     COUNT(CASE WHEN v.order_type = 'eat_in' THEN 1 END) AS eat_in, COUNT(CASE WHEN v.order_type = 'takeaway' THEN 1 END) AS takeaway,
                     SUM(v.total) AS total, AVG(v.total) AS ticket,
                     ROUND(AVG(CASE WHEN v.ready_at IS NOT NULL THEN TIMESTAMPDIFF(SECOND, v.created_at, v.ready_at) / 60 END)) AS minutes
              FROM sales v WHERE ${SALES_OK} AND v.order_number IS NOT NULL GROUP BY 1 ORDER BY 1`,
    },
    {
        id: 'returns', byUser: true, group: 'Balcão', title: 'Devoluções', period: true, operator: true, chart: { label: 'reason', amount: 'total' },
        description: 'Produtos devolvidos: troca (vale) ou dinheiro devolvido, com o motivo.',
        columns: [{ k: 'number', label: 'Nº', type: 'integer' }, { k: 'date', label: 'Data', type: 'datetime' }, { k: 'sale_number', label: 'Venda nº', type: 'integer' },
            { k: 'type', label: 'Tipo', type: 'text' }, { k: 'products', label: 'Produtos', type: 'text' }, { k: 'reason', label: 'Motivo', type: 'text' },
            { k: 'user_name', label: 'Quem aceitou', type: 'text' }, { k: 'total', label: 'Valor', type: 'money', total: true },
            { k: 'credit_left', label: 'Vale por usar', type: 'money', total: true }],
        sql: `SELECT rv.number, rv.created_at AS date, v.number AS sale_number,
                     CASE rv.type WHEN 'exchange' THEN 'Troca (vale)' ELSE 'Dinheiro devolvido' END AS type,
                     (SELECT GROUP_CONCAT(CONCAT(ri.sale_qty, ' ', ri.sale_unit, ' ', ri.name) ORDER BY ri.id SEPARATOR ', ') FROM return_items ri WHERE ri.return_id = rv.id) AS products,
                     rv.reason, u.name AS user_name, rv.total,
                     CASE WHEN rv.type = 'exchange' THEN rv.total - rv.credit_used ELSE 0 END AS credit_left
              FROM returns rv JOIN sales v ON v.id = rv.sale_id JOIN users u ON u.id = rv.user_id
              WHERE ${IN_PERIOD('rv.created_at')} AND ${BY_USER('rv.user_id')} ORDER BY rv.created_at`,
    },
    // ------------------------------------------------------------ finance
    {
        id: 'purchases', group: 'Financeiro', title: 'Compras a fornecedores', period: true, chart: { label: 'supplier', amount: 'total' },
        description: 'Compras recebidas no período, por fornecedor.',
        columns: [{ k: 'supplier', label: 'Fornecedor', type: 'text' }, { k: 'purchases', label: 'Compras', type: 'integer', total: true }, { k: 'total', label: 'Total', type: 'money', total: true }],
        sql: `SELECT f.name AS supplier, COUNT(*) AS purchases, SUM(c.total) AS total FROM purchases c JOIN suppliers f ON f.id = c.supplier_id
              WHERE c.status = 'received' AND ${IN_PERIOD('c.received_at')} GROUP BY f.name ORDER BY total DESC`,
    },
    {
        id: 'receivables', group: 'Financeiro', title: 'Contas a receber (crédito)',
        description: 'O que os clientes devem, com a data de pagamento.',
        columns: [{ k: 'customer', label: 'Cliente', type: 'text' }, { k: 'phone', label: 'Telefone', type: 'text' }, { k: 'description', label: 'Documento', type: 'text' },
            { k: 'due_date', label: 'Vence', type: 'date' }, { k: 'days', label: 'Dias', type: 'integer' }, { k: 'outstanding', label: 'Em falta', type: 'money', total: true }],
        sql: `SELECT c.name AS customer, c.phone, cr.description, cr.due_date, DATEDIFF(cr.due_date, ${TODAY}) AS days,
                     cr.amount - cr.amount_paid AS outstanding
              FROM receivables cr JOIN customers c ON c.id = cr.customer_id WHERE cr.status = 'open' ORDER BY cr.due_date`,
    },
    {
        id: 'payables', group: 'Financeiro', title: 'Contas a pagar',
        description: 'Despesas e fornecedores por pagar.',
        columns: [{ k: 'description', label: 'Descrição', type: 'text' }, { k: 'category', label: 'Categoria', type: 'text' }, { k: 'supplier', label: 'Fornecedor', type: 'text' },
            { k: 'due_date', label: 'Vence', type: 'date' }, { k: 'amount', label: 'Valor', type: 'money', total: true }],
        sql: `SELECT cp.description, cp.category, COALESCE(f.name, '—') AS supplier, cp.due_date, cp.amount
              FROM payables cp LEFT JOIN suppliers f ON f.id = cp.supplier_id WHERE cp.status = 'open' ORDER BY cp.due_date`,
    },
    {
        id: 'expenses', group: 'Financeiro', title: 'Despesas pagas por categoria', period: true, chart: { label: 'category', amount: 'total' },
        description: 'Para onde foi o dinheiro: fornecedores, renda, salários, energia…',
        columns: [{ k: 'category', label: 'Categoria', type: 'text' }, { k: 'n', label: 'Pagamentos', type: 'integer', total: true }, { k: 'total', label: 'Total', type: 'money', total: true }],
        sql: `SELECT category, COUNT(*) AS n, SUM(amount) AS total FROM payables WHERE status = 'paid' AND ${IN_PERIOD('paid_at')}
              GROUP BY category ORDER BY total DESC`,
    },
    ...ACCOUNTING_REPORTS,
];

const visible = (rel: Report, s: Session, type: string) => (rel.operator || isManager(s)) && (!rel.types || rel.types.includes(type));
const companyType = async (s: Session) => (await q1<{ type: string }>('SELECT type FROM companies WHERE id = ?', s.companyId))?.type || 'retail';

const r = new Routes('/reports');

r.get('/', async (req) => { const t = await companyType(req.session); return REPORTS.filter((x) => visible(x, req.session, t)).map(({ sql: _sql, build: _build, ...x }) => x); });

/** Sellers / cashiers for the report filter (managers). */
r.get('/users', async (req) => (isManager(req.session)
    ? await q('SELECT id, name, active FROM users WHERE company_id = ? ORDER BY active DESC, name', req.session.companyId)
    : []));

r.get('/:id', async (req) => {
    const rel = REPORTS.find((x) => x.id === req.params.id);
    if (!rel) throw notFound('Relatório não encontrado.');
    if (!visible(rel, req.session, await companyType(req.session))) throw forbidden();
    const date = (v: unknown, d: string) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d);
    const h = today();
    const manager = isManager(req.session);
    // the cashier (operator) only sees today
    const from = manager ? date(req.query.from, h.slice(0, 8) + '01') : h;
    const to = manager ? date(req.query.to, h) : h;
    // ?3: the operator always sees only their own; the manager can choose a seller (?user_id=)
    const chosen = Number(req.query.user_id);
    const user = !manager ? req.session.userId : rel.byUser && Number.isInteger(chosen) && chosen > 0 ? chosen : null;
    // ?1 = from, ?2 = to, ?3 = user or NULL, ?4 = today
    const params: unknown[] = rel.sql && /\?\d/.test(rel.sql) ? [from, to, user, h] : [];
    const lines: any[] = rel.build ? await rel.build(from, to) : await q(rel.sql!, ...params);
    const totals: Record<string, number> = {};
    for (const c of rel.columns) if (c.total) totals[c.k] = r2(lines.reduce((t, l) => t + (Number(l[c.k]) || 0), 0));
    const { sql: _sql, build: _build, ...info } = rel;
    return { ...info, from: rel.period ? from : null, to: rel.period ? to : null, lines, totals, generated_at: new Date().toISOString() };
});
