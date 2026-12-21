// server/src/modules/files.ts — /files: photos of products, categories, logo and users (instead of an emoji);
// /account: my photo; /access-logs: sign-ins and the action log (audit).
//
// The client shrinks the photo (512 px at most) before sending. Photos are stored in the database and served at
// /api/files/<id>. A product icon then becomes "img:<id>".
import { z } from 'zod';
import { minutesAgo, insert, q, run } from '../db/database';
import { invalidRequest } from '../http/errors';
import { requireRole, Routes, validateBody } from '../http/router';
import { validateIcon } from '../shared/common';

export const MAX_PHOTO = 600 * 1024;   // 600 KB after shrinking

/** Checks by content (not just by name) that it really is a JPEG, PNG or WebP image. */
function realType(b: Buffer): string | null {
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
}

const photoData = z.string({ error: 'Escolha uma foto.' }).min(20, 'Escolha uma foto.').max(Math.ceil(MAX_PHOTO * 1.4), 'A foto é demasiado grande (máximo 600 KB).');
const photoSchema = z.object({ name: z.string().trim().max(120).default(''), data: photoData });

/** Saves an image (data URL or base64) and returns { id, icon: "img:<id>", size }. */
export async function saveImage(companyId: number, userId: number, name: string, textData: string) {
    const data = Buffer.from(textData.replace(/^data:[^;]+;base64,/, ''), 'base64');
    const mime = realType(data);
    if (!mime) throw invalidRequest('O ficheiro não é uma imagem JPEG, PNG ou WebP.', { data: 'Formato inválido.' });
    if (data.length > MAX_PHOTO) throw invalidRequest('A foto é demasiado grande (máximo 600 KB).', { data: 'Demasiado grande.' });
    // old photos no longer used by anything: deleted (frees space)
    await run(`DELETE FROM files WHERE company_id = ? AND created_at < ?
           AND NOT EXISTS (SELECT 1 FROM products p WHERE p.icon = CONCAT('img:', files.id))
           AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.icon = CONCAT('img:', files.id))
           AND NOT EXISTS (SELECT 1 FROM users u WHERE u.photo = CONCAT('img:', files.id))
           AND NOT EXISTS (SELECT 1 FROM companies e WHERE e.id = files.company_id AND JSON_UNQUOTE(JSON_EXTRACT(e.config, '$.receipt.icon')) = CONCAT('img:', files.id))`,
        companyId, minutesAgo(24 * 60));
    const id = await insert('files', { company_id: companyId, name, mime, size: data.length, data: new Uint8Array(data), user_id: userId });
    return { id, icon: `img:${id}`, size: data.length };
}

new Routes('/files').post('/', requireRole('manager'), validateBody(photoSchema), async (req) =>
    await saveImage(req.session.companyId, req.session.userId, req.body.name, req.body.data));

// ---------------------------------------------------------------- my account
const account = new Routes('/account');

/** My photo: { data } (new image) or { photo } with an emoji / "img:<id>" / "" to remove it. */
account.put('/photo', validateBody(z.object({ data: photoData.optional(), photo: z.string().trim().max(16).optional() })), async (req) => {
    const s = req.session;
    let photo: string = req.body.photo ?? '';
    if (req.body.data) photo = (await saveImage(s.companyId, s.userId, 'foto do utilizador', req.body.data)).icon;
    else await validateIcon(photo);
    await run('UPDATE users SET photo = ? WHERE id = ?', photo, s.userId);
    return { photo };
});

// the web version records the device location; the store computer does not use it
account.put('/location', () => ({ ok: true }));

// ---------------------------------------------------------------- access and audit (administrator only)
const access = new Routes('/access-logs');
const onlyAdmin = requireRole('admin');

// sessions per device
access.get('/', onlyAdmin, () => []);

/** Action log (sign-ins, cancelled sales, created users, closed cash registers…). */
access.get('/actions', onlyAdmin, async (req) => {
    const userId = Number(req.query.user_id) || null;
    return await q(`SELECT a.id, a.action, a.details, a.created_at, u.name, u.username, u.photo
              FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
              WHERE (? IS NULL OR a.user_id = ?) ORDER BY a.created_at DESC, a.id DESC LIMIT 300`, userId, userId);
});

access.post('/:id/terminate', onlyAdmin, () => ({ ok: true }));
