// modules/ficheiros/ficheiros.routes.ts — /api/ficheiros: fotos dos produtos e categorias (em vez de um emoji).
//
// A interface reduz a foto (no máximo 512 px, JPEG/WebP) antes de enviar, por isso cada foto ocupa poucos KB.
// As fotos ficam na base de dados (tabela ficheiros, com Row-Level Security): cada empresa só vê as suas
// e contam para o limite de disco do plano. O ícone de um produto passa a ser "img:<id>".
import { StatusCodes } from 'http-status-codes';
import type { Response } from 'express';
import { z } from 'zod';
import { query, um } from '../../db/connection';
import { requireRole } from '../../middleware/auth';
import { notFound, badRequest } from '../../shared/errors';
import { routerCompany } from '../../middleware/tenant';
import { idParam, validateBody } from '../../middleware/validate';
import { requireSpace, addUpUsage } from '../storage/storage.service';

export const MAX_PHOTO = 600 * 1024; // 600 KB depois de reduzida

const r = routerCompany();

/** Confirma pelo conteúdo (e não só pelo nome) que é mesmo uma imagem JPEG, PNG ou WebP. */
function typeReal(b: Buffer): string | null {
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    return null;
}

export const photoSchema = z.object({
    name: z.string().trim().max(120).default(''),
    data: z
        .string({ error: 'Escolha uma foto.' })
        .min(20, 'Escolha uma foto.')
        .max(Math.ceil(MAX_PHOTO * 1.4), 'A foto é demasiado grande (máximo 600 KB).'),
});

/** Grava uma imagem (data URL ou base64) da empresa e devolve { id, icone: "img:<id>", tamanho }. */
export async function saveImage(eid: number, uid: number, name: string, dataText: string) {
    const base64 = dataText.replace(/^data:[^;]+;base64,/, '');
    const data = Buffer.from(base64, 'base64');
    const mime = typeReal(data);
    if (!mime) throw badRequest('O ficheiro não é uma imagem JPEG, PNG ou WebP.', { data: 'Formato inválido.' });
    if (data.length > MAX_PHOTO) throw badRequest('A foto é demasiado grande (máximo 600 KB).', { data: 'Demasiado grande.' });
    // fotos antigas que já não são usadas por nenhum produto, categoria, pedido recente ou utilizador: apagadas (libertam espaço)
    const deleted = await query<{ size: number }>(
        `DELETE FROM files f WHERE f.company_id = $1 AND f.created_at < now() - interval '1 day'
           AND NOT EXISTS (SELECT 1 FROM products p WHERE p.icon = 'img:' || f.id)
           AND NOT EXISTS (SELECT 1 FROM categories c WHERE c.icon = 'img:' || f.id)
           AND NOT EXISTS (SELECT 1 FROM order_items i WHERE i.icon = 'img:' || f.id AND i.company_id = f.company_id)
           AND NOT EXISTS (SELECT 1 FROM users u WHERE u.photo = 'img:' || f.id)
           AND NOT EXISTS (SELECT 1 FROM companies e WHERE e.id = f.company_id AND e.config->'receipt'->>'icon' = 'img:' || f.id)
         RETURNING size`,
        [eid],
    );
    const freed = deleted.reduce((s, a) => s + a.size, 0);
    if (freed) await addUpUsage(eid, -freed);
    await requireSpace(eid, data.length);
    const f = await um<{ id: number }>(
        `INSERT INTO files (company_id, name, mime, size, data, user_id) VALUES ($1, $2, $3, $4, decode($5, 'base64'), $6) RETURNING id`,
        [eid, name, mime, data.length, data.toString('base64'), uid],
    );
    await addUpUsage(eid, data.length);
    return { id: f!.id, icon: `img:${f!.id}`, size: data.length };
}

r.post('/', requireRole('gerente'), validateBody(photoSchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await saveImage(req.session.eid, req.session.uid, req.body.name, req.body.data));
});

/** Envia a imagem (as fotos nunca mudam: um id = uma foto, por isso podem ficar em cache). */
export function sendPhoto(res: Response, f: { mime: string; data: Buffer } | null) {
    if (!f) throw notFound('Foto não encontrada.');
    res.set({
        'Content-Type': f.mime,
        'Cache-Control': 'private, max-age=604800, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'",
    });
    res.end(f.data);
}

r.get('/:id', async (req, res) => {
    sendPhoto(res, await um(`SELECT mime, data FROM files WHERE id = $1`, [idParam(req.params.id)]));
});

/** O ícone "img:123" tem de ser uma foto DESTA empresa (o RLS esconde as das outras). */
export async function validateIcon(icon: string | undefined) {
    const m = /^img:(\d{1,10})$/.exec(icon || '');
    if (!m) return;
    if (!(await um('SELECT 1 FROM files WHERE id = $1', [Number(m[1])])))
        throw badRequest('A foto escolhida já não existe. Escolha outra.', { icon: 'Foto não encontrada.' });
}

export default r;
