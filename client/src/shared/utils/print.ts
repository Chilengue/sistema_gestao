// shared/utils/imprimir.ts — impressão pelo navegador (talão térmico 58/80 mm ou A4; "Guardar como PDF" também funciona)
// e exportação CSV (abre no Excel). O recibo adapta-se ao papel escolhido nas Configurações e ao tipo de negócio.
import type { Company } from '@/shared/contexts/SessionContext';
import { date, dateHour, money, METHODS, qty, phonePretty, now } from './formatting';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const METHODS_ALL_OF: Record<string, string> = { ...METHODS, credito: 'Crédito', sinal: 'Sinal (reserva)' };

/** Imprime HTML num iframe escondido (não abre janelas novas). Espera pelas imagens (logótipo) antes de imprimir. */
export function printHtml(html: string) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const doc = f.contentWindow!.document;
    doc.open();
    doc.write(html);
    doc.close();
    const images = Array.from(doc.images).filter((i) => !i.complete);
    const ready = Promise.race([
        Promise.all(
            images.map(
                (i) =>
                    new Promise((ok) => {
                        i.onload = i.onerror = ok;
                    }),
            ),
        ),
        new Promise((ok) => setTimeout(ok, 3000)),
    ]);
    ready.then(() =>
        setTimeout(() => {
            f.contentWindow!.focus();
            f.contentWindow!.print();
            setTimeout(() => f.remove(), 2000);
        }, 300),
    );
}

// ---------------------------------------------------------------- dados do cabeçalho (Configurações → Recibo)
const isPhoto = (v?: string | null) => !!v && /^img:\d+$/.test(v);
/** Ícone/logótipo em HTML: emoji, ou a foto carregada (endereço completo, para funcionar dentro do iframe de impressão). */
function iconHtml(v: string | undefined | null, px: number, class_name = '') {
    if (!v) return '';
    if (isPhoto(v))
        return `<img class="${class_name}" src="${location.origin}/api/ficheiros/${v.slice(4)}" alt="" style="width:${px}px;height:${px}px;max-width:100%;object-fit:contain">`;
    return `<span class="${class_name}" style="font-size:${px * 0.8}px;line-height:1">${esc(v)}</span>`;
}
const iconItem = (i: any, e: Company) => (e.config.receipt.show_icons && i.icon && !isPhoto(i.icon) ? esc(i.icon) + ' ' : '');
/** Telemóvel 1 (vazio = telefone da empresa) e os telemóveis 2 a 4, separados por " / ". */
function phones(e: Company) {
    const r = e.config.receipt;
    const first = r.mobiles?.trim() || (e.phone ? phonePretty(e.phone) : '');
    return [first, r.telemovel2, r.telemovel3, r.telemovel4]
        .map((t) => t?.trim())
        .filter(Boolean)
        .join(' / ');
}
/** No talão (papel estreito): dois números por linha. */
function phonesSlip(e: Company) {
    const list = phones(e).split(' / ').filter(Boolean);
    const lines: string[] = [];
    for (let i = 0; i < list.length; i += 2) lines.push(list.slice(i, i + 2).join(' / '));
    return lines.map((l, i) => `<div>${i === 0 ? 'Cell: ' : ''}${esc(l)}</div>`).join('');
}
/** Tamanho do logótipo escolhido nas definições (50 a 300 %), como multiplicador. */
const scaleLogo = (e: Company) => Math.min(300, Math.max(50, Number(e.config.receipt.logo_size) || 100)) / 100;

/** Logótipo do cabeçalho, no tamanho escolhido (não aparece quando o logótipo está como papel timbrado). */
const logoHeader = (e: Company, px: number, class_name = '') =>
    e.config.receipt.logo_background ? '' : iconHtml(e.config.receipt.icon, Math.round(px * scaleLogo(e)), class_name);

/**
 * Papel timbrado / marca de água: o logótipo grande e claro, sempre na mesma posição em cada folha ou talão.
 * Posições (Configurações → Recibo):
 *   antes  = no topo, numa faixa própria ANTES dos dados da empresa (o texto vem por baixo, não por cima do logótipo)
 *   topo   = por trás do cabeçalho          centro = marca de água ao centro       rodape = por trás do fim da folha
 * Alinhamento à esquerda, ao centro ou à direita; tamanho e intensidade escolhidos nas definições.
 * Logótipos com fundo escuro (ex.: letras douradas em fundo preto) ficam com as cores invertidas e a cinzento:
 * o fundo preto passa a branco (desaparece no papel) e o desenho fica visível como marca de água.
 * talao = impressora térmica (só imprime a preto): o logótipo vai sempre a cinzento.
 */
function letterhead(e: Company, height: number, slip = false) {
    const r = e.config.receipt;
    if (!r.logo_background || !r.icon) return '';
    const pos = (['antes', 'topo', 'centro', 'rodape'] as const).includes(r.logo_background_position) ? r.logo_background_position : 'topo';
    const align = (['esquerda', 'centro', 'direita'] as const).includes(r.logo_background_align) ? r.logo_background_align : 'centro';
    const center = pos === 'centro';
    const scale = scaleLogo(e);
    const h = Math.round(height * scale * (pos === 'antes' ? 0.6 : 1)); // na faixa própria começa mais pequeno: não empurra tanto o texto
    const opacity = Math.min(100, Math.max(5, Number(r.logo_background_intensity) || 22)) / 100;
    const filter =
        [r.logo_background_invert ? 'invert(1)' : '', slip || r.logo_background_invert ? 'grayscale(1)' : ''].filter(Boolean).join(' ') ||
        'none';
    const content = isPhoto(r.icon)
        ? `<img src="${location.origin}/api/ficheiros/${r.icon.slice(4)}" alt="" style="${center ? `width:${Math.min(100, Math.round(80 * scale))}%;max-height:90%` : `height:${h}px;max-width:100%`};object-fit:contain;filter:${filter}">`
        : `<span style="font-size:${Math.round(h * (center ? 2 : 0.85))}px;line-height:1.1;filter:${slip ? 'grayscale(1)' : 'none'}">${esc(r.icon)}</span>`;
    if (pos === 'antes') return `<div class="timbre-antes ${align}" style="opacity:${opacity}">${content}</div>`;
    return `<div class="timbre ${pos} ${align}" style="opacity:${opacity}">${content}</div>`;
}
const CSS_LETTERHEAD = `.pagina, .vd { position: relative; z-index: 0; }
    .timbre { position: absolute; top: 0; left: 0; right: 0; display: flex; justify-content: center; z-index: -1; pointer-events: none;
              -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .timbre.centro { bottom: 0; align-items: center; }
    .timbre.rodape { top: auto; bottom: 0; align-items: flex-end; }
    .timbre.esquerda { justify-content: flex-start; } .timbre.direita { justify-content: flex-end; }
    .timbre-antes { display: flex; justify-content: center; margin-bottom: 6px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .timbre-antes.esquerda { justify-content: flex-start; } .timbre-antes.direita { justify-content: flex-end; }`;

export const TYPES_PURCHASE: Record<string, string> = { individual: 'Individual', empresa: 'Empresa' };
const purchaseType = (t?: string) => TYPES_PURCHASE[t || ''] || '';

/** IVA de um documento. Os documentos novos guardam o IVA; os antigos (sem iva_taxa) usam as definições do recibo. */
export interface IvaDoc {
    rate: number;
    value: number;
    acrescido: boolean;
}
export function ivaDoc(
    d: { total: number; vat_rate?: number | null; vat_amount?: number; vat_added?: boolean },
    e: Company,
): IvaDoc | null {
    if (d.vat_rate !== undefined && d.vat_rate !== null)
        return d.vat_rate > 0 ? { rate: d.vat_rate, value: d.vat_amount || 0, acrescido: !!d.vat_added } : null;
    const r = e.config.receipt;
    if (!r.show_vat || !r.iva) return null;
    return { rate: r.iva, value: d.total - d.total / (1 + r.iva / 100), acrescido: false };
}
/** IVA no talão: "IVA (16%)" antes do total quando se soma; "IVA incluído" depois do total quando já está no preço. */
const ivaBeforeSlip = (iv: IvaDoc | null) =>
    iv?.acrescido ? `<div class="l"><span>IVA (${iv.rate}%)</span><span>${money(iv.value)}</span></div>` : '';
const ivaAfterSlip = (iv: IvaDoc | null) =>
    iv && !iv.acrescido ? `<div class="l p"><span>IVA incluído (${iv.rate}%)</span><span>${money(iv.value)}</span></div>` : '';
export const saleTitle = (e: Company) =>
    e.config.receipt.sale_title?.trim() || (e.config.receipt.layout === 'vd' || e.type === 'farmacia' ? 'VENDA A DINHEIRO' : 'RECIBO');
export const quoteTitle = (e: Company) => e.config.receipt.quote_title?.trim() || (e.type === 'farmacia' ? 'PROFORMA' : 'COTAÇÃO');
const BRAND_SIMULATION = `<div style="position:fixed;top:40%;left:0;right:0;text-align:center;transform:rotate(-28deg);font:bold 64px Arial;color:rgba(0,0,0,.09);letter-spacing:8px;pointer-events:none">SIMULAÇÃO</div>`;

// ---------------------------------------------------------------- talão (58 / 80 mm)
function cssSlip(mm: number) {
    return `@page { size: ${mm}mm auto; margin: 3mm; }
    body { font: ${mm === 58 ? 10.5 : 12}px ui-monospace, Consolas, 'Courier New', monospace; width: ${mm - 6}mm; margin: 0 auto; color: #000; }
    .c { text-align: center; } .l { display: flex; justify-content: space-between; gap: 6px; } .p { font-size: .85em; color: #333; }
    hr { border: 0; border-top: 1px dashed #000; margin: 5px 0; } h1 { font-size: 1.25em; margin: 0 0 2px; } .t { font-size: 1.25em; font-weight: bold; }
    .logo { display: block; margin: 0 auto 3px; filter: grayscale(1); } .b { font-weight: bold; }
    .pagina { page-break-after: always; } .pagina:last-child { page-break-after: auto; }
    ${CSS_LETTERHEAD}`;
}

function headerSlip(e: Company) {
    const r = e.config.receipt;
    const tel = phones(e);
    return `<div class="c">${logoHeader(e, 42, 'logo')}<h1>${esc(e.name)}</h1>
        ${r.designation ? `<div class="b">${esc(r.designation)}</div>` : ''}
        ${r.activity ? `<div>${esc(r.activity)}</div>` : ''}
        ${r.header ? `<div>${esc(r.header)}</div>` : ''}
        ${e.address ? `<div>${esc(e.address)}</div>` : ''}
        ${tel ? phonesSlip(e) : ''}
        ${e.nuit ? `<div class="b">NUIT: ${esc(e.nuit)}</div>` : ''}
        ${r.locality ? `<div>${esc(r.locality)}</div>` : ''}</div>`;
}

function lineItem(i: any, e: Company) {
    const batches =
        e.type === 'farmacia' && i.batches?.length
            ? `<div class="p">Lote ${i.batches.map((l: any) => `${esc(l.number)} (val. ${date(l.expiry)})`).join(', ')}</div>`
            : '';
    const base = i.mode === 'embalagem' ? `<div class="p">= ${qty(i.quantity)} unid.</div>` : '';
    return `<div>${iconItem(i, e)}${esc(i.name)}</div><div class="l"><span>${qty(i.sale_qty)} ${esc(i.sale_unit)} × ${money(i.unit_price)}</span><span>${money(i.total)}</span></div>${base}${batches}`;
}

function bodySlip(v: any, e: Company, via: string) {
    const iv = ivaDoc(v, e);
    return `<div class="pagina">${letterhead(e, 120, true)}${headerSlip(e)}<hr>
        <div class="c"><b>${esc(saleTitle(e))}</b>${via ? ` · ${via}` : ''}</div>
        <div class="l"><span>Nº ${v.number}</span><span>${dateHour(v.created_at)}</span></div>
        <div>Atendido por: ${esc(v.seller)}</div>
        ${v.customer ? `<div>Cliente: ${esc(v.customer)}${v.customer_nuit ? ' · NUIT ' + esc(v.customer_nuit) : ''}</div>` : ''}
        ${purchaseType(v.purchase_type) ? `<div>Tipo de compra: <b>${purchaseType(v.purchase_type)}</b></div>` : ''}
        ${v.prescription_number ? `<div>Receita nº ${esc(v.prescription_number)}${v.prescription_doctor ? ' · Dr(a). ' + esc(v.prescription_doctor) : ''}</div>` : ''}
        <hr>${v.items.map((i: any) => lineItem(i, e)).join('')}<hr>
        <div class="l"><span>Subtotal</span><span>${money(v.subtotal)}</span></div>
        ${v.discount > 0 ? `<div class="l"><span>Desconto</span><span>-${money(v.discount)}</span></div>` : ''}
        ${ivaBeforeSlip(iv)}<div class="l t"><span>TOTAL</span><span>${money(v.total)}</span></div>${ivaAfterSlip(iv)}
        ${v.payments.map((p: any) => `<div class="l"><span>${METHODS_ALL_OF[p.method] || p.method}</span><span>${money(p.value)}</span></div>`).join('')}
        ${v.change_due > 0 ? `<div class="l"><span>Troco</span><span>${money(v.change_due)}</span></div>` : ''}
        ${v.credit_due_date ? `<div class="l"><span>Pagar o crédito até</span><span>${date(v.credit_due_date)}</span></div>` : ''}
        ${v.status === 'cancelada' ? '<hr><div class="c t">*** VENDA CANCELADA ***</div>' : ''}
        <hr><div class="c">${esc(e.config.receipt.rodape)}</div>
        ${e.type === 'farmacia' ? '<div class="c p">Não se aceitam devoluções de medicamentos.</div>' : ''}
    </div>`;
}

/** Cotação (ou simulação) em talão, para lojas que só têm impressora térmica. */
function bodySlipQuote(o: any, e: Company, simulation: boolean) {
    const iv = ivaDoc(o, e);
    return `<div class="pagina">${letterhead(e, 120, true)}${headerSlip(e)}<hr>
        <div class="c t">${esc(quoteTitle(e))}</div>
        ${simulation ? '<div class="c b">*** SIMULAÇÃO ***</div>' : `<div class="l"><span>Nº ${o.number}</span><span>${date(o.created_at)}</span></div>`}
        ${simulation ? `<div class="c">${dateHour(now())}</div>` : ''}
        ${o.customer_name ? `<div>Cliente: ${esc(o.customer_name)}${o.customer_nuit ? ' · NUIT ' + esc(o.customer_nuit) : ''}</div>` : ''}
        ${purchaseType(o.purchase_type) ? `<div>Tipo de compra: <b>${purchaseType(o.purchase_type)}</b></div>` : ''}
        ${!simulation && o.expiry ? `<div>Válida até: <b>${date(o.expiry)}</b></div>` : ''}
        <hr>${o.items.map((i: any) => lineItem(i, e)).join('')}<hr>
        <div class="l"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
        ${o.discount > 0 ? `<div class="l"><span>Desconto</span><span>-${money(o.discount)}</span></div>` : ''}
        ${ivaBeforeSlip(iv)}<div class="l t"><span>TOTAL</span><span>${money(o.total)}</span></div>${ivaAfterSlip(iv)}
        <hr>${notesQuote(o, simulation)
            .map((n) => `<div class="c p">${esc(n)}</div>`)
            .join('')}
    </div>`;
}

function notesQuote(o: any, simulation: boolean) {
    return simulation
        ? ['Simulação de preços: não reserva stock e não serve de factura.', 'Os preços podem mudar até à compra.']
        : [`Válida até ${date(o.expiry)}. Os preços estão garantidos até essa data.`, 'Este documento não serve de factura.'];
}

// ---------------------------------------------------------------- folha A4 / A5 (modelo normal)
function cssSheet(size: 'a4' | 'a5') {
    const a5 = size === 'a5';
    return `@page { size: ${a5 ? 'A5' : 'A4'}; margin: ${a5 ? 8 : 14}mm; }
    body { font: ${a5 ? 10.5 : 12}px 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; }
    .topo { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; border-bottom: 2px solid #222; padding-bottom: 10px; margin-bottom: 14px; }
    .topo .emp { display: flex; gap: 10px; align-items: flex-start; }
    .topo h1 { font-size: ${a5 ? 16 : 20}px; margin: 0; } .topo .doc { text-align: right; } .topo .doc b { font-size: ${a5 ? 15 : 18}px; display: block; }
    .muted { color: #555; } table { width: 100%; border-collapse: collapse; margin-top: 10px; }
    th { text-align: left; background: #f1f1f1; font-size: ${a5 ? 10 : 11}px; text-transform: uppercase; padding: 5px 7px; border-bottom: 1px solid #ccc; }
    td { padding: 5px 7px; border-bottom: 1px solid #e3e3e3; } .d { text-align: right; white-space: nowrap; }
    tfoot td { font-weight: bold; background: #fafafa; } .caixa { border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; margin-top: 10px; }
    .totais { margin-left: auto; width: ${a5 ? 220 : 280}px; margin-top: 10px; } .totais div { display: flex; justify-content: space-between; padding: 3px 0; }
    .totais .t { font-size: ${a5 ? 14 : 16}px; font-weight: bold; border-top: 2px solid #222; padding-top: 6px; }
    .rodape { margin-top: 24px; font-size: 11px; color: #666; text-align: center; }
    .assin { display: flex; gap: 40px; margin-top: 50px; } .assin div { flex: 1; border-top: 1px solid #333; text-align: center; padding-top: 4px; font-size: 11px; }
    .pagina { page-break-after: always; } .pagina:last-child { page-break-after: auto; }
    ${CSS_LETTERHEAD}`;
}
const CSS_A4 = cssSheet('a4');

function topA4(e: Company, title: string, number: string, extra = '') {
    const r = e.config.receipt;
    const tel = phones(e);
    return `<div class="topo"><div class="emp">${logoHeader(e, 56)}<div><h1>${esc(e.name)}</h1>
        ${r.designation ? `<b>${esc(r.designation)}</b><br>` : ''}${r.activity ? `${esc(r.activity)}<br>` : ''}
        <div class="muted">${esc(e.address)}${e.address ? '<br>' : ''}${tel ? 'Cell: ' + esc(tel) : ''}${e.email ? ' · ' + esc(e.email) : ''}${e.nuit ? '<br><b>NUIT: ' + esc(e.nuit) + '</b>' : ''}${r.locality ? '<br>' + esc(r.locality) : ''}</div></div></div>
        <div class="doc"><b>${esc(title)}</b>${esc(number)}<div class="muted">${extra}</div></div></div>`;
}

interface DocA4 {
    title: string;
    number: string;
    date: string;
    customer?: string;
    customerExtra?: string;
    notes?: string[];
    items: { name: string; qty: number; unidade: string; price: number; total: number; extra?: string; icon?: string }[];
    subtotal: number;
    discount?: number;
    total: number;
    linesTotals?: [string, number][];
    signatures?: boolean;
    paper?: 'a4' | 'a5';
    simulation?: boolean;
    vias?: string[];
    iva?: IvaDoc | null;
    purchaseType?: string;
    expiry?: string;
}

export function htmlDocumentA4(e: Company, d: DocA4) {
    const iv = d.iva;
    const tc = purchaseType(d.purchaseType);
    const page = (via: string) => `<div class="pagina">${letterhead(e, d.paper === 'a5' ? 110 : 160)}${d.simulation ? BRAND_SIMULATION : ''}
        ${topA4(e, d.title, d.number, 'Data: ' + esc(d.date) + (d.expiry ? '<br>Válida até: ' + esc(d.expiry) : '') + (via ? '<br>' + esc(via) : ''))}
        ${
            d.customer
                ? `<div class="caixa"><b>Cliente:</b> ${esc(d.customer)}${tc ? ` <span class="muted">· Tipo de compra:</span> <b>${tc}</b>` : ''}${d.customerExtra ? `<br><span class="muted">${esc(d.customerExtra)}</span>` : ''}</div>`
                : tc
                  ? `<div class="caixa"><b>Tipo de compra:</b> ${tc}</div>`
                  : ''
        }
        <table><thead><tr><th>Descrição</th><th class="d">Qtd.</th><th>Unid.</th><th class="d">Preço</th><th class="d">Total</th></tr></thead><tbody>
        ${d.items
            .map(
                (
                    i,
                ) => `<tr><td>${iconItem(i, e)}${esc(i.name)}${i.extra ? `<div class="muted">${esc(i.extra)}</div>` : ''}</td><td class="d">${qty(i.qty)}</td><td>${esc(i.unidade)}</td>
            <td class="d">${money(i.price)}</td><td class="d">${money(i.total)}</td></tr>`,
            )
            .join('')}
        </tbody></table>
        <div class="totais"><div><span>Subtotal</span><span>${money(d.subtotal)}</span></div>
            ${d.discount ? `<div><span>Desconto</span><span>-${money(d.discount)}</span></div>` : ''}
            ${iv?.acrescido ? `<div><span>IVA (${iv.rate}%)</span><span>${money(iv.value)}</span></div>` : ''}
            <div class="t"><span>Total</span><span>${money(d.total)}</span></div>
            ${iv && !iv.acrescido ? `<div class="muted"><span>IVA incluído (${iv.rate}%)</span><span>${money(iv.value)}</span></div>` : ''}
            ${(d.linesTotals || []).map(([n, v]) => `<div><span>${esc(n)}</span><span>${money(v)}</span></div>`).join('')}
        </div>
        ${(d.notes || []).map((n) => `<p class="muted">${esc(n)}</p>`).join('')}
        ${d.signatures ? '<div class="assin"><div>A empresa</div><div>O cliente</div></div>' : ''}
        <div class="rodape">${esc(e.config.receipt.rodape)}</div></div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.title)} ${esc(d.number)}</title><style>${cssSheet(d.paper || 'a4')}</style></head><body>
        ${(d.vias?.length ? d.vias : ['']).map(page).join('')}</body></html>`;
}

// ---------------------------------------------------------------- modelo "VD": igual ao livro de Venda a Dinheiro
function cssVD(size: 'a4' | 'a5', scale = 1) {
    const a5 = size === 'a5';
    return `@page { size: ${a5 ? 'A5' : 'A4'}; margin: ${a5 ? 7 : 12}mm; }
    * { box-sizing: border-box; }
    body { font: ${a5 ? 11 : 13}px Arial, Helvetica, sans-serif; color: #000; margin: 0; }
    .vd { border: 1.5px solid #000; padding: ${a5 ? '8px 10px' : '12px 16px'}; position: relative; }
    .cab { display: grid; grid-template-columns: ${Math.round((a5 ? 64 : 90) * scale)}px 1fr ${a5 ? 120 : 160}px; gap: 8px; align-items: start; }
    .logo { text-align: center; padding-top: 4px; }
    .emp { text-align: center; line-height: 1.25; }
    .emp .nome { font-size: ${a5 ? 15 : 20}px; font-weight: bold; text-transform: uppercase; letter-spacing: .5px; }
    .emp .desig { font-weight: bold; text-transform: uppercase; }
    .emp .act { font-size: ${a5 ? 12.5 : 16}px; }
    .emp .nuit { font-size: ${a5 ? 13 : 17}px; font-weight: bold; }
    .doc { border: 1.5px solid #000; text-align: center; padding: 6px 4px; }
    .doc .tit { font-weight: bold; font-size: ${a5 ? 11 : 13}px; text-transform: uppercase; }
    .doc .num { font-size: ${a5 ? 17 : 22}px; font-weight: bold; color: #b91c1c; letter-spacing: 1px; margin-top: 2px; }
    .doc .via { font-size: 10px; margin-top: 2px; }
    .linha-data { display: flex; justify-content: space-between; align-items: baseline; margin-top: 6px; }
    .linha-data .loc { flex: 1; text-align: center; font-size: ${a5 ? 12.5 : 15}px; }
    .exmo { margin-top: 8px; display: flex; gap: 6px; }
    .exmo .v { flex: 1; border-bottom: 1px dotted #000; min-height: 1.3em; font-weight: bold; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #000; padding: ${a5 ? '2px 5px' : '4px 7px'}; height: ${a5 ? 19 : 24}px; }
    th { font-weight: bold; text-align: center; }
    td.q { text-align: center; width: 13%; } td.p, td.t { text-align: right; white-space: nowrap; width: 17%; }
    tfoot td { font-weight: bold; } tfoot .rot { text-align: right; letter-spacing: 1px; }
    .extra { display: flex; justify-content: space-between; gap: 16px; margin-top: 6px; font-size: ${a5 ? 10 : 12}px; }
    .extra .col { flex: 1; } .extra .l { display: flex; justify-content: space-between; }
    .notas { margin-top: 6px; font-size: ${a5 ? 10 : 11.5}px; }
    .assin { display: flex; gap: 30px; margin-top: ${a5 ? 22 : 40}px; } .assin div { flex: 1; border-top: 1px solid #000; text-align: center; padding-top: 3px; font-size: 10.5px; }
    .rodape { text-align: center; margin-top: 6px; font-size: 10.5px; }
    .tipo { margin-top: 4px; display: flex; gap: 18px; font-size: .95em; }
    .tipo i { display: inline-block; width: 12px; height: 12px; border: 1px solid #000; margin-right: 4px; vertical-align: -1px; font-style: normal; font-size: 10px; line-height: 11px; text-align: center; }
    .pagina { page-break-after: always; } .pagina:last-child { page-break-after: auto; }
    ${CSS_LETTERHEAD}`;
}

interface DocVD {
    title: string;
    number: string;
    date: string;
    customer: string;
    customerExtra?: string;
    items: { name: string; qty: number; unidade: string; price: number; total: number; extra?: string; icon?: string }[];
    subtotal: number;
    discount?: number;
    total: number;
    linesTotals?: [string, number][];
    notes?: string[];
    simulation?: boolean;
    vias?: string[];
    cancelado?: boolean;
    iva?: IvaDoc | null;
    purchaseType?: string;
    expiry?: string;
}

export function htmlVD(e: Company, d: DocVD, paper: 'a4' | 'a5') {
    const r = e.config.receipt;
    const tel = phones(e);
    const minimum = paper === 'a5' ? 10 : 18;
    const empty = Math.max(0, minimum - d.items.length);
    const iv = d.iva;
    const brand = (t: string) => `<span><i>${d.purchaseType === t ? 'X' : ''}</i>${TYPES_PURCHASE[t]}</span>`;
    const page = (
        via: string,
    ) => `<div class="pagina"><div class="vd">${letterhead(e, paper === 'a5' ? 100 : 140)}${d.simulation ? BRAND_SIMULATION : ''}
        <div class="cab">
            <div class="logo">${logoHeader(e, paper === 'a5' ? 54 : 78)}</div>
            <div class="emp">
                <div class="nome">${esc(e.name)}</div>
                ${r.designation ? `<div class="desig">${esc(r.designation)}</div>` : ''}
                ${r.activity ? `<div class="act">${esc(r.activity)}</div>` : ''}
                ${r.header ? `<div>${esc(r.header)}</div>` : ''}
                ${e.address ? `<div>${esc(e.address)}</div>` : ''}
                ${tel ? `<div>Cell: ${esc(tel)}</div>` : ''}
                ${e.nuit ? `<div class="nuit">NUIT: ${esc(e.nuit)}</div>` : ''}
            </div>
            <div class="doc"><div class="tit">${esc(d.title)}</div><div class="num">${esc(d.number)}</div>${via ? `<div class="via">${esc(via)}</div>` : ''}</div>
        </div>
        <div class="linha-data"><span></span><span class="loc">${esc(r.locality)}</span><span>Data: <b>${esc(d.date)}</b>${d.expiry ? `<br>Válida até: <b>${esc(d.expiry)}</b>` : ''}</span></div>
        <div class="exmo"><span>Exmo(a), Sr(a):</span><span class="v">${esc(d.customer)}</span></div>
        ${d.customerExtra ? `<div style="font-size:.9em;margin-top:2px">${esc(d.customerExtra)}</div>` : ''}
        ${d.purchaseType ? `<div class="tipo"><span>Tipo de compra:</span>${brand('individual')}${brand('empresa')}</div>` : ''}
        <table>
            <thead><tr><th>Quant.</th><th>Designação</th><th>P.Unit</th><th>P.Total</th></tr></thead>
            <tbody>
                ${d.items
                    .map(
                        (i) => `<tr><td class="q">${qty(i.qty)}${i.unidade && i.unidade !== 'un' ? ' ' + esc(i.unidade) : ''}</td>
                    <td>${iconItem(i, e)}${esc(i.name)}${i.extra ? ` <span style="font-size:.85em">(${esc(i.extra)})</span>` : ''}</td>
                    <td class="p">${money(i.price)}</td><td class="t">${money(i.total)}</td></tr>`,
                    )
                    .join('')}
                ${'<tr><td class="q"></td><td></td><td class="p"></td><td class="t"></td></tr>'.repeat(empty)}
            </tbody>
            <tfoot>
                ${d.discount ? `<tr><td colspan="3" class="rot">Desconto</td><td class="t">-${money(d.discount)}</td></tr>` : ''}
                ${iv?.acrescido ? `<tr><td colspan="3" class="rot">IVA ${iv.rate}%</td><td class="t">${money(iv.value)}</td></tr>` : ''}
                <tr><td colspan="3" class="rot">TOTAL ... ... ...</td><td class="t">${money(d.total)}</td></tr>
            </tfoot>
        </table>
        <div class="extra">
            <div class="col">${iv && !iv.acrescido ? `<div class="l"><span>IVA incluído (${iv.rate}%)</span><span>${money(iv.value)}</span></div>` : ''}</div>
            <div class="col">${(d.linesTotals || []).map(([n, v]) => `<div class="l"><span>${esc(n)}</span><span>${money(v)}</span></div>`).join('')}</div>
        </div>
        ${d.cancelado ? '<div style="text-align:center;font-weight:bold;font-size:1.3em;margin-top:6px">*** CANCELADO ***</div>' : ''}
        ${(d.notes || []).length ? `<div class="notas">${d.notes!.map((n) => esc(n)).join('<br>')}</div>` : ''}
        <div class="assin"><div>O Vendedor</div><div>O Cliente</div></div>
        ${r.rodape ? `<div class="rodape">${esc(r.rodape)}</div>` : ''}
    </div></div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.title)} ${esc(d.number)}</title><style>${cssVD(paper, r.logo_background ? 1 : scaleLogo(e))}</style></head><body>
        ${(d.vias?.length ? d.vias : ['']).map(page).join('')}</body></html>`;
}

const numberVd = (n: number | string) => (typeof n === 'number' ? 'Nº ' + String(n).padStart(6, '0') : String(n));
const viasFrom = (copies: number) =>
    copies > 1 ? Array.from({ length: copies }, (_, i) => (i === 0 ? 'Original' : i === 1 ? 'Duplicado' : `Cópia ${i}`)) : [];

// ---------------------------------------------------------------- recibo da venda
export function htmlReceipt(v: any, e: Company) {
    const r = e.config.receipt;
    const items = v.items.map((i: any) => ({
        name: i.name,
        qty: i.sale_qty,
        unidade: i.sale_unit,
        price: i.unit_price,
        total: i.total,
        icon: i.icon,
        extra:
            e.type === 'farmacia' && i.batches?.length
                ? 'Lote ' + i.batches.map((l: any) => `${l.number} (val. ${date(l.expiry)})`).join(', ')
                : '',
    }));
    const payments = [
        ...v.payments.map((p: any) => [METHODS_ALL_OF[p.method] || p.method, p.value] as [string, number]),
        ...(v.change_due > 0 ? [['Troco', v.change_due] as [string, number]] : []),
    ];
    const notes = [
        `Atendido por ${v.seller}.`,
        v.credit_due_date ? `Valor a crédito a pagar até ${date(v.credit_due_date)}.` : '',
        v.prescription_number
            ? `Receita nº ${v.prescription_number}${v.prescription_doctor ? ' · Dr(a). ' + v.prescription_doctor : ''}`
            : '',
    ].filter(Boolean);
    if (r.paper === 'a4' || r.paper === 'a5') {
        if (r.layout === 'vd') {
            return htmlVD(
                e,
                {
                    title: saleTitle(e),
                    number: numberVd(v.number),
                    date: date(v.created_at),
                    customer: v.customer || 'Consumidor final',
                    customerExtra: v.customer_nuit ? 'NUIT do cliente: ' + v.customer_nuit : '',
                    items,
                    subtotal: v.subtotal,
                    discount: v.discount,
                    total: v.total,
                    linesTotals: payments,
                    notes,
                    vias: viasFrom(r.copies),
                    cancelado: v.status === 'cancelada',
                    iva: ivaDoc(v, e),
                    purchaseType: v.purchase_type,
                },
                r.paper,
            );
        }
        return htmlDocumentA4(e, {
            title: v.status === 'cancelada' ? 'Recibo (CANCELADO)' : r.sale_title?.trim() || 'Factura-recibo',
            number: `Nº ${v.number}`,
            date: dateHour(v.created_at),
            customer: v.customer || 'Consumidor final',
            customerExtra: [v.customer_nuit && 'NUIT ' + v.customer_nuit, v.prescription_number && 'Receita nº ' + v.prescription_number]
                .filter(Boolean)
                .join(' · '),
            items,
            subtotal: v.subtotal,
            discount: v.discount,
            total: v.total,
            linesTotals: payments,
            notes,
            paper: r.paper,
            vias: viasFrom(r.copies),
            iva: ivaDoc(v, e),
            purchaseType: v.purchase_type,
        });
    }
    const mm = r.paper === '58' ? 58 : 80;
    const vias = Array.from({ length: Math.max(1, r.copies) }, (_, i) =>
        bodySlip(v, e, r.copies > 1 ? (i === 0 ? 'Original' : `Cópia ${i}`) : ''),
    ).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Venda ${v.number}</title><style>${cssSlip(mm)}</style></head><body>${vias}</body></html>`;
}

export const printReceipt = (v: any, e: Company) => printHtml(htmlReceipt(v, e));

// ---------------------------------------------------------------- cotação / proforma (e simulação antes de vender)
/**
 * o: { numero, criado_em, validade, cliente_nome, itens[{nome, qtd_venda, unidade_venda, preco_unit, total, icone}], subtotal, desconto, total }
 * simulacao = true: imprime o carrinho sem gravar nada (marca "SIMULAÇÃO", sem número).
 */
export function htmlQuote(o: any, e: Company, simulation = false) {
    const r = e.config.receipt;
    const title = quoteTitle(e);
    const number = simulation ? 'SIMULAÇÃO' : r.layout === 'vd' ? numberVd(o.number) : `Nº ${o.number}`;
    const dateDoc = date(simulation ? now() : o.created_at);
    const items = o.items.map((i: any) => ({
        name: i.name,
        qty: i.sale_qty,
        unidade: i.sale_unit,
        price: i.unit_price,
        total: i.total,
        icon: i.icon,
    }));
    const notes = notesQuote(o, simulation);
    if (r.paper === '58' || r.paper === '80') {
        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${cssSlip(r.paper === '58' ? 58 : 80)}</style></head><body>
            ${bodySlipQuote(o, e, simulation)}</body></html>`;
    }
    const common = {
        title,
        number,
        date: dateDoc,
        items,
        subtotal: o.subtotal,
        discount: o.discount,
        total: o.total,
        notes,
        simulation,
        iva: ivaDoc(o, e),
        purchaseType: o.purchase_type,
        expiry: !simulation && o.expiry ? date(o.expiry) : '',
    };
    if (r.layout === 'vd') {
        return htmlVD(
            e,
            { ...common, customer: o.customer_name || '', customerExtra: o.customer_nuit ? 'NUIT do cliente: ' + o.customer_nuit : '' },
            r.paper,
        );
    }
    return htmlDocumentA4(e, {
        ...common,
        customer: o.customer_name,
        customerExtra: o.customer_nuit ? 'NUIT ' + o.customer_nuit : '',
        paper: r.paper,
    });
}

export const printQuote = (o: any, e: Company) => printHtml(htmlQuote(o, e));
export const printSimulation = (o: any, e: Company) => printHtml(htmlQuote(o, e, true));

export function printReservation(rsv: any, e: Company) {
    printHtml(
        htmlDocumentA4(e, {
            title: 'Comprovativo de reserva',
            number: `Nº ${rsv.number}`,
            date: date(rsv.created_at),
            customer: rsv.customer_name,
            customerExtra: rsv.phone ? 'Tel: ' + phonePretty(rsv.phone) : '',
            items: rsv.items.map((i: any) => ({
                name: i.name,
                qty: i.sale_qty,
                unidade: i.sale_unit,
                price: i.unit_price,
                total: i.total,
            })),
            subtotal: rsv.total,
            total: rsv.total,
            linesTotals: [
                ['Sinal pago', rsv.sinal],
                ['Falta pagar', rsv.total - rsv.sinal],
            ],
            notes: [`Levantar até ${date(rsv.expiry)}. Depois desta data a reserva expira e os produtos voltam à venda.`],
            signatures: true,
            iva: ivaDoc({ total: rsv.total }, e),
        }),
    );
}

export function printPurchase(c: any, e: Company) {
    printHtml(
        htmlDocumentA4(e, {
            title: 'Nota de encomenda',
            number: `Nº ${c.number}`,
            date: date(c.created_at),
            customer: c.supplier,
            customerExtra: [c.supplier_nuit && 'NUIT ' + c.supplier_nuit, c.supplier_phone && 'Tel: ' + c.supplier_phone]
                .filter(Boolean)
                .join(' · '),
            items: c.items.map((i: any) => ({
                name: i.name,
                qty: i.quantity,
                unidade: i.unidade,
                price: i.unit_cost,
                total: i.quantity * i.unit_cost,
            })),
            subtotal: c.total,
            total: c.total,
            signatures: true,
        }).replace('<b>Cliente:</b>', '<b>Fornecedor:</b>'),
    );
}

/**
 * Fecho / resumo de caixa com o relatório das vendas do dia: total vendido, quanto entrou em cada forma de pagamento
 * e o total pago; depois a contagem do caixa (esperado / contado e quebra ou sobra).
 * formato 'talao' = como o recibo (impressora térmica); 'a4' = folha.
 */
export function htmlClosingCashRegister(cx: any, e: Company, format: 'slip' | 'a4' = 'slip') {
    const methods = Object.keys(METHODS);
    const esp = cx.expected || cx.expected_now || {};
    const cont = cx.counted || {};
    const v = cx.sales || {};
    const byMethod: Record<string, number> = v.by_method || {};
    const sort_order = [...methods, 'credito', 'sinal'].filter((f) => byMethod[f]);
    const title = cx.status === 'fechado' ? 'FECHO DE CAIXA' : 'RESUMO DE CAIXA';
    const hasDiff = cx.difference !== null && cx.difference !== undefined;
    const nameDiff = cx.difference < 0 ? 'Quebra' : cx.difference > 0 ? 'Sobra' : 'Certo';

    if (format === 'a4') {
        const line = (n: string, val: number, strong = false) =>
            `<tr${strong ? ' style="font-weight:bold"' : ''}><td>${esc(n)}</td><td class="d">${money(val)}</td></tr>`;
        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Caixa ${cx.id}</title><style>${CSS_A4} .duas { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; } h3 { margin: 16px 0 0; font-size: 13px; text-transform: uppercase; }</style></head><body>
            <div class="pagina">${letterhead(e, 160)}${topA4(e, title, '', `Operador: ${esc(cx.user)}<br>Aberto: ${dateHour(cx.opened_at)}${cx.closed_at ? '<br>Fechado: ' + dateHour(cx.closed_at) : ''}`)}
            <div class="duas">
                <div><h3>Vendas do dia</h3><table><tbody>
                    <tr><td>Nº de vendas</td><td class="d">${v.n ?? 0}</td></tr>
                    ${v.cancelled_count ? `<tr><td>Vendas canceladas</td><td class="d">${v.cancelled_count}</td></tr>` : ''}
                    ${line('Subtotal', v.subtotal ?? 0)}${v.discounts ? line('Descontos', -v.discounts) : ''}${v.iva ? line('IVA', v.iva) : ''}
                    ${line('Total vendido', v.total ?? 0, true)}
                </tbody></table></div>
                <div><h3>Pagamentos</h3><table><tbody>
                    ${sort_order.map((f) => line(METHODS_ALL_OF[f] || f, byMethod[f])).join('') || '<tr><td colspan="2" class="muted">Sem pagamentos.</td></tr>'}
                    ${line('Total pago', v.pago ?? 0, true)}
                </tbody></table>
                ${v.credito || v.sinal ? `<p class="muted">${v.credito ? 'Crédito: fica a receber dos clientes. ' : ''}${v.sinal ? 'Sinal: já tinha sido pago na reserva.' : ''}</p>` : ''}</div>
            </div>
            <h3>Contagem do caixa</h3>
            <table><thead><tr><th>Forma</th><th class="d">Esperado</th>${cx.counted ? '<th class="d">Contado</th>' : ''}</tr></thead><tbody>
                <tr><td class="muted">Fundo inicial (no numerário)</td><td class="d">${money(cx.opening_float)}</td>${cx.counted ? '<td></td>' : ''}</tr>
                ${methods.map((f) => `<tr><td>${METHODS[f]}</td><td class="d">${money(esp[f] || 0)}</td>${cx.counted ? `<td class="d">${money(cont[f] || 0)}</td>` : ''}</tr>`).join('')}
            </tbody>${hasDiff ? `<tfoot><tr><td>${nameDiff}</td><td></td><td class="d">${money(cx.difference)}</td></tr></tfoot>` : ''}</table>
            <div class="assin"><div>O operador</div><div>O gerente</div></div>
            <div class="rodape">Impresso em ${dateHour(now())}</div></div></body></html>`;
    }

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Caixa ${cx.id}</title><style>${cssSlip(e.config.receipt.paper === '58' ? 58 : 80)}</style></head><body>
        <div class="pagina">${letterhead(e, 120, true)}${headerSlip(e)}<hr><div class="c t">${title}</div>
        <div>Operador: ${esc(cx.user)}</div><div>Aberto: ${dateHour(cx.opened_at)}</div>${cx.closed_at ? `<div>Fechado: ${dateHour(cx.closed_at)}</div>` : ''}
        <hr><div class="c b">RELATÓRIO DE VENDAS</div>
        <div class="l"><span>Nº de vendas</span><span>${v.n ?? 0}</span></div>
        ${v.cancelled_count ? `<div class="l p"><span>Canceladas</span><span>${v.cancelled_count}</span></div>` : ''}
        ${v.discounts ? `<div class="l"><span>Descontos</span><span>-${money(v.discounts)}</span></div>` : ''}
        ${v.iva ? `<div class="l"><span>IVA</span><span>${money(v.iva)}</span></div>` : ''}
        <div class="l t"><span>TOTAL VENDIDO</span><span>${money(v.total ?? 0)}</span></div>
        <hr><div class="c b">TIPOS DE PAGAMENTO</div>
        ${sort_order.map((f) => `<div class="l"><span>${METHODS_ALL_OF[f] || f}</span><span>${money(byMethod[f])}</span></div>`).join('') || '<div class="c p">Sem pagamentos.</div>'}
        <div class="l t"><span>TOTAL PAGO</span><span>${money(v.pago ?? 0)}</span></div>
        ${v.credito ? '<div class="p">Crédito: fica a receber dos clientes.</div>' : ''}${v.sinal ? '<div class="p">Sinal: já pago na reserva.</div>' : ''}
        <hr><div class="c b">CONTAGEM DO CAIXA</div>
        <div class="l"><span>Fundo inicial</span><span>${money(cx.opening_float)}</span></div>
        <div class="l"><b>Forma</b><b>Esperado${cx.counted ? ' / Contado' : ''}</b></div>
        ${methods.map((f) => `<div class="l"><span>${METHODS[f]}</span><span>${money(esp[f] || 0)}${cx.counted ? ' / ' + money(cont[f] || 0) : ''}</span></div>`).join('')}
        ${hasDiff ? `<hr><div class="l t"><span>${nameDiff}</span><span>${money(cx.difference)}</span></div>` : ''}
        <br><br><div class="c">______________________<br>Assinatura</div>
        <div class="c p">Impresso em ${dateHour(now())}</div></div></body></html>`;
}

export const printClosingCashRegister = (cx: any, e: Company, format: 'slip' | 'a4' = 'slip') =>
    printHtml(htmlClosingCashRegister(cx, e, format));

// ---------------------------------------------------------------- relatórios
export interface Rel {
    title: string;
    description: string;
    columns: { k: string; label: string; type: string; total?: boolean }[];
    lines: any[];
    totals: Record<string, number>;
    from: string | null;
    until: string | null;
    generated_at: string;
}

export function formattingCell(v: any, type: string) {
    if (v === null || v === undefined || v === '') return '—';
    switch (type) {
        case 'money':
            return money(v);
        case 'qty':
            return qty(v);
        case 'whole':
            return Number(v).toLocaleString('pt-PT');
        case 'pct':
            return Number(v).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + '%';
        case 'date':
            return date(v);
        case 'datahora':
            return dateHour(v);
        default:
            return String(v);
    }
}
const alignsRight = (t: string) => ['money', 'qty', 'whole', 'pct'].includes(t);

export function printReport(r: Rel, e: Company) {
    const period = r.from ? `Período: ${date(r.from)} a ${date(r.until)}` : `Situação em ${date(now())}`;
    printHtml(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(r.title)}</title><style>${CSS_A4} td, th { font-size: 11px; }</style></head><body>
        ${topA4(e, r.title, '', period)}<p class="muted">${esc(r.description)}</p>
        <table><thead><tr>${r.columns.map((c) => `<th class="${alignsRight(c.type) ? 'd' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
        ${r.lines.map((l) => `<tr>${r.columns.map((c) => `<td class="${alignsRight(c.type) ? 'd' : ''}">${esc(formattingCell(l[c.k], c.type))}</td>`).join('')}</tr>`).join('')}
        </tbody>${Object.keys(r.totals).length ? `<tfoot><tr>${r.columns.map((c, i) => `<td class="${alignsRight(c.type) ? 'd' : ''}">${i === 0 ? 'Total' : c.k in r.totals ? esc(formattingCell(r.totals[c.k], c.type)) : ''}</td>`).join('')}</tr></tfoot>` : ''}
        </table><div class="rodape">${r.lines.length} linha(s) · gerado em ${dateHour(r.generated_at)}</div></body></html>`);
}

/** CSV com ";" e BOM UTF-8 — abre directamente no Excel em português. */
export function exportDataCsv(r: Rel) {
    const cell = (v: any, type: string) => {
        if (v === null || v === undefined) return '';
        if (['money', 'qty', 'pct', 'whole'].includes(type)) return String(Number(v)).replace('.', ',');
        if (type === 'date') return date(v);
        if (type === 'datahora') return dateHour(v);
        const s = String(v);
        return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [r.columns.map((c) => c.label).join(';'), ...r.lines.map((l) => r.columns.map((c) => cell(l[c.k], c.type)).join(';'))];
    if (Object.keys(r.totals).length)
        lines.push(r.columns.map((c, i) => (i === 0 ? 'Total' : c.k in r.totals ? cell(r.totals[c.k], c.type) : '')).join(';'));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${r.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')}${r.from ? '_' + r.from + '_' + r.until : ''}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
