// shared/utils/products-report.ts — a lista de produtos no formato dos relatórios, para baixar em Excel, PDF ou CSV.
import { isFood, now } from './formatting';
import { hasPack, packPrice, type Product } from './prices';
import type { Rel } from './print';

export function productsReport(products: Product[], type: string, title: string): Rel {
    const stock = (p: Product) => (p.track_stock ? p.stock : null);
    const lines = products.map((p) => ({
        name: p.name,
        code: p.code,
        barcode: p.barcode,
        category: p.category,
        brand: type === 'farmacia' ? [p.active_ingredient, p.dosage].filter(Boolean).join(' ') : p.brand,
        unidade: p.unidade,
        sale_price: p.sale_price,
        pack: hasPack(p) ? `${p.embalagem} (${p.pack_units})` : '',
        pack_price: hasPack(p) ? packPrice(p) : null,
        cost_price: p.cost_price,
        stock: stock(p),
        min_stock: p.track_stock ? p.min_stock : null,
        value: p.track_stock ? Math.round(Math.max(p.stock, 0) * p.cost_price * 100) / 100 : null,
        supplier: p.supplier,
        location: p.location,
    }));
    const columns: Rel['columns'] = [
        { k: 'name', label: 'Nome', type: 'text' },
        { k: 'code', label: 'Código', type: 'text' },
        { k: 'barcode', label: 'Código de barras', type: 'text' },
        { k: 'category', label: 'Categoria', type: 'text' },
        { k: 'brand', label: type === 'farmacia' ? 'Princípio activo' : 'Marca', type: 'text' },
        { k: 'supplier', label: 'Fornecedor', type: 'text' },
        { k: 'location', label: 'Localização', type: 'text' },
        { k: 'unidade', label: 'Unidade', type: 'text' },
        { k: 'sale_price', label: 'Preço', type: 'money' },
        { k: 'pack', label: 'Embalagem', type: 'text' },
        { k: 'pack_price', label: 'Preço embalagem', type: 'money' },
        { k: 'cost_price', label: 'Custo', type: 'money' },
        { k: 'stock', label: 'Stock', type: 'qty' },
        { k: 'min_stock', label: 'Mínimo', type: 'qty' },
        { k: 'value', label: 'Valor em stock', type: 'money', total: true },
    ];
    // colunas que ninguém preencheu só ocupam espaço
    const optional = ['code', 'barcode', 'brand', 'supplier', 'location', 'pack', 'pack_price'];
    return {
        title,
        description: `${products.length} registos`,
        columns: columns.filter(
            (c) => !(optional.includes(c.k) && lines.every((l) => !(l as any)[c.k])) && !(c.k === 'location' && isFood(type)),
        ),
        lines,
        totals: { value: Math.round(lines.reduce((t, l) => t + (l.value || 0), 0) * 100) / 100 },
        from: null,
        until: null,
        generated_at: now().toISOString(),
    };
}
