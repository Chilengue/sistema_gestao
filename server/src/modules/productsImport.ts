// server/src/modules/productsImport.ts — registar muitos produtos de uma vez (exemplar em Excel).
// Cada linha passa pelas MESMAS regras do formulário (productSchema). Primeiro confere-se tudo (confirm = false);
// ao confirmar, ou entram todos os produtos ou não entra nenhum. Produtos que já existem nunca são alterados.
import { z } from 'zod';
import { insert, q, transaction } from '../db/database';
import { invalidRequest } from '../http/errors';
import type { Session } from '../http/router';
import { requiredName } from '../shared/validation';
import { adjust, createProduct, productSchema, type ProductData } from './products';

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

/** Para comparar nomes como o MySQL compara: sem ligar a maiúsculas nem a acentos. */
const lower = (v: unknown) =>
    String(v ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
/** O mesmo nome com outra marca é outro produto. */
const keyOf = (p: Record<string, any>) => [p.name, p.brand].map(lower).join('|');

const optionalName = (label: string, max: number) =>
    z.preprocess((v) => (lower(v) ? v : ''), z.union([z.literal(''), requiredName(label, 2, max)]));
const categoryName = optionalName('O nome da categoria', 60);
const supplierName = optionalName('O nome do fornecedor', 120);

/** O que o formulário não deixa preencher, aqui é erro: assim nada do que foi escrito se perde em silêncio. */
function extraIssues(p: ProductData): [string, string][] {
    const e: [string, string][] = [];
    if (p.icon.startsWith('img:')) e.push(['icon', 'Use um emoji. As fotos põem-se depois, no sistema.']);
    if (!p.pack && p.pack_price > 0) e.push(['pack', 'Há preço por embalagem mas falta o nome da embalagem.']);
    if (!p.tracks_stock && p.initial_stock > 0) e.push(['tracks_stock', 'Para dar stock inicial ponha "Controlar stock" em Sim.']);
    return e;
}

export async function importProducts(s: Session, { rows, confirm }: z.infer<typeof importSchema>) {
    const errors: Issue[] = [];
    const existing: Issue[] = [];
    const ready: Ready[] = [];

    const current = await q<any>('SELECT name, code, barcode, brand FROM products WHERE company_id = ?', s.companyId);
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
            const p = adjust(parsed.data);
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
    const idsByName = async (table: 'categories' | 'suppliers') =>
        new Map<string, number>((await q(`SELECT id, name FROM ${table} WHERE company_id = ?`, s.companyId)).map((x: any) => [lower(x.name), x.id]));
    const categories = await idsByName('categories');
    const suppliers = await idsByName('suppliers');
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
    if (errors.length) throw invalidRequest(`Linha ${errors[0].line}: ${errors[0].message} Nenhum produto foi guardado.`);

    await transaction(async () => {
        for (const name of summary.new_categories) {
            categories.set(lower(name), await insert('categories', { name, company_id: s.companyId }));
        }
        for (const name of summary.new_suppliers) {
            suppliers.set(lower(name), await insert('suppliers', { name, company_id: s.companyId }));
        }
        for (const r of ready)
            await createProduct(s, {
                ...r.data,
                category_id: categories.get(lower(r.category)) ?? null,
                supplier_id: suppliers.get(lower(r.supplier)) ?? null,
            });
    });
    return { ...summary, saved: ready.length };
}
