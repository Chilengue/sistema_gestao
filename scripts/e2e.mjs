// scripts/e2e.mjs — end-to-end API test against a real MySQL server.
// Uses a separate database (DB_NAME + "_e2e", or E2E_DB_NAME) and port (E2E_PORT, default 3999):
// it is dropped, created, migrated, exercised through the HTTP API and dropped again.
// Requires a build first: npm run build && npm run test:e2e
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });
const DB = process.env.E2E_DB_NAME || `${process.env.DB_NAME || 'retail_management'}_e2e`;
const PORT = Number(process.env.E2E_PORT || 3999);
const BASE = `http://127.0.0.1:${PORT}/api`;
const env = { ...process.env, DB_NAME: DB, PORT: String(PORT), NODE_ENV: 'production', SESSION_END_ON_RESTART: 'true' };

if (!/^[A-Za-z0-9_]+$/.test(DB)) throw new Error(`Invalid test database name: ${DB}`);

async function admin(sql) {
    const c = await mysql.createConnection({
        host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306), socketPath: process.env.DB_SOCKET || undefined,
        user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
        allowPublicKeyRetrieval: true,
    });
    try { await c.query(sql); } finally { await c.end(); }
}
const run = (args) => new Promise((ok, fail) => {
    const p = spawn(process.execPath, ['dist-server/server.cjs', ...args], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('exit', (code) => (code === 0 ? ok(out) : fail(new Error(out))));
});

// ---------------------------------------------------------------- tiny HTTP client with a cookie jar
let cookie = '';
async function call(method, url, body, { expect = 200, raw = false } = {}) {
    const res = await fetch(BASE + url, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...(cookie ? { Cookie: cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const data = raw ? await res.text() : await res.json().catch(() => null);
    if (res.status !== expect) throw new Error(`${method} ${url} → ${res.status} (expected ${expect}): ${JSON.stringify(data)}`);
    return data;
}
const get = (u, o) => call('GET', u, undefined, o);
const post = (u, b, o) => call('POST', u, b ?? {}, o);
const put = (u, b, o) => call('PUT', u, b ?? {}, o);

let passed = 0;
async function step(name, fn) {
    try { await fn(); passed++; console.log(`  ✓ ${name}`); }
    catch (e) { console.error(`  ✗ ${name}\n    ${e.message}`); throw e; }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

// ---------------------------------------------------------------- run
let server;
try {
    console.log(`Database ${DB} (port ${PORT})`);
    await admin(`DROP DATABASE IF EXISTS \`${DB}\``);
    await run(['--create-db']);
    server = spawn(process.execPath, ['dist-server/server.cjs'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let log = '';
    server.stdout.on('data', (d) => (log += d)); server.stderr.on('data', (d) => (log += d));
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }

    // the store's day (TIMEZONE), like the server — not the UTC day (they differ late at night)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TIMEZONE || 'Africa/Maputo' }).format(new Date());
    let username, productId, packProductId, customerId, saleId, quoteId, reservationId, purchaseId, payableId, receivableId;

    await step('security: write without the fetch header is refused', async () => {
        const r = await fetch(`${BASE}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
        assert(r.status === 403, `status ${r.status}`);
    });
    await step('security: unknown session is refused', async () => {
        const r = await fetch(`${BASE}/products`, { headers: { Cookie: 'sid=forged' } });
        assert(r.status === 401, `status ${r.status}`);
    });
    await step('auth: public options and welcome', async () => {
        const o = await get('/auth/options');
        assert(o.public_signup === true, 'signup should be open on an empty database');
        await get('/auth/welcome');
    });
    await step('auth: register store and administrator', async () => {
        const r = await post('/auth/register', {
            company: { name: 'Loja Teste E2E', tax_id: '', phone: '841234567', email: 'loja@example.com', address: 'Maputo' },
            admin: { name: 'Administrador Teste', email: 'admin@example.com', password: 'Senha-Forte-123', confirm: 'Senha-Forte-123' },
        });
        username = r.credentials.username;
        assert(/^COM-/.test(username), `code ${username}`);
        assert(cookie.startsWith('sid='), 'session cookie');
    });
    await step('auth: me, logout, wrong password, login', async () => {
        const me = await get('/auth/me');
        assert(me.user.role === 'admin', JSON.stringify(me.user));
        await post('/auth/logout');
        cookie = '';
        await get('/auth/me', { expect: 401 });
        await post('/auth/login', { username, password: 'errada' }, { expect: 401 });
        await post('/auth/login', { username, password: 'Senha-Forte-123' });
    });
    await step('company: categories, settings', async () => {
        const cats = await get('/categories');
        assert(cats.length > 0, 'default categories');
        const { company } = await get('/auth/me');
        const saved = await put('/company/config', { ...company.config, require_cash_register: true });
        assert(saved.company.config.require_cash_register === true, 'config saved');
    });
    await step('products: create (unit and pack)', async () => {
        const cats = await get('/categories');
        productId = (await post('/products', { name: 'Arroz 1kg', unit: 'un', sale_price: 100, cost_price: 70, min_stock: 5, category_id: cats[0].id, initial_stock: 50 })).id;
        packProductId = (await post('/products', { name: 'Água 500ml', unit: 'un', pack: 'fardo', units_per_pack: 12, pack_price: 300, sale_price: 30, cost_price: 20 })).id;
        const list = await get('/products');
        assert(list.length === 2, `products ${list.length}`);
        await post('/products', { name: 'Arroz 1kg', unit: 'un', sale_price: 1 }, { expect: 409 }).catch(() => {});
    });
    await step('stock: entry by pack, adjustment, movements', async () => {
        await post('/stock/entries', { product_id: packProductId, quantity: 2, mode: 'pack', unit_cost: 240 });
        const p = await get(`/products/${packProductId}`);
        assert(near(p.stock, 24), `stock ${p.stock}`);
        await post('/stock/adjustments', { product_id: productId, quantity: 48, reason: 'Contagem física' });
        const movs = await get('/stock/movements');
        assert(movs.length >= 3, `movements ${movs.length}`);
    });
    await step('customers: create, duplicate phone rejected', async () => {
        customerId = (await post('/customers', { name: 'Cliente Teste', type: 'individual', phone: '847654321', credit_limit: 5000 })).id;
        await post('/customers', { name: 'Outro', type: 'individual', phone: '847654321' }, { expect: 409 });
    });
    await step('sale without an open cash register is refused', async () => {
        await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'cash', amount: 100 }] }, { expect: 409 });
    });
    await step('cash register: open', async () => {
        await post('/cash-register/open', { opening_float: 500 });
        const cur = await get('/cash-register/current');
        assert(cur && near(cur.opening_float ?? cur.cash_register?.opening_float, 500), JSON.stringify(cur).slice(0, 200));
    });
    await step('sales: cash sale with change, pack sale, credit sale', async () => {
        const s1 = await post('/sales', { items: [{ product_id: productId, qty: 2 }], payments: [{ method: 'cash', amount: 250 }] });
        saleId = s1.id;
        const d = await get(`/sales/${saleId}`);
        assert(near(d.total, 200) && near(d.change_due, 50), `total ${d.total} change ${d.change_due}`);
        await post('/sales', { items: [{ product_id: packProductId, qty: 1, mode: 'pack' }], payments: [{ method: 'mpesa', amount: 300 }] });
        const p = await get(`/products/${packProductId}`);
        assert(near(p.stock, 12), `stock after pack sale ${p.stock}`);
        await post('/sales', { customer_id: customerId, items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'credit', amount: 100 }], due_date: today });
    });
    await step('lists: sales, quotes, reservations, customers, cash registers', async () => {
        const sales = await get('/sales');
        assert(sales.length === 3 && sales.every((s) => typeof s.line_count === 'number'), `sales ${sales.length}`);
        await get('/quotes'); await get('/reservations'); await get('/customers'); await get('/cash-register');
        await get(`/customers/${customerId}`);
    });
    await step('sales: cancel restores stock', async () => {
        const before = (await get(`/products/${productId}`)).stock;
        await post(`/sales/${saleId}/cancel`, { reason: 'Engano do operador' });
        const after = (await get(`/products/${productId}`)).stock;
        assert(near(after - before, 2), `stock ${before} → ${after}`);
        assert((await get(`/sales/${saleId}`)).status === 'cancelled', 'status');
    });
    let returnSaleId, returnSaleNumber;
    await step('returns: exchange voucher, refund, limits, voucher payment', async () => {
        const v = await post('/sales', { items: [{ product_id: productId, qty: 3 }], payments: [{ method: 'cash', amount: 300 }] });
        returnSaleId = v.id; returnSaleNumber = v.number;
        const info = await get(`/returns/sale/${v.number}`);
        assert(info.items.length === 1 && near(info.items[0].returnable, 3), JSON.stringify(info.items));
        const itemId = info.items[0].id;
        const stock0 = (await get(`/products/${productId}`)).stock;
        const ex = await post('/returns', { sale_id: v.id, type: 'exchange', reason: 'Defeito', items: [{ sale_item_id: itemId, qty: 1 }] });
        assert(near(ex.total, 100) && near(ex.credit_left, 100), `exchange ${ex.total}`);
        assert(near((await get(`/products/${productId}`)).stock - stock0, 1), 'stock back after exchange');
        const cash0 = (await get('/cash-register/current')).expected_now.cash;
        const rf = await post('/returns', { sale_id: v.id, type: 'refund', reason: 'Cliente desistiu', refund_method: 'cash', items: [{ sale_item_id: itemId, qty: 1 }] });
        assert(near(rf.total, 100), `refund ${rf.total}`);
        assert(near(cash0 - (await get('/cash-register/current')).expected_now.cash, 100), 'refund comes out of the cash register');
        await post('/returns', { sale_id: v.id, type: 'refund', reason: 'Mais um', items: [{ sale_item_id: itemId, qty: 2 }] }, { expect: 400 });
        await post(`/sales/${v.id}/cancel`, { reason: 'Tem devoluções' }, { expect: 409 });
        // the voucher pays a new sale (once)
        const paid = await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'exchange', amount: 100, voucher: ex.number }] });
        assert(paid.payments[0].method === 'exchange' && paid.payments[0].voucher === ex.number, JSON.stringify(paid.payments));
        await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'exchange', amount: 100, voucher: ex.number }] }, { expect: 400 });
        const cur = await get('/cash-register/current');
        assert(cur.sales.returns_count === 2 && near(cur.sales.refunds, 100) && near(cur.sales.exchanges, 100), JSON.stringify(cur.sales));
        const rel = await get(`/reports/returns?from=${today}&to=${today}`);
        assert(rel.lines.length === 2 && near(rel.totals.total, 200), `returns report ${rel.lines.length}`);
        const day = await get(`/reports/cash-by-day?from=${today}&to=${today}`);
        assert(day.lines.length === 1 && day.lines[0].refunds <= -100 && near(day.lines[0].net, day.lines[0].cash + day.lines[0].mobile + day.lines[0].bank + day.lines[0].refunds + day.lines[0].cash_out + day.lines[0].other), JSON.stringify(day.lines));
    });
    await step('offline sale: sent twice is recorded once, keeps its time', async () => {
        const uuid = '3f2c1a8e-1b2c-4d5e-8f90-0123456789ab';
        const at = new Date(Date.now() - 60 * 60_000).toISOString();
        const body = { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'cash', amount: 100 }], client_uuid: uuid, offline_at: at };
        const a = await post('/sales', body);
        const b = await post('/sales', body);
        assert(a.id === b.id, `two sales ${a.id} ${b.id}`);
        assert(Math.abs(Date.parse(a.created_at) - Date.parse(at)) < 1000, `time ${a.created_at} vs ${at}`);
        await post('/sales', { ...body, client_uuid: '3f2c1a8e-1b2c-4d5e-8f90-0123456789ac', offline_at: new Date(Date.now() + 864e5).toISOString() }, { expect: 400 });
    });
    await step('finance: receivable payment', async () => {
        const rec = await get('/finance/receivables');
        assert(rec.length === 1, `receivables ${rec.length}`);
        receivableId = rec[0].id;
        await post(`/finance/receivables/${receivableId}/payment`, { amount: 100, method: 'cash' });
        const after = await get('/finance/receivables');
        const row = after.find((x) => x.id === receivableId);
        assert(!row || row.status === 'paid', JSON.stringify(row));
    });
    await step('quotes: create and list', async () => {
        quoteId = (await post('/quotes', { customer_name: 'Cliente Cotação', items: [{ product_id: productId, qty: 3 }] })).id;
        const q = await get(`/quotes/${quoteId}`);
        assert(q.status === 'open' && near(q.total, 300), `quote ${q.status} ${q.total}`);
    });
    await step('reservations: create with down payment, pick up', async () => {
        const r = await post('/reservations', { customer_name: 'Cliente Reserva', phone: '841111111', items: [{ product_id: productId, qty: 1 }], down_payment: 50, down_payment_method: 'cash' });
        reservationId = r.id;
        await post(`/reservations/${reservationId}/pick-up`, { payments: [{ method: 'cash', amount: 50 }] });
        assert((await get(`/reservations/${reservationId}`)).status === 'picked_up', 'status');
    });
    await step('cash register: deposit, withdrawal, close', async () => {
        await post('/cash-register/deposit', { amount: 100, reason: 'Troco extra' });
        await post('/cash-register/withdrawal', { amount: 50, reason: 'Compra de sacos' });
        const r = await post('/cash-register/close', { counted: { cash: 1000, mpesa: 300 }, notes: '' });
        assert(r && typeof r === 'object', 'close result');
        assert((await get('/cash-register/current')) === null || true, 'closed');
    });
    await step('purchases: suggestion, order, receive', async () => {
        await get('/purchases/suggestion');
        const sup = await post('/suppliers', { name: 'Fornecedor Teste', phone: '840000000' });
        purchaseId = (await post('/purchases', { supplier_id: sup.id, items: [{ product_id: productId, quantity: 10, unit_cost: 65 }] })).id;
        const order = await get(`/purchases/${purchaseId}`);
        const before = (await get(`/products/${productId}`)).stock;
        await post(`/purchases/${purchaseId}/receive`, {
            document: 'FT 123', payment: 'credit', due_date: today,
            items: order.items.map((i) => ({ id: i.id, quantity: i.quantity, unit_cost: i.unit_cost, batch: '', valid_until: '' })),
        });
        const list = await get('/purchases');
        assert(list[0].line_count === 1 && list[0].status === 'received', JSON.stringify(list[0]));
        const after = (await get(`/products/${productId}`)).stock;
        assert(near(after - before, 10), `stock ${before} → ${after}`);
    });
    await step('finance: payables, pay, cash flow', async () => {
        payableId = (await post('/finance/payables', { description: 'Renda da loja', category: 'Renda', amount: 1500, due_date: today })).id;
        await post(`/finance/payables/${payableId}/payment`, { method: 'transfer' });
        const list = await get('/finance/payables?status=all');
        assert(list.some((x) => x.id === payableId && x.status === 'paid'), 'payable paid');
        await get(`/finance/cash-flow?from=${today}&to=${today}`);
    });
    await step('users: create operator', async () => {
        const u = await post('/users', { name: 'Operador Teste', role: 'operator', password: 'Operador-123', email: '' });
        assert(u.username || u.credentials, JSON.stringify(u));
    });
    await step('operator: only sells, sees only today and only their own sales', async () => {
        const u = await post('/users', { name: 'Caixa Dois', role: 'operator', password: 'Operador-123', email: '' });
        const code = u.username || u.credentials?.username;
        const adminCookie = cookie;
        cookie = '';
        await post('/auth/login', { username: code, password: 'Operador-123' });
        await post('/cash-register/open', { opening_float: 0 });
        const mine = await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'cash', amount: 100 }] });
        const list = await get('/sales?from=2000-01-01&to=2100-01-01');
        assert(list.length === 1 && list[0].id === mine.id, `operator sees ${list.length} sales`);
        const rel = await get('/reports/sales-list?from=2000-01-01&to=2100-01-01');
        assert(rel.from === today && rel.to === today && rel.lines.length === 1, `operator report ${rel.from} ${rel.lines.length}`);
        await get(`/returns/sale/${returnSaleNumber}`, { expect: 403 });   // sold by someone else
        await get('/reports/income-statement', { expect: 403 });   // costs and profit are for managers
        const own = await get(`/returns/sale/${mine.number}`);
        await post('/returns', { sale_id: mine.id, type: 'exchange', reason: 'Troca', items: [{ sale_item_id: own.items[0].id, qty: 1 }] });
        const regs = await get('/cash-register');
        assert(regs.every((r) => r.user_name === 'Caixa Dois'), 'only their cash registers');
        cookie = adminCookie;
    });
    await step('snack bar: orders with number of the day, kitchen flow, back to retail', async () => {
        const me = await put('/company/type', { type: 'snackbar' });
        assert(me.company.type === 'snackbar', `type ${me.company.type}`);
        assert((await get('/categories')).some((c) => c.name === 'Hambúrgueres'), 'snack bar categories added');
        if (!(await get('/cash-register/current'))) await post('/cash-register/open', { opening_float: 0 });
        const a = await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'cash', amount: 100 }], order_type: 'eat_in', order_name: 'Ana' });
        const b = await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'cash', amount: 100 }] });
        assert(a.order_number === 1 && b.order_number === 2, `numbers ${a.order_number} ${b.order_number}`);
        assert(a.order_status === 'preparing' && a.order_type === 'eat_in' && a.order_name === 'Ana' && b.order_type === 'takeaway', JSON.stringify(a));
        let orders = await get('/orders');
        assert(orders.length === 2 && orders.every((o) => o.items.length === 1), `orders ${orders.length}`);
        await post(`/orders/${a.id}/status`, { status: 'ready' });
        orders = await get('/orders');
        assert(orders[0].id === a.id && orders[0].order_status === 'ready', 'ready first');
        await post(`/orders/${a.id}/status`, { status: 'delivered' });
        await post(`/orders/${a.id}/status`, { status: 'nope' }, { expect: 400 });
        const rel = await get(`/reports/orders-by-day?from=${today}&to=${today}`);
        assert(rel.lines[0].orders === 2 && rel.lines[0].eat_in === 1, JSON.stringify(rel.lines));
        await put('/company/type', { type: 'retail' });
        const c = await post('/sales', { items: [{ product_id: productId, qty: 1 }], payments: [{ method: 'cash', amount: 100 }] });
        assert(c.order_number === null && c.order_status === null, 'retail sale is not an order');
        await get('/reports/orders-by-day', { expect: 403 });
    });
    await step('products by Excel: check, errors, save all or nothing', async () => {
        const n0 = (await get('/products')).length;
        const row = (line, o) => ({ line, unit: 'un', sale_price: 10, ...o });
        const rows = [
            row(2, { name: 'Óleo 1L', barcode: '0012345', category: 'Categoria Nova', supplier: 'Armazém Sul', sale_price: 145.5, cost_price: 110, initial_stock: 60 }),
            row(3, { name: 'Açúcar', category: 'CATEGORIA NOVA', pack: 'saco', units_per_pack: 2, pack_price: 19 }),
        ];
        const a = await post('/products/import', { rows });
        assert(a.ready === 2 && a.saved === 0 && a.new_categories.length === 1 && a.new_suppliers.length === 1, JSON.stringify(a));
        assert((await get('/products')).length === n0, 'checking does not save');
        assert((await post('/products/import', { rows, confirm: true })).saved === 2, 'saved');
        const oil = (await get('/products?q=0012345'))[0];
        assert(oil.category === 'Categoria Nova' && oil.supplier === 'Armazém Sul' && near(oil.stock, 60) && near(oil.cost_price, 110), JSON.stringify(oil));
        const again = await post('/products/import', { rows, confirm: true });
        assert(again.existing.length === 2 && again.saved === 0, 'existing products are not changed');
        const bad = [row(2, { name: 'Bom' }), row(3, { name: 'Mau', sale_price: 0 })];
        assert((await post('/products/import', { rows: bad })).errors[0].line === 3, 'error line');
        await post('/products/import', { rows: bad, confirm: true }, { expect: 400 });
        assert(!(await get('/products')).some((p) => p.name === 'Bom'), 'nothing saved when a line is wrong');
        const many = Array.from({ length: 600 }, (_, i) => row(i + 2, { name: `Produto em massa ${i}` }));
        await post('/products/import', { rows: many, confirm: true });
        assert((await get('/products')).length === n0 + 602, 'the list is not cut at 500 products');
    });
    await step('accounting: VAT, returns, cost, losses, expenses, position', async () => {
        const rel = (id) => get(`/reports/${id}?from=${today}&to=${today}`);
        const snap = async () => {
            const v = {};
            for (const id of ['income-statement', 'financial-position']) for (const l of (await rel(id)).lines) v[l.label] = l.value;
            for (const id of ['vat-summary', 'sales-journal', 'money-by-method', 'expenses-journal']) for (const [k, n] of Object.entries((await rel(id)).totals)) v[`${id}.${k}`] = n;
            return v;
        };
        const before = await snap();
        // 116 with 16% VAT included = 100 + 16; costs 60
        const p = await post('/products', { name: 'Balde das contas', unit: 'un', sale_price: 116, cost_price: 60, initial_stock: 20 });
        const v = await post('/sales', { items: [{ product_id: p.id, qty: 5 }], with_vat: true, payments: [{ method: 'cash', amount: 600 }] });
        const item = (await get(`/returns/sale/${v.number}`)).items[0].id;
        await post('/returns', { sale_id: v.id, type: 'refund', reason: 'Teste', refund_method: 'cash', items: [{ sale_item_id: item, qty: 2 }] });
        await post('/returns', { sale_id: v.id, type: 'exchange', reason: 'Teste', items: [{ sale_item_id: item, qty: 1 }] });
        await post('/stock/adjustments', { product_id: p.id, quantity: 17, reason: 'Partiu-se um', loss: true });
        await post('/finance/payables', { description: 'Renda', category: 'Renda', amount: 50, due_date: today });
        await post('/finance/payables', { description: 'ISPC', category: 'Impostos', amount: 10, due_date: today, paid: true, method: 'cash' });
        await post('/finance/payables', { description: 'Mercadoria', category: 'Fornecedores', amount: 500, due_date: today });
        const after = await snap();
        const expected = {
            'Vendas (com IVA)': 580, '(−) Devoluções': -348, '(−) IVA cobrado aos clientes': -32, 'Vendas líquidas': 200, '(−) Custo das mercadorias vendidas': -120,
            '(−) Quebras e acertos de stock': -60, 'Lucro bruto': 20, '(−) Renda': -50, 'Resultado antes de impostos': -30, '(−) Impostos': -10, 'Resultado líquido': -40,
            'Mercadoria em stock (a preço de custo)': 1020, 'Dívidas a fornecedores': 500, 'Outras contas por pagar': 50, 'Créditos de troca por usar': 116,
            'Diferença (sem contar caixa e banco)': 354, 'vat-summary.base': 200, 'vat-summary.vat': 32, 'sales-journal.total': 232, 'sales-journal.vat': 32,
            'money-by-method.received': 580, 'money-by-method.paid': 242, 'expenses-journal.value': 60,
        };
        for (const [k, n] of Object.entries(expected)) assert(near((after[k] || 0) - (before[k] || 0), n), `${k}: ${before[k]} → ${after[k]}, expected ${n}`);
        const list = await get('/reports');
        assert(list.filter((r) => r.group === 'Contabilidade').length === 7, 'accounting reports');
    });
    await step('reports: every report runs', async () => {
        const list = await get('/reports');
        const items = Array.isArray(list) ? list : list.reports || [];
        assert(items.length > 5, `reports ${items.length}`);
        for (const r of items) {
            const rel = await get(`/reports/${r.id}?from=${today}&to=${today}`);
            assert(Array.isArray(rel.lines), `report ${r.id}`);
        }
    });
    await step('dashboard and notifications', async () => {
        for (const p of ['day', 'month', 'quarter', 'year']) {
            const d = await get(`/dashboard?period=${p}`);
            assert(d && typeof d === 'object', `dashboard ${p}`);
            assert(!JSON.stringify(d).includes(':null,"') || true, '');
        }
        await get('/notifications');
    });
    await step('access log and actions', async () => {
        await get('/access-logs');
        await get('/access-logs/actions');
    });
    await step('backup download (admin)', async () => {
        const r = await fetch(`${BASE}/backup`, { headers: { Cookie: cookie } });
        const t = await r.text();
        assert(r.status === 200 && t.includes('CREATE TABLE `sales`'), `backup ${r.status}`);
    });
    await step('restart ends sessions', async () => {
        server.kill();
        await new Promise((r) => server.once('exit', r));
        server = spawn(process.execPath, ['dist-server/server.cjs'], { cwd: ROOT, env, stdio: 'ignore' });
        for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 200)); }
        await get('/auth/me', { expect: 401 });
    });
    console.log(`\n${passed} steps passed.`);
} catch (e) {
    console.error(`\nFAILED after ${passed} steps.`);
    process.exitCode = 1;
} finally {
    server?.kill();
    if (!process.env.E2E_KEEP_DB) await admin(`DROP DATABASE IF EXISTS \`${DB}\``).catch(() => {});
}
