// shared/hooks/useForm.ts — form state with errors per field (from local validation or from the API).
import { useCallback, useState } from 'react';
import { ApiError } from '@/shared/services/api';

export function useForm<T extends Record<string, any>>(initial: T) {
    const [v, setV] = useState<T>(initial);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const change = useCallback(<K extends keyof T>(k: K, amount: T[K]) => {
        setV((a) => ({ ...a, [k]: amount }));
        setErrors((e) => { if (!e[k as string]) return e; const n = { ...e }; delete n[k as string]; return n; });
    }, []);
    /** Runs fn; API errors with fields go to the fields. Returns true if it succeeded. */
    const submeter = useCallback(async (fn: () => Promise<unknown>, onError?: (e: unknown) => void) => {
        setSaving(true);
        try { await fn(); return true; }
        catch (e) {
            if (e instanceof ApiError && Object.keys(e.fields).length) {
                // "company.name" → also "name" for simple forms
                const c: Record<string, string> = {};
                for (const [k, m] of Object.entries(e.fields)) { c[k] = m; c[k.split('.').pop()!] = m; }
                setErrors(c);
            }
            onError?.(e);
            return false;
        } finally { setSaving(false); }
    }, []);
    return { v, setV, change, errors, setErrors, saving, submeter };
}
