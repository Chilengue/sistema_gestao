// middleware/validar.ts — valida req.body / req.query com um esquema zod e substitui pelos dados limpos.
import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { badRequest } from '../shared/errors';

export const validateBody =
    (schema: ZodType): RequestHandler =>
    (req, _res, next) => {
        req.body = schema.parse(req.body ?? {});
        next();
    };

/** Para query strings: o resultado fica em res.locals.query (req.query é só de leitura no Express 5). */
export const validateQuery =
    (schema: ZodType): RequestHandler =>
    (req, res, next) => {
        res.locals.query = schema.parse(req.query ?? {});
        next();
    };

/** Lê e valida :id. */
export function idParam(v: unknown): number {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw badRequest('ID inválido.');
    return n;
}
