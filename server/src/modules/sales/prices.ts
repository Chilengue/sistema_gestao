// modules/vendas/precos.ts — preço de uma linha conforme a forma de venda.
//   modo 'unidade'   → vende na unidade base (2,5 kg de pregos, 6 comprimidos); aplica preço de grosso
//   modo 'embalagem' → vende a embalagem inteira (1 caixa de 20 comprimidos, 3 sacos de cimento)
import { badRequest } from '../../shared/errors';
import { r2, r3 } from '../../shared/utils/validation';

export interface ProductPrice {
    id: number;
    name: string;
    unidade: string;
    allow_fraction: boolean;
    embalagem: string;
    pack_units: number;
    pack_price: number;
    sale_price: number;
    wholesale_price: number;
    wholesale_qty: number;
    cost_price: number;
}

export interface Line {
    product_id: number;
    name: string;
    mode: 'unidade' | 'embalagem';
    sale_unit: string;
    sale_qty: number;
    quantity: number;
    unit_price: number;
    total: number;
}

export function packPrice(p: ProductPrice): number {
    return p.pack_price > 0 ? p.pack_price : r2(p.sale_price * p.pack_units);
}

export function calculateLine(p: ProductPrice, mode: 'unidade' | 'embalagem', qty: number, priceFixed?: number): Line {
    if (!(qty > 0)) throw badRequest(`Quantidade inválida para "${p.name}".`);
    if (mode === 'embalagem') {
        if (!p.embalagem || !(p.pack_units > 0)) throw badRequest(`"${p.name}" não se vende por embalagem.`);
        if (qty % 1 !== 0) throw badRequest(`Embalagens de "${p.name}" só em números inteiros (ex.: 1, 2, 3 ${p.embalagem}s).`);
        const price = priceFixed ?? packPrice(p);
        return {
            product_id: p.id,
            name: p.name,
            mode,
            sale_unit: p.embalagem,
            sale_qty: qty,
            quantity: r3(qty * p.pack_units),
            unit_price: price,
            total: r2(price * qty),
        };
    }
    if (!p.allow_fraction && qty % 1 !== 0) throw badRequest(`"${p.name}" vende-se em ${p.unidade} inteiros (sem casas decimais).`);
    const wholesale = p.wholesale_price > 0 && p.wholesale_qty > 0 && qty >= p.wholesale_qty;
    const price = priceFixed ?? (wholesale ? p.wholesale_price : p.sale_price);
    return {
        product_id: p.id,
        name: p.name,
        mode,
        sale_unit: p.unidade,
        sale_qty: r3(qty),
        quantity: r3(qty),
        unit_price: price,
        total: r2(price * qty),
    };
}
