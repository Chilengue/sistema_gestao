// modules/produtos/produtos.service.ts — produtos e categorias.
import { literal } from 'sequelize';
import { query, transaction, um } from '../../db/connection';
import { Category, Supplier, Product } from '../../models';
import { notFound, badRequest } from '../../shared/errors';
import type { Session } from '../../middleware/auth';
import { entryWith } from '../stock/stock.service';
import { r3 } from '../../shared/utils/validation';
import { validateIcon } from '../files/files.routes';
import type { ProductData } from './products.schema';

const SELECT_PRODUCT = `
    SELECT p.*, c.name AS category, c.color AS category_color, f.name AS supplier,
           lv.valid_stock, lv.next_expiry
    FROM products p
    LEFT JOIN categories c ON c.id = p.category_id
    LEFT JOIN suppliers f ON f.id = p.supplier_id
    LEFT JOIN LATERAL (
        SELECT SUM(quantity) FILTER (WHERE expiry >= CURRENT_DATE) AS valid_stock,
               MIN(expiry) FILTER (WHERE quantity > 0 AND expiry >= CURRENT_DATE) AS next_expiry
        FROM batches WHERE product_id = p.id AND quantity > 0
    ) lv ON p.track_batches`;

export async function list(companyId: number, f: { q?: string; category?: number; low?: boolean; inactive?: boolean }) {
    const term = `%${(f.q || '').trim().toLowerCase()}%`;
    return query(
        `${SELECT_PRODUCT}
         WHERE p.company_id = $1 AND ($5 OR p.active)
           AND ($2 = '%%' OR lower(p.name) LIKE $2 OR lower(p.code) LIKE $2 OR p.barcode = $6
                OR lower(p.active_ingredient) LIKE $2 OR lower(p.brand) LIKE $2)
           AND ($3::int IS NULL OR p.category_id = $3)
           AND (NOT $4 OR (p.track_stock AND p.stock <= p.min_stock))
         ORDER BY p.name LIMIT 5000`,
        [companyId, term, f.category || null, !!f.low, !!f.inactive, (f.q || '').trim()],
    );
}

export async function get(companyId: number, id: number) {
    const p = await um(`${SELECT_PRODUCT} WHERE p.id = $1 AND p.company_id = $2`, [id, companyId]);
    if (!p) throw notFound('Produto não encontrado.');
    return p;
}

/** Campos de farmácia só existem na farmácia; na ferragem ficam desligados. */
export function adjustOnType(d: ProductData, type: Session['type']): ProductData {
    if (type !== 'farmacia')
        return { ...d, requires_prescription: false, track_batches: false, active_ingredient: '', dosage: '', method: '' };
    return d;
}

const COLUMNS = [
    'name',
    'code',
    'barcode',
    'category_id',
    'supplier_id',
    'unidade',
    'allow_fraction',
    'embalagem',
    'pack_units',
    'pack_price',
    'sale_price',
    'cost_price',
    'wholesale_price',
    'wholesale_qty',
    'min_stock',
    'track_stock',
    'active_ingredient',
    'dosage',
    'method',
    'requires_prescription',
    'track_batches',
    'brand',
    'location',
    'icon',
    'description',
    'available',
] as const;
const choose = (d: ProductData) => Object.fromEntries(COLUMNS.map((k) => [k, d[k]]));

async function validateReferences(d: ProductData) {
    await validateIcon(d.icon);
    // com o RLS, findByPk só encontra categorias/fornecedores da própria empresa
    if (d.category_id && !(await Category.findByPk(d.category_id))) throw notFound('Categoria não encontrada.');
    if (d.supplier_id && !(await Supplier.findByPk(d.supplier_id))) throw notFound('Fornecedor não encontrado.');
}

export async function create(s: Session, data: ProductData) {
    const d = adjustOnType(data, s.type);
    if (d.track_batches && d.track_stock && d.initial_stock > 0 && (!d.batch_initial || !d.expiry_initial))
        throw badRequest('Para dar stock inicial indique o lote e a validade.', { batch_initial: 'Obrigatório com stock inicial.' });
    const id = await transaction(async (c) => {
        await validateReferences(d);
        const p: any = await Product.create({ ...choose(d), company_id: s.eid });
        if (d.track_stock && d.initial_stock > 0) {
            await entryWith(c, s.eid, s.uid, {
                product_id: p.id,
                quantity: d.initial_stock,
                mode: 'unidade',
                unit_cost: d.cost_price,
                batch: d.batch_initial,
                expiry: d.expiry_initial,
                document: 'Stock inicial',
            });
        }
        return p.id as number;
    });
    return get(s.eid, id);
}

/**
 * Muitos produtos NOVOS de uma vez (Excel), em blocos: um a um, 2000 produtos demoravam mais de meio minuto.
 * O resultado é o mesmo de create(). Quem chama já validou os dados e obteve category_id/supplier_id da própria empresa.
 */
export async function createMany(s: Session, all: ProductData[]) {
    const BLOCK = 500;
    await transaction(async (c) => {
        for (let i = 0; i < all.length; i += BLOCK) {
            const block = all.slice(i, i + BLOCK).map((d) => adjustOnType(d, s.type));
            const created: any[] = await Product.bulkCreate(
                block.map((d) => ({ ...choose(d), stock: d.track_stock ? r3(d.initial_stock) : 0, company_id: s.eid })),
                { returning: true },
            );
            const entries = block
                .map((d, j) => ({ d, id: created[j].id as number }))
                .filter(({ d }) => d.track_stock && d.initial_stock > 0);
            if (!entries.length) continue;
            const batches = new Map<number, number>();
            const withBatch = entries.filter(({ d }) => d.track_batches);
            if (withBatch.length) {
                const { rows } = await c.query<{ id: number; product_id: number }>(
                    `INSERT INTO batches (company_id, product_id, number, expiry, quantity)
                     SELECT $1, * FROM unnest($2::int[], $3::text[], $4::date[], $5::numeric[]) RETURNING id, product_id`,
                    [
                        s.eid,
                        withBatch.map((e) => e.id),
                        withBatch.map(({ d }) => d.batch_initial.toUpperCase()),
                        withBatch.map(({ d }) => d.expiry_initial),
                        withBatch.map(({ d }) => r3(d.initial_stock)),
                    ],
                );
                rows.forEach((b) => batches.set(b.product_id, b.id));
            }
            await c.query(
                `INSERT INTO stock_movements (company_id, product_id, batch_id, type, quantity, balance_after, unit_cost, document, reason, user_id)
                 SELECT $1, x.id, x.batch, 'entrada', x.qty, x.qty, x.cost, 'Stock inicial', '', $2
                 FROM unnest($3::int[], $4::int[], $5::numeric[], $6::numeric[]) WITH ORDINALITY AS x(id, batch, qty, cost, n) ORDER BY x.n`,
                [
                    s.eid,
                    s.uid,
                    entries.map((e) => e.id),
                    entries.map((e) => batches.get(e.id) ?? null),
                    entries.map(({ d }) => r3(d.initial_stock)),
                    entries.map(({ d }) => d.cost_price),
                ],
            );
        }
    });
}

export async function update(s: Session, id: number, data: ProductData) {
    const d = adjustOnType(data, s.type);
    await validateReferences(d);
    const [n] = await Product.update({ ...choose(d), updated_at: new Date() }, { where: { id } });
    if (!n) throw notFound('Produto não encontrado.');
    return get(s.eid, id);
}

/** Mudar só o preço (edição rápida na lista / cardápio). */
export async function changePrice(id: number, sale_price: number, pack_price?: number) {
    const p: any = await Product.findByPk(id);
    if (!p) throw notFound('Produto não encontrado.');
    if (p.wholesale_price > 0 && sale_price <= p.wholesale_price) throw badRequest('O preço tem de ser maior que o preço de grosso.');
    await p.update({ sale_price, ...(pack_price !== undefined ? { pack_price } : {}), updated_at: new Date() });
    return { id, sale_price: p.sale_price, pack_price: p.pack_price };
}

/** Restaurante: marcar um prato como esgotado/disponível (qualquer trabalhador). */
export async function changeAvailable(id: number, available: boolean) {
    const [n] = await Product.update({ available, updated_at: new Date() }, { where: { id } });
    if (!n) throw notFound('Produto não encontrado.');
    return { id, available };
}

export async function setActive(_companyId: number, id: number, active: boolean) {
    const [n] = await Product.update({ active, updated_at: new Date() }, { where: { id } });
    if (!n) throw notFound('Produto não encontrado.');
    return { id, active };
}

// ---------------------------------------------------------------- categorias (modelo Sequelize)
export const listCategories = (_companyId: number) =>
    Category.findAll({
        attributes: {
            include: [[literal('(SELECT COUNT(*) FROM products p WHERE p.category_id = categories.id AND p.active)'), 'products']],
        },
        order: [
            ['sort_order', 'ASC'],
            ['name', 'ASC'],
        ],
        raw: true,
    });

export async function createCategory(companyId: number, d: { name: string; color: string; icon?: string; sort_order?: number }) {
    await validateIcon(d.icon);
    return Category.create({ ...d, company_id: companyId });
}

export async function updateCategory(
    _companyId: number,
    id: number,
    d: { name: string; color: string; icon?: string; sort_order?: number },
) {
    const c = await Category.findByPk(id);
    if (!c) throw notFound('Categoria não encontrada.');
    await validateIcon(d.icon);
    return c.update(d);
}

export async function removeCategory(_companyId: number, id: number) {
    const n = await Category.destroy({ where: { id } });
    if (!n) throw notFound('Categoria não encontrada.');
    return { ok: true };
}
