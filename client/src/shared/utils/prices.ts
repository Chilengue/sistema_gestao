// shared/utils/precos.ts — o mesmo cálculo do servidor, para mostrar o preço no carrinho antes de confirmar.
export interface Product {
    id: number;
    name: string;
    code: string;
    barcode: string;
    unidade: string;
    allow_fraction: boolean;
    embalagem: string;
    pack_units: number;
    pack_price: number;
    sale_price: number;
    cost_price: number;
    wholesale_price: number;
    wholesale_qty: number;
    stock: number;
    min_stock: number;
    track_stock: boolean;
    track_batches: boolean;
    requires_prescription: boolean;
    active_ingredient: string;
    dosage: string;
    method: string;
    brand: string;
    location: string;
    category_id: number | null;
    category: string | null;
    category_color: string | null;
    supplier_id: number | null;
    supplier: string | null;
    valid_stock: number | null;
    next_expiry: string | null;
    active: boolean;
    icon: string;
    description: string;
    available: boolean;
}

export type Mode = 'unidade' | 'embalagem';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const hasPack = (p: Product) => !!p.embalagem && p.pack_units > 0;
export const packPrice = (p: Product) => (p.pack_price > 0 ? p.pack_price : r2(p.sale_price * p.pack_units));

export function line(p: Product, mode: Mode, qty: number) {
    if (mode === 'embalagem') {
        const price = packPrice(p);
        return { unidade: p.embalagem, price, total: r2(price * qty), base: qty * p.pack_units, wholesale: false };
    }
    const wholesale = p.wholesale_price > 0 && p.wholesale_qty > 0 && qty >= p.wholesale_qty;
    const price = wholesale ? p.wholesale_price : p.sale_price;
    return { unidade: p.unidade, price, total: r2(price * qty), base: qty, wholesale };
}

/**
 * IVA do documento sobre o valor já com desconto (o mesmo cálculo do servidor).
 * 'incluido': o total não muda; 'acrescido': o IVA soma-se ao total.
 */
export function calculateIva(base: number, withVat: boolean, r: { iva: number; vat_mode: 'incluido' | 'acrescido' }) {
    const rate = withVat ? Number(r.iva) || 0 : 0;
    if (!(rate > 0)) return { vat_rate: 0, vat_amount: 0, vat_added: false, total: r2(base) };
    if (r.vat_mode === 'acrescido') {
        const value = r2((base * rate) / 100);
        return { vat_rate: rate, vat_amount: value, vat_added: true, total: r2(base + value) };
    }
    return { vat_rate: rate, vat_amount: r2(base - base / (1 + rate / 100)), vat_added: false, total: r2(base) };
}

/** Quanto se pode vender (produtos com lote: só o que está dentro da validade). */
export const available = (p: Product) => (!p.track_stock ? Infinity : p.track_batches ? Number(p.valid_stock || 0) : p.stock);
