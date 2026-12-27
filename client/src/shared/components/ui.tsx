// shared/components/ui.tsx — peças visuais reutilizadas: campos, janelas, pesquisa, estados vazios, cabeçalhos.
// (avisos → contexts/AvisosContext.tsx · useDados / useFormulario → hooks/)
import { useEffect, useRef, type ReactNode, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { Inbox, Loader2, Search, X } from 'lucide-react';

interface FieldProps {
    label: string;
    erro?: string;
    help?: ReactNode;
    required?: boolean;
    children: ReactNode;
    className?: string;
}
export function Field({ label, erro: error, help, required, children, className = '' }: FieldProps) {
    return (
        <label className={`campo ${error ? 'erro' : ''} ${className}`}>
            <span>
                {label}
                {required && <em> *</em>}
            </span>
            {children}
            {error ? <small className="msg-erro">{error}</small> : help ? <small className="ajuda">{help}</small> : null}
        </label>
    );
}

export function Entry(p: InputHTMLAttributes<HTMLInputElement>) {
    return <input {...p} className={`entrada ${p.className || ''}`} />;
}
export function Choice(p: SelectHTMLAttributes<HTMLSelectElement>) {
    return <select {...p} className={`entrada ${p.className || ''}`} />;
}

export function Toggle({ checked, change, label, help }: { checked: boolean; change: (v: boolean) => void; label: string; help?: string }) {
    return (
        <label className="interruptor">
            <input type="checkbox" checked={checked} onChange={(e) => change(e.target.checked)} />
            <span>
                {label}
                {help && <small>{help}</small>}
            </span>
        </label>
    );
}

export function SearchBox({
    value,
    change,
    placeholder = 'Procurar…',
    autoFocus,
}: {
    value: string;
    change: (v: string) => void;
    placeholder?: string;
    autoFocus?: boolean;
}) {
    return (
        <div className="pesquisa cresce">
            <Search size={16} />
            <input
                className="entrada"
                value={value}
                onChange={(e) => change(e.target.value)}
                placeholder={placeholder}
                autoFocus={autoFocus}
            />
        </div>
    );
}

export function Segments<T extends string>({ value, options, change }: { value: T; options: [T, string][]; change: (v: T) => void }) {
    return (
        <div className="segmentos">
            {options.map(([k, n]) => (
                <button type="button" key={k} className={value === k ? 'on' : ''} onClick={() => change(k)}>
                    {n}
                </button>
            ))}
        </div>
    );
}

// ---------------------------------------------------------------- janela
interface ModalProps {
    title: ReactNode;
    close: () => void;
    children: ReactNode;
    rodape?: ReactNode;
    size?: 'largo' | 'estreito';
    onSubmit?: () => void;
}
export function Modal({ title, close, children, rodape: footer, size, onSubmit }: ModalProps) {
    useEffect(() => {
        const k = (e: KeyboardEvent) => {
            if (e.key === 'Escape') close();
        };
        window.addEventListener('keydown', k);
        return () => window.removeEventListener('keydown', k);
    }, [close]);
    const Body = onSubmit ? 'form' : 'div';
    return (
        <div
            className="fundo-modal"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) close();
            }}
        >
            <Body
                className={`modal ${size || ''}`}
                onSubmit={
                    onSubmit
                        ? (e: any) => {
                              e.preventDefault();
                              onSubmit();
                          }
                        : undefined
                }
                noValidate
            >
                <div className="modal-cab">
                    <h2>{title}</h2>
                    <button type="button" className="bt fantasma p" onClick={close} aria-label="Fechar">
                        <X size={18} />
                    </button>
                </div>
                <div className="modal-corpo">{children}</div>
                {footer && <div className="modal-rodape">{footer}</div>}
            </Body>
        </div>
    );
}

// ---------------------------------------------------------------- estados
export const Empty = ({ text, children }: { text: string; children?: ReactNode }) => (
    <div className="vazio">
        <Inbox size={34} />
        <div>{text}</div>
        {children && <div style={{ marginTop: 12 }}>{children}</div>}
    </div>
);
export const Loading = () => (
    <div className="vazio">
        <Loader2 size={26} className="girar" /> <div>A carregar…</div>
    </div>
);
export const Alert = ({ type = 'erro', children }: { type?: 'erro' | 'aviso' | 'ok' | 'info'; children: ReactNode }) => (
    <div className={`alerta ${type}`}>{children}</div>
);

export function Header({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
    return (
        <div className="cabecalho">
            <div>
                <h1>{title}</h1>
                {sub && <p>{sub}</p>}
            </div>
            {children && <div className="linha quebra">{children}</div>}
        </div>
    );
}

/** Fim de uma lista comprida: junta mais linhas quando se chega aqui a deslizar (ou ao carregar no botão). */
export function ShowMore({ shown, total, more }: { shown: number; total: number; more: () => void }) {
    const ref = useRef<HTMLButtonElement>(null);
    const latest = useRef(more);
    latest.current = more;
    useEffect(() => {
        const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && latest.current());
        if (ref.current) o.observe(ref.current);
        return () => o.disconnect();
    }, [shown]);
    if (shown >= total) return null;
    return (
        <div className="fraco" style={{ gridColumn: '1/-1', textAlign: 'center', padding: 12 }}>
            <button ref={ref} type="button" className="bt p" onClick={more}>
                {`Mostrar mais (${shown} de ${total})`}
            </button>
        </div>
    );
}
