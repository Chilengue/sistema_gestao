// shared/utils/formatar.ts — formatação de dinheiro, quantidades e datas; nomes amigáveis.
// Números e datas seguem o idioma escolhido (localeAtual): 144,00 em português, 144.00 em inglês.
import { localeCurrent, t } from '@/shared/i18n';
let currency = 'MZN';
export const setCurrency = (m: string) => {
    currency = m;
};

export const money = (n: number | null | undefined) =>
    (Number(n) || 0).toLocaleString(localeCurrent(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + currency;

/** Valores grandes abreviados para cartões: 1,2 mil / 3,4 M */
export const moneyShort = (n: number) => {
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toLocaleString(localeCurrent(), { maximumFractionDigits: 1 }) + ' M';
    if (a >= 1e4) return (n / 1e3).toLocaleString(localeCurrent(), { maximumFractionDigits: 1 }) + ' mil';
    return n.toLocaleString(localeCurrent(), { maximumFractionDigits: 0 });
};

export const qty = (n: number | null | undefined) => (Number(n) || 0).toLocaleString(localeCurrent(), { maximumFractionDigits: 3 });

/** "1 caixa", "3 caixas", "2,5 kg" */
export function qtyUnit(n: number, unit: string) {
    const withoutPlural = ['kg', 'm', 'm²', 'm³', 'g', 'cm', 'ml', 'un', 'l'];
    const plural =
        n === 1 || withoutPlural.includes(unit) || unit.endsWith('s')
            ? unit
            : /[aeiou]$/.test(unit)
              ? unit + 's'
              : /[rz]$/.test(unit)
                ? unit + 'es'
                : /l$/.test(unit)
                  ? unit.slice(0, -1) + 'is'
                  : unit + 's';
    return `${qty(n)} ${plural}`;
}

// ---------------------------------------------------------------- data e hora DO PAÍS (não do computador)
// O servidor envia a hora certa e o fuso do país (ex.: Africa/Maputo). Se o relógio ou o fuso do PC estiverem
// errados, o programa continua a mostrar e a usar a data do país.
let timezone = 'Africa/Maputo';
let offset = 0; // ms: hora do servidor − hora deste computador

/** Chamado ao receber a hora do servidor (/auth/options, /auth/me). */
export function syncClock(nowServer?: string, timezoneCountry?: string) {
    if (timezoneCountry) timezone = timezoneCountry;
    const t = nowServer ? Date.parse(nowServer) : NaN;
    if (!Number.isNaN(t)) offset = t - Date.now();
}
/** Agora (hora certa do servidor). */
export const now = () => new Date(Date.now() + offset);
export const timezoneCountry = () => timezone;

/** Datas sem horas ("AAAA-MM-DD") mostram-se como estão; instantes mostram-se no fuso do país. */
export const date = (v: string | Date | null | undefined) => {
    if (!v) return '—';
    if (typeof v === 'string' && v.length === 10)
        return new Date(v + 'T12:00:00Z').toLocaleDateString(localeCurrent(), { timeZone: 'UTC' });
    return new Date(v).toLocaleDateString(localeCurrent(), { timeZone: timezone });
};
export const dateHour = (v: string | Date | null | undefined) =>
    v
        ? new Date(v).toLocaleString(localeCurrent(), {
              timeZone: timezone,
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : '—';
/** Hoje no país ("AAAA-MM-DD"). */
export const todayIso = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now());
/** Hoje + n dias no país ("AAAA-MM-DD"). */
export const todayMoreIso = (n: number) => {
    const d = new Date(todayIso() + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
/** Hora (0–23) no país. */
export const hourCountry = () =>
    Number(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' }).format(now()));

export const phonePretty = (t: string) => (/^8\d{8}$/.test(t) ? `${t.slice(0, 2)} ${t.slice(2, 5)} ${t.slice(5)}` : t);

export const METHODS: Record<string, string> = {
    numerario: 'Numerário',
    mpesa: 'M-Pesa',
    emola: 'e-Mola',
    cartao: 'Cartão',
    transferencia: 'Transferência',
};
export const ROLES: Record<string, string> = { admin: 'Administrador', gerente: 'Gerente', operador: 'Operador / caixa' };
/** No restaurante: o administrador é o Dono, o gerente é o Gestor e o operador é a Trabalhadora / o Trabalhador. */
export const ROLES_RESTAURANT: Record<string, string> = { admin: 'Dono', gerente: 'Gestor', operador: 'Trabalhador(a)' };
export const nameRole = (role: string, type?: string) => t((isFood(type) ? ROLES_RESTAURANT : ROLES)[role] || role);
/** Restaurante e lanchonete: pedidos, cozinha, cardápio e página de pedidos online. */
export const isFood = (type?: string | null) => type === 'restaurante' || type === 'lanchonete';
/** Forma de pagamento traduzida (numerario → Numerário / Cash). */
export const nameMethod = (method: string) => t(METHODS[method] || method);

export const STATUSES_ORDER: Record<string, { name: string; color: string }> = {
    novo: { name: 'Novo', color: '#dc2626' },
    preparacao: { name: 'Em preparação', color: '#d97706' },
    pronto: { name: 'Pronto', color: '#16a34a' },
    entregue: { name: 'Entregue', color: '#2563eb' },
    cancelado: { name: 'Cancelado', color: '#6b7280' },
};
export const TYPES_ORDER: Record<string, string> = { mesa: 'Na mesa', levar: 'Para levar', entrega: 'Entrega' };

export const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
/** Mês abreviado no idioma escolhido (0 = Janeiro). */
export const monthShort = (i: number) => t(MONTHS[i]);

export function greeting() {
    const h = hourCountry();
    return t(h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite');
}

/** 1536000 → "1,5 MB" */
export function sizeDisk(bytes: number) {
    const mb = (Number(bytes) || 0) / 1024 / 1024;
    if (mb >= 1024) return `${(mb / 1024).toLocaleString(localeCurrent(), { maximumFractionDigits: 1 })} GB`;
    return `${mb.toLocaleString(localeCurrent(), { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}
