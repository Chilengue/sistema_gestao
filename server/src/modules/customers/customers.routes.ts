// modules/clientes/clientes.routes.ts — /api/clientes
import { StatusCodes } from 'http-status-codes';
import { routerCompany } from '../../middleware/tenant';
import { isManager, requireRole } from '../../middleware/auth';
import { idParam, validateBody, validateQuery } from '../../middleware/validate';
import { customerSchema, checkSchema } from './customers.schema';
import * as service from './customers.service';

const r = routerCompany();

r.get('/', async (req, res) => {
    res.json(await service.list(req.session.eid, String(req.query.q || ''), req.query.inactive === '1'));
});

// GET /api/clientes/verificar?telefone=841234567 → { telefone: { id, nome, mensagem } } se já existir
r.get('/check', validateQuery(checkSchema), async (req, res) => {
    const q = res.locals.query;
    res.json(await service.findDuplicates(req.session.eid, q, q.ignore || 0));
});

r.get('/:id', async (req, res) => {
    res.json(await service.get(req.session.eid, idParam(req.params.id)));
});

r.post('/', validateBody(customerSchema), async (req, res) => {
    res.status(StatusCodes.CREATED).json(await service.create(req.session.eid, req.body, isManager(req.session)));
});

r.put('/:id', validateBody(customerSchema), async (req, res) => {
    res.json(await service.update(req.session.eid, idParam(req.params.id), req.body, isManager(req.session)));
});

r.patch('/:id/active', requireRole('gerente'), async (req, res) => {
    res.json(await service.setActive(req.session.eid, idParam(req.params.id), req.body?.active !== false));
});

export default r;
