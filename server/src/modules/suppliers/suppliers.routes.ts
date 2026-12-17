// modules/fornecedores/fornecedores.routes.ts — /api/fornecedores (modelo Sequelize)
import { StatusCodes } from 'http-status-codes';
import { literal } from 'sequelize';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { notFound } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { email, nameRequired, nuit, phone, text } from '../../shared/utils/validation';
import { Supplier } from '../../models';

const r = routerCompany();

const schema = z.object({
    name: nameRequired('O nome do fornecedor', 2, 120),
    nuit,
    phone,
    email,
    address: text(250),
    active: z.boolean().default(true),
});

r.get('/', async (_req, res) => {
    res.json(
        await Supplier.findAll({
            attributes: {
                include: [[literal('(SELECT COUNT(*) FROM products p WHERE p.supplier_id = suppliers.id AND p.active)'), 'products']],
            },
            order: [
                ['active', 'DESC'],
                ['name', 'ASC'],
            ],
            raw: true,
        }),
    );
});

r.post('/', requireRole('gerente'), validateBody(schema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await Supplier.create({ ...req.body, company_id: req.session.eid }));
});

r.put('/:id', requireRole('gerente'), validateBody(schema), async (req, res) => {
    const f = await Supplier.findByPk(idParam(req.params.id));
    if (!f) throw notFound('Fornecedor não encontrado.');
    res.json(await f.update(req.body));
});

export default r;
