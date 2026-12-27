// modules/relatorios/relatorios.routes.ts — /api/relatorios: cada relatório é uma definição (título, colunas, SQL).
// A interface mostra a tabela, imprime em A4 (ou PDF) e exporta para CSV/Excel.
// O RLS garante que cada consulta só vê a empresa da sessão.
import { query } from '../../db/connection';
import { isManager, requireRole, type CompanyType } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { ACCOUNTING_REPORTS } from './accounting.service';
import { analysis } from './analysis.service';
import { badRequest, notFound, forbidden } from '../../shared/errors';
import { r2 } from '../../shared/utils/validation';
import { addUpDays, daysBetween, todayNoCountry, homeMonth } from '../../shared/utils/dates';

type TypeCol = 'text' | 'money' | 'qty' | 'date' | 'datahora' | 'pct' | 'whole';
interface Column {
    k: string;
    label: string;
    type: TypeCol;
    total?: boolean;
}
export interface Report {
    id: string;
    group: string;
    title: string;
    description: string;
    columns: Column[];
    sql?: string;
    /** em vez de SQL: relatório calculado (contabilidade) */
    build?: (from: string, until: string) => Promise<object[]>;
    period?: boolean;
    types?: CompanyType[];
    operador?: boolean;
    chart?: { label: string; value: string };
}

const SALES_OK = `v.status = 'concluida' AND v.created_at >= $1::date AND v.created_at < $2::date + 1`;

const REPORTS: Report[] = [
    // ------------------------------------------------------------ vendas
    {
        id: 'sales-by-day',
        group: 'Vendas',
        title: 'Vendas por dia',
        period: true,
        chart: { label: 'day', value: 'total' },
        description: 'Quanto se vendeu e ganhou em cada dia do período.',
        columns: [
            { k: 'day', label: 'Dia', type: 'date' },
            { k: 'sales', label: 'Vendas', type: 'whole', total: true },
            { k: 'total', label: 'Faturação', type: 'money', total: true },
            { k: 'discounts', label: 'Descontos', type: 'money', total: true },
            { k: 'profit', label: 'Ganho', type: 'money', total: true },
            { k: 'ticket', label: 'Ticket médio', type: 'money' },
        ],
        sql: `SELECT v.created_at::date AS day, COUNT(*) AS sales, SUM(v.total) AS total, SUM(v.discount) AS discounts,
                     SUM(v.total - CASE WHEN v.vat_added THEN v.vat_amount ELSE 0 END - v.total_cost) AS profit, AVG(v.total) AS ticket
              FROM sales v WHERE ${SALES_OK} GROUP BY 1 ORDER BY 1`,
    },
    {
        id: 'sales-by-product',
        group: 'Vendas',
        title: 'Vendas por produto',
        period: true,
        chart: { label: 'name', value: 'total' },
        description: 'Quantidade vendida (na unidade base: kg, comprimidos, unidades…), faturação e ganho de cada produto.',
        columns: [
            { k: 'name', label: 'Produto', type: 'text' },
            { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'quantity', label: 'Quantidade', type: 'qty' },
            { k: 'unidade', label: 'Unid.', type: 'text' },
            { k: 'total', label: 'Faturação', type: 'money', total: true },
            { k: 'profit', label: 'Ganho', type: 'money', total: true },
            { k: 'margin', label: 'Margem', type: 'pct' },
        ],
        sql: `SELECT p.name, COALESCE(c.name, '—') AS category, SUM(vi.quantity) AS quantity, p.unidade, SUM(vi.total) AS total,
                     SUM(vi.total - vi.quantity * vi.unit_cost) AS profit,
                     CASE WHEN SUM(vi.total) > 0 THEN SUM(vi.total - vi.quantity * vi.unit_cost) / SUM(vi.total) * 100 END AS margin
              FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
              LEFT JOIN categories c ON c.id = p.category_id WHERE ${SALES_OK}
              GROUP BY p.id, p.name, c.name, p.unidade ORDER BY total DESC`,
    },
    {
        id: 'sales-by-unit',
        group: 'Vendas',
        title: 'Vendas por unidade de venda',
        period: true,
        chart: { label: 'unidade', value: 'total' },
        description: 'Kg, metros, sacos (ferragem), comprimidos e caixas (farmácia), unidades e caixas (comércio).',
        columns: [
            { k: 'unidade', label: 'Unidade', type: 'text' },
            { k: 'quantity', label: 'Quantidade', type: 'qty' },
            { k: 'products', label: 'Produtos', type: 'whole' },
            { k: 'total', label: 'Faturação', type: 'money', total: true },
        ],
        sql: `SELECT vi.sale_unit AS unidade, SUM(vi.sale_qty) AS quantity, COUNT(DISTINCT vi.product_id) AS products, SUM(vi.total) AS total
              FROM sale_items vi JOIN sales v ON v.id = vi.sale_id WHERE ${SALES_OK} GROUP BY 1 ORDER BY total DESC`,
    },
    {
        id: 'margin-by-category',
        group: 'Vendas',
        title: 'Margem por categoria',
        period: true,
        chart: { label: 'category', value: 'profit' },
        description: 'Que categorias dão mais lucro.',
        columns: [
            { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'total', label: 'Faturação', type: 'money', total: true },
            { k: 'cost', label: 'Custo', type: 'money', total: true },
            { k: 'profit', label: 'Ganho', type: 'money', total: true },
            { k: 'margin', label: 'Margem', type: 'pct' },
        ],
        sql: `SELECT COALESCE(c.name, 'Sem categoria') AS category, SUM(vi.total) AS total, SUM(vi.quantity * vi.unit_cost) AS cost,
                     SUM(vi.total - vi.quantity * vi.unit_cost) AS profit,
                     CASE WHEN SUM(vi.total) > 0 THEN SUM(vi.total - vi.quantity * vi.unit_cost) / SUM(vi.total) * 100 END AS margin
              FROM sale_items vi JOIN sales v ON v.id = vi.sale_id JOIN products p ON p.id = vi.product_id
              LEFT JOIN categories c ON c.id = p.category_id WHERE ${SALES_OK} GROUP BY 1 ORDER BY profit DESC`,
    },
    {
        id: 'sales-by-seller',
        group: 'Vendas',
        title: 'Vendas por vendedor',
        period: true,
        chart: { label: 'seller', value: 'total' },
        description: 'Desempenho de cada vendedor / caixa.',
        columns: [
            { k: 'seller', label: 'Vendedor', type: 'text' },
            { k: 'sales', label: 'Vendas', type: 'whole', total: true },
            { k: 'total', label: 'Faturação', type: 'money', total: true },
            { k: 'discounts', label: 'Descontos', type: 'money', total: true },
            { k: 'cancelled_count', label: 'Canceladas', type: 'whole', total: true },
        ],
        sql: `SELECT u.name AS seller, COUNT(*) FILTER (WHERE v.status = 'concluida') AS sales,
                     COALESCE(SUM(v.total) FILTER (WHERE v.status = 'concluida'),0) AS total,
                     COALESCE(SUM(v.discount) FILTER (WHERE v.status = 'concluida'),0) AS discounts,
                     COUNT(*) FILTER (WHERE v.status = 'cancelada') AS cancelled_count
              FROM sales v JOIN users u ON u.id = v.user_id
              WHERE v.created_at >= $1::date AND v.created_at < $2::date + 1 GROUP BY u.name ORDER BY total DESC`,
    },
    {
        id: 'payment-methods',
        group: 'Vendas',
        title: 'Formas de pagamento',
        period: true,
        chart: { label: 'method', value: 'total' },
        description: 'Numerário, M-Pesa, e-Mola, cartão, transferência e crédito.',
        columns: [
            { k: 'method', label: 'Forma', type: 'text' },
            { k: 'sales', label: 'Vendas', type: 'whole', total: true },
            { k: 'total', label: 'Valor', type: 'money', total: true },
        ],
        sql: `SELECT CASE vp.method WHEN 'numerario' THEN 'Numerário' WHEN 'mpesa' THEN 'M-Pesa' WHEN 'emola' THEN 'e-Mola' WHEN 'cartao' THEN 'Cartão'
                     WHEN 'transferencia' THEN 'Transferência' WHEN 'credito' THEN 'Crédito' WHEN 'sinal' THEN 'Sinal de reserva' ELSE vp.method END AS method,
                     COUNT(DISTINCT v.id) AS sales, SUM(vp.value - CASE WHEN vp.method = 'numerario' THEN v.change_due ELSE 0 END) AS total
              FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id WHERE ${SALES_OK} GROUP BY 1 ORDER BY total DESC`,
    },
    {
        id: 'sales-list',
        group: 'Vendas',
        title: 'Lista de vendas',
        period: true,
        operador: true,
        description: 'Todas as vendas do período, uma por linha.',
        columns: [
            { k: 'number', label: 'Nº', type: 'whole' },
            { k: 'date', label: 'Data', type: 'datahora' },
            { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'seller', label: 'Vendedor', type: 'text' },
            { k: 'status', label: 'Estado', type: 'text' },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT v.number, v.created_at AS date, COALESCE(c.name, '—') AS customer, u.name AS seller, v.status,
                     CASE WHEN v.status = 'concluida' THEN v.total ELSE 0 END AS total
              FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers c ON c.id = v.customer_id
              WHERE v.created_at >= $1::date AND v.created_at < $2::date + 1 AND ($3::int IS NULL OR v.user_id = $3) ORDER BY v.created_at`,
    },
    {
        id: 'top-customers',
        group: 'Vendas',
        title: 'Melhores clientes',
        period: true,
        chart: { label: 'customer', value: 'total' },
        description: 'Clientes que mais compraram no período.',
        columns: [
            { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'phone', label: 'Telefone', type: 'text' },
            { k: 'purchases', label: 'Compras', type: 'whole', total: true },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT c.name AS customer, c.phone, COUNT(*) AS purchases, SUM(v.total) AS total
              FROM sales v JOIN customers c ON c.id = v.customer_id WHERE ${SALES_OK} GROUP BY c.id, c.name, c.phone ORDER BY total DESC LIMIT 100`,
    },
    // ------------------------------------------------------------ stock
    {
        id: 'stock-value',
        group: 'Stock',
        title: 'Stock e valor do armazém',
        description: 'Quantidade de cada produto e quanto vale a preço de custo e de venda.',
        columns: [
            { k: 'name', label: 'Produto', type: 'text' },
            { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'stock', label: 'Stock', type: 'qty' },
            { k: 'unidade', label: 'Unid.', type: 'text' },
            { k: 'cost_price', label: 'Custo médio', type: 'money' },
            { k: 'cost_value', label: 'Valor (custo)', type: 'money', total: true },
            { k: 'sale_value', label: 'Valor (venda)', type: 'money', total: true },
        ],
        sql: `SELECT p.name, COALESCE(c.name, '—') AS category, p.stock, p.unidade, p.cost_price,
                     GREATEST(p.stock,0) * p.cost_price AS cost_value, GREATEST(p.stock,0) * p.sale_price AS sale_value
              FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.active AND p.track_stock ORDER BY c.name NULLS LAST, p.name`,
    },
    {
        id: 'restock-list',
        group: 'Stock',
        title: 'Lista de reposição',
        description: 'Produtos no stock mínimo ou abaixo, com a quantidade sugerida a encomendar.',
        columns: [
            { k: 'name', label: 'Produto', type: 'text' },
            { k: 'supplier', label: 'Fornecedor', type: 'text' },
            { k: 'stock', label: 'Stock', type: 'qty' },
            { k: 'min_stock', label: 'Mínimo', type: 'qty' },
            { k: 'suggested', label: 'Encomendar', type: 'qty' },
            { k: 'unidade', label: 'Unid.', type: 'text' },
            { k: 'cost', label: 'Custo estimado', type: 'money', total: true },
        ],
        sql: `SELECT p.name, COALESCE(f.name, '—') AS supplier, p.stock, p.min_stock, GREATEST(p.min_stock * 2 - p.stock, 1) AS suggested,
                     p.unidade, GREATEST(p.min_stock * 2 - p.stock, 1) * p.cost_price AS cost
              FROM products p LEFT JOIN suppliers f ON f.id = p.supplier_id
              WHERE p.active AND p.track_stock AND p.stock <= p.min_stock ORDER BY f.name NULLS LAST, p.name`,
    },
    {
        id: 'stock-movements',
        group: 'Stock',
        title: 'Movimentos de stock',
        period: true,
        description: 'Entradas, vendas, ajustes, perdas e reservas no período.',
        columns: [
            { k: 'date', label: 'Data', type: 'datahora' },
            { k: 'product', label: 'Produto', type: 'text' },
            { k: 'type', label: 'Tipo', type: 'text' },
            { k: 'quantity', label: 'Quantidade', type: 'qty' },
            { k: 'saldo', label: 'Saldo', type: 'qty' },
            { k: 'document', label: 'Documento / motivo', type: 'text' },
        ],
        sql: `SELECT m.created_at AS date, p.name AS product, m.type, m.quantity, m.balance_after AS saldo, TRIM(m.document || ' ' || m.reason) AS document
              FROM stock_movements m JOIN products p ON p.id = m.product_id
              WHERE m.created_at >= $1::date AND m.created_at < $2::date + 1 ORDER BY m.created_at DESC LIMIT 2000`,
    },
    {
        id: 'expiries',
        group: 'Stock',
        title: 'Lotes e validades',
        types: ['farmacia'],
        description: 'Lotes com stock, do que expira primeiro para o último.',
        columns: [
            { k: 'name', label: 'Medicamento', type: 'text' },
            { k: 'batch', label: 'Lote', type: 'text' },
            { k: 'expiry', label: 'Validade', type: 'date' },
            { k: 'days', label: 'Dias', type: 'whole' },
            { k: 'quantity', label: 'Quantidade', type: 'qty' },
            { k: 'value', label: 'Valor (custo)', type: 'money', total: true },
        ],
        sql: `SELECT p.name, l.number AS batch, l.expiry, (l.expiry - CURRENT_DATE) AS days, l.quantity, l.quantity * p.cost_price AS value
              FROM batches l JOIN products p ON p.id = l.product_id WHERE l.quantity > 0 ORDER BY l.expiry`,
    },
    // ------------------------------------------------------------ balcão
    {
        id: 'quotes',
        group: 'Balcão',
        title: 'Orçamentos',
        period: true,
        operador: true,
        description: 'Orçamentos feitos e quantos passaram a venda.',
        columns: [
            { k: 'number', label: 'Nº', type: 'whole' },
            { k: 'date', label: 'Data', type: 'date' },
            { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'status', label: 'Estado', type: 'text' },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT number, created_at::date AS date, customer_name AS customer,
                     CASE WHEN status = 'aberto' AND expiry < CURRENT_DATE THEN 'expirado' ELSE status END AS status, total
              FROM quotes WHERE created_at >= $1::date AND created_at < $2::date + 1 ORDER BY created_at`,
    },
    {
        id: 'reservations',
        group: 'Balcão',
        title: 'Reservas',
        period: true,
        operador: true,
        description: 'Reservas de material/produtos, sinais recebidos e estado.',
        columns: [
            { k: 'number', label: 'Nº', type: 'whole' },
            { k: 'date', label: 'Data', type: 'date' },
            { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'expiry', label: 'Até', type: 'date' },
            { k: 'status', label: 'Estado', type: 'text' },
            { k: 'total', label: 'Total', type: 'money', total: true },
            { k: 'sinal', label: 'Sinal', type: 'money', total: true },
        ],
        sql: `SELECT number, created_at::date AS date, customer_name AS customer, expiry, status, total, sinal
              FROM reservations WHERE created_at >= $1::date AND created_at < $2::date + 1 ORDER BY created_at`,
    },
    {
        id: 'cash-sessions',
        group: 'Balcão',
        title: 'Caixas (aberturas e fechos)',
        period: true,
        description: 'Cada caixa com o fundo, vendas e quebra/sobra no fecho.',
        columns: [
            { k: 'is_open', label: 'Aberto', type: 'datahora' },
            { k: 'closed', label: 'Fechado', type: 'datahora' },
            { k: 'user', label: 'Operador', type: 'text' },
            { k: 'background', label: 'Fundo', type: 'money' },
            { k: 'sales', label: 'Vendas', type: 'money', total: true },
            { k: 'difference', label: 'Diferença', type: 'money', total: true },
        ],
        sql: `SELECT c.opened_at AS is_open, c.closed_at AS closed, u.name AS "user", c.opening_float AS background,
                     (SELECT COALESCE(SUM(total),0) FROM sales v WHERE v.cash_register_id = c.id AND v.status = 'concluida') AS sales, COALESCE(c.difference, 0) AS difference
              FROM cash_registers c JOIN users u ON u.id = c.user_id WHERE c.opened_at >= $1::date AND c.opened_at < $2::date + 1 ORDER BY c.opened_at`,
    },
    {
        id: 'returns',
        group: 'Balcão',
        title: 'Devoluções e trocas',
        period: true,
        chart: { label: 'reason', value: 'value' },
        description: 'Produtos devolvidos, o motivo, quanto voltou ao cliente (saiu do caixa) e o que ficou como crédito para troca.',
        columns: [
            { k: 'number', label: 'Nº', type: 'whole' },
            { k: 'date', label: 'Data', type: 'datahora' },
            { k: 'sale', label: 'Venda', type: 'whole' },
            { k: 'type', label: 'Tipo', type: 'text' },
            { k: 'products', label: 'Produtos', type: 'text' },
            { k: 'reason', label: 'Motivo', type: 'text' },
            { k: 'user', label: 'Quem fez', type: 'text' },
            { k: 'value', label: 'Valor', type: 'money', total: true },
            { k: 'refunded', label: 'Saiu do caixa', type: 'money', total: true },
            { k: 'credito', label: 'Crédito de troca', type: 'money', total: true },
        ],
        sql: `SELECT d.number, d.created_at AS date, v.number AS sale, CASE d.type WHEN 'troca' THEN 'Troca' ELSE 'Dinheiro de volta' END AS type,
                     (SELECT string_agg(i.name || ' × ' || i.sale_qty::float || ' ' || i.sale_unit || CASE WHEN i.restock THEN '' ELSE ' (estragado)' END, ', ')
                        FROM sale_return_items i WHERE i.sale_return_id = d.id) AS products,
                     d.reason, u.name AS "user", d.value, d.refunded, d.credito
              FROM sale_returns d JOIN sales v ON v.id = d.sale_id JOIN users u ON u.id = d.user_id
              WHERE d.created_at >= $1::date AND d.created_at < $2::date + 1 ORDER BY d.created_at`,
    },
    {
        id: 'returned-products',
        group: 'Balcão',
        title: 'Produtos mais devolvidos',
        period: true,
        chart: { label: 'product', value: 'value' },
        description: 'Que produtos voltam mais e quanto valem (ajuda a ver defeitos, erros de etiqueta ou de venda).',
        columns: [
            { k: 'product', label: 'Produto', type: 'text' },
            { k: 'times', label: 'Devoluções', type: 'whole', total: true },
            { k: 'quantity', label: 'Quantidade', type: 'qty' },
            { k: 'damaged', label: 'Estragados', type: 'qty' },
            { k: 'value', label: 'Valor', type: 'money', total: true },
        ],
        sql: `SELECT i.name AS product, COUNT(DISTINCT i.sale_return_id) AS times, SUM(i.quantity) AS quantity,
                     COALESCE(SUM(i.quantity) FILTER (WHERE NOT i.restock), 0) AS damaged, SUM(i.value) AS value
              FROM sale_return_items i JOIN sale_returns d ON d.id = i.sale_return_id
              WHERE d.created_at >= $1::date AND d.created_at < $2::date + 1 GROUP BY i.name ORDER BY value DESC`,
    },
    {
        id: 'cash-drawer',
        group: 'Balcão',
        title: 'Aberturas da gaveta',
        period: true,
        description: 'Cada vez que a gaveta do dinheiro abriu: com uma venda ou devolução em numerário, ou à mão (com o motivo).',
        columns: [
            { k: 'date', label: 'Data', type: 'datahora' },
            { k: 'user', label: 'Quem abriu', type: 'text' },
            { k: 'how', label: 'Como', type: 'text' },
            { k: 'sale', label: 'Venda', type: 'whole' },
            { k: 'reason', label: 'Motivo', type: 'text' },
        ],
        sql: `SELECT g.created_at AS date, u.name AS "user", CASE WHEN g.manual THEN 'À mão (botão)' ELSE 'Automática' END AS how,
                     v.number AS sale, g.reason
              FROM drawer_openings g JOIN users u ON u.id = g.user_id LEFT JOIN sales v ON v.id = g.sale_id
              WHERE g.created_at >= $1::date AND g.created_at < $2::date + 1 ORDER BY g.created_at DESC`,
    },
    // ------------------------------------------------------------ financeiro
    {
        id: 'purchases',
        group: 'Financeiro',
        title: 'Compras a fornecedores',
        period: true,
        chart: { label: 'supplier', value: 'total' },
        description: 'Compras recebidas no período, por fornecedor.',
        columns: [
            { k: 'supplier', label: 'Fornecedor', type: 'text' },
            { k: 'purchases', label: 'Compras', type: 'whole', total: true },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT f.name AS supplier, COUNT(*) AS purchases, SUM(c.total) AS total FROM purchases c JOIN suppliers f ON f.id = c.supplier_id
              WHERE c.status = 'recebida' AND c.received_at >= $1::date AND c.received_at < $2::date + 1 GROUP BY f.name ORDER BY total DESC`,
    },
    {
        id: 'receivables',
        group: 'Financeiro',
        title: 'Contas a receber (crédito)',
        description: 'O que os clientes devem, com a data de pagamento.',
        columns: [
            { k: 'customer', label: 'Cliente', type: 'text' },
            { k: 'phone', label: 'Telefone', type: 'text' },
            { k: 'description', label: 'Documento', type: 'text' },
            { k: 'due_date', label: 'Vence', type: 'date' },
            { k: 'days', label: 'Dias', type: 'whole' },
            { k: 'missing_amount', label: 'Em falta', type: 'money', total: true },
        ],
        sql: `SELECT c.name AS customer, c.phone, cr.description, cr.due_date, (cr.due_date - CURRENT_DATE) AS days, cr.value - cr.amount_paid AS missing_amount
              FROM receivables cr JOIN customers c ON c.id = cr.customer_id WHERE cr.status = 'aberta' ORDER BY cr.due_date`,
    },
    {
        id: 'payables',
        group: 'Financeiro',
        title: 'Contas a pagar',
        description: 'Despesas e fornecedores por pagar.',
        columns: [
            { k: 'description', label: 'Descrição', type: 'text' },
            { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'supplier', label: 'Fornecedor', type: 'text' },
            { k: 'due_date', label: 'Vence', type: 'date' },
            { k: 'value', label: 'Valor', type: 'money', total: true },
        ],
        sql: `SELECT cp.description, cp.category, COALESCE(f.name, '—') AS supplier, cp.due_date, cp.value
              FROM payables cp LEFT JOIN suppliers f ON f.id = cp.supplier_id WHERE cp.status = 'aberta' ORDER BY cp.due_date`,
    },
    {
        id: 'expenses',
        group: 'Financeiro',
        title: 'Despesas pagas por categoria',
        period: true,
        chart: { label: 'category', value: 'total' },
        description: 'Para onde foi o dinheiro: fornecedores, renda, salários, energia…',
        columns: [
            { k: 'category', label: 'Categoria', type: 'text' },
            { k: 'n', label: 'Pagamentos', type: 'whole', total: true },
            { k: 'total', label: 'Total', type: 'money', total: true },
        ],
        sql: `SELECT category, COUNT(*) AS n, SUM(value) AS total FROM payables WHERE status = 'paga' AND paid_at >= $1::date AND paid_at < $2::date + 1
              GROUP BY category ORDER BY total DESC`,
    },
    ...ACCOUNTING_REPORTS,
];

const r = routerCompany();

const visible = (rel: Report, req: any) => (!rel.types || rel.types.includes(req.session.type)) && (rel.operador || isManager(req.session));

r.get('/', async (req, res) => {
    res.json(REPORTS.filter((x) => visible(x, req)).map(({ sql, build, ...x }) => x));
});

const isoDate = (v: unknown, d: string) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : d);

// a análise (gráficos e recomendações) mostra custos e ganhos: só gerente e administrador
r.get('/analysis', requireRole('gerente'), async (req, res) => {
    const today = todayNoCountry();
    const until = isoDate(req.query.until, today);
    const from = isoDate(req.query.from, addUpDays(until, -29));
    if (from > until) throw badRequest('A data inicial tem de ser antes da final.');
    if (daysBetween(from, until) > 366 * 5) throw badRequest('Escolha um período até 5 anos.');
    res.json(await analysis(req.session, from, until));
});

r.get('/:id', async (req, res) => {
    const rel = REPORTS.find((x) => x.id === req.params.id);
    if (!rel) throw notFound('Relatório não encontrado.');
    if (!visible(rel, req)) throw forbidden();
    const date = (v: unknown, d: string) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d);
    const today = todayNoCountry(); // no fuso do país (não em UTC)
    const from = date(req.query.from, homeMonth(today));
    const until = date(req.query.until, today);
    const params: unknown[] = rel.period ? [from, until] : [];
    if (rel.sql?.includes('$3')) params.push(isManager(req.session) ? null : req.session.uid);
    const lines: any[] = rel.build ? await rel.build(from, until) : await query(rel.sql!, params);
    const totals: Record<string, number> = {};
    for (const c of rel.columns) if (c.total) totals[c.k] = r2(lines.reduce((t, l) => t + (Number(l[c.k]) || 0), 0));
    const { sql, build, ...info } = rel;
    res.json({
        ...info,
        from: rel.period ? from : null,
        until: rel.period ? until : null,
        lines,
        totals,
        generated_at: new Date().toISOString(),
    });
});

export default r;
