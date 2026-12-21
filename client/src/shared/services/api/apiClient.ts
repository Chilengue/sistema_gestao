// shared/services/api/apiClient.ts — HTTP connection to the (Express) server: fetch('/api/…') with the session cookie.
// The server always answers in JSON; errors come as { error, fields } with the HTTP status.
import { ApiError, defaultMessage } from './ApiException';
import { cachedGet, setOffline, storeGet } from '../offline';

const notify = (event: string) => window.dispatchEvent(new Event(event));

/** Makes an API request. Errors → ApiError (and app-wide events: no connection, session expired). */
export async function ask<T>(method: string, url: string, body?: unknown): Promise<T> {
    const path = '/api' + (url.startsWith('/') ? url : '/' + url);
    const withBody = body !== undefined && method !== 'GET';
    let r: Response;
    try {
        r = await fetch(path, {
            method: method,
            credentials: 'same-origin',
            headers: {
                Accept: 'application/json',
                // writing requests carry this header (the server refuses those without it: CSRF protection)
                'X-Requested-With': 'fetch',
                ...(withBody ? { 'Content-Type': 'application/json' } : {}),
            },
            body: withBody ? JSON.stringify(body) : undefined,
        });
    } catch {
        return withoutConnection<T>(method, url);
    }
    const text = await r.text();
    let data: any = null;
    if (text) { try { data = JSON.parse(text); } catch { data = null; } }
    // null is a valid response (e.g. "no open cash register")
    if (r.ok) {
        setOffline(false);
        if (method === 'GET') storeGet(url, data);
        return (text === '' ? {} : data) as T;
    }
    if (r.status === 502 || r.status === 504) return withoutConnection<T>(method, url);
    const c = (data && typeof data === 'object' ? data : {}) as { error?: string; fields?: Record<string, string> };
    // session ended: back to the sign-in screen (SessionContext)
    if (r.status === 401 && !url.startsWith('/auth/')) notify('sessao-expirada');
    throw new ApiError(r.status, c.error || defaultMessage(r.status), c.fields || {});
}

/** No connection: the saved copy for reading (point of sale); for writing, an error with status 0. */
function withoutConnection<T>(method: string, url: string): T {
    setOffline(true);
    notify('servidor-offline');
    if (method === 'GET') {
        const c = cachedGet(url);
        if (c !== undefined) return c as T;
    }
    throw new ApiError(0, 'Sem ligação ao servidor. Esta operação precisa de ligação.');
}
