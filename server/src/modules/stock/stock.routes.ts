// modules/stock/stock.routes.ts — /api/stock: entradas, ajustes, movimentos e validades (farmácia).
import { StatusCodes } from 'http-status-codes';
import { routerCompany } from '../../middleware/tenant';
import { z } from 'zod';
import { requireRole, requireType } from '../../middleware/auth';
import { idParam, validateBody } from '../../middleware/validate';
import { date, money, id, quantity, text } from '../../shared/utils/validation';
import * as service from './stock.service';

const r = routerCompany();
r.use(requireRole('gerente'));

const entrySchema = z.object({
    product_id: id,
    quantity,
    mode: z.enum(['unidade', 'embalagem']).default('unidade'),
    unit_cost: money.default(0),
    batch: text(40),
    expiry: z.union([z.literal(''), date]).default(''),
    document: text(60),
});

const adjustmentSchema = z.object({
    product_id: id,
    batch_id: z.coerce.number().int().positive().nullable().default(null),
    quantity: z.coerce.number().min(0, 'A quantidade contada não pode ser negativa.'),
    reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(3, 'Indique o motivo do ajuste.').max(200)),
    perda: z.boolean().default(false),
});

r.post('/entries', validateBody(entrySchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await service.entry(req.session.eid, req.session.uid, req.body));
});

r.post('/adjustments', validateBody(adjustmentSchema), async (req, res) => {
    res.json(await service.adjust(req.session.eid, req.session.uid, req.body));
});

r.get('/movements', async (req, res) => {
    const p = req.query.product_id ? idParam(req.query.product_id) : null;
    res.json(await service.movements(req.session.eid, p));
});

r.get('/batches/:productId', async (req, res) => {
    res.json(await service.productBatches(req.session.eid, idParam(req.params.productId)));
});

r.get('/expiries', requireType('farmacia'), async (req, res) => {
    const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
    res.json(await service.expiries(req.session.eid, days));
});

r.post('/batches/:id/write-off', requireType('farmacia'), async (req, res) => {
    res.json(await service.writeOffBatch(req.session.eid, req.session.uid, idParam(req.params.id)));
});

export default r;
