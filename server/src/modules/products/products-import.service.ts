// modules/products/products-import.service.ts — registar muitos produtos de uma vez (exemplar em Excel).
// Cada linha passa pelas MESMAS regras do formulário (productSchema). Primeiro confere-se tudo (confirm = false);
// ao confirmar, ou entram todos os produtos ou não entra nenhum. Produtos que já existem nunca são alterados.
import { z } from 'zod';
import { query, transaction } from '../../db/connection';
import { Category, Supplier } from '../../models';
import { badRequest } from '../../shared/errors';
import { nameRequired } from '../../shared/utils/validation';
import type { Session } from '../../middleware/auth';
import { productSchema, type ProductData } from './products.schema';
import { adjustOnType, createMany } from './products.service';

const MAX_ROWS = 2000;

export const importSchema = z.object({
    confirm: z.boolean().default(false),
    rows: z
        .array(z.looseObject({ line: z.number().int().positive() }))
        .min(1, 'O ficheiro não tem produtos.')
        .max(MAX_ROWS, `Máximo de ${MAX_ROWS} produtos por ficheiro.`),
});

interface Issue {
    line: number;
    name: string;
    field?: string;
    message: string;
}
interface Ready {
    line: number;
    data: ProductData;
    category: string;
    supplier: string;
}

const lower = (v: unknown) =>
    String(v ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
/** O mesmo nome com outra marca ou dosagem é outro produto. */
const keyOf = (p: Record<string, any>) => [p.name, p.brand, p.active_ingredient, p.dosage, p.method].map(lower).join('|');

const optionalName = (label: string, max: number) =>
    z.preprocess((v) => (lower(v) ? v : ''), z.union([z.literal(''), nameRequired(label, 2, max)]));
const categoryName = optionalName('O nome da categoria', 60);
const supplierName = optionalName('O nome do fornecedor', 120);

/** O que o formulário não deixa preencher, aqui é erro: assim nada do que foi escrito se perde em silêncio. */
function extraIssues(p: ProductData): [string, string][] {
    const e: [string, string][] = [];
    if (p.icon.startsWith('img:')) e.push(['icon', 'Use um emoji. As fotos põem-se depois, no sistema.']);
    if (!p.embalagem && p.pack_price > 0) e.push(['embalagem', 'Há preço por embalagem mas falta o nome da embalagem.']);
    if (!p.track_stock && p.initial_stock > 0) e.push(['track_stock', 'Para dar stock inicial ponha "Controlar stock" em Sim.']);
    const batches = p.track_batches && p.track_stock;
    if (batches && p.initial_stock > 0) {
        if (!p.batch_initial) e.push(['batch_initial', 'Indique o lote do stock inicial.']);
        if (!p.expiry_initial) e.push(['expiry_initial', 'Indique a validade do stock inicial.']);
    } else if (p.batch_initial || p.expiry_initial) {
        e.push(
            batches
                ? ['initial_stock', 'Há lote ou validade mas falta o stock inicial.']
                : ['track_batches', 'Há lote ou validade mas "Lotes e validade" ou "Controlar stock" está em Não.'],
        );
    }
    return e;
}

export async function importProducts(s: Session, { rows, confirm }: z.infer<typeof importSchema>) {
    const errors: Issue[] = [];
    const existing: Issue[] = [];
    const ready: Ready[] = [];

    const current = await query<any>(
        'SELECT name, code, barcode, brand, active_ingredient, dosage, method FROM products WHERE company_id = $1',
        [s.eid],
    );
    const keys = new Set(current.map(keyOf));
    const codes = new Map<string, string>(current.filter((p) => p.code).map((p) => [lower(p.code), p.name]));
    const barcodes = new Map<string, string>(current.filter((p) => p.barcode).map((p) => [p.barcode, p.name]));
    const seen = { key: new Map<string, number>(), code: new Map<string, number>(), barcode: new Map<string, number>() };

    for (const { line, category: rawCategory, supplier: rawSupplier, ...raw } of rows) {
        const name = String(raw.name ?? '').slice(0, 150);
        const found: [string | undefined, string][] = [];
        const parsed = productSchema.safeParse(raw);
        const category = categoryName.safeParse(rawCategory);
        const supplier = supplierName.safeParse(rawSupplier);
        if (!category.success) found.push(['category', 'O nome da categoria deve ter entre 2 e 60 letras.']);
        if (!supplier.success) found.push(['supplier', 'O nome do fornecedor deve ter entre 2 e 120 letras.']);
        if (!parsed.success) for (const i of parsed.error.issues) found.push([i.path.join('.') || undefined, i.message]);

        if (parsed.success) {
            const p = adjustOnType(parsed.data, s.type);
            const key = keyOf(p);
            const code = lower(p.code);
            if (keys.has(key)) {
                existing.push({ line, name, message: 'Já existe: não é alterado.' });
                continue;
            }
            found.push(...extraIssues(p));
            if (codes.has(code)) found.push(['code', `Código já usado por "${codes.get(code)}".`]);
            if (barcodes.has(p.barcode)) found.push(['barcode', `Código de barras já usado por "${barcodes.get(p.barcode)}".`]);
            const once = (map: Map<string, number>, v: string, field: string, what: string) => {
                if (!v) return;
                if (map.has(v)) found.push([field, `${what} repetido: já está na linha ${map.get(v)}.`]);
                else map.set(v, line);
            };
            once(seen.key, key, 'name', 'Produto');
            once(seen.code, code, 'code', 'Código');
            once(seen.barcode, p.barcode, 'barcode', 'Código de barras');
            if (!found.length) ready.push({ line, data: p, category: category.data as string, supplier: supplier.data as string });
        }
        for (const [field, message] of found) errors.push({ line, name, field, message });
    }

    // categorias e fornecedores pelo nome (sem ligar a maiúsculas); os que faltam são criados
    const idsByName = async (model: any) =>
        new Map<string, number>((await model.findAll({ attributes: ['id', 'name'], raw: true })).map((x: any) => [lower(x.name), x.id]));
    const categories = await idsByName(Category);
    const suppliers = await idsByName(Supplier);
    const missing = (map: Map<string, number>, field: 'category' | 'supplier') => {
        const m = new Map<string, string>();
        for (const r of ready) if (r[field] && !map.has(lower(r[field])) && !m.has(lower(r[field]))) m.set(lower(r[field]), r[field]);
        return [...m.values()];
    };
    const summary = {
        ready: ready.length,
        existing,
        errors,
        new_categories: missing(categories, 'category'),
        new_suppliers: missing(suppliers, 'supplier'),
        saved: 0,
    };
    if (!confirm) return summary;
    if (errors.length) throw badRequest(`Linha ${errors[0].line}: ${errors[0].message} Nenhum produto foi guardado.`);

    await transaction(async () => {
        for (const name of summary.new_categories) {
            const c: any = await Category.create({ name, color: '#64748b', icon: '', sort_order: 0, company_id: s.eid });
            categories.set(lower(name), c.id);
        }
        for (const name of summary.new_suppliers) {
            const f: any = await Supplier.create({ name, nuit: '', phone: '', email: '', address: '', active: true, company_id: s.eid });
            suppliers.set(lower(name), f.id);
        }
        await createMany(
            s,
            ready.map((r) => ({
                ...r.data,
                category_id: categories.get(lower(r.category)) ?? null,
                supplier_id: suppliers.get(lower(r.supplier)) ?? null,
            })),
        );
    });
    return { ...summary, saved: ready.length };
}
