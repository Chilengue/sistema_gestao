// modules/restaurante/restaurante.routes.ts — /api/restaurante: menu do dia, pedidos (quadro e cozinha) e cobrança.
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { requireRole, requireType } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { idParam, validateBody } from '../../middleware/validate';
import { date, money, id, idOptional, quantity, phone, text } from '../../shared/utils/validation';
import { paymentsSchema } from '../sales/sales.schema';
import * as service from './restaurant.service';

const r = routerCompany();
r.use(requireType('restaurante', 'lanchonete'));

const dateQuery = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : service.today());

// ---------------------------------------------------------------- menu do dia
r.get('/daily-menu', async (req, res) => {
    res.json(await service.dailyMenu(dateQuery(req.query.date)));
});

r.put(
    '/daily-menu',
    requireRole('gerente'),
    validateBody(
        z.object({
            date,
            items: z
                .array(
                    z.object({
                        product_id: id,
                        special_price: z.preprocess((v) => (v === '' || v === undefined ? null : v), money.nullable()),
                        highlight: z.boolean().default(false),
                    }),
                )
                .max(100),
        }),
    ),
    async (req, res) => {
        res.json(await service.setDailyMenu(req.session.eid, req.body.date, req.body.items));
    },
);

r.post('/daily-menu/copy', requireRole('gerente'), validateBody(z.object({ from: date, to: date })), async (req, res) => {
    res.json(await service.copyMenu(req.session.eid, req.body.from, req.body.to));
});

// ---------------------------------------------------------------- pedidos
export const orderSchema = z.object({
    type: z.enum(['mesa', 'levar', 'entrega'], { error: 'Escolha: mesa, para levar ou entrega.' }),
    mesa: text(10),
    customer_id: idOptional.default(null),
    customer_name: text(120),
    phone,
    address: text(250),
    obs: text(300),
    items: z
        .array(z.object({ product_id: id, qty: quantity, obs: text(120) }))
        .min(1, 'Escolha pelo menos um prato.')
        .max(60),
});

r.get('/orders', async (req, res) => {
    res.json(
        await service.listOrders({
            active_ones: req.query.active_ones === '1',
            date: req.query.date ? dateQuery(req.query.date) : undefined,
        }),
    );
});

r.get('/orders/:id', async (req, res) => {
    res.json(await service.getOrder(idParam(req.params.id)));
});

r.post('/orders', validateBody(orderSchema), async (req, res) => {
    const idNewOne = await service.createOrder(req.session.eid, req.body, 'balcao', req.session.uid);
    res.status(StatusCodes.CREATED).json(await service.getOrder(idNewOne));
});

r.patch('/orders/:id/status', validateBody(z.object({ status: z.enum(['preparacao', 'pronto', 'entregue']) })), async (req, res) => {
    res.json(await service.changeStatus(idParam(req.params.id), req.body.status));
});

r.post(
    '/orders/:id/cancel',
    validateBody(z.object({ reason: z.string().trim().min(3, 'Indique o motivo.').max(200) })),
    async (req, res) => {
        res.json(await service.cancelOrder(idParam(req.params.id), req.body.reason));
    },
);

r.post('/orders/:id/charge', validateBody(z.object({ payments: paymentsSchema, discount: money.default(0) })), async (req, res) => {
    res.json(await service.chargeOrder(req.session, idParam(req.params.id), req.body.payments, req.body.discount));
});

export default r;
