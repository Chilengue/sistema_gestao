// modules/acessos/acessos.service.ts — registo dos acessos: quem entrou, quando, de que IP, em que aparelho e onde.
//
// Cada entrada no sistema cria um registo em "acessos" e o id vai dentro da sessão (sid).
// Em cada pedido a última actividade é actualizada (no máximo de minuto a minuto), por isso o administrador
// vê quem está a usar o sistema AGORA. Pode também terminar uma sessão (ex.: telemóvel perdido).
// O navegador não revela o nome do computador: o "dispositivo" é o nome dado no próprio aparelho
// (Conta → Este dispositivo) ou, se não tiver, o modelo / sistema que o navegador indica.
// A localização só existe se a pessoa autorizar no navegador.
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { um } from '../../db/connection';
import { ErrorApp } from '../../shared/errors';

/** O que a interface envia sobre o aparelho ao entrar. */
export const deviceSchema = z
    .object({
        id: z.string().trim().max(64).default(''), // identificador aleatório guardado no navegador
        name: z.string().trim().max(60).default(''), // "Caixa 1", "Telemóvel do João"
        layout: z.string().trim().max(80).default(''), // modelo do telemóvel (navegadores Chromium)
        platform: z.string().trim().max(60).default(''),
        version_system: z.string().trim().max(30).default(''),
        screen: z.string().trim().max(30).default(''),
        language: z.string().trim().max(20).default(''),
        timezone: z.string().trim().max(60).default(''),
        installed: z.boolean().default(false), // aberta como aplicação instalada (PWA)
        tap: z.boolean().default(false),
    })
    .partial()
    .default({});
export type Device = z.infer<typeof deviceSchema>;

/** Lê o User-Agent: sistema, navegador e tipo de aparelho. */
export function parseAgent(ua: string, a: Device = {}) {
    const v = (re: RegExp) => re.exec(ua)?.[1]?.replace(/_/g, '.') || '';
    let system = '';
    if (/Windows NT 10/.test(ua)) system = Number(a.version_system?.split('.')[0]) >= 13 ? 'Windows 11' : 'Windows 10';
    else if (/Windows NT 6\.3/.test(ua)) system = 'Windows 8.1';
    else if (/Windows NT 6\.1/.test(ua)) system = 'Windows 7';
    else if (/Windows/.test(ua)) system = 'Windows';
    else if (/Android/.test(ua)) system = `Android ${a.version_system || v(/Android ([\d.]+)/)}`.trim();
    else if (/iPhone|iPad|iPod/.test(ua)) system = `iOS ${v(/OS ([\d_]+) like Mac/)}`.trim();
    else if (/Mac OS X/.test(ua)) system = 'macOS';
    else if (/CrOS/.test(ua)) system = 'ChromeOS';
    else if (/Linux/.test(ua)) system = 'Linux';

    let browser = '';
    if (/Edg\//.test(ua)) browser = `Edge ${v(/Edg\/(\d+)/)}`;
    else if (/OPR\//.test(ua)) browser = `Opera ${v(/OPR\/(\d+)/)}`;
    else if (/SamsungBrowser\//.test(ua)) browser = `Samsung Internet ${v(/SamsungBrowser\/(\d+)/)}`;
    else if (/Firefox\//.test(ua)) browser = `Firefox ${v(/Firefox\/(\d+)/)}`;
    else if (/Chrome\//.test(ua)) browser = `Chrome ${v(/Chrome\/(\d+)/)}`;
    else if (/Safari\//.test(ua)) browser = `Safari ${v(/Version\/(\d+)/)}`.trim();

    const device_type =
        /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
            ? 'tablet'
            : /Mobile|iPhone|Android/.test(ua)
              ? 'telemóvel'
              : 'computador';
    // modelo do Android no User-Agent antigo: "Linux; Android 10; SM-A515F)"
    const layout =
        a.layout ||
        (/Android/.test(ua) ? v(/Android [\d.]+; ([^;)]+?)(?: Build|\))/).replace(/^K$/, '') : '') ||
        (/iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : '');
    return { system, browser, device_type, layout };
}

/** Regista a entrada (dentro do contexto da empresa) e devolve o id do acesso. */
export async function registerEntry(eid: number, uid: number, ip: string, agent: string, a: Device = {}) {
    const info = parseAgent(agent, a);
    const details = {
        layout: info.layout,
        platform: a.platform || '',
        screen: a.screen || '',
        language: a.language || '',
        timezone: a.timezone || '',
        installed: !!a.installed,
        tap: !!a.tap,
    };
    const device = a.name || info.layout || [info.device_type, info.system].filter(Boolean).join(' ');
    const r = await um<{ id: number }>(
        `INSERT INTO access_logs (company_id, user_id, ip, agent, device_id, device, system, browser, device_type, details)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [
            eid,
            uid,
            ip.slice(0, 64),
            agent.slice(0, 400),
            a.id || '',
            device.slice(0, 80),
            info.system,
            info.browser,
            info.device_type,
            details,
        ],
    );
    return r!.id;
}

/**
 * Em cada pedido: confirma que esta sessão não foi terminada pelo administrador e actualiza a última actividade
 * e o IP (no máximo de minuto a minuto, para não escrever em todos os pedidos).
 */
export async function markActivity(sid: number | undefined, uid: number, ip: string) {
    if (!sid) return; // sessões antigas (antes desta versão) não têm registo
    const a = await um<{ ended: boolean; old: boolean; ip: string }>(
        `SELECT ended_at IS NOT NULL AS ended, last_seen_at < now() - interval '1 minute' AS old, ip
         FROM access_logs WHERE id = $1 AND user_id = $2`,
        [sid, uid],
    );
    if (!a) return;
    if (a.ended) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Esta sessão foi terminada pelo administrador. Entre novamente.');
    if (a.old || (ip && a.ip !== ip))
        await um(`UPDATE access_logs SET last_seen_at = now(), ip = $2 WHERE id = $1 RETURNING id`, [sid, ip.slice(0, 64)]);
}

/** Ao sair: a sessão fica terminada. */
export async function registerExit(sid: number | undefined) {
    if (sid) await um(`UPDATE access_logs SET ended_at = now() WHERE id = $1 AND ended_at IS NULL RETURNING id`, [sid]);
}
