// shared/utils/print.ts — printing through the browser (58/80 mm thermal slip or A4; "Save as PDF" also works)
// and CSV export (opens in Excel). The receipt adapts to the paper chosen in Settings and to the business type.
import type { Company } from '@/shared/contexts/SessionContext';
import { date, dateTime, money, METHODS, qty, prettyPhone } from './format';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const METHODS_ALL: Record<string, string> = { ...METHODS, credit: 'Crédito', down_payment: 'Sinal (reserva)', exchange: 'Vale de troca' };

/** Prints HTML in a hidden iframe (opens no new windows). Waits for images (logo) before printing. */
export function printHtml(html: string) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const doc = f.contentWindow!.document;
    doc.open(); doc.write(html); doc.close();
    const images = Array.from(doc.images).filter((i) => !i.complete);
    const ready = Promise.race([
        Promise.all(images.map((i) => new Promise((ok) => { i.onload = i.onerror = ok; }))),
        new Promise((ok) => setTimeout(ok, 3000)),
    ]);
    ready.then(() => setTimeout(() => { f.contentWindow!.focus(); f.contentWindow!.print(); setTimeout(() => f.remove(), 2000); }, 300));
}

// ---------------------------------------------------------------- header details (Settings → Receipt)
const isPhoto = (v?: string | null) => !!v && /^img:\d+$/.test(v);
/** Icon/logo as HTML: emoji, or the uploaded photo (full address, so it works inside the print iframe). */
function iconHtml(v: string | undefined | null, px: number, classValue = '') {
    if (!v) return '';
    if (isPhoto(v)) return `<img class="${classValue}" src="${location.origin}/api/ficheiros/${v.slice(4)}" alt="" style="width:${px}px;height:${px}px;max-width:100%;object-fit:contain">`;
    return `<span class="${classValue}" style="font-size:${px * 0.8}px;line-height:1">${esc(v)}</span>`;
}
const itemIcon = (i: any, e: Company) => (e.config.receipt.show_icons && i.icon && !isPhoto(i.icon) ? esc(i.icon) + ' ' : '');
/** Mobile 1 (empty = company phone) and mobiles 2 to 4, separated by " / ". */
function phones(e: Company) {
    const r = e.config.receipt;
    const first = r.mobile?.trim() || (e.phone ? prettyPhone(e.phone) : '');
    return [first, r.mobile2, r.mobile3, r.mobile4].map((t) => t?.trim()).filter(Boolean).join(' / ');
}
/** On the slip (narrow paper): two numbers per line. */
function slipPhones(e: Company) {
    const list = phones(e).split(' / ').filter(Boolean);
    const lines: string[] = [];
    for (let i = 0; i < list.length; i += 2) lines.push(list.slice(i, i + 2).join(' / '));
    return lines.map((l, i) => `<div>${i === 0 ? 'Cell: ' : ''}${esc(l)}</div>`).join('');
}
/** Logo size chosen in the settings (50 to 300 %), as a multiplier. */
const logoScale = (e: Company) => Math.min(300, Math.max(50, Number(e.config.receipt.logo_size) || 100)) / 100;

/** Header logo, at the chosen size (not shown when the logo is used as letterhead). */
const headerLogo = (e: Company, px: number, classValue = '') =>
    (e.config.receipt.logo_background ? '' : iconHtml(e.config.receipt.icon, Math.round(px * logoScale(e)), classValue));

/**
 * Letterhead / watermark: the large, light logo, always in the same position on every sheet or slip.
 * Positions (Settings → Receipt):
 *   before = at the top, in its own band BEFORE the company details (the text goes below, not over the logo)
 *   top    = behind the header          center = watermark in the middle       footer = behind the end of the sheet
 * Aligned left, centre or right; size and intensity chosen in the settings.
 * Logos on a dark background (e.g. golden letters on black) get inverted, grey colours:
 * the black background turns white (disappears on paper) and the drawing stays visible as a watermark.
 * slip = thermal printer (black only): the logo is always grey.
 */
function timbre(e: Company, height: number, slip = false) {
    const r = e.config.receipt;
    if (!r.logo_background || !r.icon) return '';
    const pos = (['before', 'top', 'center', 'footer'] as const).includes(r.logo_background_position) ? r.logo_background_position : 'top';
    const align = (['left', 'center', 'right'] as const).includes(r.logo_background_align) ? r.logo_background_align : 'center';
    const center = pos === 'center';
    const scale = logoScale(e);
    const h = Math.round(height * scale * (pos === 'before' ? 0.6 : 1));   // in its own band it starts smaller: it does not push the text down as much
    const opacity = Math.min(100, Math.max(5, Number(r.logo_background_opacity) || 22)) / 100;
    const filter = [r.logo_background_invert ? 'invert(1)' : '', slip || r.logo_background_invert ? 'grayscale(1)' : ''].filter(Boolean).join(' ') || 'none';
    const content = isPhoto(r.icon)
        ? `<img src="${location.origin}/api/ficheiros/${r.icon.slice(4)}" alt="" style="${center ? `width:${Math.min(100, Math.round(80 * scale))}%;max-height:90%` : `height:${h}px;max-width:100%`};object-fit:contain;filter:${filter}">`
        : `<span style="font-size:${Math.round(h * (center ? 2 : 0.85))}px;line-height:1.1;filter:${slip ? 'grayscale(1)' : 'none'}">${esc(r.icon)}</span>`;
    if (pos === 'before') return `<div class="timbre-antes ${align}" style="opacity:${opacity}">${content}</div>`;
    return `<div class="timbre ${pos} ${align}" style="opacity:${opacity}">${content}</div>`;
}
const CSS_TIMBRE = `.pagina, .vd { position: relative; z-index: 0; }
    .timbre { position: absolute; top: 0; left: 0; right: 0; display: flex; justify-content: center; z-index: -1; pointer-events: none;
              -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .timbre.centro { bottom: 0; align-items: center; }
    .timbre.rodape { top: auto; bottom: 0; align-items: flex-end; }
    .timbre.esquerda { justify-content: flex-start; } .timbre.direita { justify-content: flex-end; }
    .timbre-antes { display: flex; justify-content: center; margin-bottom: 6px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .timbre-antes.esquerda { justify-content: flex-start; } .timbre-antes.direita { justify-content: flex-end; }`;

export const BUYER_TYPES: Record<string, string> = { individual: 'Individual', company: 'Empresa' };
const buyerType = (t?: string) => BUYER_TYPES[t || ''] || '';

/** VAT of a document. New documents store their VAT; old ones (without vat_rate) use the receipt settings. */
export interface VatDoc { rate: number; amount: number; added: boolean }
export function vatDoc(d: { total: number; vat_rate?: number | null; vat_amount?: number; vat_added?: boolean }, e: Company): VatDoc | null {
    if (d.vat_rate !== undefined && d.vat_rate !== null) return d.vat_rate > 0 ? { rate: d.vat_rate, amount: d.vat_amount || 0, added: !!d.vat_added } : null;
    const r = e.config.receipt;
    if (!r.show_vat || !r.vat) return null;
    return { rate: r.vat, amount: d.total - d.total / (1 + r.vat / 100), added: false };
}
/** VAT on the slip: "IVA (16%)" before the total when added; "IVA incluído" after the total when already in the price. */
const vatBeforeSlip = (iv: VatDoc | null) => (iv?.added ? `<div class="l"><span>IVA (${iv.rate}%)</span><span>${money(iv.amount)}</span></div>` : '');
const vatAfterSlip = (iv: VatDoc | null) => (iv && !iv.added ? `<div class="l p"><span>IVA incluído (${iv.rate}%)</span><span>${money(iv.amount)}</span></div>` : '');
export const saleTitle = (e: Company) => e.config.receipt.sale_title?.trim() || (e.config.receipt.template === 'vd' || e.type === 'pharmacy' ? 'VENDA A DINHEIRO' : 'RECIBO');
export const quoteTitle = (e: Company) => e.config.receipt.quote_title?.trim() || (e.type === 'pharmacy' ? 'PROFORMA' : 'COTAÇÃO');
const SIMULATION_WATERMARK = `<div style="position:fixed;top:40%;left:0;right:0;text-align:center;transform:rotate(-28deg);font:bold 64px Arial;color:rgba(0,0,0,.09);letter-spacing:8px;pointer-events:none">SIMULAÇÃO</div>`;

// ---------------------------------------------------------------- slip (58 / 80 mm)
function slipCss(mm: number) {
    return `@page { size: ${mm}mm auto; margin: 3mm; }
    body { font: ${mm === 58 ? 10.5 : 12}px ui-monospace, Consolas, 'Courier New', monospace; width: ${mm - 6}mm; margin: 0 auto; color: #000; }
    .c { text-align: center; } .l { display: flex; justify-content: space-between; gap: 6px; } .p { font-size: .85em; color: #333; }
    hr { border: 0; border-top: 1px dashed #000; margin: 5px 0; } h1 { font-size: 1.25em; margin: 0 0 2px; } .t { font-size: 1.25em; font-weight: bold; }
    .logo { display: block; margin: 0 auto 3px; filter: grayscale(1); } .b { font-weight: bold; }
    .pagina { page-break-after: always; } .pagina:last-child { page-break-after: auto; }
    ${CSS_TIMBRE}`;
}

function slipHeader(e: Company) {
    const r = e.config.receipt;
    const tel = phones(e);
    return `<div class="c">${headerLogo(e, 42, 'logo')}<h1>${esc(e.name)}</h1>
        ${r.legal_form ? `<div class="b">${esc(r.legal_form)}</div>` : ''}
        ${r.activity ? `<div>${esc(r.activity)}</div>` : ''}
        ${r.header ? `<div>${esc(r.header)}</div>` : ''}
        ${e.address ? `<div>${esc(e.address)}</div>` : ''}
        ${tel ? slipPhones(e) : ''}
        ${e.tax_id ? `<div class="b">NUIT: ${esc(e.tax_id)}</div>` : ''}
        ${r.city ? `<div>${esc(r.city)}</div>` : ''}</div>`;
}

function itemLine(i: any, e: Company) {
    const batches = e.type === 'pharmacy' && i.batches?.length
        ? `<div class="p">Lote ${i.batches.map((l: any) => `${esc(l.number)} (val. ${date(l.valid_until)})`).join(', ')}</div>` : '';
    const base = i.mode === 'pack' ? `<div class="p">= ${qty(i.quantity)} unid.</div>` : '';
    return `<div>${itemIcon(i, e)}${esc(i.name)}</div><div class="l"><span>${qty(i.sale_qty)} ${esc(i.sale_unit)} × ${money(i.unit_price)}</span><span>${money(i.total)}</span></div>${base}${batches}`;
}

function slipBody(v: any, e: Company, via: string) {
    const iv = vatDoc(v, e);
    return `<div class="pagina">${timbre(e, 120, true)}${slipHeader(e)}<hr>
        <div class="c"><b>${esc(saleTitle(e))}</b>${via ? ` · ${via}` : ''}</div>
        ${orderBlock(v)}
        <div class="l"><span>Nº ${v.number}</span><span>${dateTime(v.created_at)}</span></div>
        <div>Atendido por: ${esc(v.seller)}</div>
        ${v.customer ? `<div>Cliente: ${esc(v.customer)}${v.customer_tax_id ? ' · NUIT ' + esc(v.customer_tax_id) : ''}</div>` : ''}
        ${buyerType(v.buyer_type) ? `<div>Tipo de compra: <b>${buyerType(v.buyer_type)}</b></div>` : ''}
        ${v.prescription_number ? `<div>Receita nº ${esc(v.prescription_number)}${v.prescription_doctor ? ' · Dr(a). ' + esc(v.prescription_doctor) : ''}</div>` : ''}
        <hr>${v.items.map((i: any) => itemLine(i, e)).join('')}<hr>
        <div class="l"><span>Subtotal</span><span>${money(v.subtotal)}</span></div>
        ${v.discount > 0 ? `<div class="l"><span>Desconto</span><span>-${money(v.discount)}</span></div>` : ''}
        ${vatBeforeSlip(iv)}<div class="l t"><span>TOTAL</span><span>${money(v.total)}</span></div>${vatAfterSlip(iv)}
        ${v.payments.map((p: any) => `<div class="l"><span>${METHODS_ALL[p.method] || p.method}${p.voucher ? ' nº ' + p.voucher : ''}</span><span>${money(p.amount)}</span></div>`).join('')}
        ${v.change_due > 0 ? `<div class="l"><span>Troco</span><span>${money(v.change_due)}</span></div>` : ''}
        ${v.credit_due_date ? `<div class="l"><span>Pagar o crédito até</span><span>${date(v.credit_due_date)}</span></div>` : ''}
        ${v.status === 'cancelled' ? '<hr><div class="c t">*** VENDA CANCELADA ***</div>' : ''}
        ${v.offline ? '<hr><div class="c b">*** SEM LIGAÇÃO: Nº PROVISÓRIO ***</div><div class="c p">O número definitivo é dado quando a venda é enviada ao servidor.</div>' : ''}
        <hr><div class="c">${esc(e.config.receipt.footer)}</div>
        ${e.type === 'pharmacy' ? '<div class="c p">Não se aceitam devoluções de medicamentos.</div>' : ''}
    </div>`;
}

/** Quote (or simulation) on a slip, for shops that only have a thermal printer. */
function quoteSlipBody(o: any, e: Company, simulation: boolean) {
    const iv = vatDoc(o, e);
    return `<div class="pagina">${timbre(e, 120, true)}${slipHeader(e)}<hr>
        <div class="c t">${esc(quoteTitle(e))}</div>
        ${simulation ? '<div class="c b">*** SIMULAÇÃO ***</div>' : `<div class="l"><span>Nº ${o.number}</span><span>${date(o.created_at)}</span></div>`}
        ${simulation ? `<div class="c">${dateTime(new Date())}</div>` : ''}
        ${o.customer_name ? `<div>Cliente: ${esc(o.customer_name)}${o.customer_tax_id ? ' · NUIT ' + esc(o.customer_tax_id) : ''}</div>` : ''}
        ${buyerType(o.buyer_type) ? `<div>Tipo de compra: <b>${buyerType(o.buyer_type)}</b></div>` : ''}
        ${!simulation && o.valid_until ? `<div>Válida até: <b>${date(o.valid_until)}</b></div>` : ''}
        <hr>${o.items.map((i: any) => itemLine(i, e)).join('')}<hr>
        <div class="l"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
        ${o.discount > 0 ? `<div class="l"><span>Desconto</span><span>-${money(o.discount)}</span></div>` : ''}
        ${vatBeforeSlip(iv)}<div class="l t"><span>TOTAL</span><span>${money(o.total)}</span></div>${vatAfterSlip(iv)}
        <hr>${quoteNotes(o, simulation).map((n) => `<div class="c p">${esc(n)}</div>`).join('')}
    </div>`;
}

function quoteNotes(o: any, simulation: boolean) {
    return simulation
        ? ['Simulação de preços: não reserva stock e não serve de factura.', 'Os preços podem mudar até à compra.']
        : [`Válida até ${date(o.valid_until)}. Os preços estão garantidos até essa data.`, 'Este documento não serve de factura.'];
}

// ---------------------------------------------------------------- A4 / A5 sheet (standard template)
function sheetCss(size: 'a4' | 'a5') {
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
    ${CSS_TIMBRE}`;
}
const CSS_A4 = sheetCss('a4');

function topA4(e: Company, title: string, number: string, extra = '') {
    const r = e.config.receipt;
    const tel = phones(e);
    return `<div class="topo"><div class="emp">${headerLogo(e, 56)}<div><h1>${esc(e.name)}</h1>
        ${r.legal_form ? `<b>${esc(r.legal_form)}</b><br>` : ''}${r.activity ? `${esc(r.activity)}<br>` : ''}
        <div class="muted">${esc(e.address)}${e.address ? '<br>' : ''}${tel ? 'Cell: ' + esc(tel) : ''}${e.email ? ' · ' + esc(e.email) : ''}${e.tax_id ? '<br><b>NUIT: ' + esc(e.tax_id) + '</b>' : ''}${r.city ? '<br>' + esc(r.city) : ''}</div></div></div>
        <div class="doc"><b>${esc(title)}</b>${esc(number)}<div class="muted">${extra}</div></div></div>`;
}

interface DocA4 {
    title: string; number: string; date: string; customer?: string; customerExtra?: string; notes?: string[];
    items: { name: string; qty: number; unit: string; price: number; total: number; extra?: string; icon?: string }[];
    subtotal: number; discount?: number; total: number; lineTotals?: [string, number][]; signatures?: boolean;
    paper?: 'a4' | 'a5'; simulation?: boolean; copies?: string[];
    vat?: VatDoc | null; buyerType?: string; valid_until?: string;
}

export function documentA4Html(e: Company, d: DocA4) {
    const iv = d.vat;
    const tc = buyerType(d.buyerType);
    const page = (via: string) => `<div class="pagina">${timbre(e, d.paper === 'a5' ? 110 : 160)}${d.simulation ? SIMULATION_WATERMARK : ''}
        ${topA4(e, d.title, d.number, 'Data: ' + esc(d.date) + (d.valid_until ? '<br>Válida até: ' + esc(d.valid_until) : '') + (via ? '<br>' + esc(via) : ''))}
        ${d.customer ? `<div class="caixa"><b>Cliente:</b> ${esc(d.customer)}${tc ? ` <span class="muted">· Tipo de compra:</span> <b>${tc}</b>` : ''}${d.customerExtra ? `<br><span class="muted">${esc(d.customerExtra)}</span>` : ''}</div>`
            : tc ? `<div class="caixa"><b>Tipo de compra:</b> ${tc}</div>` : ''}
        <table><thead><tr><th>Descrição</th><th class="d">Qtd.</th><th>Unid.</th><th class="d">Preço</th><th class="d">Total</th></tr></thead><tbody>
        ${d.items.map((i) => `<tr><td>${itemIcon(i, e)}${esc(i.name)}${i.extra ? `<div class="muted">${esc(i.extra)}</div>` : ''}</td><td class="d">${qty(i.qty)}</td><td>${esc(i.unit)}</td>
            <td class="d">${money(i.price)}</td><td class="d">${money(i.total)}</td></tr>`).join('')}
        </tbody></table>
        <div class="totais"><div><span>Subtotal</span><span>${money(d.subtotal)}</span></div>
            ${d.discount ? `<div><span>Desconto</span><span>-${money(d.discount)}</span></div>` : ''}
            ${iv?.added ? `<div><span>IVA (${iv.rate}%)</span><span>${money(iv.amount)}</span></div>` : ''}
            <div class="t"><span>Total</span><span>${money(d.total)}</span></div>
            ${iv && !iv.added ? `<div class="muted"><span>IVA incluído (${iv.rate}%)</span><span>${money(iv.amount)}</span></div>` : ''}
            ${(d.lineTotals || []).map(([n, v]) => `<div><span>${esc(n)}</span><span>${money(v)}</span></div>`).join('')}
        </div>
        ${(d.notes || []).map((n) => `<p class="muted">${esc(n)}</p>`).join('')}
        ${d.signatures ? '<div class="assin"><div>A empresa</div><div>O cliente</div></div>' : ''}
        <div class="rodape">${esc(e.config.receipt.footer)}</div></div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.title)} ${esc(d.number)}</title><style>${sheetCss(d.paper || 'a4')}</style></head><body>
        ${(d.copies?.length ? d.copies : ['']).map(page).join('')}</body></html>`;
}

// ---------------------------------------------------------------- "VD" template: same as the cash sale book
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
    ${CSS_TIMBRE}`;
}

interface DocVD {
    title: string; number: string; date: string; customer: string; customerExtra?: string;
    items: { name: string; qty: number; unit: string; price: number; total: number; extra?: string; icon?: string }[];
    subtotal: number; discount?: number; total: number; lineTotals?: [string, number][]; notes?: string[];
    simulation?: boolean; copies?: string[]; cancelled?: boolean;
    vat?: VatDoc | null; buyerType?: string; valid_until?: string;
}

export function htmlVD(e: Company, d: DocVD, paper: 'a4' | 'a5') {
    const r = e.config.receipt;
    const tel = phones(e);
    const minimum = paper === 'a5' ? 10 : 18;
    const empty = Math.max(0, minimum - d.items.length);
    const iv = d.vat;
    const brand = (t: string) => `<span><i>${d.buyerType === t ? 'X' : ''}</i>${BUYER_TYPES[t]}</span>`;
    const page = (via: string) => `<div class="pagina"><div class="vd">${timbre(e, paper === 'a5' ? 100 : 140)}${d.simulation ? SIMULATION_WATERMARK : ''}
        <div class="cab">
            <div class="logo">${headerLogo(e, paper === 'a5' ? 54 : 78)}</div>
            <div class="emp">
                <div class="nome">${esc(e.name)}</div>
                ${r.legal_form ? `<div class="desig">${esc(r.legal_form)}</div>` : ''}
                ${r.activity ? `<div class="act">${esc(r.activity)}</div>` : ''}
                ${r.header ? `<div>${esc(r.header)}</div>` : ''}
                ${e.address ? `<div>${esc(e.address)}</div>` : ''}
                ${tel ? `<div>Cell: ${esc(tel)}</div>` : ''}
                ${e.tax_id ? `<div class="nuit">NUIT: ${esc(e.tax_id)}</div>` : ''}
            </div>
            <div class="doc"><div class="tit">${esc(d.title)}</div><div class="num">${esc(d.number)}</div>${via ? `<div class="via">${esc(via)}</div>` : ''}</div>
        </div>
        <div class="linha-data"><span></span><span class="loc">${esc(r.city)}</span><span>Data: <b>${esc(d.date)}</b>${d.valid_until ? `<br>Válida até: <b>${esc(d.valid_until)}</b>` : ''}</span></div>
        <div class="exmo"><span>Exmo(a), Sr(a):</span><span class="v">${esc(d.customer)}</span></div>
        ${d.customerExtra ? `<div style="font-size:.9em;margin-top:2px">${esc(d.customerExtra)}</div>` : ''}
        ${d.buyerType ? `<div class="tipo"><span>Tipo de compra:</span>${brand('individual')}${brand('company')}</div>` : ''}
        <table>
            <thead><tr><th>Quant.</th><th>Designação</th><th>P.Unit</th><th>P.Total</th></tr></thead>
            <tbody>
                ${d.items.map((i) => `<tr><td class="q">${qty(i.qty)}${i.unit && i.unit !== 'un' ? ' ' + esc(i.unit) : ''}</td>
                    <td>${itemIcon(i, e)}${esc(i.name)}${i.extra ? ` <span style="font-size:.85em">(${esc(i.extra)})</span>` : ''}</td>
                    <td class="p">${money(i.price)}</td><td class="t">${money(i.total)}</td></tr>`).join('')}
                ${'<tr><td class="q"></td><td></td><td class="p"></td><td class="t"></td></tr>'.repeat(empty)}
            </tbody>
            <tfoot>
                ${d.discount ? `<tr><td colspan="3" class="rot">Desconto</td><td class="t">-${money(d.discount)}</td></tr>` : ''}
                ${iv?.added ? `<tr><td colspan="3" class="rot">IVA ${iv.rate}%</td><td class="t">${money(iv.amount)}</td></tr>` : ''}
                <tr><td colspan="3" class="rot">TOTAL ... ... ...</td><td class="t">${money(d.total)}</td></tr>
            </tfoot>
        </table>
        <div class="extra">
            <div class="col">${iv && !iv.added ? `<div class="l"><span>IVA incluído (${iv.rate}%)</span><span>${money(iv.amount)}</span></div>` : ''}</div>
            <div class="col">${(d.lineTotals || []).map(([n, v]) => `<div class="l"><span>${esc(n)}</span><span>${money(v)}</span></div>`).join('')}</div>
        </div>
        ${d.cancelled ? '<div style="text-align:center;font-weight:bold;font-size:1.3em;margin-top:6px">*** CANCELADO ***</div>' : ''}
        ${(d.notes || []).length ? `<div class="notas">${d.notes!.map((n) => esc(n)).join('<br>')}</div>` : ''}
        <div class="assin"><div>O Vendedor</div><div>O Cliente</div></div>
        ${r.footer ? `<div class="rodape">${esc(r.footer)}</div>` : ''}
    </div></div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(d.title)} ${esc(d.number)}</title><style>${cssVD(paper, r.logo_background ? 1 : logoScale(e))}</style></head><body>
        ${(d.copies?.length ? d.copies : ['']).map(page).join('')}</body></html>`;
}

const vdNumber = (n: number | string) => (typeof n === 'number' ? 'Nº ' + String(n).padStart(6, '0') : String(n));
const copiesFrom = (copies: number) => (copies > 1 ? Array.from({ length: copies }, (_, i) => (i === 0 ? 'Original' : i === 1 ? 'Duplicado' : `Cópia ${i}`)) : []);

// ---------------------------------------------------------------- sale receipt
export function receiptHtml(v: any, e: Company) {
    const r = e.config.receipt;
    const items = v.items.map((i: any) => ({ name: i.name, qty: i.sale_qty, unit: i.sale_unit, price: i.unit_price, total: i.total, icon: i.icon,
        extra: e.type === 'pharmacy' && i.batches?.length ? 'Lote ' + i.batches.map((l: any) => `${l.number} (val. ${date(l.valid_until)})`).join(', ') : '' }));
    const payments = [...v.payments.map((p: any) => [METHODS_ALL[p.method] || p.method, p.amount] as [string, number]), ...(v.change_due > 0 ? [['Troco', v.change_due] as [string, number]] : [])];
    const notes = [`Atendido por ${v.seller}.`, v.credit_due_date ? `Valor a crédito a pagar até ${date(v.credit_due_date)}.` : '',
        v.prescription_number ? `Receita nº ${v.prescription_number}${v.prescription_doctor ? ' · Dr(a). ' + v.prescription_doctor : ''}` : ''].filter(Boolean);
    if (r.paper === 'a4' || r.paper === 'a5') {
        if (r.template === 'vd') {
            return htmlVD(e, {
                title: saleTitle(e), number: vdNumber(v.number), date: date(v.created_at), customer: v.customer || 'Consumidor final',
                customerExtra: v.customer_tax_id ? 'NUIT do cliente: ' + v.customer_tax_id : '', items, subtotal: v.subtotal, discount: v.discount, total: v.total,
                lineTotals: payments, notes, copies: copiesFrom(r.copies), cancelled: v.status === 'cancelled', vat: vatDoc(v, e), buyerType: v.buyer_type,
            }, r.paper);
        }
        return documentA4Html(e, {
            title: v.status === 'cancelled' ? 'Recibo (CANCELADO)' : (r.sale_title?.trim() || 'Factura-recibo'), number: `Nº ${v.number}`, date: dateTime(v.created_at),
            customer: v.customer || 'Consumidor final', customerExtra: [v.customer_tax_id && 'NUIT ' + v.customer_tax_id, v.prescription_number && 'Receita nº ' + v.prescription_number].filter(Boolean).join(' · '),
            items, subtotal: v.subtotal, discount: v.discount, total: v.total, lineTotals: payments, notes, paper: r.paper, copies: copiesFrom(r.copies),
            vat: vatDoc(v, e), buyerType: v.buyer_type,
        });
    }
    const mm = r.paper === '58' ? 58 : 80;
    const copies = Array.from({ length: Math.max(1, r.copies) }, (_, i) => slipBody(v, e, r.copies > 1 ? (i === 0 ? 'Original' : `Cópia ${i}`) : '')).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Venda ${v.number}</title><style>${slipCss(mm)}</style></head><body>${copies}</body></html>`;
}

export const printReceipt = (v: any, e: Company) => printHtml(receiptHtml(v, e));

// ---------------------------------------------------------------- quote / pro forma (and simulation before selling)
/**
 * o: { number, created_at, valid_until, customer_name, items[{name, sale_qty, sale_unit, unit_price, total, icon}], subtotal, discount, total }
 * simulation = true: prints the cart without saving anything ("SIMULAÇÃO" mark, no number).
 */
export function quoteHtml(o: any, e: Company, simulation = false) {
    const r = e.config.receipt;
    const title = quoteTitle(e);
    const number = simulation ? 'SIMULAÇÃO' : (r.template === 'vd' ? vdNumber(o.number) : `Nº ${o.number}`);
    const dataDoc = date(simulation ? new Date() : o.created_at);
    const items = o.items.map((i: any) => ({ name: i.name, qty: i.sale_qty, unit: i.sale_unit, price: i.unit_price, total: i.total, icon: i.icon }));
    const notes = quoteNotes(o, simulation);
    if (r.paper === '58' || r.paper === '80') {
        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${slipCss(r.paper === '58' ? 58 : 80)}</style></head><body>
            ${quoteSlipBody(o, e, simulation)}</body></html>`;
    }
    const common = {
        title, number, date: dataDoc, items, subtotal: o.subtotal, discount: o.discount, total: o.total, notes, simulation,
        vat: vatDoc(o, e), buyerType: o.buyer_type, valid_until: !simulation && o.valid_until ? date(o.valid_until) : '',
    };
    if (r.template === 'vd') {
        return htmlVD(e, { ...common, customer: o.customer_name || '', customerExtra: o.customer_tax_id ? 'NUIT do cliente: ' + o.customer_tax_id : '' }, r.paper);
    }
    return documentA4Html(e, { ...common, customer: o.customer_name, customerExtra: o.customer_tax_id ? 'NUIT ' + o.customer_tax_id : '', paper: r.paper });
}

export const printQuote = (o: any, e: Company) => printHtml(quoteHtml(o, e));
export const printSimulation = (o: any, e: Company) => printHtml(quoteHtml(o, e, true));

export function printReservation(rv: any, e: Company) {
    printHtml(documentA4Html(e, {
        title: 'Comprovativo de reserva', number: `Nº ${rv.number}`, date: date(rv.created_at), customer: rv.customer_name, customerExtra: rv.phone ? 'Tel: ' + prettyPhone(rv.phone) : '',
        items: rv.items.map((i: any) => ({ name: i.name, qty: i.sale_qty, unit: i.sale_unit, price: i.unit_price, total: i.total })),
        subtotal: rv.total, total: rv.total, lineTotals: [['Sinal pago', rv.down_payment], ['Falta pagar', rv.total - rv.down_payment]],
        notes: [`Levantar até ${date(rv.valid_until)}. Depois desta data a reserva expira e os produtos voltam à venda.`], signatures: true,
        vat: vatDoc({ total: rv.total }, e),
    }));
}

export function printPurchase(c: any, e: Company) {
    printHtml(documentA4Html(e, {
        title: 'Nota de encomenda', number: `Nº ${c.number}`, date: date(c.created_at), customer: c.supplier, customerExtra: [c.supplier_tax_id && 'NUIT ' + c.supplier_tax_id, c.supplier_phone && 'Tel: ' + c.supplier_phone].filter(Boolean).join(' · '),
        items: c.items.map((i: any) => ({ name: i.name, qty: i.quantity, unit: i.unit, price: i.unit_cost, total: i.quantity * i.unit_cost })),
        subtotal: c.total, total: c.total, signatures: true,
    }).replace('<b>Cliente:</b>', '<b>Fornecedor:</b>'));
}

/**
 * Cash register closing / summary with the day's sales report: total sold, how much came in per payment method
 * and the total paid; then the cash count (expected / counted and shortage or surplus).
 * format 'slip' = like the receipt (thermal printer); 'a4' = sheet.
 */
export function htmlCashRegisterClosing(cx: any, e: Company, format: 'talao' | 'a4' = 'talao') {
    const methods = Object.keys(METHODS);
    const expectedAmounts = cx.expected || cx.expected_now || {};
    const count = cx.counted || {};
    const v = cx.sales || {};
    const byMethod: Record<string, number> = v.by_method || {};
    const sortOrder = [...methods, 'credit', 'down_payment'].filter((f) => byMethod[f]);
    const title = cx.status === 'closed' ? 'FECHO DE CAIXA' : 'RESUMO DE CAIXA';
    const hasDiff = cx.difference !== null && cx.difference !== undefined;
    const nameDiff = cx.difference < 0 ? 'Quebra' : cx.difference > 0 ? 'Sobra' : 'Certo';

    if (format === 'a4') {
        const line = (n: string, val: number, strong = false) => `<tr${strong ? ' style="font-weight:bold"' : ''}><td>${esc(n)}</td><td class="d">${money(val)}</td></tr>`;
        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Caixa ${cx.id}</title><style>${CSS_A4} .duas { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; } h3 { margin: 16px 0 0; font-size: 13px; text-transform: uppercase; }</style></head><body>
            <div class="pagina">${timbre(e, 160)}${topA4(e, title, '', `Operador: ${esc(cx.user_name)}<br>Aberto: ${dateTime(cx.opened_at)}${cx.closed_at ? '<br>Fechado: ' + dateTime(cx.closed_at) : ''}`)}
            <div class="duas">
                <div><h3>Vendas do dia</h3><table><tbody>
                    <tr><td>Nº de vendas</td><td class="d">${v.n ?? 0}</td></tr>
                    ${v.cancelled_count ? `<tr><td>Vendas canceladas</td><td class="d">${v.cancelled_count}</td></tr>` : ''}
                    ${line('Subtotal', v.subtotal ?? 0)}${v.discounts ? line('Descontos', -v.discounts) : ''}${v.vat ? line('IVA', v.vat) : ''}
                    ${line('Total vendido', v.total ?? 0, true)}
                </tbody></table></div>
                <div><h3>Pagamentos</h3><table><tbody>
                    ${sortOrder.map((f) => line(METHODS_ALL[f] || f, byMethod[f])).join('') || '<tr><td colspan="2" class="muted">Sem pagamentos.</td></tr>'}
                    ${line('Total pago', v.paid ?? 0, true)}
                </tbody></table>
                ${v.returns_count ? `<h3>Devoluções (${v.returns_count})</h3><table><tbody>${v.refunds ? line('Dinheiro devolvido', -v.refunds) : ''}${v.exchanges ? line('Trocas (vales)', v.exchanges) : ''}</tbody></table>` : ''}
                ${v.credit || v.down_payment ? `<p class="muted">${v.credit ? 'Crédito: fica a receber dos clientes. ' : ''}${v.down_payment ? 'Sinal: já tinha sido pago na reserva.' : ''}</p>` : ''}</div>
            </div>
            <h3>Contagem do caixa</h3>
            <table><thead><tr><th>Forma</th><th class="d">Esperado</th>${cx.counted ? '<th class="d">Contado</th>' : ''}</tr></thead><tbody>
                <tr><td class="muted">Fundo inicial (no numerário)</td><td class="d">${money(cx.opening_float)}</td>${cx.counted ? '<td></td>' : ''}</tr>
                ${methods.map((f) => `<tr><td>${METHODS[f]}</td><td class="d">${money(expectedAmounts[f] || 0)}</td>${cx.counted ? `<td class="d">${money(count[f] || 0)}</td>` : ''}</tr>`).join('')}
            </tbody>${hasDiff ? `<tfoot><tr><td>${nameDiff}</td><td></td><td class="d">${money(cx.difference)}</td></tr></tfoot>` : ''}</table>
            <div class="assin"><div>O operador</div><div>O gerente</div></div>
            <div class="rodape">Impresso em ${dateTime(new Date())}</div></div></body></html>`;
    }

    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Caixa ${cx.id}</title><style>${slipCss(e.config.receipt.paper === '58' ? 58 : 80)}</style></head><body>
        <div class="pagina">${timbre(e, 120, true)}${slipHeader(e)}<hr><div class="c t">${title}</div>
        <div>Operador: ${esc(cx.user_name)}</div><div>Aberto: ${dateTime(cx.opened_at)}</div>${cx.closed_at ? `<div>Fechado: ${dateTime(cx.closed_at)}</div>` : ''}
        <hr><div class="c b">RELATÓRIO DE VENDAS</div>
        <div class="l"><span>Nº de vendas</span><span>${v.n ?? 0}</span></div>
        ${v.cancelled_count ? `<div class="l p"><span>Canceladas</span><span>${v.cancelled_count}</span></div>` : ''}
        ${v.discounts ? `<div class="l"><span>Descontos</span><span>-${money(v.discounts)}</span></div>` : ''}
        ${v.vat ? `<div class="l"><span>IVA</span><span>${money(v.vat)}</span></div>` : ''}
        <div class="l t"><span>TOTAL VENDIDO</span><span>${money(v.total ?? 0)}</span></div>
        <hr><div class="c b">TIPOS DE PAGAMENTO</div>
        ${sortOrder.map((f) => `<div class="l"><span>${METHODS_ALL[f] || f}</span><span>${money(byMethod[f])}</span></div>`).join('') || '<div class="c p">Sem pagamentos.</div>'}
        <div class="l t"><span>TOTAL PAGO</span><span>${money(v.paid ?? 0)}</span></div>
        ${v.credit ? '<div class="p">Crédito: fica a receber dos clientes.</div>' : ''}${v.down_payment ? '<div class="p">Sinal: já pago na reserva.</div>' : ''}
        ${v.returns_count ? `<hr><div class="c b">DEVOLUÇÕES (${v.returns_count})</div>
            ${v.refunds ? `<div class="l"><span>Dinheiro devolvido</span><span>-${money(v.refunds)}</span></div>` : ''}
            ${v.exchanges ? `<div class="l"><span>Trocas (vales)</span><span>${money(v.exchanges)}</span></div>` : ''}` : ''}
        <hr><div class="c b">CONTAGEM DO CAIXA</div>
        <div class="l"><span>Fundo inicial</span><span>${money(cx.opening_float)}</span></div>
        <div class="l"><b>Forma</b><b>Esperado${cx.counted ? ' / Contado' : ''}</b></div>
        ${methods.map((f) => `<div class="l"><span>${METHODS[f]}</span><span>${money(expectedAmounts[f] || 0)}${cx.counted ? ' / ' + money(count[f] || 0) : ''}</span></div>`).join('')}
        ${hasDiff ? `<hr><div class="l t"><span>${nameDiff}</span><span>${money(cx.difference)}</span></div>` : ''}
        <br><br><div class="c">______________________<br>Assinatura</div>
        <div class="c p">Impresso em ${dateTime(new Date())}</div></div></body></html>`;
}

export const printCashRegisterClosing = (cx: any, e: Company, format: 'talao' | 'a4' = 'talao') => printHtml(htmlCashRegisterClosing(cx, e, format));

// ---------------------------------------------------------------- snack bar: order number and kitchen slip
export const ORDER_TYPES: Record<string, string> = { eat_in: 'Comer aqui', takeaway: 'Para levar' };
/** On the receipt: the order number (called at the counter), big, with the name and eat in / take away. */
function orderBlock(v: any) {
    if (!v.order_number && !v.order_type) return '';
    return `<div class="c" style="margin:4px 0"><div style="font-size:2.4em;font-weight:bold;line-height:1.1">${v.order_number ? 'PEDIDO ' + esc(v.order_number) : 'PEDIDO'}</div>
        <div class="b">${esc(ORDER_TYPES[v.order_type] || '')}${v.order_name ? ' · ' + esc(v.order_name) : ''}</div></div>`;
}
/** Kitchen slip: big order number, eat in / take away, name and the items. No prices. */
export function kitchenHtml(v: any, e: Company) {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cozinha ${v.order_number || ''}</title><style>${slipCss(e.config.receipt.paper === '58' ? 58 : 80)}
        .item { font-size: 1.35em; font-weight: bold; margin: 3px 0; } .q { display: inline-block; min-width: 2.4em; }</style></head><body>
        <div class="pagina"><div class="c b">COZINHA</div>${orderBlock(v)}
        <div class="c p">${dateTime(v.created_at)} · ${esc(v.seller || '')}</div><hr>
        ${v.items.map((i: any) => `<div class="item"><span class="q">${qty(i.sale_qty)}×</span> ${esc(i.name)}</div>${i.mode === 'pack' || (i.sale_unit && i.sale_unit !== 'un') ? `<div class="p">${esc(i.sale_unit)}</div>` : ''}`).join('')}
        ${v.notes ? `<hr><div class="b">Obs.: ${esc(v.notes)}</div>` : ''}
        <hr><div class="c p">Venda nº ${esc(v.number)}</div></div></body></html>`;
}
export const printKitchen = (v: any, e: Company) => printHtml(kitchenHtml(v, e));
/** Receipt and kitchen slip at once (one print dialog). */
export function printReceiptAndKitchen(v: any, e: Company) {
    const r = receiptHtml(v, e), k = kitchenHtml(v, e);
    const body = (h: string) => h.slice(h.indexOf('<body>') + 6, h.lastIndexOf('</body>'));
    const head = (h: string) => h.slice(0, h.indexOf('<body>'));
    // the receipt may be A4: then they print separately
    if (e.config.receipt.paper === 'a4' || e.config.receipt.paper === 'a5') { printHtml(r); setTimeout(() => printHtml(k), 1500); return; }
    printHtml(head(k) + '<body>' + body(r) + body(k) + '</body></html>');
}

// ---------------------------------------------------------------- return (exchange voucher / money given back)
/** rv: { number, type, sale_number, created_at, user_name, customer, reason, items[{name, sale_qty, sale_unit, unit_price, total}], total, credit_left } */
export function returnHtml(rv: any, e: Company) {
    const exchange = rv.type === 'exchange';
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Devolução ${rv.number}</title><style>${slipCss(e.config.receipt.paper === '58' ? 58 : 80)}</style></head><body>
        <div class="pagina">${timbre(e, 120, true)}${slipHeader(e)}<hr>
        <div class="c t">${exchange ? 'VALE DE TROCA' : 'DEVOLUÇÃO'}</div>
        <div class="l"><span>Nº ${rv.number}</span><span>${dateTime(rv.created_at)}</span></div>
        <div>Venda nº ${rv.sale_number}${rv.customer ? ' · ' + esc(rv.customer) : ''}</div>
        <div>Atendido por: ${esc(rv.user_name)}</div>
        <div>Motivo: ${esc(rv.reason)}</div>
        <hr>${rv.items.map((i: any) => `<div>${esc(i.name)}</div><div class="l"><span>${qty(i.sale_qty)} ${esc(i.sale_unit)} × ${money(i.unit_price)}</span><span>${money(i.total)}</span></div>`).join('')}<hr>
        <div class="l t"><span>${exchange ? 'VALOR DO VALE' : 'DEVOLVIDO'}</span><span>${money(rv.total)}</span></div>
        ${exchange ? `<div class="l"><span>Por usar</span><span>${money(rv.credit_left ?? rv.total)}</span></div>
            <hr><div class="c b">Apresente este talão para levar outros produtos.</div><div class="c">Vale nº ${rv.number}</div>`
            : `<div class="l"><span>Forma</span><span>${METHODS_ALL[rv.refund_method] || rv.refund_method || ''}</span></div>`}
        <br><div class="c">______________________<br>Assinatura do cliente</div>
        <div class="c p">Impresso em ${dateTime(new Date())}</div></div></body></html>`;
}
export const printReturn = (rv: any, e: Company) => printHtml(returnHtml(rv, e));

// ---------------------------------------------------------------- reports
export interface Rel { title: string; description: string; columns: { k: string; label: string; type: string; total?: boolean }[]; lines: any[]; totals: Record<string, number>; from: string | null; to: string | null; generated_at: string }

/** Screen labels for the status / movement codes stored in the database (codes are English, UI text is Portuguese). */
export const STATUS_LABELS: Record<string, string> = {
    open: 'Em aberto', closed: 'Fechado', completed: 'Concluída', cancelled: 'Cancelada', expired: 'Expirada', converted: 'Convertida',
    active: 'Activa', picked_up: 'Levantada', ordered: 'Encomendada', received: 'Recebida', paid: 'Paga', voided: 'Anulada',
    entry: 'Entrada', adjustment: 'Ajuste', sale: 'Venda', cancellation: 'Cancelamento', loss: 'Perda', reservation: 'Reserva',
    reservation_return: 'Devolução de reserva', purchase: 'Compra', cash_out: 'Sangria', cash_in: 'Suprimento', collection: 'Recebimento',
    down_payment: 'Sinal', payment: 'Pagamento', return: 'Devolução', refund: 'Devolução de dinheiro',
};

export function formatCell(v: any, type: string) {
    if (v === null || v === undefined || v === '') return '—';
    switch (type) {
        case 'money': return money(v);
        case 'qty': return qty(v);
        case 'integer': return Number(v).toLocaleString('pt-PT');
        case 'pct': return Number(v).toLocaleString('pt-PT', { maximumFractionDigits: 1 }) + '%';
        case 'date': return date(v);
        case 'datetime': return dateTime(v);
        default: return String(v);
    }
}
const alignRight = (t: string) => ['money', 'qty', 'integer', 'pct'].includes(t);

export function printReport(r: Rel, e: Company) {
    const period = r.from ? `Período: ${date(r.from)} a ${date(r.to)}` : `Situação em ${date(new Date())}`;
    printHtml(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(r.title)}</title><style>${CSS_A4} td, th { font-size: 11px; }</style></head><body>
        ${topA4(e, r.title, '', period)}<p class="muted">${esc(r.description)}</p>
        <table><thead><tr>${r.columns.map((c) => `<th class="${alignRight(c.type) ? 'd' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
        ${r.lines.map((l) => `<tr>${r.columns.map((c) => `<td class="${alignRight(c.type) ? 'd' : ''}">${esc(formatCell(l[c.k], c.type))}</td>`).join('')}</tr>`).join('')}
        </tbody>${Object.keys(r.totals).length ? `<tfoot><tr>${r.columns.map((c, i) => `<td class="${alignRight(c.type) ? 'd' : ''}">${i === 0 ? 'Total' : c.k in r.totals ? esc(formatCell(r.totals[c.k], c.type)) : ''}</td>`).join('')}</tr></tfoot>` : ''}
        </table><div class="rodape">${r.lines.length} linha(s) · gerado em ${dateTime(r.generated_at)}</div></body></html>`);
}

/** CSV with ";" and a UTF-8 BOM — opens directly in Excel set to Portuguese. */
export function exportCsv(r: Rel) {
    const cell = (v: any, type: string) => {
        if (v === null || v === undefined) return '';
        if (['money', 'qty', 'pct', 'integer'].includes(type)) return String(Number(v)).replace('.', ',');
        if (type === 'date') return date(v);
        if (type === 'datetime') return dateTime(v);
        const s = String(v);
        return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [r.columns.map((c) => c.label).join(';'), ...r.lines.map((l) => r.columns.map((c) => cell(l[c.k], c.type)).join(';'))];
    if (Object.keys(r.totals).length) lines.push(r.columns.map((c, i) => (i === 0 ? 'Total' : c.k in r.totals ? cell(r.totals[c.k], c.type) : '')).join(';'));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${r.title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-')}${r.from ? '_' + r.from + '_' + r.to : ''}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
