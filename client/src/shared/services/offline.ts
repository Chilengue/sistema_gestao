// shared/services/offline.ts — vender sem internet (PWA).
//
// Sem ligação ao servidor, a venda fica guardada NESTE aparelho (fila) com um identificador único e a hora em que foi
// feita. Quando a ligação volta (evento "online" e de 30 em 30 s), a fila é enviada: o servidor grava cada venda UMA
// só vez (mesmo que o envio se repita) e aceita-a mesmo com o caixa já fechado ou sem stock (a venda já aconteceu).
// A lista de produtos fica também guardada, para se poder vender sem rede.
// Vendas a crédito, trocas e cotações precisam do servidor (verificam limites e créditos): sem rede não se fazem.
import { api, ErrorApi } from './api';

export interface SaleOffline {
    uuid: string;
    made_at: string; // ISO
    body: Record<string, unknown>; // o mesmo corpo de POST /sales
    total: number;
    erro?: string; // o servidor recusou (ex.: produto desactivado): fica para o gerente ver
    attempts: number;
}

let key = ''; // "<empresa>:<utilizador>": cada pessoa tem a sua fila
const listeners = new Set<(n: number) => void>();

const read = <T>(k: string, d: T): T => {
    try {
        const v = localStorage.getItem(k);
        return v ? (JSON.parse(v) as T) : d;
    } catch {
        return d;
    }
};
const persist = (k: string, v: unknown) => {
    try {
        localStorage.setItem(k, JSON.stringify(v));
    } catch {
        /* sem espaço */
    }
};
const KFILA = () => `vendas-offline:${key}`;
const KPROD = () => `produtos-cache:${key.split(':')[0]}`;

export const pending = (): SaleOffline[] => (key ? read<SaleOffline[]>(KFILA(), []) : []);
const alert_listeners = () => {
    const n = pending().length;
    listeners.forEach((f) => f(n));
};
export function onChangeQueue(f: (n: number) => void) {
    listeners.add(f);
    f(pending().length);
    return () => {
        listeners.delete(f);
    };
}

/** Identificador único criado no aparelho (o servidor usa-o para nunca gravar a mesma venda duas vezes). */
export const newOneUuid = () =>
    crypto.randomUUID
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
              const r = (Math.random() * 16) | 0;
              return (c === 'x' ? r : (r & 3) | 8).toString(16);
          });

/** O erro é "sem ligação" (vale a pena guardar e tentar depois)? */
export const withoutConnection = (e: unknown) => e instanceof ErrorApi && e.status === 0;

/** Guarda a venda na fila deste aparelho. */
export function saveSale(v: SaleOffline) {
    persist(KFILA(), [...pending(), v]);
    alert_listeners();
}

// ---------------------------------------------------------------- produtos guardados (para vender sem rede)
export function saveProducts(list: unknown[]) {
    if (key) persist(KPROD(), { at: Date.now(), list });
}
export function productsSavedItems<T>(): T[] | null {
    return key ? (read<{ list: T[] } | null>(KPROD(), null)?.list ?? null) : null;
}
/** Desconta no stock guardado o que se vendeu offline (para não vender duas vezes o último). */
export function deductStock(items: { product_id: number; base: number }[]) {
    const g = read<{ at: number; list: any[] } | null>(KPROD(), null);
    if (!g) return;
    for (const i of items) {
        const p = g.list.find((x) => x.id === i.product_id);
        if (p) p.stock = Number(p.stock) - i.base;
    }
    persist(KPROD(), g);
}

// ---------------------------------------------------------------- envio
let aSend = false;
/** Envia as vendas guardadas. Devolve quantas foram gravadas no servidor. */
export async function sendPending(): Promise<number> {
    if (aSend || !key || !navigator.onLine) return 0;
    aSend = true;
    let sent = 0;
    try {
        for (const v of pending()) {
            if (v.erro) continue;
            try {
                await api.post('/sales', { ...v.body, client_uuid: v.uuid, made_at: v.made_at });
                persist(
                    KFILA(),
                    pending().filter((x) => x.uuid !== v.uuid),
                );
                sent++;
            } catch (e) {
                if (withoutConnection(e)) break; // ainda sem rede: tenta mais tarde
                // recusada pelo servidor: guarda o motivo e passa à seguinte (o gerente vê no Caixa)
                persist(
                    KFILA(),
                    pending().map((x) => (x.uuid === v.uuid ? { ...x, erro: (e as Error).message, attempts: x.attempts + 1 } : x)),
                );
            }
        }
    } finally {
        aSend = false;
        alert_listeners();
        if (sent) window.dispatchEvent(new Event('dados-mudaram'));
    }
    return sent;
}

/** Apaga da fila uma venda recusada (depois de o gerente a ver). */
export function discard(uuid: string) {
    persist(
        KFILA(),
        pending().filter((x) => x.uuid !== uuid),
    );
    alert_listeners();
}

let clock = 0;
/** Começa (ou muda) a fila do utilizador que entrou e tenta enviar logo e de 30 em 30 s. */
export function startQueue(companyId: number | null, userId: number | null) {
    key = companyId && userId ? `${companyId}:${userId}` : '';
    window.clearInterval(clock);
    if (!key) {
        alert_listeners();
        return;
    }
    clock = window.setInterval(() => {
        void sendPending();
    }, 30_000);
    void sendPending();
    alert_listeners();
}
window.addEventListener('online', () => {
    void sendPending();
});
