// server/src/modules/users.ts — /users: the store team (administrator only).
// The sign-in code (COM-XXXX-XXXX) is generated on creation: there are never two alike.
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { update, insert, q, q1 } from '../db/database';
import { conflict, notFound } from '../http/errors';
import { requireRole, idParam, Routes, validateBody } from '../http/router';
import { email, personName, password, text } from '../shared/validation';
import { audit, newCode, validateIcon } from '../shared/common';
import { BCRYPT_COST } from './auth';

const r = new Routes('/users');
const onlyAdmin = requireRole('admin');

const FIELDS = 'id, username, name, email, role, active, last_login_at, created_at, photo';
const role = z.enum(['admin', 'manager', 'operator'], { error: 'Perfil inválido.' });
const photo = text(16).default('');   // emoji or "img:<id>"
const createSchema = z.object({ name: personName, email, role, password, photo });
const editSchema = z.object({ name: personName, email, role, active: z.boolean(), password: z.union([z.literal(''), password]).optional(), photo: photo.optional() });

r.get('/', onlyAdmin, async (req) => await q(`SELECT ${FIELDS} FROM users WHERE company_id = ? ORDER BY active DESC, name`, req.session.companyId));

r.post('/', onlyAdmin, validateBody(createSchema), async (req) => {
    const d = req.body;
    await validateIcon(d.photo);
    const code = await newCode();
    const id = await insert('users', {
        company_id: req.session.companyId, username: code, name: d.name, email: d.email, role: d.role,
        password_hash: bcrypt.hashSync(d.password, BCRYPT_COST), photo: d.photo,
    });
    await audit(req.session.companyId, req.session.userId, 'user.created', `${code} (${d.role})`);
    return await q1(`SELECT id, username, name, email, role, active, photo FROM users WHERE id = ?`, id);
});

r.put('/:id', onlyAdmin, validateBody(editSchema), async (req) => {
    const id = idParam(req.params.id);
    const d = req.body;
    if (id === req.session.userId && (!d.active || d.role !== 'admin')) throw conflict('Não pode desactivar nem tirar o perfil de administrador a si próprio.');
    const u = await q1<any>('SELECT * FROM users WHERE id = ? AND company_id = ?', id, req.session.companyId);
    if (!u) throw notFound('Utilizador não encontrado.');
    if (d.photo !== undefined) await validateIcon(d.photo);
    if (d.email && await q1('SELECT 1 FROM users WHERE company_id = ? AND lower(email) = lower(?) AND id <> ?', req.session.companyId, d.email, id))
        throw conflict('Já existe um utilizador com este email.', { email: 'Repetido.' });
    // new password, deactivated or role changed → that user's open session ends
    const endSessions = !!d.password || (u.active && !d.active) || u.role !== d.role;
    await update('users', {
        name: d.name, email: d.email, role: d.role, active: d.active, photo: d.photo,
        password_hash: d.password ? bcrypt.hashSync(d.password, BCRYPT_COST) : undefined,
        session_version: endSessions ? u.session_version + 1 : undefined,
    }, 'id = ?', id);
    await audit(req.session.companyId, req.session.userId, 'user.updated',
        `${u.username} (${d.role}${d.active ? '' : ', desactivado'}${d.password ? ', senha nova' : ''})`);
    return await q1(`SELECT ${FIELDS} FROM users WHERE id = ?`, id);
});
