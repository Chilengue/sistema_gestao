// shared/utils/products-excel.ts — exemplar de produtos em Excel: gerar o ficheiro e voltar a lê-lo.
// As colunas são as mesmas do formulário "Novo produto" e mudam com o tipo de empresa. Esta lista (columnsFor) serve
// para as duas coisas, por isso o que se descarrega é sempre o que o sistema sabe ler.
// O exceljs é grande: só é descarregado quando se usa (import dinâmico).
import type { CellValue, Workbook } from 'exceljs';
import type { Type } from '@/shared/contexts/SessionContext';
import { isFood } from '@/shared/utils/formatting';

type Kind = 'text' | 'number' | 'bool' | 'date';
export interface Column {
    field: string;
    title: string;
    kind: Kind;
    required?: boolean;
    help: string;
    width?: number;
    list?: 'categories' | 'suppliers' | 'units' | 'packs' | 'methods';
    /** Valor quando a célula fica vazia (só Sim/Não): igual ao do formulário. */
    fallback?: boolean;
}

export const MAX_ROWS = 2000;
const MAX_FILE = 5 * 1024 * 1024;
const SHEET = 'Produtos';
const METHODS = ['Comprimido', 'Cápsula', 'Xarope', 'Suspensão', 'Pomada', 'Creme', 'Gotas', 'Injectável', 'Saqueta'];

export function columnsFor(type: Type): Column[] {
    const pharm = type === 'farmacia';
    const rest = isFood(type);
    const shop = !pharm && !rest;
    const c: (Column | false)[] = [
        {
            field: 'name',
            title: 'Nome',
            kind: 'text',
            required: true,
            width: 34,
            help: 'Nome do produto, como aparece na venda e no recibo.',
        },
        { field: 'description', title: 'Descrição', kind: 'text', width: 34, help: 'Texto opcional, até 300 letras.' },
        { field: 'icon', title: 'Ícone', kind: 'text', help: 'Opcional: um emoji (ex.: 🍗). As fotos põem-se depois, no sistema.' },
        {
            field: 'category',
            title: 'Categoria',
            kind: 'text',
            width: 22,
            list: 'categories',
            help: 'Escolha da lista ou escreva uma nova: se não existir, é criada.',
        },
        {
            field: 'supplier',
            title: 'Fornecedor habitual',
            kind: 'text',
            width: 22,
            list: 'suppliers',
            help: 'Escolha da lista ou escreva um novo: se não existir, é criado.',
        },
        { field: 'code', title: 'Código interno', kind: 'text', help: 'Opcional. Não se pode repetir.' },
        { field: 'barcode', title: 'Código de barras', kind: 'text', width: 20, help: 'Opcional. Não se pode repetir.' },
        !pharm && { field: 'brand', title: 'Marca', kind: 'text', help: 'Opcional.' },
        !pharm && { field: 'location', title: 'Localização', kind: 'text', help: 'Corredor / prateleira.' },
        pharm && { field: 'active_ingredient', title: 'Princípio activo', kind: 'text', width: 22, help: 'Ex.: Paracetamol.' },
        pharm && { field: 'dosage', title: 'Dosagem', kind: 'text', help: 'Ex.: 500mg, 250mg/5ml.' },
        pharm && {
            field: 'method',
            title: 'Forma farmacêutica',
            kind: 'text',
            width: 20,
            list: 'methods',
            help: 'Ex.: Comprimido, Xarope.',
        },
        {
            field: 'unidade',
            title: 'Unidade base',
            kind: 'text',
            required: true,
            list: 'units',
            help: 'O stock e o preço contam-se nesta unidade (ex.: un, kg, comprimido).',
        },
        { field: 'sale_price', title: 'Preço de venda', kind: 'number', required: true, help: 'Preço por unidade base. Maior que zero.' },
        { field: 'cost_price', title: 'Custo', kind: 'number', help: 'Custo por unidade base, para calcular o lucro.' },
        {
            field: 'allow_fraction',
            title: 'Aceita casas decimais',
            kind: 'bool',
            fallback: false,
            help: 'Sim se vende 2,5 kg ou 1,75 m. Vazio = Não.',
        },
        { field: 'embalagem', title: 'Embalagem', kind: 'text', list: 'packs', help: 'Opcional (ex.: caixa, saco).' },
        {
            field: 'pack_units',
            title: 'Unidades por embalagem',
            kind: 'number',
            help: 'Obrigatório se escreveu a embalagem. Ex.: caixa com 20.',
        },
        { field: 'pack_price', title: 'Preço por embalagem', kind: 'number', help: 'Vazio = preço de venda × unidades por embalagem.' },
        shop && {
            field: 'wholesale_price',
            title: 'Preço de grosso',
            kind: 'number',
            help: 'Por unidade base. Menor que o preço de venda.',
        },
        shop && {
            field: 'wholesale_qty',
            title: 'Grosso a partir de',
            kind: 'number',
            help: 'Quantidade a partir da qual vale o preço de grosso.',
        },
        {
            field: 'track_stock',
            title: 'Controlar stock',
            kind: 'bool',
            fallback: !rest,
            help: rest ? 'Bebidas: Sim. Pratos feitos na cozinha: Não. Vazio = Não.' : 'Vazio = Sim.',
        },
        pharm && { field: 'track_batches', title: 'Lotes e validade', kind: 'bool', fallback: true, help: 'Vazio = Sim.' },
        pharm && { field: 'requires_prescription', title: 'Exige receita médica', kind: 'bool', fallback: false, help: 'Vazio = Não.' },
        { field: 'min_stock', title: 'Stock mínimo', kind: 'number', help: 'O sistema avisa quando o stock chegar aqui.' },
        { field: 'initial_stock', title: 'Stock inicial', kind: 'number', help: 'Quantidade que tem agora, em unidades base.' },
        pharm && { field: 'batch_initial', title: 'Lote', kind: 'text', help: 'Obrigatório se tem stock inicial e controla lotes.' },
        pharm && {
            field: 'expiry_initial',
            title: 'Validade',
            kind: 'date',
            help: 'dd/mm/aaaa. Obrigatória se tem stock inicial e controla lotes.',
        },
        rest && { field: 'available', title: 'Disponível', kind: 'bool', fallback: true, help: 'Não = esgotado hoje. Vazio = Sim.' },
    ];
    return c.filter((x): x is Column => !!x);
}

export const EXAMPLES: Record<Type, Record<string, string | number>[]> = {
    farmacia: [
        {
            name: 'Paracetamol 500mg',
            category: 'Analgésicos',
            active_ingredient: 'Paracetamol',
            dosage: '500mg',
            method: 'Comprimido',
            barcode: '6001234567890',
            unidade: 'comprimido',
            sale_price: 5,
            cost_price: 2.5,
            embalagem: 'caixa',
            pack_units: 20,
            pack_price: 90,
            track_batches: 'Sim',
            requires_prescription: 'Não',
            min_stock: 100,
            initial_stock: 400,
            batch_initial: 'L2301',
            expiry_initial: '31/12/2028',
        },
    ],
    ferragem: [
        {
            name: 'Cimento Portland 42.5',
            category: 'Cimento',
            location: 'Corredor 1',
            unidade: 'kg',
            sale_price: 12,
            cost_price: 9,
            allow_fraction: 'Sim',
            embalagem: 'saco',
            pack_units: 50,
            pack_price: 560,
            min_stock: 500,
            initial_stock: 2000,
        },
        { name: 'Martelo 500g', category: 'Ferramentas', unidade: 'un', sale_price: 450, cost_price: 300, min_stock: 2, initial_stock: 10 },
    ],
    comercio: [
        {
            name: 'Óleo alimentar 1L',
            category: 'Mercearia',
            barcode: '6001234567890',
            unidade: 'garrafa',
            sale_price: 145,
            cost_price: 110,
            embalagem: 'caixa',
            pack_units: 12,
            pack_price: 1650,
            wholesale_price: 135,
            wholesale_qty: 24,
            min_stock: 12,
            initial_stock: 60,
        },
    ],
    restaurante: [
        {
            name: 'Frango grelhado',
            description: 'Meio frango com batata frita e salada',
            icon: '🍗',
            category: 'Grelhados',
            unidade: 'prato',
            sale_price: 450,
            cost_price: 190,
            track_stock: 'Não',
        },
        { name: 'Água 500ml', icon: '💧', category: 'Bebidas', unidade: 'garrafa', sale_price: 50, track_stock: 'Sim', initial_stock: 48 },
    ],
    lanchonete: [
        {
            name: 'Hambúrguer de carne',
            description: 'Pão, carne, queijo, alface e tomate',
            icon: '🍔',
            category: 'Hambúrgueres',
            unidade: 'un',
            sale_price: 250,
            cost_price: 110,
            track_stock: 'Não',
        },
        { name: 'Coca-Cola lata', icon: '🥤', category: 'Bebidas', unidade: 'lata', sale_price: 60, track_stock: 'Sim', initial_stock: 48 },
    ],
};

const loadExcel = async () => {
    const m: any = await import('exceljs');
    return (m.default ?? m) as typeof import('exceljs');
};
const letter = (n: number): string => (n > 26 ? letter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));

export interface TemplateData {
    type: Type;
    categories: string[];
    suppliers: string[];
    units: string[];
    packs: string[];
}

/** Cria o exemplar: folha "Produtos" vazia (só títulos), "Exemplo", "Instruções" e "Listas" (para as caixas de escolha). */
export async function buildTemplate(d: TemplateData): Promise<Workbook> {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook();
    const cols = columnsFor(d.type);
    const lists: Record<string, string[]> = {
        categories: d.categories,
        suppliers: d.suppliers,
        units: d.units,
        packs: d.packs,
        methods: METHODS,
        bool: ['Sim', 'Não'],
    };
    const names = Object.keys(lists);

    const header = (ws: any) => {
        ws.columns = cols.map((c) => ({
            header: c.title + (c.required ? ' *' : ''),
            key: c.field,
            width: c.width || Math.max(13, c.title.length + 4),
            // texto fica texto: códigos não perdem os zeros à esquerda nem viram datas
            style: { numFmt: c.kind === 'text' ? '@' : c.kind === 'date' ? 'dd/mm/yyyy' : 'General' },
        }));
        const row = ws.getRow(1);
        row.height = 32;
        row.eachCell((cell: any, i: number) => {
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: cols[i - 1].required ? 'FFB45309' : 'FF1E293B' } };
            cell.alignment = { vertical: 'middle', wrapText: true };
        });
    };

    const ws = wb.addWorksheet(SHEET, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
    header(ws);
    cols.forEach((c, i) => {
        const list = c.kind === 'bool' ? 'bool' : c.list;
        if (!list || !lists[list].length) return;
        const col = letter(names.indexOf(list) + 1);
        (ws as any).dataValidations.add(`${letter(i + 1)}2:${letter(i + 1)}${MAX_ROWS + 1}`, {
            type: 'list',
            allowBlank: true,
            formulae: [`Listas!$${col}$1:$${col}$${lists[list].length}`],
            // nas outras listas pode-se escrever um valor novo
            showErrorMessage: c.kind === 'bool',
            errorTitle: c.title,
            error: 'Escreva Sim ou Não.',
        });
    });

    const ex = wb.addWorksheet('Exemplo');
    header(ex);
    EXAMPLES[d.type].forEach((e) => ex.addRow(e));

    const help = wb.addWorksheet('Instruções');
    help.columns = [{ width: 28 }, { width: 14 }, { width: 80 }];
    [
        ['Como preencher'],
        ['1. Escreva os produtos na folha "Produtos", um por linha. A folha "Exemplo" mostra como fica.'],
        ['2. Não mude os títulos da primeira linha. As colunas com * são obrigatórias.'],
        ['3. Guarde em formato Excel (.xlsx) e carregue o ficheiro em Produtos → Excel.'],
        ['4. O sistema mostra os erros antes de guardar. Produtos que já existem não são alterados.'],
        [`5. Máximo de ${MAX_ROWS} produtos por ficheiro.`],
        [],
        ['Coluna', 'Obrigatória', 'O que escrever'],
        ...cols.map((c) => [c.title, c.required ? 'Sim' : 'Não', c.help]),
    ].forEach((r) => help.addRow(r));
    help.getRow(1).font = { bold: true, size: 14 };
    help.getRow(8).font = { bold: true };

    const ls = wb.addWorksheet('Listas');
    names.forEach((n, i) =>
        lists[n].forEach((v, j) => {
            const cell = ls.getCell(j + 1, i + 1);
            cell.numFmt = '@';
            cell.value = v;
        }),
    );
    ls.state = 'hidden';
    return wb;
}

export async function downloadTemplate(d: TemplateData) {
    const buffer = await (await buildTemplate(d)).xlsx.writeBuffer();
    const url = URL.createObjectURL(
        new Blob([buffer as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'exemplar-produtos.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------------------------------------------------------------- leitura
export interface RowError {
    line: number;
    name?: string;
    field?: string;
    message: string;
}
export interface ProductRow {
    line: number;
    [field: string]: unknown;
}
type Value = string | number | boolean | Date;

const plain = (s: string) =>
    s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\*/g, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();

/** Conteúdo de uma célula: fórmulas dão o resultado; texto formatado e links dão o texto. */
function content(v: CellValue): Value | null {
    if (v === null || v === undefined) return null;
    if (typeof v !== 'object' || v instanceof Date) return v;
    const o = v as any;
    if (o.error) throw new Error(`A célula tem um erro do Excel (${o.error}).`);
    if (Array.isArray(o.richText)) return o.richText.map((x: any) => x.text).join('');
    if ('text' in o) return content(o.text);
    if ('formula' in o || 'sharedFormula' in o) {
        if (o.result === undefined) throw new Error('A fórmula não tem resultado. Abra o ficheiro no Excel e guarde-o de novo.');
        return content(o.result);
    }
    return String(v);
}

export function toNumber(v: Value): number {
    if (typeof v === 'number') return Math.round(v * 1e6) / 1e6; // tira restos de contas do Excel (0,30000000000000004)
    if (typeof v !== 'string') throw new Error('Escreva um número.');
    const s = v.replace(/\s/g, '').replace(/(MZN|MT)$/i, '');
    if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.')); // 1.250,50
    if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(s)) return Number(s.replace(/,/g, '')); // 1,250.50
    // "1.250" tanto pode ser mil duzentos e cinquenta como um e vinte e cinco: não se adivinha
    if (/^-?[1-9]\d{0,2}([.,]\d{3})+$/.test(s)) throw new Error(`"${v}" não é claro. Escreva sem separador de milhares (ex.: 1250).`);
    if (!/^-?\d+([.,]\d+)?$/.test(s)) throw new Error(`"${v}" não é um número.`);
    return Number(s.replace(',', '.'));
}

export function toBool(v: Value): boolean {
    if (typeof v === 'boolean') return v;
    const s = plain(String(v));
    if (['sim', 's', 'x', '1', 'verdadeiro', 'true', 'yes'].includes(s)) return true;
    if (['nao', 'n', '0', 'falso', 'false', 'no'].includes(s)) return false;
    throw new Error(`Escreva Sim ou Não (está "${v}").`);
}

export function toDate(v: Value): string {
    let iso = '';
    if (v instanceof Date) iso = isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
    else {
        const s = String(v).trim();
        const pt = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
        if (pt) iso = `${pt[3]}-${pt[2].padStart(2, '0')}-${pt[1].padStart(2, '0')}`;
        else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) iso = s;
    }
    const d = new Date(iso + 'T00:00:00Z');
    // 31/02 não existe: a data tem de voltar igual
    if (!iso || isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) throw new Error('Data inválida. Escreva dd/mm/aaaa.');
    return iso;
}

export function toText(v: Value): string {
    if (v instanceof Date) throw new Error('O Excel transformou este texto numa data. Formate a célula como Texto e escreva de novo.');
    if (typeof v === 'number' && Math.abs(v) >= 1e15)
        throw new Error('Número demasiado comprido: o Excel altera os últimos algarismos. Formate a célula como Texto e escreva de novo.');
    return typeof v === 'boolean' ? (v ? 'Sim' : 'Não') : String(v).trim();
}

const CONVERT: Record<Kind, (v: Value) => unknown> = { text: toText, number: toNumber, bool: toBool, date: toDate };

/** Lê o ficheiro preenchido. Erros de células ficam em "errors" (linha e coluna do Excel); nada é adivinhado. */
export async function readProducts(file: ArrayBuffer, type: Type): Promise<{ rows: ProductRow[]; errors: RowError[] }> {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook();
    try {
        await wb.xlsx.load(file);
    } catch {
        throw new Error('Não consegui abrir o ficheiro. Guarde-o no Excel em formato .xlsx e tente de novo.');
    }
    const ws = wb.getWorksheet(SHEET);
    if (!ws) throw new Error(`O ficheiro não tem a folha "${SHEET}". Use o exemplar descarregado aqui.`);

    const cols = columnsFor(type);
    const byTitle = new Map(cols.map((c) => [plain(c.title), c]));
    const at = new Map<number, Column>();
    const unknown: string[] = [];
    ws.getRow(1).eachCell((cell, i) => {
        const title = String(content(cell.value) ?? '').trim();
        if (!title) return;
        const c = byTitle.get(plain(title));
        if (!c) unknown.push(title);
        else if ([...at.values()].includes(c)) throw new Error(`A coluna "${c.title}" está repetida.`);
        else at.set(i, c);
    });
    if (unknown.length) throw new Error(`Colunas que o sistema não conhece: ${unknown.join(', ')}. Use os títulos do exemplar.`);
    const missing = cols.filter((c) => c.required && ![...at.values()].includes(c)).map((c) => c.title);
    if (missing.length) throw new Error(`Faltam as colunas: ${missing.join(', ')}. Use o exemplar descarregado aqui.`);

    const rows: ProductRow[] = [];
    const errors: RowError[] = [];
    let lines = 0;
    ws.eachRow((r, line) => {
        if (line === 1) return;
        const row: ProductRow = { line };
        const bad: RowError[] = [];
        let filled = false;
        r.eachCell((cell, i) => {
            const c = at.get(i);
            try {
                const v = content(cell.value);
                if (v === null || (typeof v === 'string' && !v.trim())) return;
                filled = true;
                if (!c) throw new Error('Há dados numa coluna sem título.');
                row[c.field] = CONVERT[c.kind](v);
            } catch (e) {
                filled = true;
                bad.push({ line, field: c?.field, message: (e as Error).message });
            }
        });
        if (!filled) return;
        lines++;
        for (const c of cols) if (c.kind === 'bool' && row[c.field] === undefined) row[c.field] = c.fallback;
        bad.forEach((b) => errors.push({ ...b, name: row.name as string }));
        if (!bad.length) rows.push(row);
    });
    if (!lines) throw new Error(`A folha "${SHEET}" está vazia. Escreva um produto por linha.`);
    if (lines > MAX_ROWS) throw new Error(`O ficheiro tem ${lines} produtos. O máximo é ${MAX_ROWS}: divida em dois ficheiros.`);
    return { rows, errors };
}

export async function readFile(file: File, type: Type) {
    if (!/\.xlsx$/i.test(file.name)) throw new Error('Escolha um ficheiro Excel .xlsx.');
    if (file.size > MAX_FILE) throw new Error('O ficheiro é demasiado grande (máximo 5 MB).');
    return readProducts(await file.arrayBuffer(), type);
}
