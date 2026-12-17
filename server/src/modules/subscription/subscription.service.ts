// modules/assinatura/assinatura.service.ts — licenças das empresas: período grátis, avisos, bloqueio gradual e cobrança.
//
//   teste       → período grátis (por omissão 60 dias): tudo funciona, com contagem decrescente
//   ativa       → licença paga em dia
//   a_terminar  → faltam poucos dias (aviso)
//   em_atraso   → a licença terminou, dentro da tolerância (15 dias): ALGUMAS FUNÇÕES BLOQUEADAS
//                 (relatórios, compras, alterar produtos/stock/utilizadores/configurações, orçamentos, reservas…)
//                 mas continua a VENDER, abrir/fechar caixa e registar clientes — a loja não pára
//   bloqueada   → passou a tolerância: só o ecrã de pagamento e suporte
import type { Request } from 'express';
import { withPlatform, query } from '../../db/connection';
import { paymentRequired } from '../../shared/errors';
import { env } from '../../config/env';
import { daysBetween, todayNoCountry, addUpDays } from '../../shared/utils/dates';

export interface Contacts {
    phone: string;
    whatsapp: string;
    email: string;
    hours: string;
    mpesa: string;
    emola: string;
    account_bank: string;
    holder: string;
}
export interface ConfigLicenses {
    trial_days: number;
    grace_days: number;
    warning_days: number;
}
export type Plan = 'teste' | 'basico' | 'profissional' | 'empresarial';
/** Espaço em disco (MB) de cada plano. */
export type ConfigStorage = Record<Plan, number>;
export interface ConfigPlatform {
    contactos: Contacts;
    licencas: ConfigLicenses;
    precos: Record<'basico' | 'profissional' | 'empresarial', number>;
    armazenamento: ConfigStorage;
}

const FALLBACK: ConfigPlatform = {
    contactos: {
        phone: '876164747',
        whatsapp: '876164747',
        email: '',
        hours: 'Segunda a sábado, 8h às 18h',
        mpesa: '876164747',
        emola: '',
        account_bank: '',
        holder: '',
    },
    licencas: { trial_days: env.TRIAL_LICENSE_DAYS || 60, grace_days: 15, warning_days: 10 },
    precos: { basico: 1500, profissional: 2500, empresarial: 4500 },
    armazenamento: { teste: 200, basico: 500, profissional: 2048, empresarial: 10240 },
};

// cache curto: as definições da plataforma são lidas em quase todos os pedidos
let cache: { at: number; value: ConfigPlatform } | null = null;
export async function configPlatform(): Promise<ConfigPlatform> {
    if (cache && Date.now() - cache.at < 60_000) return cache.value;
    const lines = await withPlatform(() => query<{ key: keyof ConfigPlatform; value: any }>('SELECT key, value FROM platform_config'));
    const value = structuredClone(FALLBACK);
    for (const l of lines) (value as any)[l.key] = { ...(FALLBACK as any)[l.key], ...l.value };
    cache = { at: Date.now(), value };
    return value;
}
export const clearCacheConfig = () => {
    cache = null;
};

export type StatusLicense = 'teste' | 'ativa' | 'a_end' | 'at_overdue' | 'blocked';
export interface License {
    status: StatusLicense;
    plan: string;
    license_until: string | null;
    days: number | null;
    grace_days: number;
    block_at: string | null;
}

export function calculateLicense(plan: string, licenseUntil: string | null, cfg: ConfigLicenses): License {
    const base = { plan, license_until: licenseUntil, grace_days: cfg.grace_days };
    if (!licenseUntil) return { ...base, status: 'ativa', days: null, block_at: null };
    const days = daysBetween(todayNoCountry(), licenseUntil); // no fuso do país
    const block = addUpDays(licenseUntil, cfg.grace_days);
    if (days >= 0) {
        if (plan === 'teste') return { ...base, status: 'teste', days, block_at: block };
        return { ...base, status: days <= cfg.warning_days ? 'a_end' : 'ativa', days, block_at: block };
    }
    return { ...base, status: -days <= cfg.grace_days ? 'at_overdue' : 'blocked', days, block_at: block };
}

// ---------------------------------------------------------------- o que fica bloqueado
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** Rotas que funcionam SEMPRE (mesmo com a licença bloqueada): pagar e pedir ajuda. */
const ALWAYS = ['/api/subscription'];
/** Com a licença em atraso: bloqueado por completo. */
const AT_OVERDUE_EVERYTHING = ['/api/reports', '/api/purchases'];
/** Com a licença em atraso: só se pode consultar (sem criar/alterar). */
const AT_OVERDUE_WRITE = [
    '/api/products',
    '/api/categories',
    '/api/suppliers',
    '/api/stock',
    '/api/users',
    '/api/company',
    '/api/quotes',
    '/api/reservations',
    '/api/finance/payables',
];

const starts = (caminho: string, list: string[]) => list.some((p) => caminho === p || caminho.startsWith(p + '/'));

export async function checkAccess(req: Request, lic: License) {
    if (lic.status !== 'at_overdue' && lic.status !== 'blocked') return;
    const caminho = (req.baseUrl + req.path).replace(/\/$/, '');
    if (starts(caminho, ALWAYS)) return;
    const { contactos: contacts } = await configPlatform();
    const date = new Date(lic.license_until + 'T00:00:00').toLocaleDateString('pt-PT');
    const pay = `Pague por M-Pesa para ${contacts.mpesa || contacts.phone} e informe o pagamento em "Ajuda e suporte". Dúvidas: ${contacts.phone}.`;
    if (lic.status === 'blocked')
        throw paymentRequired(`O sistema está bloqueado: a licença terminou em ${date}. ${pay}`, { license: 'blocked' });
    if (starts(caminho, AT_OVERDUE_EVERYTHING) || (WRITE.has(req.method) && starts(caminho, AT_OVERDUE_WRITE)))
        throw paymentRequired(
            `Função bloqueada: a licença terminou em ${date}. Pode continuar a vender, mas esta função só volta depois do pagamento. ${pay}`,
            { license: 'at_overdue' },
        );
}
