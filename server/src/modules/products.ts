// server/src/modules/products.ts — /products, /categories and /suppliers.
import { z } from 'zod';
import { update, insert, q, q1, run, transaction } from '../db/database';
import { notFound, invalidRequest } from '../http/errors';
import { requireRole, idParam, Routes, validateBody, type Session } from '../http/router';
import { date, money, email, optionalId, requiredName, taxId, phone, text } from '../shared/validation';
import { validateIcon } from '../shared/common';
import { entryWith } from './stock';
import { importProducts, importSchema } from './productsImport';

/** Icon: an emoji (up to 16 characters) or a photo ("img:123"). */
const icon = text(16).refine((v) => !v.startsWith('img:') || /^img:\d{1,10}$/.test(v), 'Ícone inválido.');
const number = z.coerce.number({ error: 'Número inválido.' }).min(0, 'Não pode ser negativo.').max(1e9);

export const productSchema = z.object({
    name: requiredName('O nome do produto', 2, 150),
    code: text(40),
    barcode: z.preprocess((v) => (typeof v === 'string' ? v.replace(/\s/g, '') : v ?? ''),
        z.union([z.literal(''), z.string().regex(/^[0-9A-Za-z-]{4,40}$/, 'Código de barras inválido.')])),
    category_id: optionalId,
    supplier_id: optionalId,
    unit: requiredName('A unidade', 1, 20),
    allows_fraction: z.boolean().default(false),
    pack: text(20),
    units_per_pack: number.default(0),
    pack_price: money.default(0),
    sale_price: money.refine((v) => v > 0, 'O preço de venda deve ser maior que zero.'),
    cost_price: money.default(0),
    wholesale_price: money.default(0),
    wholesale_min_qty: number.default(0),
    min_stock: number.default(0),
    tracks_stock: z.boolean().default(true),
    active_ingredient: text(120),
    dosage: text(60),
    dosage_form: text(40),
    requires_prescription: z.boolean().default(false),
    tracks_batches: z.boolean().default(false),
    icon,
    description: text(300),
    available: z.boolean().default(true),
    brand: text(80),
    location: text(60),
    initial_stock: number.default(0),
    initial_batch: text(40),
    initial_expiry: z.union([z.literal(''), date]).default(''),
}).superRefine((p, ctx) => {
    if (p.pack && p.units_per_pack <= 0)
        ctx.addIssue({ code: 'custom', path: ['units_per_pack'], message: `Indique quantos(as) ${p.unit} tem cada ${p.pack}.` });
    if (!p.pack && p.units_per_pack > 0)
        ctx.addIssue({ code: 'custom', path: ['pack'], message: 'Indique o nome da embalagem (ex.: caixa, saco).' });
    if (p.wholesale_price > 0 && p.wholesale_min_qty <= 0)
        ctx.addIssue({ code: 'custom', path: ['wholesale_min_qty'], message: 'Indique a partir de que quantidade se aplica o preço de grosso.' });
    if (p.wholesale_price > 0 && p.wholesale_price >= p.sale_price)
        ctx.addIssue({ code: 'custom', path: ['wholesale_price'], message: 'O preço de grosso deve ser menor que o preço normal.' });
    if (!p.allows_fraction && p.initial_stock % 1 !== 0)
        ctx.addIssue({ code: 'custom', path: ['initial_stock'], message: 'Este produto não aceita quantidades com casas decimais.' });
});
export type ProductData = z.infer<typeof productSchema>;

const categorySchema = z.object({
    name: requiredName('O nome da categoria', 2, 60),
    icon,
    sort_order: z.coerce.number().int().min(0).max(999).default(0),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida.').default('#64748b'),
});

// the store does not use batches: valid_stock / next_expiry stay empty (compatible with the client)
const SELECT_PRODUCT = `
    SELECT p.*, c.name AS category, c.color AS category_color, f.name AS supplier,
           NULL AS valid_stock, NULL AS next_expiry
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN suppliers f ON f.id = p.supplier_id`;

export async function getProduct(companyId: number, id: number) {
    const p = await q1(`${SELECT_PRODUCT} WHERE p.id = ? AND p.company_id = ?`, id, companyId);
    if (!p) throw notFound('Produto não encontrado.');
    return p;
}

/** Pharmacy fields do not exist in the store. */
export const adjust = (d: ProductData): ProductData => ({ ...d, requires_prescription: false, tracks_batches: false, active_ingredient: '', dosage: '', dosage_form: '' });

const COLUMNS = ['name', 'code', 'barcode', 'category_id', 'supplier_id', 'unit', 'allows_fraction', 'pack',
    'units_per_pack', 'pack_price', 'sale_price', 'cost_price', 'wholesale_price', 'wholesale_min_qty', 'min_stock',
    'tracks_stock', 'active_ingredient', 'dosage', 'dosage_form', 'requires_prescription', 'tracks_batches', 'brand', 'location',
    'icon', 'description', 'available'] as const;
const choose = (d: ProductData) => Object.fromEntries(COLUMNS.map((k) => [k, d[k]]));

async function validateReferences(companyId: number, d: ProductData) {
    await validateIcon(d.icon);
    if (d.category_id && !await q1('SELECT 1 FROM categories WHERE id = ? AND company_id = ?', d.category_id, companyId)) throw notFound('Categoria não encontrada.');
    if (d.supplier_id && !await q1('SELECT 1 FROM suppliers WHERE id = ? AND company_id = ?', d.supplier_id, companyId)) throw notFound('Fornecedor não encontrado.');
}

/** Inserts the product and, if there is any, its initial stock. */
export async function createProduct(s: Session, d: ProductData): Promise<number> {
    const id = await insert('products', { ...choose(d), company_id: s.companyId });
    if (d.tracks_stock && d.initial_stock > 0)
        await entryWith(s.companyId, s.userId, { product_id: id, quantity: d.initial_stock, mode: 'unit', unit_cost: d.cost_price, document: 'Stock inicial' });
    return id;
}

// ---------------------------------------------------------------- products
const products = new Routes('/products');
const manager = requireRole('manager');

products.get('/', async (req) => {
    const text = String(req.query.q || '').trim();
    const term = `%${text.toLowerCase()}%`;
    const category = req.query.category ? Number(req.query.category) : null;
    return await q(`${SELECT_PRODUCT}
        WHERE p.company_id = ? AND (? OR p.active = 1)
          AND (? = '%%' OR LOWER(p.name) LIKE ? OR LOWER(p.code) LIKE ? OR p.barcode = ? OR LOWER(p.brand) LIKE ?)
          AND (? IS NULL OR p.category_id = ?)
          AND (NOT ? OR (p.tracks_stock = 1 AND p.stock <= p.min_stock))
        ORDER BY LOWER(p.name) LIMIT 5000`,
        req.session.companyId, req.query.inactive === '1', term, term, term, text, term, category, category, req.query.low === '1');
});

products.get('/:id', async (req) => await getProduct(req.session.companyId, idParam(req.params.id)));

products.post('/', manager, validateBody(productSchema), async (req) => {
    const s: Session = req.session;
    const d = adjust(req.body);
    await validateReferences(s.companyId, d);
    const id = await transaction(() => createProduct(s, d));
    return await getProduct(s.companyId, id);
});

/** Many products at once (Excel): confirm = false only checks; true saves everything or nothing. */
products.post('/import', manager, async (req) => {
    const d = importSchema.parse(req.body ?? {});
    return await importProducts(req.session, d);
});

products.put('/:id', manager, validateBody(productSchema), async (req) => {
    const id = idParam(req.params.id);
    const d = adjust(req.body);
    await validateReferences(req.session.companyId, d);
    if (!await update('products', { ...choose(d), updated_at: new Date() }, 'id = ? AND company_id = ?', id, req.session.companyId))
        throw notFound('Produto não encontrado.');
    return await getProduct(req.session.companyId, id);
});

/** Change only the price (quick edit in the list). */
products.patch('/:id/price', manager, validateBody(z.object({
    sale_price: money.refine((v) => v > 0, 'O preço deve ser maior que zero.'),
    pack_price: money.optional(),
})), async (req) => {
    const id = idParam(req.params.id);
    const p = await q1<{ wholesale_price: number }>('SELECT wholesale_price FROM products WHERE id = ? AND company_id = ?', id, req.session.companyId);
    if (!p) throw notFound('Produto não encontrado.');
    if (p.wholesale_price > 0 && req.body.sale_price <= p.wholesale_price) throw invalidRequest('O preço tem de ser maior que o preço de grosso.');
    await update('products', { sale_price: req.body.sale_price, pack_price: req.body.pack_price, updated_at: new Date() }, 'id = ?', id);
    return await q1('SELECT id, sale_price, pack_price FROM products WHERE id = ?', id);
});

products.patch('/:id/available', validateBody(z.object({ available: z.boolean() })), async (req) => {
    const id = idParam(req.params.id);
    if (!await update('products', { available: req.body.available, updated_at: new Date() }, 'id = ? AND company_id = ?', id, req.session.companyId))
        throw notFound('Produto não encontrado.');
    return { id, available: req.body.available };
});

products.patch('/:id/active', manager, async (req) => {
    const id = idParam(req.params.id);
    const active = req.body?.active !== false;
    if (!await update('products', { active, updated_at: new Date() }, 'id = ? AND company_id = ?', id, req.session.companyId))
        throw notFound('Produto não encontrado.');
    return { id, active };
});

// ---------------------------------------------------------------- categories
const categories = new Routes('/categories');

categories.get('/', async (req) => await q(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.active = 1) AS products
     FROM categories c WHERE c.company_id = ? ORDER BY c.sort_order, LOWER(c.name)`, req.session.companyId));

categories.post('/', manager, validateBody(categorySchema), async (req) => {
    await validateIcon(req.body.icon);
    const id = await insert('categories', { ...req.body, company_id: req.session.companyId });
    return await q1('SELECT * FROM categories WHERE id = ?', id);
});

categories.put('/:id', manager, validateBody(categorySchema), async (req) => {
    const id = idParam(req.params.id);
    await validateIcon(req.body.icon);
    if (!await update('categories', req.body, 'id = ? AND company_id = ?', id, req.session.companyId)) throw notFound('Categoria não encontrada.');
    return await q1('SELECT * FROM categories WHERE id = ?', id);
});

categories.delete('/:id', manager, async (req) => {
    if (!(await run('DELETE FROM categories WHERE id = ? AND company_id = ?', idParam(req.params.id), req.session.companyId)).changes)
        throw notFound('Categoria não encontrada.');
    return { ok: true };
});

// ---------------------------------------------------------------- suppliers
const suppliers = new Routes('/suppliers');
const supplierSchema = z.object({
    name: requiredName('O nome do fornecedor', 2, 120),
    tax_id: taxId, phone, email,
    address: text(250),
    active: z.boolean().default(true),
});

suppliers.get('/', async (req) => await q(
    `SELECT f.*, (SELECT COUNT(*) FROM products p WHERE p.supplier_id = f.id AND p.active = 1) AS products
     FROM suppliers f WHERE f.company_id = ? ORDER BY f.active DESC, LOWER(f.name)`, req.session.companyId));

suppliers.post('/', manager, validateBody(supplierSchema), async (req) => {
    const id = await insert('suppliers', { ...req.body, company_id: req.session.companyId });
    return await q1('SELECT * FROM suppliers WHERE id = ?', id);
});

suppliers.put('/:id', manager, validateBody(supplierSchema), async (req) => {
    const id = idParam(req.params.id);
    if (!await update('suppliers', req.body, 'id = ? AND company_id = ?', id, req.session.companyId)) throw notFound('Fornecedor não encontrado.');
    return await q1('SELECT * FROM suppliers WHERE id = ?', id);
});
