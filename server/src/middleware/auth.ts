// middleware/auth.ts — sessões (JWT em cookie httpOnly) das empresas e do painel da plataforma.
import { StatusCodes } from 'http-status-codes';
import type { Request, RequestHandler, Response } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env, secureCookie } from '../config/env';
import { ErrorApp, forbidden } from '../shared/errors';

export type Role = 'admin' | 'gerente' | 'operador';
export type CompanyType = 'farmacia' | 'ferragem' | 'comercio' | 'restaurante' | 'lanchonete';
/** Restaurante e lanchonete partilham pedidos, cozinha e página de pedidos online. */
export const isFood = (t?: string) => t === 'restaurante' || t === 'lanchonete';

export interface Session {
    uid: number;
    eid: number;
    role: Role;
    type: CompanyType;
    name: string;
    ver: number; // sessao_versao do utilizador: se mudar (senha reposta, desactivado), o token deixa de valer
    sid?: number; // id do registo em "acessos" (dispositivo, IP, localização); o administrador pode terminar só esta sessão
}
export interface SessionPlatform {
    aid: number;
    name: string;
    ver: number;
}

declare global {
    namespace Express {
        interface Request {
            session: Session;
            platform: SessionPlatform;
        }
    }
}

const COOKIE = 'session';
const COOKIE_PLAT = 'platform';
const secretPlat = () => env.PLATFORM_JWT_SECRET || env.JWT_SECRET;

/** Minutos sem actividade até a sessão terminar (o token expira e é renovado a cada pedido). */
export const INACTIVITY_MIN = env.SESSION_INACTIVITY_MIN;
/** Id deste arranque do servidor: ao reiniciar muda, e os tokens antigos deixam de valer (login obrigatório). */
const STARTUP = crypto.randomBytes(8).toString('hex');

/** Só renova o token se já tiver mais de 1 minuto (evita gerar um cookie novo em cada pedido). */
const RENEW_AFTER_SEC = 60;

/** "12h", "30m", "7d", "3600" → segundos. */
function durationSec(v: string): number {
    const m = /^(\d+)\s*(s|m|h|d)?$/i.exec(v.trim());
    if (!m) return 12 * 3600;
    return Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 } as Record<string, number>)[(m[2] || 's').toLowerCase()];
}
const nowSec = () => Math.floor(Date.now() / 1000);

interface Brand {
    arq?: string;
    ini?: number;
    iat?: number;
    exp?: number;
    aud?: unknown;
    iss?: unknown;
    nbf?: unknown;
    jti?: unknown;
    sub?: unknown;
}
/** Tira os campos do JWT (iat, exp…) para voltar a assinar o mesmo conteúdo. */
function content<T extends object>(d: T & Brand): T & { ini: number } {
    const { iat: _a, exp: _b, aud: _c, iss: _d, nbf: _e, jti: _f, sub: _g, ...rest } = d;
    return { ...(rest as T), arq: STARTUP, ini: d.ini ?? d.iat ?? nowSec() };
}

/** Cookie de sessão (sem maxAge): o navegador apaga-o ao fechar. O token dentro expira por inactividade. */
function persist(res: Response, name: string, token: string) {
    res.cookie(name, token, { httpOnly: true, sameSite: 'strict', secure: secureCookie, path: '/' });
}

function sign(res: Response, cookie: string, secret: string, audience: string, data: object) {
    const token = jwt.sign(data, secret, { expiresIn: INACTIVITY_MIN * 60, audience, issuer: 'gestao-web' });
    persist(res, cookie, token);
}

/** Verifica o token: assinatura, inactividade (exp) e duração máxima desde a entrada (ini). Renova se for preciso. */
function check<T extends object>(req: Request, res: Response, cookie: string, secret: string, audience: string, maxSec: number): T | null {
    const token = req.cookies?.[cookie];
    if (!token) return null;
    let d: T & Brand;
    try {
        d = jwt.verify(token, secret, { audience, issuer: 'gestao-web' }) as T & Brand;
    } catch {
        return null;
    }
    if (env.SESSION_ENDS_ON_RESTART && d.arq !== STARTUP) return null; // servidor reiniciado desde a entrada
    const now = nowSec();
    const ini = d.ini ?? d.iat ?? now;
    if (now - ini > maxSec) return null; // duração máxima da sessão (JWT_VALIDADE)
    if (now - (d.iat ?? 0) > RENEW_AFTER_SEC) sign(res, cookie, secret, audience, content(d)); // janela deslizante
    return d;
}

export function startSession(res: Response, s: Session): void {
    sign(res, COOKIE, env.JWT_SECRET, 'empresa', { ...s, arq: STARTUP, ini: nowSec() });
}
export const endSession = (res: Response) => res.clearCookie(COOKIE, { path: '/' });

export function startSessionPlatform(res: Response, s: SessionPlatform): void {
    sign(res, COOKIE_PLAT, secretPlat(), 'platform', { ...s, arq: STARTUP, ini: nowSec() });
}
export const endSessionPlatform = (res: Response) => res.clearCookie(COOKIE_PLAT, { path: '/' });

/** Valida o token da empresa (a validação "ao vivo" — empresa activa, licença, utilizador — é feita em tenant.ts). */
export const authenticate: RequestHandler = (req, res, next) => {
    if (!req.cookies?.[COOKIE]) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Sessão terminada. Entre novamente.');
    const d = check<Session>(req, res, COOKIE, env.JWT_SECRET, 'empresa', durationSec(env.JWT_EXPIRES_IN));
    if (!d) {
        endSession(res);
        throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Sessão expirada. Entre novamente.');
    }
    req.session = { uid: d.uid, eid: d.eid, role: d.role, type: d.type, name: d.name, ver: d.ver ?? 1, sid: d.sid };
    next();
};

/** A sessão da empresa, se houver um token válido (sem dar erro). Usado ao sair. */
export function readSession(req: Request): Session | null {
    const token = req.cookies?.[COOKIE];
    if (!token) return null;
    try {
        return jwt.verify(token, env.JWT_SECRET, { audience: 'empresa', issuer: 'gestao-web' }) as Session;
    } catch {
        return null;
    }
}

/** Endereço IP de quem fez o pedido (sem o prefixo IPv6 "::ffff:"). */
export const ipFrom = (req: Request) => String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');

export const authenticatePlatform: RequestHandler = (req, res, next) => {
    if (!req.cookies?.[COOKIE_PLAT]) throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Entre no painel da plataforma.');
    const d = check<SessionPlatform>(req, res, COOKIE_PLAT, secretPlat(), 'platform', 8 * 3600);
    if (!d) {
        endSessionPlatform(res);
        throw new ErrorApp(StatusCodes.UNAUTHORIZED, 'Sessão da plataforma expirada.');
    }
    req.platform = { aid: d.aid, name: d.name, ver: d.ver };
    next();
};

/** Só deixa passar os perfis indicados (o admin passa sempre). */
export const requireRole =
    (...roles: Role[]): RequestHandler =>
    (req, _res, next) => {
        if (req.session.role === 'admin' || roles.includes(req.session.role)) return next();
        throw forbidden();
    };

const NAMES: Record<CompanyType, string> = {
    farmacia: 'farmácias',
    ferragem: 'ferragens',
    comercio: 'lojas comerciais',
    restaurante: 'restaurantes',
    lanchonete: 'lanchonetes',
};
/** Só para alguns tipos de empresa (ex.: lotes e validades só na farmácia). */
export const requireType =
    (...types: CompanyType[]): RequestHandler =>
    (req, _res, next) => {
        if (types.includes(req.session.type)) return next();
        throw forbidden(`Esta funcionalidade é só para ${types.map((t) => NAMES[t]).join(' e ')}.`);
    };

export const isManager = (s: Session) => s.role === 'admin' || s.role === 'gerente';
