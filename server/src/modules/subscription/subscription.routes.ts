// modules/assinatura/assinatura.routes.ts — /api/assinatura: estado da licença, cobrança, pagamentos e pedidos de ajuda.
// Estas rotas funcionam SEMPRE, mesmo com a licença bloqueada (é por aqui que a empresa paga e pede ajuda).
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { conflict, badRequest } from '../../shared/errors';
import { validateBody } from '../../middleware/validate';
import { text } from '../../shared/utils/validation';
import { Company, LicensePayment, SupportRequest } from '../../models';
import { calculateLicense, configPlatform } from './subscription.service';

const r = routerCompany();

r.get('/', async (req, res) => {
    const cfg = await configPlatform();
    const e: any = await Company.findByPk(req.session.eid, { attributes: ['plan', 'license_until', 'name'], raw: true });
    res.json({
        license: calculateLicense(e.plan, e.license_until, cfg.licencas),
        contactos: cfg.contactos,
        precos: cfg.precos,
        trial_days: cfg.licencas.trial_days,
        payments: await LicensePayment.findAll({ order: [['created_at', 'DESC']], limit: 30, raw: true }),
        orders: await SupportRequest.findAll({ order: [['created_at', 'DESC']], limit: 30, raw: true }),
    });
});

const paymentSchema = z.object({
    plan: z.enum(['basico', 'profissional', 'empresarial'], { error: 'Escolha o plano.' }),
    months: z.coerce
        .number()
        .int()
        .refine((m) => [1, 3, 6, 12].includes(m), 'Escolha 1, 3, 6 ou 12 meses.'),
    method: z.enum(['mpesa', 'emola', 'transferencia'], { error: 'Escolha como pagou.' }),
    reference: z.preprocess(
        (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
        z.string().min(5, 'Escreva o ID/código da transacção (vem na mensagem de confirmação).').max(60),
    ),
    phone: text(20),
});

/** A empresa informa que pagou (o valor é calculado aqui pelo preço do plano); a plataforma confirma. */
r.post('/payments', requireRole('gerente'), validateBody(paymentSchema), async (req, res) => {
    const d = req.body as z.infer<typeof paymentSchema>;
    const { precos: prices } = await configPlatform();
    if ((await LicensePayment.count({ where: { status: 'pendente' } })) >= 3)
        throw conflict('Já tem pagamentos à espera de confirmação. Aguarde ou contacte o suporte.');
    const value = prices[d.plan] * d.months;
    if (!(value > 0)) throw badRequest('Este plano não tem preço definido. Contacte o suporte.');
    const p = await LicensePayment.create({ ...d, value, status: 'pendente', company_id: req.session.eid, user_id: req.session.uid });
    res.status(StatusCodes.CREATED).json(p);
});

const supportSchema = z.object({
    subject: z.string().trim().min(3, 'Escreva o assunto.').max(120),
    message: z.string().trim().min(10, 'Explique o problema (mínimo 10 letras).').max(3000),
});

r.post('/support', validateBody(supportSchema), async (req, res) => {
    const p = await SupportRequest.create({ ...req.body, status: 'aberto', company_id: req.session.eid, user_id: req.session.uid });
    res.status(StatusCodes.CREATED).json(p);
});

r.post('/support/:id/close', async (req, res) => {
    const [n] = await SupportRequest.update({ status: 'fechado' }, { where: { id: Number(req.params.id) } });
    res.json({ ok: n > 0 });
});

export default r;
