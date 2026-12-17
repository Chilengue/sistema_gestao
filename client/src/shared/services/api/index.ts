// services/api — ponto único para falar com o servidor (axios).
// Uso: api.get<Produto[]>('/products'), api.post('/sales', venda)… Em caso de erro lança sempre ErroApi.
import type { AxiosResponse } from 'axios';
import { Api } from './ApiConfig';

export { Api } from './ApiConfig';
export { ErrorApi } from './ApiError';

// respostas sem corpo (ex.: 204) chegam como '' no axios: devolve-se {} como antes
const data = <T>(r: AxiosResponse<T>) => ((r.data as unknown) === '' ? ({} as T) : r.data);

export const api = {
    get: <T = any>(url: string) => Api.get<T>(url).then(data),
    post: <T = any>(url: string, body: unknown = {}) => Api.post<T>(url, body).then(data),
    put: <T = any>(url: string, body: unknown) => Api.put<T>(url, body).then(data),
    patch: <T = any>(url: string, body: unknown) => Api.patch<T>(url, body).then(data),
    del: <T = any>(url: string, body?: unknown) => Api.delete<T>(url, { data: body }).then(data),
};

/** Monta a query string ignorando valores vazios: qs({ q: 'x', pagina: 2 }) → '?q=x&pagina=2'. */
export const qs = (o: Record<string, unknown>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
    const s = p.toString();
    return s ? '?' + s : '';
};
