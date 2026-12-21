// shared/utils/format.ts — formatting of money, quantities and dates; friendly names.
// Numbers and dates follow the chosen language (currentLocale): 144,00 in Portuguese, 144.00 in English.
import { currentLocale, t } from '@/shared/i18n';
let currency = 'MZN';
export const setCurrency = (m: string) => { currency = m; };

export const money = (n: number | null | undefined) =>
    (Number(n) || 0).toLocaleString(currentLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currency;

/** Large values abbreviated for cards: 1,2 mil / 3,4 M */
export const shortMoney = (n: number) => {
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toLocaleString(currentLocale(), { maximumFractionDigits: 1 }) + ' M';
    if (a >= 1e4) return (n / 1e3).toLocaleString(currentLocale(), { maximumFractionDigits: 1 }) + ' mil';
    return n.toLocaleString(currentLocale(), { maximumFractionDigits: 0 });
};

export const qty = (n: number | null | undefined) => (Number(n) || 0).toLocaleString(currentLocale(), { maximumFractionDigits: 3 });

/** "1 caixa", "3 caixas", "2,5 kg" */
export function qtyUnit(n: number, unit: string) {
    const withoutPlural = ['kg', 'm', 'm²', 'ml', 'un', 'l'];
    const plural = n === 1 || withoutPlural.includes(unit) || unit.endsWith('s') ? unit
        : /[aeiou]$/.test(unit) ? unit + 's' : /[rz]$/.test(unit) ? unit + 'es' : /l$/.test(unit) ? unit.slice(0, -1) + 'is' : unit + 's';
    return `${qty(n)} ${plural}`;
}

export const date = (v: string | Date | null | undefined) => (v ? new Date(typeof v === 'string' && v.length === 10 ? v + 'T00:00:00' : v).toLocaleDateString(currentLocale()) : '—');
export const dateTime = (v: string | Date | null | undefined) =>
    v ? new Date(v).toLocaleString(currentLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
export const todayIso = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export const prettyPhone = (t: string) => (/^8\d{8}$/.test(t) ? `${t.slice(0, 2)} ${t.slice(2, 5)} ${t.slice(5)}` : t);

export const METHODS: Record<string, string> = {
    cash: 'Numerário', mpesa: 'M-Pesa', emola: 'e-Mola', card: 'Cartão', transfer: 'Transferência',
};
export const ROLES: Record<string, string> = { admin: 'Administrador', manager: 'Gerente', operator: 'Operador / caixa' };
/** In a restaurant: the administrator is the Owner, the manager is the Manager and the operator is the Staff member. */
export const ROLES_RESTAURANT: Record<string, string> = { admin: 'Dono', manager: 'Gestor', operator: 'Trabalhador(a)' };
export const roleName = (role: string, type?: string) => t((type === 'restaurant' ? ROLES_RESTAURANT : ROLES)[role] || role);
/** Translated payment method (cash → Numerário / Cash). */
export const methodName = (method: string) => t(METHODS[method] || method);

export const ORDER_STATUSES: Record<string, { name: string; color: string }> = {
    createdId: { name: 'Novo', color: '#dc2626' }, preparation: { name: 'Em preparação', color: '#d97706' }, ready: { name: 'Pronto', color: '#16a34a' },
    delivered: { name: 'Entregue', color: '#2563eb' }, cancelled: { name: 'Cancelado', color: '#6b7280' },
};
export const ORDER_TYPES: Record<string, string> = { table: 'Na mesa', take: 'Para levar', delivery: 'Entrega' };

export const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
/** Short month name in the chosen language (0 = January). */
export const shortMonth = (i: number) => t(MONTHS[i]);

export function greeting() {
    const h = new Date().getHours();
    return t(h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite');
}

/** 1536000 → "1,5 MB" */
export function diskSize(bytes: number) {
    const mb = (Number(bytes) || 0) / 1024 / 1024;
    if (mb >= 1024) return `${(mb / 1024).toLocaleString(currentLocale(), { maximumFractionDigits: 1 })} GB`;
    return `${mb.toLocaleString(currentLocale(), { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}
