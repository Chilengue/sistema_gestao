// modules/empresa/empresa.routes.ts — /api/empresa: dados da empresa, cores e definições (só administrador).
import { routerCompany } from '../../middleware/tenant';
import { z } from 'zod';
import { query } from '../../db/connection';
import { requireRole } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { color, email, nameRequired, nuit, phoneRequired, text } from '../../shared/utils/validation';
import { dataSession, checkCompanySingle } from '../auth/auth.service';
import { validateIcon } from '../files/files.routes';
import { DEFAULT_COLORS } from './defaults';

const r = routerCompany();

const dataSchema = z.object({
    name: nameRequired('O nome da empresa', 2, 120),
    nuit,
    phone: phoneRequired,
    email,
    address: text(250),
    // outros números (até 3, além do telefone principal): ficam nos telemóveis 2 a 4 do recibo
    phones_extra: z.array(text(40)).max(3, 'No máximo 4 números.').optional(),
});

const colorsSchema = z.object({ primary: color, menu: color, highlight: color, background: color });

const configSchema = z.object({
    quote_validity: z.coerce.number().int().min(1, 'Mínimo 1 dia.').max(365, 'Máximo 365 dias.'),
    reservation_validity: z.coerce.number().int().min(1, 'Mínimo 1 dia.').max(180, 'Máximo 180 dias.'),
    credit_term: z.coerce.number().int().min(1, 'Mínimo 1 dia.').max(365, 'Máximo 365 dias.'),
    require_cash_register: z.boolean(),
    max_operator_discount: z.coerce.number().min(0).max(100, 'Máximo 100%.'),
    expiry_alert_days: z.coerce.number().int().min(7, 'Mínimo 7 dias.').max(365, 'Máximo 365 dias.'),
    online_orders: z.boolean().default(true),
    deliveries: z.boolean().default(true),
});

r.put('/', requireRole('admin'), validateBody(dataSchema), async (req, res) => {
    const d = req.body;
    await checkCompanySingle(d, req.session.eid);
    await query(`UPDATE companies SET name=$1, nuit=$2, phone=$3, email=$4, address=$5 WHERE id=$6`, [
        d.name,
        d.nuit,
        d.phone,
        d.email,
        d.address,
        req.session.eid,
    ]);
    if (d.phones_extra) {
        const [t2 = '', t3 = '', t4 = ''] = d.phones_extra;
        await query(
            `UPDATE companies SET config = jsonb_set(config, '{receipt}', COALESCE(config->'receipt', '{}'::jsonb) || $1::jsonb) WHERE id = $2`,
            [{ telemovel2: t2, telemovel3: t3, telemovel4: t4 }, req.session.eid],
        );
    }
    res.json(await dataSession(req.session));
});

r.put('/colors', requireRole('admin'), validateBody(colorsSchema), async (req, res) => {
    await query('UPDATE companies SET colors = $1 WHERE id = $2', [req.body, req.session.eid]);
    res.json(await dataSession(req.session));
});

r.post('/colors/reset', requireRole('admin'), async (req, res) => {
    await query('UPDATE companies SET colors = $1 WHERE id = $2', [DEFAULT_COLORS[req.session.type], req.session.eid]);
    res.json(await dataSession(req.session));
});

const receiptSchema = z.object({
    paper: z.enum(['80', '58', 'a4', 'a5']),
    layout: z.enum(['padrao', 'vd']).default('padrao'),
    header: text(200),
    rodape: text(200),
    show_vat: z.boolean(),
    iva: z.coerce.number().min(0).max(50),
    vat_mode: z.enum(['incluido', 'acrescido']).default('incluido'),
    copies: z.coerce.number().int().min(1).max(5),
    auto_print: z.boolean(),
    icon: text(16).refine((v) => !v.startsWith('img:') || /^img:\d{1,10}$/.test(v), 'Logótipo inválido.'),
    designation: text(120),
    activity: text(160),
    mobiles: text(40),
    telemovel2: text(40),
    telemovel3: text(40),
    telemovel4: text(40),
    locality: text(80),
    sale_title: text(40),
    quote_title: text(40),
    show_icons: z.boolean().default(false),
    logo_background: z.boolean().default(false),
    logo_background_position: z.enum(['antes', 'topo', 'centro', 'rodape']).default('topo'),
    logo_background_align: z.enum(['esquerda', 'centro', 'direita']).default('centro'),
    logo_background_intensity: z.coerce.number().int().min(5).max(100).default(22),
    logo_background_invert: z.boolean().default(false),
    logo_size: z.coerce.number().int().min(50).max(300).default(100),
});

r.put('/receipt', requireRole('admin'), validateBody(receiptSchema), async (req, res) => {
    await validateIcon(req.body.icon);
    await query(`UPDATE companies SET config = jsonb_set(config, '{receipt}', $1::jsonb) WHERE id = $2`, [req.body, req.session.eid]);
    res.json(await dataSession(req.session));
});

r.put('/config', requireRole('admin'), validateBody(configSchema), async (req, res) => {
    await query('UPDATE companies SET config = config || $1::jsonb WHERE id = $2', [req.body, req.session.eid]);
    res.json(await dataSession(req.session));
});

export default r;
