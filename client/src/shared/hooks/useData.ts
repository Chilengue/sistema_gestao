// shared/hooks/useDados.ts — carrega dados da API ao abrir o ecrã: const { dados, erro, carregando, recarregar } = useDados(() => api.get('/x'), []).
import { useCallback, useEffect, useState } from 'react';

export function useData<T>(load: () => Promise<T>, deps: unknown[] = []) {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(true);
    const reload = useCallback(() => {
        setLoading(true);
        return load()
            .then((d) => {
                setData(d);
                setError('');
            })
            .catch((e) => setError(e.message))
            .finally(() => setLoading(false));
    }, deps);
    useEffect(() => {
        reload();
    }, [reload]);
    return { data, erro: error, loading, reload, setData };
}
