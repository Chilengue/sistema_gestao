// modules/produtos/produtos.routes.ts — /api/produtos e /api/categorias
import { StatusCodes } from 'http-status-codes';
import { routerCompany } from '../../middleware/tenant';
import { requireRole } from '../../middleware/auth';
import { idParam, validateBody } from '../../middleware/validate';
import { z } from 'zod';
import { money } from '../../shared/utils/validation';
import { categorySchema, productSchema } from './products.schema';
import { importProducts, importSchema } from './products-import.service';
import * as service from './products.service';

export const products = routerCompany();

products.get('/', async (req, res) => {
    res.json(
        await service.list(req.session.eid, {
            q: String(req.query.q || ''),
            category: req.query.category ? Number(req.query.category) : undefined,
            low: req.query.low === '1',
            inactive: req.query.inactive === '1',
        }),
    );
});
products.get('/:id', async (req, res) => {
    res.json(await service.get(req.session.eid, idParam(req.params.id)));
});
products.post('/', requireRole('gerente'), validateBody(productSchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await service.create(req.session, req.body));
});
// muitos produtos de uma vez (Excel): confirm = false só confere; true guarda tudo ou nada
products.post('/import', requireRole('gerente'), validateBody(importSchema), async (req, res) => {
    res.json(await importProducts(req.session, req.body));
});
products.put('/:id', requireRole('gerente'), validateBody(productSchema), async (req, res) => {
    res.json(await service.update(req.session, idParam(req.params.id), req.body));
});
products.patch(
    '/:id/price',
    requireRole('gerente'),
    validateBody(
        z.object({
            sale_price: money.refine((v) => v > 0, 'O preço deve ser maior que zero.'),
            pack_price: money.optional(),
        }),
    ),
    async (req, res) => {
        res.json(await service.changePrice(idParam(req.params.id), req.body.sale_price, req.body.pack_price));
    },
);
products.patch('/:id/available', validateBody(z.object({ available: z.boolean() })), async (req, res) => {
    res.json(await service.changeAvailable(idParam(req.params.id), req.body.available));
});
products.patch('/:id/active', requireRole('gerente'), async (req, res) => {
    res.json(await service.setActive(req.session.eid, idParam(req.params.id), req.body?.active !== false));
});

export const categories = routerCompany();

categories.get('/', async (req, res) => {
    res.json(await service.listCategories(req.session.eid));
});
categories.post('/', requireRole('gerente'), validateBody(categorySchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await service.createCategory(req.session.eid, req.body));
});
categories.put('/:id', requireRole('gerente'), validateBody(categorySchema), async (req, res) => {
    res.json(await service.updateCategory(req.session.eid, idParam(req.params.id), req.body));
});
categories.delete('/:id', requireRole('gerente'), async (req, res) => {
    res.json(await service.removeCategory(req.session.eid, idParam(req.params.id)));
});
