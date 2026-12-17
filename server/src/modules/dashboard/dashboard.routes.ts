// modules/painel/painel.routes.ts — /api/dashboard (números do ecrã Início)
import { routerCompany } from '../../middleware/tenant';
import { dashboard } from './dashboard.service';

const r = routerCompany();

r.get('/', async (req, res) => {
    res.json(await dashboard(req.session));
});

export default r;
