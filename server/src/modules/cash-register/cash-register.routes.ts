// modules/caixa/caixa.routes.ts — /api/caixa
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { routerCompany } from '../../middleware/tenant';
import { idParam, validateBody } from '../../middleware/validate';
import { money, text } from '../../shared/utils/validation';
import * as service from './cash-register.service';
import { requireRole } from '../../middleware/auth';

const r = routerCompany();

r.get('/', async (req, res) => {
    res.json(await service.list(req.session));
});

// ---------------------------------------------------------------- caixa simples (o dia de quem está ao balcão)
/** As vendas de HOJE (dia do país) de quem está ao caixa (o gerente vê as de todos), com os totais por forma de pagamento. */
r.get('/today', async (req, res) => {
    res.json(await service.todaysSales(req.session));
});

// ---------------------------------------------------------------- gaveta do dinheiro
/**
 * A gaveta abre pela impressora de talões (o controlador da impressora abre-a ao imprimir). Aqui só se REGISTA
 * cada abertura: automática (venda em numerário) ou manual (botão «Abrir gaveta», com o motivo).
 */
r.post(
    '/drawer',
    validateBody(z.object({ reason: text(200), sale_id: z.coerce.number().int().positive().nullable().default(null) })),
    async (req, res) => {
        res.status(StatusCodes.CREATED).json(
            await service.registerDrawer(req.session, req.body.sale_id ? false : true, req.body.reason, req.body.sale_id),
        );
    },
);
r.get('/drawer', requireRole('gerente'), async (req, res) => {
    const dateValid = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    res.json(await service.listDrawer({ from: dateValid(req.query.from), until: dateValid(req.query.until) }));
});

r.get('/current', async (req, res) => {
    const cx = await service.openCashRegister(req.session.uid);
    res.json(cx ? await service.summary(req.session, cx.id) : null);
});

r.get('/:id', async (req, res) => {
    res.json(await service.summary(req.session, idParam(req.params.id)));
});

r.post('/open', validateBody(z.object({ background: money.default(0), obs: text(200) })), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await service.open(req.session, req.body.background, req.body.obs));
});

const movSchema = z.object({
    value: money.refine((v) => v > 0, 'O valor deve ser maior que zero.'),
    reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(3, 'Indique o motivo.').max(200)),
});
r.post('/withdrawal', validateBody(movSchema), async (req, res) => {
    res.json(await service.withdrawalTopUp(req.session, 'sangria', req.body.value, req.body.reason));
});
r.post('/deposit', validateBody(movSchema), async (req, res) => {
    res.json(await service.withdrawalTopUp(req.session, 'suprimento', req.body.value, req.body.reason));
});

r.post('/close', validateBody(z.object({ counted: z.record(z.string(), money), obs: text(300) })), async (req, res) => {
    res.json(await service.close(req.session, req.body.counted, req.body.obs));
});

export default r;
