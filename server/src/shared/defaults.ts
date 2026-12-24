// server/src/shared/defaults.ts — default values (colours, categories, units, settings and receipt), same as the client.
export type CompanyType = 'pharmacy' | 'hardware' | 'retail' | 'restaurant' | 'snackbar';
/** Business types this version creates: shop and small snack bar / takeaway. */
export const SUPPORTED_TYPES = ['retail', 'snackbar'] as const;
export type SupportedType = typeof SUPPORTED_TYPES[number];
export const supportedType = (t: unknown): SupportedType => (t === 'snackbar' ? 'snackbar' : 'retail');

export interface Colors { primary: string; menu: string; accent: string; background: string }

export interface ReceiptConfig {
    paper: '80' | '58' | 'a4' | 'a5'; // 80 mm / 58 mm thermal slip, A4 or A5 sheet (half sheet, like the cash sale book)
    template: 'standard' | 'vd';        // vd = same as the "Venda a Dinheiro" (cash sale) book (Qty / Description / Total table)
    header: string;              // line under the name (opening hours, M-Pesa…)
    footer: string;                 // closing message
    show_vat: boolean;           // VAT on by default for each sale / quote (can be turned off per document)
    vat: number;                    // rate (%)
    vat_mode: 'included' | 'added'; // included = prices already include VAT; added = VAT is added to the total
    copies: number;
    auto_print: boolean;         // open the print dialog right after the sale
    // details shown in the header of the receipt, the cash sale and the quote
    icon: string;                  // logo: emoji (🚗 🔧 💊…) or photo "img:<id>"
    legal_form: string;             // legal form: "Sociedade Unipessoal, Lda"
    activity: string;             // "Venda de todo tipo de peças de viaturas"
    mobile: string;             // mobile 1 (empty = company phone)
    mobile2: string;             // mobiles 2, 3 and 4 (optional)
    mobile3: string;
    mobile4: string;
    city: string;             // "Maputo - Moçambique"
    sale_title: string;           // "VENDA A DINHEIRO" (empty = automatic)
    quote_title: string;         // "COTAÇÃO" (empty = automatic)
    show_icons: boolean;        // icon of each product next to its name
    logo_background: boolean;            // large, light logo in the background, like letterhead paper / watermark
    // before = at the top, in its own band BEFORE the company details (not under the text);
    // top = behind the header; center = watermark in the middle of the sheet; footer = behind the end of the sheet
    logo_background_position: 'before' | 'top' | 'center' | 'footer';
    logo_background_align: 'left' | 'center' | 'right';
    logo_background_opacity: number; // 5 a 100 (%)
    logo_background_invert: boolean;   // logo on a dark background: inverts the colours so the background disappears on paper
    logo_size: number;           // 50 to 300 (%): logo size in the header and on the letterhead
}

export interface CompanyConfig {
    quote_validity_days: number;      // days
    reservation_validity_days: number;        // days
    credit_term_days: number;           // days to pay a credit sale
    operator_max_discount: number;   // maximum % an operator can give
    expiry_alert_days: number;    // pharmacy: warn about batches expiring within N days
    require_cash_register: boolean;           // only sells with the cash register open
    online_orders: boolean;         // restaurant: accepts orders on the public page
    deliveries: boolean;               // restaurant: home delivery
    kitchen_ticket: boolean;           // snack bar: prints the kitchen slip (order number, items, no prices) with each order
    receipt: ReceiptConfig;
}

export const DEFAULT_COLORS: Record<CompanyType, Colors> = {
    pharmacy: { primary: '#059669', menu: '#053d2e', accent: '#0ea5e9', background: '#f3f7f5' },
    hardware: { primary: '#c2410c', menu: '#1c1917', accent: '#f59e0b', background: '#f5f5f4' },
    retail: { primary: '#2563eb', menu: '#0f172a', accent: '#f97316', background: '#f4f6fa' },
    restaurant: { primary: '#be123c', menu: '#1f0b10', accent: '#f59e0b', background: '#faf6f5' },
    snackbar: { primary: '#ea580c', menu: '#1c1410', accent: '#facc15', background: '#fbf7f2' },
};

export const DEFAULT_RECEIPT: ReceiptConfig = {
    paper: '80', template: 'standard', header: '', footer: 'Obrigado pela preferência!', show_vat: true, vat: 16, vat_mode: 'included', copies: 1, auto_print: false,
    icon: '', legal_form: '', activity: '', mobile: '', mobile2: '', mobile3: '', mobile4: '', city: '', sale_title: '', quote_title: '', show_icons: false,
    logo_background: false, logo_background_position: 'top', logo_background_align: 'center', logo_background_opacity: 22, logo_background_invert: false, logo_size: 100,
};

export const DEFAULT_CONFIG: CompanyConfig = {
    quote_validity_days: 15, reservation_validity_days: 7, credit_term_days: 30, operator_max_discount: 10,
    expiry_alert_days: 90, require_cash_register: true, online_orders: true, deliveries: true, kitchen_ticket: true, receipt: DEFAULT_RECEIPT,
};

/** Merges the saved configuration with the defaults (receipt included). */
export function completeConfig(c: any): CompanyConfig {
    const receipt: ReceiptConfig = { ...DEFAULT_RECEIPT, ...(c?.receipt || {}) };
    // old versions kept both numbers in the same field: "85 075 5680 / 86 735 0762"
    if (!c?.receipt?.mobile2 && receipt.mobile.includes('/')) {
        const [t1, t2 = '', t3 = '', ...rest] = receipt.mobile.split('/').map((t) => t.trim());
        Object.assign(receipt, { mobile: t1, mobile2: t2, mobile3: t3, mobile4: rest.join(' / ') });
    }
    return { ...DEFAULT_CONFIG, ...(c || {}), receipt };
}

export interface Vat { vat_rate: number; vat_amount: number; vat_added: boolean; total: number }

/**
 * VAT of a document (sale or quote) on the amount after discount.
 *   withVat = false       → no VAT (rate 0)
 *   mode 'included'       → the total does not change; shows how much of the total is VAT
 *   mode 'added'          → VAT is added to the total (the customer pays VAT on top)
 */
export function computeVat(base: number, withVat: boolean, r: ReceiptConfig): Vat {
    const rate = withVat ? Number(r.vat) || 0 : 0;
    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    if (!(rate > 0)) return { vat_rate: 0, vat_amount: 0, vat_added: false, total: r2(base) };
    if (r.vat_mode === 'added') {
        const amount = r2(base * rate / 100);
        return { vat_rate: rate, vat_amount: amount, vat_added: true, total: r2(base + amount) };
    }
    return { vat_rate: rate, vat_amount: r2(base - base / (1 + rate / 100)), vat_added: false, total: r2(base) };
}

export const DEFAULT_CATEGORIES: Record<CompanyType, [string, string][]> = {
    pharmacy: [
        ['Analgésicos e antipiréticos', '#ef4444'], ['Antibióticos', '#8b5cf6'], ['Anti-inflamatórios', '#f97316'],
        ['Vitaminas e suplementos', '#eab308'], ['Higiene e cuidado pessoal', '#06b6d4'], ['Primeiros socorros', '#dc2626'],
        ['Bebé e mamã', '#ec4899'], ['Dermocosmética', '#14b8a6'],
    ],
    hardware: [
        ['Cimento e agregados', '#78716c'], ['Ferro e aço', '#475569'], ['Tintas', '#e11d48'], ['Canalização', '#0284c7'],
        ['Electricidade', '#eab308'], ['Ferramentas', '#ea580c'], ['Parafusos e pregos', '#64748b'], ['Madeira', '#a16207'],
    ],
    retail: [
        ['Mercearia', '#16a34a'], ['Bebidas', '#0ea5e9'], ['Higiene e limpeza', '#06b6d4'], ['Electrodomésticos', '#6366f1'],
        ['Electrónica', '#8b5cf6'], ['Vestuário e calçado', '#ec4899'], ['Papelaria', '#f59e0b'], ['Diversos', '#64748b'],
    ],
    restaurant: [
        ['Entradas', '#f59e0b'], ['Pratos principais', '#be123c'], ['Grelhados', '#b45309'], ['Mariscos', '#0ea5e9'],
        ['Acompanhamentos', '#65a30d'], ['Sobremesas', '#db2777'], ['Bebidas', '#2563eb'], ['Cafetaria', '#78350f'],
    ],
    snackbar: [
        ['Hambúrgueres', '#ea580c'], ['Sandes e tostas', '#ca8a04'], ['Pizzas', '#dc2626'], ['Frango e batatas', '#b45309'],
        ['Menus', '#7c3aed'], ['Bebidas', '#2563eb'], ['Sumos e batidos', '#16a34a'], ['Cafetaria', '#78350f'], ['Doces', '#db2777'],
    ],
};

/** Default icon of each category (every business type). */
export const CATEGORY_ICONS: Record<string, string> = {
    // restaurant
    Entradas: '🥗', 'Pratos principais': '🍛', Grelhados: '🍗', Mariscos: '🦐', Acompanhamentos: '🍟',
    Sobremesas: '🍰', Bebidas: '🥤', Cafetaria: '☕',
    // snack bar / takeaway
    Hambúrgueres: '🍔', 'Sandes e tostas': '🥪', Pizzas: '🍕', 'Frango e batatas': '🍗', Menus: '🍱', 'Sumos e batidos': '🧃', Doces: '🍩',
    // pharmacy
    'Analgésicos e antipiréticos': '💊', Antibióticos: '🧪', 'Anti-inflamatórios': '🩹', 'Vitaminas e suplementos': '🍊',
    'Higiene e cuidado pessoal': '🧼', 'Primeiros socorros': '🚑', 'Bebé e mamã': '🍼', Dermocosmética: '🧴',
    // hardware store
    'Cimento e agregados': '🧱', 'Ferro e aço': '⛓️', Tintas: '🎨', Canalização: '🚰', Electricidade: '💡',
    Ferramentas: '🔨', 'Parafusos e pregos': '🔩', Madeira: '🪵',
    // retail
    Mercearia: '🍚', 'Higiene e limpeza': '🧽', Electrodomésticos: '🍳', Electrónica: '📱',
    'Vestuário e calçado': '👕', Papelaria: '✏️', Diversos: '📦',
};

/** Units suggested in the product form (the user can type another one). */
export const UNITS: Record<CompanyType, { base: string[]; packs: string[] }> = {
    pharmacy: { base: ['comprimido', 'cápsula', 'saqueta', 'ampola', 'frasco', 'tubo', 'un', 'ml'], packs: ['caixa', 'blister', 'frasco', 'pacote'] },
    hardware: { base: ['un', 'kg', 'm', 'm²', 'm³', 'litro', 'saco', 'barra', 'rolo', 'par'], packs: ['saco', 'caixa', 'rolo', 'lata', 'pacote', 'balde'] },
    retail: { base: ['un', 'kg', 'litro', 'garrafa', 'lata', 'pacote', 'par', 'dúzia'], packs: ['caixa', 'grade', 'fardo', 'pacote', 'saco', 'dúzia'] },
    restaurant: { base: ['prato', 'dose', 'meia dose', 'un', 'copo', 'garrafa', 'lata', 'chávena', 'fatia'], packs: ['grade', 'caixa', 'fardo'] },
    snackbar: { base: ['un', 'dose', 'meia dose', 'menu', 'copo', 'lata', 'garrafa', 'fatia', 'porção', 'chávena'], packs: ['grade', 'caixa', 'fardo'] },
};
