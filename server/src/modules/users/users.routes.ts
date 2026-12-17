// modules/utilizadores/utilizadores.routes.ts — /api/utilizadores: equipa da empresa (só administrador).
// O código de entrada (FAR-/FER-/COM-XXXX-XXXX) é gerado ao criar: nunca há dois iguais.
// O email é opcional (contacto) e só não se pode repetir dentro da mesma empresa.
import bcrypt from 'bcryptjs';
import { StatusCodes } from 'http-status-codes';
import { Op, fn, col, where } from 'sequelize';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { conflict, notFound } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { email, namePerson, password, text } from '../../shared/utils/validation';
import { validateIcon } from '../files/files.routes';
import { withCodeUnique } from '../../shared/utils/codes';
import { Audit, User } from '../../models';
import { COST_BCRYPT } from '../auth/auth.service';

const r = routerCompany();
r.use(requireRole('admin'));

const FIELDS = ['id', 'user', 'name', 'email', 'role', 'active', 'last_login', 'created_at', 'photo'];
const role = z.enum(['admin', 'gerente', 'operador'], { error: 'Perfil inválido.' });
const photo = text(16).default(''); // emoji ou "img:<id>" (foto carregada em /api/ficheiros)
const createSchema = z.object({ name: namePerson, email, role, password, photo });
const editSchema = z.object({
    name: namePerson,
    email,
    role,
    active: z.boolean(),
    password: z.union([z.literal(''), password]).optional(),
    photo: photo.optional(),
});

r.get('/', async (_req, res) => {
    res.json(
        await User.findAll({
            attributes: FIELDS,
            order: [
                ['active', 'DESC'],
                ['name', 'ASC'],
            ],
            raw: true,
        }),
    );
});

r.post('/', validateBody(createSchema), async (req, res) => {
    const d = req.body;
    await validateIcon(d.photo);
    const hash = await bcrypt.hash(d.password, COST_BCRYPT);
    const u: any = await withCodeUnique(req.session.type, (code) =>
        User.create({
            company_id: req.session.eid,
            user: code,
            name: d.name,
            email: d.email,
            role: d.role,
            password_hash: hash,
            photo: d.photo,
        }),
    );
    await Audit.create({ company_id: req.session.eid, user_id: req.session.uid, action: 'user.created', detail: `${u.user} (${d.role})` });
    res.status(StatusCodes.CREATED).json({
        id: u.id,
        user: u.user,
        name: u.name,
        email: u.email,
        role: u.role,
        active: u.active,
        photo: u.photo,
    });
});

r.put('/:id', validateBody(editSchema), async (req, res) => {
    const id = idParam(req.params.id);
    const d = req.body;
    if (id === req.session.uid && (!d.active || d.role !== 'admin'))
        throw conflict('Não pode desactivar nem tirar o perfil de administrador a si próprio.');
    const u: any = await User.findByPk(id);
    if (!u) throw notFound('Utilizador não encontrado.');
    if (d.photo !== undefined) await validateIcon(d.photo);
    if (
        d.email &&
        (await User.count({ where: { [Op.and]: [where(fn('lower', col('email')), d.email.toLowerCase()), { id: { [Op.ne]: id } }] } }))
    )
        throw conflict('Já existe um utilizador com este email nesta empresa.', { email: 'Repetido.' });
    // senha nova, desactivado ou perfil mudado → as sessões abertas desse utilizador terminam
    const endSessions = !!d.password || (u.active && !d.active) || u.role !== d.role;
    await u.update({
        name: d.name,
        email: d.email,
        role: d.role,
        active: d.active,
        ...(d.photo !== undefined ? { photo: d.photo } : {}),
        ...(d.password ? { password_hash: await bcrypt.hash(d.password, COST_BCRYPT) } : {}),
        ...(endSessions ? { session_version: u.session_version + 1 } : {}),
    });
    await Audit.create({
        company_id: req.session.eid,
        user_id: req.session.uid,
        action: 'user.changed',
        detail: `${u.user} (${d.role}${d.active ? '' : ', desactivado'}${d.password ? ', senha nova' : ''})`,
    });
    res.json(Object.fromEntries(FIELDS.map((k) => [k, u.get(k)])));
});

export default r;
