// shared/components/Calculadora.tsx — calculadora no canto da barra de topo (ao lado do sino), disponível em todas as páginas.
// Faz as quatro contas, percentagem e IVA: «+ IVA» junta o IVA ao valor e «Sem IVA» tira-o (taxa das definições do recibo).
// Com a calculadora aberta, o teclado também funciona (números, + - * /, Enter, Backspace, Esc).
// Um clique no visor copia o resultado (para colar, por exemplo, no valor pago).
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { Calculator } from 'lucide-react';
import { useLanguage } from '@/shared/i18n';

type Op = '+' | '−' | '×' | '÷';
interface Status {
    display: string;
    acc: number | null;
    op: Op | null;
    novo: boolean;
    note: string;
}
type Action =
    | { t: 'digito'; d: string }
    | { t: 'point' }
    | { t: 'op'; op: Op }
    | { t: 'equal' }
    | { t: 'clear' }
    | { t: 'remove' }
    | { t: 'pct' }
    | { t: 'iva'; more: boolean; rate: number };

const HOME: Status = { display: '0', acc: null, op: null, novo: true, note: '' };
const round = (n: number, places = 10) => Math.round((n + Number.EPSILON) * 10 ** places) / 10 ** places;
const text = (n: number) => (Number.isFinite(n) ? String(round(n)) : 'Erro');
const number = (s: string) => (s === 'Erro' ? 0 : Number(s) || 0);

/** "1234567.5" → "1 234 567,5" (enquanto se escreve mantém a vírgula e os zeros do fim) */
function show(s: string) {
    if (s === 'Erro') return s;
    const [int, dec] = s.split('.');
    const neg = int.startsWith('-');
    const body = Number(neg ? int.slice(1) : int).toLocaleString('pt-PT');
    return (neg ? '-' : '') + body + (dec !== undefined ? ',' + dec : '');
}

function count(a: number, b: number, op: Op) {
    switch (op) {
        case '+':
            return a + b;
        case '−':
            return a - b;
        case '×':
            return a * b;
        case '÷':
            return b === 0 ? NaN : a / b;
    }
}

function shrink(s: Status, a: Action): Status {
    switch (a.t) {
        case 'digito':
            if (s.novo || s.display === '0' || s.display === 'Erro') return { ...s, display: a.d, novo: false };
            if (s.display.replace(/[-.]/g, '').length >= 15) return s;
            return { ...s, display: s.display + a.d };
        case 'point':
            if (s.novo || s.display === 'Erro') return { ...s, display: '0.', novo: false };
            return s.display.includes('.') ? s : { ...s, display: s.display + '.' };
        case 'op': {
            const n = number(s.display);
            // trocar de operação antes de escrever o segundo número
            if (s.op && s.novo && s.acc !== null) return { ...s, op: a.op, note: `${show(text(s.acc))} ${a.op}` };
            const r = s.op && s.acc !== null ? count(s.acc, n, s.op) : n;
            return {
                display: text(r),
                acc: Number.isFinite(r) ? r : null,
                op: Number.isFinite(r) ? a.op : null,
                novo: true,
                note: `${show(text(r))} ${a.op}`,
            };
        }
        case 'equal': {
            if (!s.op || s.acc === null) return { ...s, novo: true };
            const n = number(s.display);
            const r = count(s.acc, n, s.op);
            return { display: text(r), acc: null, op: null, novo: true, note: `${show(text(s.acc))} ${s.op} ${show(text(n))} =` };
        }
        case 'clear':
            return HOME;
        case 'remove':
            if (s.novo || s.display === 'Erro') return { ...s, display: '0', novo: false };
            return { ...s, display: s.display.length > 1 && s.display !== '-0' ? s.display.slice(0, -1).replace(/^-$/, '0') : '0' };
        case 'pct': {
            const n = number(s.display);
            // 1000 + 10 % = 1100 (percentagem do primeiro número); sozinho: 10 % = 0,1
            const v = s.acc !== null && (s.op === '+' || s.op === '−') ? (s.acc * n) / 100 : n / 100;
            return { ...s, display: text(v), novo: false };
        }
        case 'iva': {
            const n = number(s.display);
            const v = round(a.more ? n * (1 + a.rate / 100) : n / (1 + a.rate / 100), 2);
            const note = a.more
                ? `${show(text(n))} + IVA ${a.rate}% (${show(text(round(v - n, 2)))})`
                : `${show(text(n))} sem IVA ${a.rate}% (IVA ${show(text(round(n - v, 2)))})`;
            return { ...s, display: text(v), novo: true, note };
        }
    }
}

export default function CalculatorPanel({ rateIva }: { rateIva: number }) {
    const { t } = useLanguage();
    const [is_open, setIsOpen] = useState(false);
    const [s, send] = useReducer(shrink, HOME);
    const [copied, setCopied] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    // clicar fora fecha
    useEffect(() => {
        const outside = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
        };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, []);

    // teclado (só com a calculadora aberta e fora das caixas de texto)
    useEffect(() => {
        if (!is_open) return;
        const key_press = (e: KeyboardEvent) => {
            if (
                (e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]') ||
                e.ctrlKey ||
                e.metaKey ||
                e.altKey
            )
                return;
            const k = e.key;
            let action: Action | null = null;
            if (/^\d$/.test(k)) action = { t: 'digito', d: k };
            else if (k === '.' || k === ',') action = { t: 'point' };
            else if (k === '+') action = { t: 'op', op: '+' };
            else if (k === '-') action = { t: 'op', op: '−' };
            else if (k === '*' || k === 'x' || k === 'X') action = { t: 'op', op: '×' };
            else if (k === '/') action = { t: 'op', op: '÷' };
            else if (k === 'Enter' || k === '=') action = { t: 'equal' };
            else if (k === 'Backspace') action = { t: 'remove' };
            else if (k === 'Delete' || k === 'c' || k === 'C') action = { t: 'clear' };
            else if (k === '%') action = { t: 'pct' };
            else if (k === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
                return;
            }
            if (!action) return;
            // não deixa a tecla chegar à página (ex.: "/" vai para a pesquisa, Enter submete formulários)
            e.preventDefault();
            e.stopPropagation();
            send(action);
        };
        window.addEventListener('keydown', key_press, true);
        return () => window.removeEventListener('keydown', key_press, true);
    }, [is_open]);

    const copy = async () => {
        if (s.display === 'Erro') return;
        try {
            await navigator.clipboard.writeText(show(s.display).replace(/\s/g, ''));
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
        } catch {
            /* sem acesso à área de transferência */
        }
    };

    const B = ({ a, children, className = '', title }: { a: Action; children: ReactNode; className?: string; title?: string }) => (
        <button type="button" className={className} title={title} onClick={() => send(a)}>
            {children}
        </button>
    );

    return (
        <div className="calc" ref={ref}>
            <button className="sino-bt" onClick={() => setIsOpen(!is_open)} title={t('Calculadora')} aria-expanded={is_open}>
                <Calculator size={18} />
            </button>
            {is_open && (
                <div className="calc-painel" role="dialog" aria-label={t('Calculadora')}>
                    <div className="calc-visor" onClick={copy} title={t('Clique para copiar o resultado')} style={{ cursor: 'copy' }}>
                        <small>{copied ? t('Copiado!') : s.note || (s.op && s.acc !== null ? `${show(text(s.acc))} ${s.op}` : '')}</small>
                        <b>{show(s.display)}</b>
                    </div>
                    <div className="calc-teclas">
                        <B a={{ t: 'clear' }} className="op">
                            C
                        </B>
                        <B a={{ t: 'remove' }} className="op" title={t('Apagar o último algarismo')}>
                            ⌫
                        </B>
                        <B a={{ t: 'pct' }} className="op">
                            %
                        </B>
                        <B a={{ t: 'op', op: '÷' }} className="op">
                            ÷
                        </B>
                        {['7', '8', '9'].map((d) => (
                            <B key={d} a={{ t: 'digito', d }}>
                                {d}
                            </B>
                        ))}
                        <B a={{ t: 'op', op: '×' }} className="op">
                            ×
                        </B>
                        {['4', '5', '6'].map((d) => (
                            <B key={d} a={{ t: 'digito', d }}>
                                {d}
                            </B>
                        ))}
                        <B a={{ t: 'op', op: '−' }} className="op">
                            −
                        </B>
                        {['1', '2', '3'].map((d) => (
                            <B key={d} a={{ t: 'digito', d }}>
                                {d}
                            </B>
                        ))}
                        <B a={{ t: 'op', op: '+' }} className="op">
                            +
                        </B>
                        <B a={{ t: 'digito', d: '0' }} className="duplo">
                            0
                        </B>
                        <B a={{ t: 'point' }}>,</B>
                        <B a={{ t: 'equal' }} className="igual">
                            =
                        </B>
                        {rateIva > 0 && (
                            <>
                                <B
                                    a={{ t: 'iva', more: true, rate: rateIva }}
                                    className="duplo iva op"
                                    title={t('Junta o IVA de {taxa}% ao valor', { taxa: rateIva })}
                                >
                                    {t('+ IVA {taxa}%', { taxa: rateIva })}
                                </B>
                                <B
                                    a={{ t: 'iva', more: false, rate: rateIva }}
                                    className="duplo iva op"
                                    title={t('Tira o IVA de {taxa}% de um valor com IVA', { taxa: rateIva })}
                                >
                                    {t('Sem IVA')}
                                </B>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
