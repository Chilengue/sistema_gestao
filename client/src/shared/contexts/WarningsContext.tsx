// shared/contexts/AvisosContext.tsx — avisos temporários (toasts) no canto do ecrã: useAviso()('Guardado.') e useErro()(erro).
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { ErrorApi } from '@/shared/services/api';

type Toast = { id: number; text: string; type: 'ok' | 'erro' | 'info' };
const CtxWarning = createContext<(text: string, type?: Toast['type']) => void>(() => undefined);

export function ProviderWarnings({ children }: { children: ReactNode }) {
    const [list, setList] = useState<Toast[]>([]);
    const alert_listeners = useCallback((text: string, type: Toast['type'] = 'ok') => {
        const id = Date.now() + Math.random();
        setList((l) => [...l, { id, text, type }]);
        setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), type === 'erro' ? 6000 : 3500);
    }, []);
    return (
        <CtxWarning.Provider value={alert_listeners}>
            {children}
            <div className="toasts">
                {list.map((t) => (
                    <div key={t.id} className={`toast ${t.type}`}>
                        {t.text}
                    </div>
                ))}
            </div>
        </CtxWarning.Provider>
    );
}

export const useWarning = () => useContext(CtxWarning);

/** Mostra o erro da API num aviso. */
export function useError() {
    const alert_listeners = useWarning();
    return useCallback(
        (e: unknown) => {
            if (e instanceof ErrorApi && e.status === 0) return; // servidor desligado: o ecrã "sem ligação" já avisa
            alert_listeners(e instanceof Error ? e.message : String(e), 'erro');
        },
        [alert_listeners],
    );
}
