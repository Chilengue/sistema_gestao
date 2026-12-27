// modules/empresa/padroes.ts — o que muda conforme o tipo de empresa: cores, categorias, unidades e definições.
import type { CompanyType } from '../../middleware/auth';

export interface Colors {
    primary: string;
    menu: string;
    highlight: string;
    background: string;
}

export interface ConfigReceipt {
    paper: '80' | '58' | 'a4' | 'a5'; // talão térmico 80 mm / 58 mm, folha A4 ou A5 (meia folha, como o livro de VD)
    layout: 'padrao' | 'vd'; // vd = igual ao livro de "Venda a Dinheiro" (quadro Quant. / Designação / P.Total)
    header: string; // linha por baixo do nome (horário, M-Pesa…)
    rodape: string; // mensagem do fim
    show_vat: boolean; // IVA ligado por omissão em cada venda / cotação (pode desligar-se em cada documento)
    iva: number; // taxa (%)
    vat_mode: 'incluido' | 'acrescido'; // incluido = os preços já têm IVA; acrescido = o IVA soma-se ao total
    copies: number;
    auto_print: boolean; // restaurante: imprimir o talão da cozinha ao enviar o pedido (o recibo nunca sai sozinho)
    // dados que aparecem no cabeçalho do recibo, da VD e da cotação
    icon: string; // logótipo: emoji (🚗 🔧 💊…) ou foto "img:<id>"
    designation: string; // forma jurídica: "Sociedade Unipessoal, Lda"
    activity: string; // "Venda de todo tipo de peças de viaturas"
    mobiles: string; // telemóvel 1 (vazio = telefone da empresa)
    telemovel2: string; // telemóveis 2, 3 e 4 (opcionais)
    telemovel3: string;
    telemovel4: string;
    locality: string; // "Maputo - Moçambique"
    sale_title: string; // "VENDA A DINHEIRO" (vazio = automático)
    quote_title: string; // "COTAÇÃO" (vazio = automático)
    show_icons: boolean; // ícone de cada produto ao lado do nome
    logo_background: boolean; // logótipo grande e claro por trás, como papel timbrado / marca de água
    // antes = no topo, numa faixa própria ANTES dos dados da empresa (não fica por baixo do texto);
    // topo = por trás do cabeçalho; centro = marca de água ao centro da folha; rodape = por trás do fim da folha
    logo_background_position: 'antes' | 'topo' | 'centro' | 'rodape';
    logo_background_align: 'esquerda' | 'centro' | 'direita';
    logo_background_intensity: number; // 5 a 100 (%)
    logo_background_invert: boolean; // logótipo com fundo escuro: inverte as cores para o fundo desaparecer no papel
    logo_size: number; // 50 a 300 (%): tamanho do logótipo no cabeçalho e do papel timbrado
}

export interface ConfigCompany {
    quote_validity: number; // dias
    reservation_validity: number; // dias
    credit_term: number; // dias para pagar uma venda a crédito
    max_operator_discount: number; // % máximo que o operador pode dar
    expiry_alert_days: number; // farmácia: avisar lotes que expiram em N dias
    require_cash_register: boolean; // só vende com o caixa aberto
    online_orders: boolean; // restaurante: aceita pedidos na página pública
    deliveries: boolean; // restaurante: faz entregas ao domicílio
    receipt: ConfigReceipt;
}

export const DEFAULT_COLORS: Record<CompanyType, Colors> = {
    farmacia: { primary: '#059669', menu: '#053d2e', highlight: '#0ea5e9', background: '#f3f7f5' },
    ferragem: { primary: '#c2410c', menu: '#1c1917', highlight: '#f59e0b', background: '#f5f5f4' },
    comercio: { primary: '#2563eb', menu: '#0f172a', highlight: '#f97316', background: '#f4f6fa' },
    restaurante: { primary: '#be123c', menu: '#1f0b10', highlight: '#f59e0b', background: '#faf6f5' },
    lanchonete: { primary: '#ea580c', menu: '#1c0f06', highlight: '#facc15', background: '#fdf8f3' },
};

export const DEFAULT_RECEIPT: ConfigReceipt = {
    paper: '80',
    layout: 'padrao',
    header: '',
    rodape: 'Obrigado pela preferência!',
    show_vat: true,
    iva: 16,
    vat_mode: 'incluido',
    copies: 1,
    auto_print: false,
    icon: '',
    designation: '',
    activity: '',
    mobiles: '',
    telemovel2: '',
    telemovel3: '',
    telemovel4: '',
    locality: '',
    sale_title: '',
    quote_title: '',
    show_icons: false,
    logo_background: false,
    logo_background_position: 'topo',
    logo_background_align: 'centro',
    logo_background_intensity: 22,
    logo_background_invert: false,
    logo_size: 100,
};

export const DEFAULT_CONFIG: ConfigCompany = {
    quote_validity: 15,
    reservation_validity: 7,
    credit_term: 30,
    max_operator_discount: 10,
    expiry_alert_days: 90,
    require_cash_register: true,
    online_orders: true,
    deliveries: true,
    receipt: DEFAULT_RECEIPT,
};

/** Junta a configuração gravada com os valores por omissão (inclui o recibo). */
export function configFull(c: any): ConfigCompany {
    const receipt: ConfigReceipt = { ...DEFAULT_RECEIPT, ...(c?.receipt || {}) };
    // versões antigas guardavam os dois números no mesmo campo: "85 075 5680 / 86 735 0762"
    if (!c?.receipt?.telemovel2 && receipt.mobiles.includes('/')) {
        const [t1, t2 = '', t3 = '', ...rest] = receipt.mobiles.split('/').map((t) => t.trim());
        Object.assign(receipt, { mobiles: t1, telemovel2: t2, telemovel3: t3, telemovel4: rest.join(' / ') });
    }
    return { ...DEFAULT_CONFIG, ...(c || {}), receipt };
}

export interface Iva {
    vat_rate: number;
    vat_amount: number;
    vat_added: boolean;
    total: number;
}

/**
 * IVA de um documento (venda ou cotação) sobre o valor já com desconto.
 *   comIva = false        → sem IVA (taxa 0)
 *   modo 'incluido'       → o total não muda; mostra quanto do total é IVA
 *   modo 'acrescido'      → o IVA soma-se ao total (o cliente paga o IVA por cima)
 */
export function calculateIva(base: number, withVat: boolean, r: ConfigReceipt): Iva {
    const rate = withVat ? Number(r.iva) || 0 : 0;
    const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    if (!(rate > 0)) return { vat_rate: 0, vat_amount: 0, vat_added: false, total: r2(base) };
    if (r.vat_mode === 'acrescido') {
        const value = r2((base * rate) / 100);
        return { vat_rate: rate, vat_amount: value, vat_added: true, total: r2(base + value) };
    }
    return { vat_rate: rate, vat_amount: r2(base - base / (1 + rate / 100)), vat_added: false, total: r2(base) };
}

export const DEFAULT_CATEGORIES: Record<CompanyType, [string, string][]> = {
    farmacia: [
        ['Analgésicos e antipiréticos', '#ef4444'],
        ['Antibióticos', '#8b5cf6'],
        ['Anti-inflamatórios', '#f97316'],
        ['Vitaminas e suplementos', '#eab308'],
        ['Higiene e cuidado pessoal', '#06b6d4'],
        ['Primeiros socorros', '#dc2626'],
        ['Bebé e mamã', '#ec4899'],
        ['Dermocosmética', '#14b8a6'],
    ],
    ferragem: [
        ['Cimento e agregados', '#78716c'],
        ['Ferro e aço', '#475569'],
        ['Tintas', '#e11d48'],
        ['Canalização', '#0284c7'],
        ['Electricidade', '#eab308'],
        ['Ferramentas', '#ea580c'],
        ['Parafusos e pregos', '#64748b'],
        ['Madeira', '#a16207'],
    ],
    comercio: [
        ['Mercearia', '#16a34a'],
        ['Bebidas', '#0ea5e9'],
        ['Higiene e limpeza', '#06b6d4'],
        ['Electrodomésticos', '#6366f1'],
        ['Electrónica', '#8b5cf6'],
        ['Vestuário e calçado', '#ec4899'],
        ['Papelaria', '#f59e0b'],
        ['Diversos', '#64748b'],
    ],
    restaurante: [
        ['Entradas', '#f59e0b'],
        ['Pratos principais', '#be123c'],
        ['Grelhados', '#b45309'],
        ['Mariscos', '#0ea5e9'],
        ['Acompanhamentos', '#65a30d'],
        ['Sobremesas', '#db2777'],
        ['Bebidas', '#2563eb'],
        ['Cafetaria', '#78350f'],
    ],
    lanchonete: [
        ['Hambúrgueres', '#ea580c'],
        ['Sandes e tostas', '#ca8a04'],
        ['Pizzas', '#dc2626'],
        ['Frango e batatas', '#b45309'],
        ['Menus', '#7c3aed'],
        ['Bebidas', '#2563eb'],
        ['Sumos e batidos', '#16a34a'],
        ['Cafetaria', '#78350f'],
        ['Doces', '#db2777'],
    ],
};

/** Ícone de cada categoria por omissão (todos os ramos). */
export const CATEGORY_ICONS: Record<string, string> = {
    // restaurante
    Entradas: '🥗',
    'Pratos principais': '🍛',
    Grelhados: '🍗',
    Mariscos: '🦐',
    Acompanhamentos: '🍟',
    Sobremesas: '🍰',
    Bebidas: '🥤',
    Cafetaria: '☕',
    // lanchonete
    Hambúrgueres: '🍔',
    'Sandes e tostas': '🥪',
    Pizzas: '🍕',
    'Frango e batatas': '🍗',
    Menus: '🍱',
    'Sumos e batidos': '🧃',
    Doces: '🍩',
    // farmácia
    'Analgésicos e antipiréticos': '💊',
    Antibióticos: '🧪',
    'Anti-inflamatórios': '🩹',
    'Vitaminas e suplementos': '🍊',
    'Higiene e cuidado pessoal': '🧼',
    'Primeiros socorros': '🚑',
    'Bebé e mamã': '🍼',
    Dermocosmética: '🧴',
    // ferragem
    'Cimento e agregados': '🧱',
    'Ferro e aço': '⛓️',
    Tintas: '🎨',
    Canalização: '🚰',
    Electricidade: '💡',
    Ferramentas: '🔨',
    'Parafusos e pregos': '🔩',
    Madeira: '🪵',
    // comércio
    Mercearia: '🍚',
    'Higiene e limpeza': '🧽',
    Electrodomésticos: '🍳',
    Electrónica: '📱',
    'Vestuário e calçado': '👕',
    Papelaria: '✏️',
    Diversos: '📦',
};

/** Unidades sugeridas no formulário de produto (o utilizador pode escrever outra). */
export const UNITS: Record<CompanyType, { base: string[]; packs: string[] }> = {
    farmacia: {
        base: ['comprimido', 'cápsula', 'saqueta', 'ampola', 'frasco', 'tubo', 'un', 'ml'],
        packs: ['caixa', 'blister', 'frasco', 'pacote'],
    },
    ferragem: {
        base: ['un', 'kg', 'm', 'm²', 'm³', 'litro', 'saco', 'barra', 'rolo', 'par'],
        packs: ['saco', 'caixa', 'rolo', 'lata', 'pacote', 'balde'],
    },
    comercio: {
        base: ['un', 'kg', 'litro', 'garrafa', 'lata', 'pacote', 'par', 'dúzia'],
        packs: ['caixa', 'grade', 'fardo', 'pacote', 'saco', 'dúzia'],
    },
    restaurante: {
        base: ['prato', 'dose', 'meia dose', 'un', 'copo', 'garrafa', 'lata', 'chávena', 'fatia'],
        packs: ['grade', 'caixa', 'fardo'],
    },
    lanchonete: {
        base: ['un', 'menu', 'dose', 'fatia', 'copo', 'garrafa', 'lata', 'chávena'],
        packs: ['grade', 'caixa', 'fardo'],
    },
};
