// shared/utils/download.ts — baixar um relatório como ficheiro Excel (.xlsx), PDF ou CSV.
// Recebe sempre o mesmo formato (Rel): título, colunas, linhas e totais. O CSV está em print.ts.
// O exceljs e o jspdf são grandes: só são descarregados quando se usam (import dinâmico).
import type { Company } from '@/shared/contexts/SessionContext';
import { date, dateHour, now } from './formatting';
import { exportDataCsv, formattingCell, type Rel } from './print';

export type Format = 'excel' | 'pdf' | 'csv';
const NUMBERS = ['money', 'qty', 'whole', 'pct'];
const FORMATS: Record<string, string> = {
    money: '#,##0.00',
    qty: '#,##0.###',
    whole: '0',
    pct: '0.0"%"',
    date: 'dd/mm/yyyy',
    datahora: 'dd/mm/yyyy hh:mm',
};
const periodOf = (r: Rel) => (r.from ? `Período: ${date(r.from)} a ${date(r.until)}` : `Situação em ${date(now())}`);
export const fileName = (title: string, r?: Pick<Rel, 'from' | 'until'>) =>
    title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') + (r?.from ? `_${r.from}_${r.until}` : '');

function save(data: BlobPart, type: string, name: string) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Valor para a célula do Excel: números e datas a sério, para se poder somar e ordenar. */
function excelValue(v: any, type: string): string | number | Date | null {
    if (v === null || v === undefined || v === '') return null;
    if (NUMBERS.includes(type)) return Number(v);
    if (type === 'date') return new Date(String(v).slice(0, 10) + 'T00:00:00Z');
    if (type === 'datahora') {
        // o Excel não tem fuso horário: grava-se a hora do relógio da loja
        const m = /(\d+)\/(\d+)\/(\d+)\D+(\d+):(\d+)/.exec(dateHour(v));
        return m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5])) : String(v);
    }
    return String(v);
}

/** Um ficheiro Excel com uma folha por relatório. */
export async function buildExcel(reports: Rel[], company: Pick<Company, 'name' | 'nuit'>) {
    const m: any = await import('exceljs');
    const ExcelJS = (m.default ?? m) as typeof import('exceljs');
    const wb = new ExcelJS.Workbook();
    const used = new Set<string>();
    for (const r of reports) {
        const base = r.title
            .replace(/[[\]:*?/\\']/g, ' ')
            .slice(0, 28)
            .trim();
        let name = base;
        for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
        used.add(name.toLowerCase());
        const HEAD = 5; // empresa, título, período, vazia, títulos das colunas
        const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: HEAD }] });
        ws.getCell('A1').value = company.name + (company.nuit ? ` · NUIT ${company.nuit}` : '');
        ws.getCell('A2').value = r.title;
        ws.getCell('A2').font = { bold: true, size: 14 };
        ws.getCell('A3').value = periodOf(r);
        const head = ws.getRow(HEAD);
        r.columns.forEach((c, i) => {
            const cell = head.getCell(i + 1);
            cell.value = c.label;
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
            cell.alignment = { horizontal: NUMBERS.includes(c.type) ? 'right' : 'left' };
            const longest = r.lines.reduce((n, l) => Math.max(n, formattingCell(l[c.k], c.type).length), c.label.length);
            ws.getColumn(i + 1).width = Math.min(Math.max(longest + 3, 11), 50);
        });
        const add = (values: (string | number | Date | null)[], bold: boolean) => {
            const row = ws.addRow(values);
            r.columns.forEach((c, i) => {
                if (FORMATS[c.type]) row.getCell(i + 1).numFmt = FORMATS[c.type];
            });
            if (bold) row.font = { bold: true };
        };
        for (const l of r.lines)
            add(
                r.columns.map((c) => excelValue(l[c.k], c.type)),
                !!l.bold,
            );
        if (r.lines.length && !r.lines.some((l) => l.bold))
            ws.autoFilter = { from: { row: HEAD, column: 1 }, to: { row: HEAD + r.lines.length, column: r.columns.length } };
        if (Object.keys(r.totals).length)
            add(
                r.columns.map((c, i) => (c.k in r.totals ? r.totals[c.k] : i === 0 ? 'Total' : null)),
                true,
            );
    }
    return wb;
}

export async function downloadExcel(reports: Rel[], company: Company, name: string) {
    const buffer = await (await buildExcel(reports, company)).xlsx.writeBuffer();
    save(buffer as ArrayBuffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name + '.xlsx');
}

/** As letras normais do PDF só têm o alfabeto latino: tira os emojis e troca os espaços especiais. */
const latin = (s: string) =>
    s
        .replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ')
        .replace(/[−–]/g, '-')
        .replace(/≥/g, '>=')
        .replace(/[^\n\x20-\x7e\u00a1-\u00ff—‘’“”•…€]/g, '')
        .trim();

export async function buildPdf(r: Rel, company: Pick<Company, 'name' | 'nuit' | 'phone' | 'address'>) {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
    const doc = new jsPDF({ orientation: r.columns.length > 6 ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
    const width = doc.internal.pageSize.getWidth();
    const height = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'bold').setFontSize(13).text(latin(company.name), 14, 15);
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(90);
    doc.text(
        latin(
            [company.nuit && `NUIT ${company.nuit}`, company.phone && `Tel. ${company.phone}`, company.address].filter(Boolean).join(' · '),
        ),
        14,
        20,
    );
    doc.setTextColor(0).setFont('helvetica', 'bold').setFontSize(12).text(latin(r.title), 14, 29);
    doc.setFont('helvetica', 'normal')
        .setFontSize(9)
        .text(latin(periodOf(r)), 14, 34);
    const total = Object.keys(r.totals).length > 0;
    autoTable(doc, {
        startY: 38,
        margin: { left: 14, right: 14, bottom: 16 },
        head: [r.columns.map((c) => latin(c.label))],
        body: r.lines.map((l) => r.columns.map((c) => latin(formattingCell(l[c.k], c.type)))),
        foot: total
            ? [r.columns.map((c, i) => (c.k in r.totals ? latin(formattingCell(r.totals[c.k], c.type)) : i === 0 ? 'Total' : ''))]
            : [],
        showFoot: 'lastPage',
        theme: 'striped',
        styles: { fontSize: r.columns.length > 8 ? 7 : 8, cellPadding: 1.6, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 41, 59], textColor: 255 },
        footStyles: { fillColor: [226, 232, 240], textColor: 20, fontStyle: 'bold' },
        didParseCell: (d) => {
            if (NUMBERS.includes(r.columns[d.column.index].type)) d.cell.styles.halign = 'right';
            if (d.section === 'body' && r.lines[d.row.index]?.bold) d.cell.styles.fontStyle = 'bold';
        },
    });
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
        doc.setPage(i).setFontSize(8).setTextColor(120);
        doc.text(latin(`${r.lines.length} linha(s) · gerado em ${dateHour(r.generated_at)}`), 14, height - 8);
        doc.text(`${i} / ${pages}`, width - 14, height - 8, { align: 'right' });
    }
    return doc;
}

export async function downloadReport(r: Rel, company: Company, format: Format) {
    if (format === 'csv') return exportDataCsv(r);
    if (format === 'excel') return downloadExcel([r], company, fileName(r.title, r));
    save((await buildPdf(r, company)).output('arraybuffer'), 'application/pdf', fileName(r.title, r) + '.pdf');
}
