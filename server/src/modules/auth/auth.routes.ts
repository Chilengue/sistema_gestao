// modules/auth/auth.routes.ts — /api/auth
import { StatusCodes } from 'http-status-codes';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env';
import { withCompany } from '../../db/connection';
import { authenticate, INACTIVITY_MIN, startSession, ipFrom, readSession, endSession, type Session } from '../../middleware/auth';
import type { Request } from 'express';
import { registerEntry, registerExit } from '../access-logs/access-logs.service';
import { validateSessionOnLive } from '../../middleware/tenant';
import { validateBody } from '../../middleware/validate';
import { signInSchema, registerSchema } from './auth.schema';
import * as service from './auth.service';
import { configPlatform } from '../subscription/subscription.service';

const r = Router();

/** Regista a entrada (IP, aparelho) e devolve a sessão com o id do acesso. */
async function withAccess(req: Request, s: Session): Promise<Session> {
    const sid = await withCompany(s.eid, () =>
        registerEntry(s.eid, s.uid, ipFrom(req), String(req.headers['user-agent'] || ''), req.body.device),
    );
    return { ...s, sid };
}

// limite por endereço IP (além do bloqueio por email em utils/tentativas.ts)
const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { erro: 'Demasiadas tentativas a partir deste endereço. Aguarde alguns minutos.' },
});

r.get('/options', async (_req, res) => {
    const cfg = await configPlatform();
    res.json({
        inactivity_min: INACTIVITY_MIN,
        public_signup: env.PUBLIC_SIGNUP,
        trial_days: cfg.licencas.trial_days,
        support: cfg.contactos,
        // hora certa e fuso do país: a interface usa-os em vez do relógio do computador
        clock: { now: new Date().toISOString(), timezone: env.TIME_ZONE },
    });
});

r.post('/register', limit, validateBody(registerSchema), async (req, res) => {
    const request_log = await service.registerCompany(req.body);
    const session = await withAccess(req, request_log.session);
    const user = request_log.user;
    startSession(res, session);
    // devolve o código gerado: a interface mostra-o para a pessoa o guardar
    res.status(StatusCodes.CREATED).json({
        ...(await withCompany(session.eid, () => service.dataSession(session))),
        credentials: { user },
    });
});

r.post('/login', limit, validateBody(signInSchema), async (req, res) => {
    const s = await withAccess(req, await service.sign_in(req.body.user, req.body.password));
    startSession(res, s);
    res.json(await withCompany(s.eid, () => service.dataSession(s)));
});

r.post('/logout', async (req, res) => {
    const s = readSession(req);
    if (s?.sid) await withCompany(s.eid, () => registerExit(s.sid)).catch(() => undefined);
    endSession(res);
    res.json({ ok: true });
});

r.get('/me', authenticate, async (req, res) => {
    res.json(
        await withCompany(req.session.eid, async () => {
            await validateSessionOnLive(req.session.eid, req.session.uid, req.session.ver, { sid: req.session.sid, ip: ipFrom(req) });
            return service.dataSession(req.session);
        }),
    );
});

export default r;
