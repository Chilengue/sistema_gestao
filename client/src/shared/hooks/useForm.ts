// shared/hooks/useFormulario.ts — estado de formulário com erros por campo (vindos da validação local ou da API).
import { useCallback, useState } from 'react';
import { ErrorApi } from '@/shared/services/api';

export function useForm<T extends Record<string, any>>(initial: T) {
    const [v, setV] = useState<T>(initial);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [aSave, setASave] = useState(false);
    const change = useCallback(<K extends keyof T>(k: K, value: T[K]) => {
        setV((a) => ({ ...a, [k]: value }));
        setErrors((e) => {
            if (!e[k as string]) return e;
            const n = { ...e };
            delete n[k as string];
            return n;
        });
    }, []);
    /** Corre fn; erros da API com campos ficam nos campos. Devolve true se correu bem. */
    const submit = useCallback(async (fn: () => Promise<unknown>, onError?: (e: unknown) => void) => {
        setASave(true);
        try {
            await fn();
            return true;
        } catch (e) {
            if (e instanceof ErrorApi && Object.keys(e.fields).length) {
                // "empresa.nome" → também "nome" para formulários simples
                const c: Record<string, string> = {};
                for (const [k, m] of Object.entries(e.fields)) {
                    c[k] = m;
                    c[k.split('.').pop()!] = m;
                }
                setErrors(c);
            }
            onError?.(e);
            return false;
        } finally {
            setASave(false);
        }
    }, []);
    return { v, setV, change, errors, setErrors, aSave, submit };
}
