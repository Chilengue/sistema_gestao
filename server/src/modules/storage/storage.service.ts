// modules/armazenamento/armazenamento.service.ts — espaço em disco de cada empresa (limite conforme o plano).
//
// Todas as empresas partilham a mesma base de dados; o "disco" de uma empresa é a soma do tamanho das linhas
// dela em todas as tabelas (produtos, vendas, fotos…). O cálculo é feito pela função uso_disco_empresa()
// (migração 006) e fica guardado em empresas.uso_disco_bytes durante alguns minutos.
//
// Ao passar o limite: deixa de ser possível carregar fotos e criar novos registos de cadastro
// (produtos, clientes, fornecedores, categorias, compras). VENDER continua sempre a funcionar.
import type { Request } from 'express';
import { StatusCodes } from 'http-status-codes';
import { um } from '../../db/connection';
import { ErrorApp } from '../../shared/errors';
import { configPlatform, type Plan } from '../subscription/subscription.service';

export interface Storage {
    used: number; // bytes
    limit: number; // bytes
    limit_mb: number;
    do_plan: boolean; // true = limite do plano; false = limite próprio definido no painel
    percentage: number;
    exceeded: boolean;
    calculated_at: string | null;
}

const MB = 1024 * 1024;
const EXPIRY_MS = 10 * 60_000;

/** Limite (MB) de uma empresa: o próprio, se o painel o definiu, senão o do plano. */
export async function limitMb(plan: string, own: number | null): Promise<{ mb: number; doPlan: boolean }> {
    if (own && own > 0) return { mb: own, doPlan: false };
    const cfg = (await configPlatform()).armazenamento;
    return { mb: cfg[plan as Plan] ?? cfg.basico, doPlan: true };
}

/** Espaço usado e limite. Recalcula se o valor guardado tiver mais de 10 minutos (ou se "forcar"). */
export async function storage(eid: number, force = false): Promise<Storage> {
    const e = await um<{ plan: string; disk_limit_mb: number | null; disk_usage_bytes: number; usage_calculated_at: string | null }>(
        `SELECT plan, disk_limit_mb, disk_usage_bytes, usage_calculated_at FROM companies WHERE id = $1`,
        [eid],
    );
    if (!e) throw new ErrorApp(StatusCodes.NOT_FOUND, 'Empresa não encontrada.');
    let used = Number(e.disk_usage_bytes) || 0;
    let at = e.usage_calculated_at;
    if (force || !at || Date.now() - new Date(at).getTime() > EXPIRY_MS) {
        const r = await um<{ usage: number; at: string }>(
            `UPDATE companies SET disk_usage_bytes = company_disk_usage($1), usage_calculated_at = now() WHERE id = $1
             RETURNING disk_usage_bytes AS usage, usage_calculated_at AS at`,
            [eid],
        );
        used = Number(r?.usage) || 0;
        at = r?.at ?? null;
    }
    const { mb, doPlan } = await limitMb(e.plan, e.disk_limit_mb);
    const limit = mb * MB;
    return {
        used,
        limit,
        limit_mb: mb,
        do_plan: doPlan,
        percentage: Math.min(999, Math.round((used / limit) * 1000) / 10),
        exceeded: used >= limit,
        calculated_at: at ? new Date(at).toISOString() : null,
    };
}

/** Soma bytes ao valor guardado (depois de gravar uma foto), sem esperar pelo próximo cálculo. */
export const addUpUsage = (eid: number, bytes: number) =>
    um(`UPDATE companies SET disk_usage_bytes = GREATEST(0, disk_usage_bytes + $2) WHERE id = $1 RETURNING id`, [eid, bytes]);

const size = (b: number) => (b >= 1024 * MB ? `${(b / 1024 / MB).toFixed(1)} GB` : `${Math.max(0.1, b / MB).toFixed(1)} MB`);

function errorFull(a: Storage): ErrorApp {
    return new ErrorApp(
        StatusCodes.INSUFFICIENT_STORAGE,
        `O espaço em disco da empresa está cheio (${size(a.used)} de ${size(a.limit)}). ` +
            'Pode continuar a vender, mas para carregar fotos ou criar novos registos é preciso mais espaço: mude de plano ou contacte o suporte.',
        { armazenamento: 'full' },
    );
}

/** Antes de gravar um ficheiro: o novo tamanho ainda cabe? */
export async function requireSpace(eid: number, bytesNewOnes: number) {
    const a = await storage(eid);
    if (a.used + bytesNewOnes > a.limit) throw errorFull(a);
}

/** Criar registos que ocupam espaço (não inclui vender, caixa, pedidos…). */
const CREATE = [
    '/api/products',
    '/api/products/import',
    '/api/categories',
    '/api/customers',
    '/api/suppliers',
    '/api/purchases',
    '/api/files',
];

export async function checkDisk(req: Request) {
    if (req.method !== 'POST') return;
    const caminho = (req.baseUrl + req.path).replace(/\/$/, '');
    if (!CREATE.includes(caminho)) return;
    const a = await storage(req.session.eid);
    if (a.exceeded) throw errorFull(a);
}
