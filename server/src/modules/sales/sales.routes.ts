// modules/vendas/vendas.routes.ts — /api/vendas
import { StatusCodes } from 'http-status-codes';
import { routerCompany } from '../../middleware/tenant';
import { requireRole } from '../../middleware/auth';
import { idParam, validateBody } from '../../middleware/validate';
import { cancelSchema, saleSchema } from './sales.schema';
import * as service from './sales.service';
import { saleReturnSchema } from '../sale-returns/sale-returns.schema';
import { createSaleReturn } from '../sale-returns/sale-returns.service';

const r = routerCompany();

r.get('/', async (req, res) => {
    const q = req.query;
    const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    res.json(
        await service.listSales(req.session, {
            from: date(q.from),
            until: date(q.until),
            q: String(q.q || ''),
            status: String(q.status || ''),
        }),
    );
});

r.get('/:id', async (req, res) => {
    res.json(await service.getSale(req.session, idParam(req.params.id)));
});

r.post('/', validateBody(saleSchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await service.createSale(req.session, req.body));
});

// devolução / troca de produtos desta venda (o dinheiro sai do caixa, ou fica crédito para levar outro produto)
r.post('/:id/returns', validateBody(saleReturnSchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await createSaleReturn(req.session, idParam(req.params.id), req.body));
});

r.post('/:id/cancel', requireRole('gerente'), validateBody(cancelSchema), async (req, res) => {
    res.json(await service.cancelSale(req.session, idParam(req.params.id), req.body.reason));
});

export default r;
