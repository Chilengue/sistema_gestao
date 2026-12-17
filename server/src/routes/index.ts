// routes/index.ts — todas as rotas da API (montadas em /api pelo app.ts).
// Cada módulo tem o seu ficheiro <modulo>.routes.ts; aqui só se diz em que endereço fica.
import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { routeMissing } from '../middleware/errors';
import auth from '../modules/auth/auth.routes';
import platform from '../modules/platform/platform.routes';
import publicValue from '../modules/public/public.routes';
import dashboard from '../modules/dashboard/dashboard.routes';
import company from '../modules/company/company.routes';
import users from '../modules/users/users.routes';
import customers from '../modules/customers/customers.routes';
import { categories, products } from '../modules/products/products.routes';
import suppliers from '../modules/suppliers/suppliers.routes';
import stock from '../modules/stock/stock.routes';
import sales from '../modules/sales/sales.routes';
import quotes from '../modules/quotes/quotes.routes';
import reservations from '../modules/reservations/reservations.routes';
import cash_register from '../modules/cash-register/cash-register.routes';
import purchases from '../modules/purchases/purchases.routes';
import finance from '../modules/finance/finance.routes';
import reports from '../modules/reports/reports.routes';
import notifications from '../modules/notifications/notifications.routes';
import subscription from '../modules/subscription/subscription.routes';
import restaurant from '../modules/restaurant/restaurant.routes';
import files from '../modules/files/files.routes';
import sale_returns from '../modules/sale-returns/sale-returns.routes';
import { access_logs, account } from '../modules/access-logs/access-logs.routes';

const routes = Router();

// ---------------------------------------------------------------- públicas (sem sessão de empresa)
routes.get('/health', (_req, res) => {
    res.json({ ok: true });
});
routes.use('/auth', auth);
routes.use('/platform', platform);
routes.use('/public/:slug', publicValue); // página do restaurante para os clientes (sem login de trabalhador)

// ---------------------------------------------------------------- sessão de empresa
// cada rota corre no contexto (RLS) da empresa da sessão
const companyApi = Router();
companyApi.use(authenticate);
companyApi.use('/dashboard', dashboard);
companyApi.use('/company', company);
companyApi.use('/users', users);
companyApi.use('/customers', customers);
companyApi.use('/products', products);
companyApi.use('/categories', categories);
companyApi.use('/suppliers', suppliers);
companyApi.use('/stock', stock);
companyApi.use('/sales', sales);
companyApi.use('/returns', sale_returns);
companyApi.use('/quotes', quotes);
companyApi.use('/reservations', reservations);
companyApi.use('/cash-register', cash_register);
companyApi.use('/purchases', purchases);
companyApi.use('/finance', finance);
companyApi.use('/reports', reports);
companyApi.use('/notifications', notifications);
companyApi.use('/subscription', subscription);
companyApi.use('/restaurant', restaurant);
companyApi.use('/files', files);
companyApi.use('/access-logs', access_logs);
companyApi.use('/account', account);
routes.use(companyApi);

routes.use(routeMissing);

export default routes;
