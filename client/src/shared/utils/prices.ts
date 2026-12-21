// shared/utils/prices.ts — the same computation as the server, to show the price in the cart before confirming.
export interface Product {
    id: number; name: string; code: string; barcode: string; unit: string; allows_fraction: boolean;
    pack: string; units_per_pack: number; pack_price: number; sale_price: number; cost_price: number;
    wholesale_price: number; wholesale_min_qty: number; stock: number; min_stock: number; tracks_stock: boolean;
    tracks_batches: boolean; requires_prescription: boolean; active_ingredient: string; dosage: string; dosage_form: string;
    brand: string; location: string; category_id: number | null; category: string | null; category_color: string | null;
    supplier_id: number | null; supplier: string | null; valid_stock: number | null; next_expiry: string | null; active: boolean;
    icon: string; description: string; available: boolean;
}

export type Mode = 'unit' | 'pack';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const hasPack = (p: Product) => !!p.pack && p.units_per_pack > 0;
export const packPrice = (p: Product) => (p.pack_price > 0 ? p.pack_price : r2(p.sale_price * p.units_per_pack));

export function line(p: Product, mode: Mode, qty: number) {
    if (mode === 'pack') {
        const price = packPrice(p);
        return { unit: p.pack, price, total: r2(price * qty), base: qty * p.units_per_pack, wholesale: false };
    }
    const wholesale = p.wholesale_price > 0 && p.wholesale_min_qty > 0 && qty >= p.wholesale_min_qty;
    const price = wholesale ? p.wholesale_price : p.sale_price;
    return { unit: p.unit, price, total: r2(price * qty), base: qty, wholesale };
}

/**
 * Document VAT on the amount after discount (same computation as the server).
 * 'included': the total does not change; 'added': VAT is added to the total.
 */
export function computeVat(base: number, withVat: boolean, r: { vat: number; vat_mode: 'included' | 'added' }) {
    const rate = withVat ? Number(r.vat) || 0 : 0;
    if (!(rate > 0)) return { vat_rate: 0, vat_amount: 0, vat_added: false, total: r2(base) };
    if (r.vat_mode === 'added') {
        const amount = r2(base * rate / 100);
        return { vat_rate: rate, vat_amount: amount, vat_added: true, total: r2(base + amount) };
    }
    return { vat_rate: rate, vat_amount: r2(base - base / (1 + rate / 100)), vat_added: false, total: r2(base) };
}

/** How much can be sold (products with batches: only what is within its expiry date). */
export const available = (p: Product) => (!p.tracks_stock ? Infinity : p.tracks_batches ? Number(p.valid_stock || 0) : p.stock);
