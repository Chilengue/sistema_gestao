// shared/components/Calculator.tsx — calculator in the corner of the top bar (next to the bell), available on every page.
// Does the four operations, percentage and VAT: «+ IVA» adds VAT to the amount and «Sem IVA» removes it (rate from the receipt settings).
// With the calculator open, the keyboard also works (digits, + - * /, Enter, Backspace, Esc).
// A click on the display copies the result (to paste it, for example, into the amount paid).
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { Calculator } from 'lucide-react';
import { useLanguage } from '@/shared/i18n';

type Op = '+' | '−' | '×' | '÷';
interface Status { display: string; acc: number | null; op: Op | null; createdId: boolean; note: string }
type Action =
    | { t: 'digito'; d: string } | { t: 'ponto' } | { t: 'op'; op: Op } | { t: 'igual' }
    | { t: 'limpar' } | { t: 'apagar' } | { t: 'pct' } | { t: 'vat'; plus: boolean; rate: number };

const START: Status = { display: '0', acc: null, op: null, createdId: true, note: '' };
const round = (n: number, places = 10) => Math.round((n + Number.EPSILON) * 10 ** places) / 10 ** places;
const text = (n: number) => (Number.isFinite(n) ? String(round(n)) : 'Erro');
const number = (s: string) => (s === 'Erro' ? 0 : Number(s) || 0);

/** "1234567.5" → "1 234 567,5" (while typing it keeps the comma and trailing zeros) */
function show(s: string) {
    if (s === 'Erro') return s;
    const [int, dec] = s.split('.');
    const neg = int.startsWith('-');
    const body = Number(neg ? int.slice(1) : int).toLocaleString('pt-PT');
    return (neg ? '-' : '') + body + (dec !== undefined ? ',' + dec : '');
}

function count(a: number, b: number, op: Op) {
    switch (op) {
        case '+': return a + b;
        case '−': return a - b;
        case '×': return a * b;
        case '÷': return b === 0 ? NaN : a / b;
    }
}

function reduce(s: Status, a: Action): Status {
    switch (a.t) {
        case 'digito':
            if (s.createdId || s.display === '0' || s.display === 'Erro') return { ...s, display: a.d, createdId: false };
            if (s.display.replace(/[-.]/g, '').length >= 15) return s;
            return { ...s, display: s.display + a.d };
        case 'ponto':
            if (s.createdId || s.display === 'Erro') return { ...s, display: '0.', createdId: false };
            return s.display.includes('.') ? s : { ...s, display: s.display + '.' };
        case 'op': {
            const n = number(s.display);
            // switch operation before typing the second number
            if (s.op && s.createdId && s.acc !== null) return { ...s, op: a.op, note: `${show(text(s.acc))} ${a.op}` };
            const r = s.op && s.acc !== null ? count(s.acc, n, s.op) : n;
            return { display: text(r), acc: Number.isFinite(r) ? r : null, op: Number.isFinite(r) ? a.op : null, createdId: true, note: `${show(text(r))} ${a.op}` };
        }
        case 'igual': {
            if (!s.op || s.acc === null) return { ...s, createdId: true };
            const n = number(s.display);
            const r = count(s.acc, n, s.op);
            return { display: text(r), acc: null, op: null, createdId: true, note: `${show(text(s.acc))} ${s.op} ${show(text(n))} =` };
        }
        case 'limpar': return START;
        case 'apagar':
            if (s.createdId || s.display === 'Erro') return { ...s, display: '0', createdId: false };
            return { ...s, display: s.display.length > 1 && s.display !== '-0' ? s.display.slice(0, -1).replace(/^-$/, '0') : '0' };
        case 'pct': {
            const n = number(s.display);
            // 1000 + 10 % = 1100 (percentage of the first number); alone: 10 % = 0.1
            const v = s.acc !== null && (s.op === '+' || s.op === '−') ? (s.acc * n) / 100 : n / 100;
            return { ...s, display: text(v), createdId: false };
        }
        case 'vat': {
            const n = number(s.display);
            const v = round(a.plus ? n * (1 + a.rate / 100) : n / (1 + a.rate / 100), 2);
            const note = a.plus ? `${show(text(n))} + IVA ${a.rate}% (${show(text(round(v - n, 2)))})` : `${show(text(n))} sem IVA ${a.rate}% (IVA ${show(text(round(n - v, 2)))})`;
            return { ...s, display: text(v), createdId: true, note };
        }
    }
}

export default function CalculatorMenu({ vatRate }: { vatRate: number }) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const [s, send] = useReducer(reduce, START);
    const [copied, setCopied] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    // clicking outside closes it
    useEffect(() => {
        const outside = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, []);

    // keyboard (only with the calculator open and outside text boxes)
    useEffect(() => {
        if (!open) return;
        const key = (e: KeyboardEvent) => {
            if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]') || e.ctrlKey || e.metaKey || e.altKey) return;
            const k = e.key;
            let action: Action | null = null;
            if (/^\d$/.test(k)) action = { t: 'digito', d: k };
            else if (k === '.' || k === ',') action = { t: 'ponto' };
            else if (k === '+') action = { t: 'op', op: '+' };
            else if (k === '-') action = { t: 'op', op: '−' };
            else if (k === '*' || k === 'x' || k === 'X') action = { t: 'op', op: '×' };
            else if (k === '/') action = { t: 'op', op: '÷' };
            else if (k === 'Enter' || k === '=') action = { t: 'igual' };
            else if (k === 'Backspace') action = { t: 'apagar' };
            else if (k === 'Delete' || k === 'c' || k === 'C') action = { t: 'limpar' };
            else if (k === '%') action = { t: 'pct' };
            else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
            if (!action) return;
            // keeps the key from reaching the page (e.g. "/" goes to search, Enter submits forms)
            e.preventDefault();
            e.stopPropagation();
            send(action);
        };
        window.addEventListener('keydown', key, true);
        return () => window.removeEventListener('keydown', key, true);
    }, [open]);

    const copy = async () => {
        if (s.display === 'Erro') return;
        try {
            await navigator.clipboard.writeText(show(s.display).replace(/\s/g, ''));
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
        } catch { /* sem acesso à área de transferência */ }
    };

    const B = ({ a, children, className = '', title }: { a: Action; children: ReactNode; className?: string; title?: string }) => (
        <button type="button" className={className} title={title} onClick={() => send(a)}>{children}</button>
    );

    return (
        <div className="calc" ref={ref}>
            <button className="sino-bt" onClick={() => setOpen(!open)} title={t('Calculadora')} aria-expanded={open}><Calculator size={18} /></button>
            {open && (
                <div className="calc-painel" role="dialog" aria-label={t('Calculadora')}>
                    <div className="calc-visor" onClick={copy} title={t('Clique para copiar o resultado')} style={{ cursor: 'copy' }}>
                        <small>{copied ? t('Copiado!') : s.note || (s.op && s.acc !== null ? `${show(text(s.acc))} ${s.op}` : '')}</small>
                        <b>{show(s.display)}</b>
                    </div>
                    <div className="calc-teclas">
                        <B a={{ t: 'limpar' }} className="op">C</B>
                        <B a={{ t: 'apagar' }} className="op" title={t('Apagar o último algarismo')}>⌫</B>
                        <B a={{ t: 'pct' }} className="op">%</B>
                        <B a={{ t: 'op', op: '÷' }} className="op">÷</B>
                        {['7', '8', '9'].map((d) => <B key={d} a={{ t: 'digito', d }}>{d}</B>)}
                        <B a={{ t: 'op', op: '×' }} className="op">×</B>
                        {['4', '5', '6'].map((d) => <B key={d} a={{ t: 'digito', d }}>{d}</B>)}
                        <B a={{ t: 'op', op: '−' }} className="op">−</B>
                        {['1', '2', '3'].map((d) => <B key={d} a={{ t: 'digito', d }}>{d}</B>)}
                        <B a={{ t: 'op', op: '+' }} className="op">+</B>
                        <B a={{ t: 'digito', d: '0' }} className="duplo">0</B>
                        <B a={{ t: 'ponto' }}>,</B>
                        <B a={{ t: 'igual' }} className="igual">=</B>
                        {vatRate > 0 && <>
                            <B a={{ t: 'vat', plus: true, rate: vatRate }} className="duplo iva op" title={t('Junta o IVA de {rate}% ao valor', { rate: vatRate })}>{t('+ IVA {rate}%', { rate: vatRate })}</B>
                            <B a={{ t: 'vat', plus: false, rate: vatRate }} className="duplo iva op" title={t('Tira o IVA de {rate}% de um valor com IVA', { rate: vatRate })}>{t('Sem IVA')}</B>
                        </>}
                    </div>
                </div>
            )}
        </div>
    );
}
