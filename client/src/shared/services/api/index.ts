// services/api — single entry point to talk to the server (HTTP /api).
// Usage: api.get<Product[]>('/products'), api.post('/sales', sale)… On error it always throws ApiError.
import { ask } from './apiClient';

export { ApiError } from './ApiException';

export const api = {
    get: <T = any>(url: string) => ask<T>('GET', url),
    post: <T = any>(url: string, body: unknown = {}) => ask<T>('POST', url, body),
    put: <T = any>(url: string, body: unknown) => ask<T>('PUT', url, body),
    patch: <T = any>(url: string, body: unknown) => ask<T>('PATCH', url, body),
    del: <T = any>(url: string, body?: unknown) => ask<T>('DELETE', url, body),
};

/** Builds the query string skipping empty values: qs({ q: 'x', page: 2 }) → '?q=x&page=2'. */
export const qs = (o: Record<string, unknown>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
    const s = p.toString();
    return s ? '?' + s : '';
};
