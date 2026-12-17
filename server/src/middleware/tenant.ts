// middleware/tenant.ts — cada pedido de uma empresa corre DENTRO do contexto dessa empresa.
//
// routerEmpresa() é um Router do Express em que o handler final de cada rota é envolvido por
// comEmpresa(): a ligação à base de dados fica marcada com a empresa da sessão e o PostgreSQL
// (Row-Level Security) só deixa ver/alterar dados dessa empresa.
// Antes de correr a rota verifica, ao vivo: empresa activa, utilizador activo, versão da sessão
// (senha reposta / desactivado → sessão antiga deixa de valer) e a licença (bloqueio gradual de funções).
import { StatusCodes } from 'http-status-codes';
import express, { type RequestHandler, type Response } from 'express';
import { withCompany, um } from '../db/connection';
import { ErrorApp } from '../shared/errors';
import { checkDisk } from '../modules/storage/storage.service';
import { calculateLicense, configPlatform, checkAccess, type License } from '../modules/subscription/subscription.service';
import { markActivity } from '../modules/access-logs/access-logs.service';
import { ipFrom } from './auth';

export async function validateSessionOnLive(
    eid: number,
    uid: number,
    ver: number,
    access?: { sid?: number; ip: string },
): Promise<License> {
    const r = await um<{
        e_active: boolean;
        reason: string;
        plan: string;
        license_until: string | null;
        u_active: boolean;
        version: number;
    }>(
        `SELECT e.active AS e_active, e.block_reason AS reason, e.plan, e.license_until, u.active AS u_active, u.session_version AS version
         FROM companies e JOIN users u ON u.company_id = e.id WHERE e.id = $1 AND u.id = $2`,
        [eid, uid],
    );
    if (!r) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Sessão inválida. Entre novamente.');
    if (!r.e_active)
        throw new ErrorApp(
            StatusCodes.FORBIDDEN,
            'Esta empresa está suspensa' + (r.reason ? `: ${r.reason}` : '.') + ' Contacte o suporte.',
        );
    if (!r.u_active) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Este utilizador foi desactivado.');
    if (r.version !== ver)
        throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'A sua sessão foi terminada (palavra-passe alterada). Entre novamente.');
    // sessão terminada pelo administrador? + última actividade e IP deste aparelho (Configurações → Acessos)
    if (access) await markActivity(access.sid, uid, access.ip);
    // regista a actividade da empresa no máximo de 5 em 5 minutos (para o painel da plataforma)
    await um(
        `UPDATE companies SET last_access = now() WHERE id = $1 AND (last_access IS NULL OR last_access < now() - interval '5 minutes') RETURNING id`,
        [eid],
    );
    return calculateLicense(r.plan, r.license_until, (await configPlatform()).licencas);
}

/** Corre a rota na transacção da empresa; a resposta só é enviada DEPOIS do COMMIT
 *  (assim o cliente nunca recebe "gravado" de algo que acabou por ser desfeito). */
export function wrapResponse(res: Response, body: () => Promise<void>, context: (fn: () => Promise<void>) => Promise<void>) {
    const json = res.json.bind(res);
    let pending: { body: unknown } | null = null;
    res.json = ((b: unknown) => {
        pending = { body: b };
        return res;
    }) as Response['json'];
    return context(body).then(
        () => {
            res.json = json;
            if (pending) json(pending.body);
        },
        (e) => {
            res.json = json;
            throw e;
        },
    );
}

function wrap(h: RequestHandler): RequestHandler {
    return (req, res, next) =>
        wrapResponse(
            res,
            async () => {
                const license = await validateSessionOnLive(req.session.eid, req.session.uid, req.session.ver, {
                    sid: req.session.sid,
                    ip: ipFrom(req),
                });
                await checkAccess(req, license); // licença em atraso/bloqueada → algumas funções dão 402
                await checkDisk(req); // disco cheio → não deixa criar registos novos (vender continua)
                await h(req, res, next);
            },
            (fn) => withCompany(req.session.eid, fn),
        );
}

/** Router cujas rotas correm no contexto da empresa da sessão. */
export function routerCompany() {
    const r = express.Router();
    for (const m of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const original = r[m].bind(r) as (...a: any[]) => any;
        (r as any)[m] = (caminho: string, ...hs: RequestHandler[]) => {
            const last = hs.pop()!;
            return original(caminho, ...hs, wrap(last));
        };
    }
    return r;
}
