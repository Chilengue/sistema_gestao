// shared/contexts/ToastContext.tsx — temporary notices (toasts) in the corner of the screen: useNotice()('Guardado.') and useError()(error).
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { ApiError } from '@/shared/services/api';

type Toast = { id: number; text: string; type: 'ok' | 'erro' | 'info' };
const CtxNotice = createContext<(text: string, type?: Toast['type']) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
    const [list, setList] = useState<Toast[]>([]);
    const notify = useCallback((text: string, type: Toast['type'] = 'ok') => {
        const id = Date.now() + Math.random();
        setList((l) => [...l, { id, text, type }]);
        setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), type === 'erro' ? 6000 : 3500);
    }, []);
    return (
        <CtxNotice.Provider value={notify}>
            {children}
            <div className="toasts">{list.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.text}</div>)}</div>
        </CtxNotice.Provider>
    );
}

export const useNotice = () => useContext(CtxNotice);

/** Shows the API error in a toast. */
export function useError() {
    const notify = useNotice();
    return useCallback((e: unknown) => {
        if (e instanceof ApiError && e.status === 0) return;   // server down: the "no connection" screen already says so
        notify(e instanceof Error ? e.message : String(e), 'erro');
    }, [notify]);
}
