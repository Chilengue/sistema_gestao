// modules/devolucoes/devolucoes.routes.ts — /api/returns: devoluções e trocas (lista e detalhe).
// A devolução cria-se a partir da venda: POST /api/sales/:id/returns (vendas.routes.ts).
import { routerCompany } from '../../middleware/tenant';
import { requireRole } from '../../middleware/auth';
import { idParam } from '../../middleware/validate';
import * as service from './sale-returns.service';

const r = routerCompany();

const dateValid = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

r.get('/', requireRole('gerente'), async (req, res) => {
    res.json(await service.listSaleReturns({ from: dateValid(req.query.from), until: dateValid(req.query.until) }));
});

// qualquer perfil: a troca no ecrã Vender lê o crédito da devolução
r.get('/:id', async (req, res) => {
    res.json(await service.getSaleReturn(idParam(req.params.id)));
});

export default r;
