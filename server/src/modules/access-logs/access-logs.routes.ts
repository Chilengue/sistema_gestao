// modules/acessos/acessos.routes.ts
//   /api/acessos (só administrador): quem está a usar o sistema agora e o histórico das entradas
//        (IP, dispositivo, sistema, navegador, localização), o registo das acções, e terminar uma sessão.
//   /api/conta   (qualquer utilizador): a própria foto e a localização desta sessão (se a pessoa autorizar).
import { z } from 'zod';
import { query, um } from '../../db/connection';
import { requireRole } from '../../middleware/auth';
import { notFound } from '../../shared/errors';
import { routerCompany } from '../../middleware/tenant';
import { idParam, validateBody } from '../../middleware/validate';
import { Audit } from '../../models';
import { photoSchema, saveImage, validateIcon } from '../files/files.routes';

// ---------------------------------------------------------------- administrador
export const access_logs = routerCompany();
access_logs.use(requireRole('admin'));

/** Em linha = actividade nos últimos 5 minutos e a sessão não terminou. */
const ONLINE = `(a.ended_at IS NULL AND a.last_seen_at > now() - interval '5 minutes')`;

access_logs.get('/', async (req, res) => {
    const uid = Number(req.query.user) || null;
    res.json(
        await query(
            `SELECT a.id, a.user_id, u.name, u."user", u.role, u.photo, a.ip, a.device, a.device_id, a.system, a.browser,
                a.device_type, a.details, a.latitude, a.longitude, a.accuracy_m, a.signed_in_at, a.last_seen_at, a.ended_at,
                ${ONLINE} AS online, (a.id = $2) AS current_session
         FROM access_logs a JOIN users u ON u.id = a.user_id
         WHERE ($1::int IS NULL OR a.user_id = $1)
         ORDER BY ${ONLINE} DESC, a.last_seen_at DESC LIMIT 300`,
            [uid, req.session.sid ?? 0],
        ),
    );
});

/** Registo das acções (entradas, vendas canceladas, utilizadores criados, caixas fechados…). */
access_logs.get('/actions', async (req, res) => {
    const uid = Number(req.query.user) || null;
    res.json(
        await query(
            `SELECT a.id, a.action, a.detail, a.created_at, u.name, u."user", u.photo
         FROM audit a LEFT JOIN users u ON u.id = a.user_id
         WHERE ($1::int IS NULL OR a.user_id = $1) ORDER BY a.created_at DESC LIMIT 300`,
            [uid],
        ),
    );
});

/** Terminar uma sessão: no próximo pedido esse aparelho tem de entrar outra vez. */
access_logs.post('/:id/terminate', async (req, res) => {
    const id = idParam(req.params.id);
    const a = await um<{ id: number; name: string; device: string }>(
        `UPDATE access_logs a SET ended_at = now() FROM users u
         WHERE a.id = $1 AND u.id = a.user_id AND a.ended_at IS NULL RETURNING a.id, u.name, a.device`,
        [id],
    );
    if (!a) throw notFound('Esta sessão já tinha terminado.');
    await Audit.create({
        company_id: req.session.eid,
        user_id: req.session.uid,
        action: 'session.terminada',
        detail: `${a.name} · ${a.device}`,
    });
    res.json({ ok: true });
});

// ---------------------------------------------------------------- o próprio utilizador
export const account = routerCompany();

/** A minha foto: envia { dados } (imagem) para carregar uma nova, ou { foto } com um emoji / "img:<id>" / "" para tirar. */
account.put(
    '/photo',
    validateBody(
        z.object({
            data: photoSchema.shape.data.optional(),
            photo: z.string().trim().max(16).optional(),
        }),
    ),
    async (req, res) => {
        const s = req.session;
        let photo = req.body.photo ?? '';
        if (req.body.data) photo = (await saveImage(s.eid, s.uid, 'foto do utilizador', req.body.data)).icon;
        else await validateIcon(photo);
        await um('UPDATE users SET photo = $1 WHERE id = $2 RETURNING id', [photo, s.uid]);
        res.json({ photo });
    },
);

/** Localização desta sessão (o navegador só a dá se a pessoa autorizar). */
account.put(
    '/location',
    validateBody(
        z.object({
            latitude: z.coerce.number().min(-90).max(90),
            longitude: z.coerce.number().min(-180).max(180),
            accuracy: z.coerce.number().min(0).max(1e7).default(0),
        }),
    ),
    async (req, res) => {
        const s = req.session;
        if (s.sid)
            await um(`UPDATE access_logs SET latitude = $1, longitude = $2, accuracy_m = $3 WHERE id = $4 AND user_id = $5 RETURNING id`, [
                req.body.latitude,
                req.body.longitude,
                Math.round(req.body.accuracy),
                s.sid,
                s.uid,
            ]);
        res.json({ ok: true });
    },
);
