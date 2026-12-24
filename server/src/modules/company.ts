// server/src/modules/company.ts — /company: store details, colours, receipt and sales rules (administrator only).
import { z } from 'zod';
import { q1, run } from '../db/database';
import { audit } from '../shared/common';
import { requireRole, Routes, validateBody, type Request } from '../http/router';
import { color, email, requiredName, taxId, requiredPhone, text } from '../shared/validation';
import { sessionData } from './auth';
import { validateIcon } from '../shared/common';
import { CATEGORY_ICONS, DEFAULT_CATEGORIES, DEFAULT_COLORS, SUPPORTED_TYPES, supportedType } from '../shared/defaults';

const r = new Routes('/company');

const dataSchema = z.object({
    name: requiredName('O nome da empresa', 2, 120),
    tax_id: taxId,
    phone: requiredPhone,
    email,
    address: text(250),
    // other numbers (up to 3, besides the main phone): they go into mobiles 2 to 4 on the receipt
    extra_phones: z.array(text(40)).max(3, 'No máximo 4 números.').optional(),
});

const colorsSchema = z.object({ primary: color, menu: color, accent: color, background: color });

const configSchema = z.object({
    quote_validity_days: z.coerce.number().int().min(1, 'Mínimo 1 dia.').max(365, 'Máximo 365 dias.'),
    reservation_validity_days: z.coerce.number().int().min(1, 'Mínimo 1 dia.').max(180, 'Máximo 180 dias.'),
    credit_term_days: z.coerce.number().int().min(1, 'Mínimo 1 dia.').max(365, 'Máximo 365 dias.'),
    require_cash_register: z.boolean(),
    operator_max_discount: z.coerce.number().min(0).max(100, 'Máximo 100%.'),
    expiry_alert_days: z.coerce.number().int().min(7, 'Mínimo 7 dias.').max(365, 'Máximo 365 dias.'),
    online_orders: z.boolean().default(false),
    deliveries: z.boolean().default(false),
    kitchen_ticket: z.boolean().optional(),
});

const receiptSchema = z.object({
    paper: z.enum(['80', '58', 'a4', 'a5']),
    template: z.enum(['standard', 'vd']).default('standard'),
    header: text(200),
    footer: text(200),
    show_vat: z.boolean(),
    vat: z.coerce.number().min(0).max(50),
    vat_mode: z.enum(['included', 'added']).default('included'),
    copies: z.coerce.number().int().min(1).max(5),
    auto_print: z.boolean(),
    icon: text(16).refine((v) => !v.startsWith('img:') || /^img:\d{1,10}$/.test(v), 'Logótipo inválido.'),
    legal_form: text(120),
    activity: text(160),
    mobile: text(40),
    mobile2: text(40),
    mobile3: text(40),
    mobile4: text(40),
    city: text(80),
    sale_title: text(40),
    quote_title: text(40),
    show_icons: z.boolean().default(false),
    logo_background: z.boolean().default(false),
    logo_background_position: z.enum(['before', 'top', 'center', 'footer']).default('top'),
    logo_background_align: z.enum(['left', 'center', 'right']).default('center'),
    logo_background_opacity: z.coerce.number().int().min(5).max(100).default(22),
    logo_background_invert: z.boolean().default(false),
    logo_size: z.coerce.number().int().min(50).max(300).default(100),
});

/** Reads the configuration, applies the change and saves it (the JSON lives in a text column). */
async function changeConfig(companyId: number, change: (c: any) => any) {
    const e = await q1<{ config: any }>('SELECT config FROM companies WHERE id = ?', companyId);
    await run('UPDATE companies SET config = ? WHERE id = ?', change(e?.config || {}), companyId);
}

r.put('/', requireRole('admin'), validateBody(dataSchema), async (req: Request) => {
    const d = req.body;
    await run(`UPDATE companies SET name = ?, tax_id = ?, phone = ?, email = ?, address = ? WHERE id = ?`,
        d.name, d.tax_id, d.phone, d.email, d.address, req.session.companyId);
    if (d.extra_phones) {
        const [t2 = '', t3 = '', t4 = ''] = d.extra_phones;
        await changeConfig(req.session.companyId, (c) => ({ ...c, receipt: { ...(c.receipt || {}), mobile2: t2, mobile3: t3, mobile4: t4 } }));
    }
    return await sessionData(req.session);
});

r.put('/colors', requireRole('admin'), validateBody(colorsSchema), async (req) => {
    await run('UPDATE companies SET colors = ? WHERE id = ?', req.body, req.session.companyId);
    return await sessionData(req.session);
});

r.post('/colors/reset', requireRole('admin'), async (req) => {
    const e = await q1<{ type: string }>('SELECT type FROM companies WHERE id = ?', req.session.companyId);
    await run('UPDATE companies SET colors = ? WHERE id = ?', DEFAULT_COLORS[supportedType(e?.type)], req.session.companyId);
    return await sessionData(req.session);
});

r.put('/receipt', requireRole('admin'), validateBody(receiptSchema), async (req) => {
    await validateIcon(req.body.icon);
    await changeConfig(req.session.companyId, (c) => ({ ...c, receipt: req.body }));
    return await sessionData(req.session);
});

r.put('/config', requireRole('admin'), validateBody(configSchema), async (req) => {
    await changeConfig(req.session.companyId, (c) => ({ ...c, ...req.body }));
    return await sessionData(req.session);
});

/**
 * Business type: shop (retail) or snack bar / takeaway (snackbar). Changing it keeps every product, sale and report;
 * it adds the usual categories of the new type that are missing, and its colours.
 */
r.put('/type', requireRole('admin'), validateBody(z.object({ type: z.enum(SUPPORTED_TYPES, { error: 'Tipo de negócio inválido.' }) })), async (req) => {
    const s = req.session;
    const type = req.body.type as typeof SUPPORTED_TYPES[number];
    const e = await q1<{ type: string }>('SELECT type FROM companies WHERE id = ?', s.companyId);
    if (supportedType(e?.type) !== type) {
        await run('UPDATE companies SET type = ?, colors = ? WHERE id = ?', type, DEFAULT_COLORS[type], s.companyId);
        let i = 100;
        for (const [name, c] of DEFAULT_CATEGORIES[type])
            await run(`INSERT IGNORE INTO categories (company_id, name, color, icon, sort_order) VALUES (?, ?, ?, ?, ?)`, s.companyId, name, c, CATEGORY_ICONS[name] || '', i++);
        await audit(s.companyId, s.userId, 'company.type', type === 'snackbar' ? 'Lanchonete / takeaway' : 'Comércio');
    }
    return await sessionData(s);
});
