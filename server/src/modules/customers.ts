// server/src/modules/customers.ts — /customers. Each person can only be registered once:
// phone, email, tax id (NUIT) and document are never repeated.
import { z } from 'zod';
import { update, insert, q, q1 } from '../db/database';
import { conflict, notFound } from '../http/errors';
import { isManager, requireRole, idParam, Routes, validateBody } from '../http/router';
import { birthDate, money, document, email, requiredName, personName, taxId, phone, requiredPhone, text } from '../shared/validation';

const customerSchema = z.object({
    type: z.enum(['individual', 'company'], { error: 'Tipo de cliente inválido.' }).default('individual'),
    name: requiredName('O nome', 2, 120),   // pessoa: só letras (verificado em baixo); empresa: qualquer nome (Lda, &, números)
    phone: requiredPhone,
    email,
    tax_id: taxId,
    document,
    birth_date: birthDate,
    address: text(250),
    notes: text(500),
    credit_limit: money.default(0),   // 0 = sem crédito (só o gerente pode alterar)
}).superRefine((d, ctx) => {
    if (d.type !== 'individual') return;
    const r = personName.safeParse(d.name);
    if (!r.success) ctx.addIssue({ code: 'custom', path: ['name'], message: r.error.issues[0]?.message || 'Nome inválido.' });
});
type CustomerData = z.infer<typeof customerSchema>;

const checkSchema = z.object({
    phone: phone.optional(),
    email: email.optional(),
    tax_id: taxId.optional(),
    document: document.optional(),
    ignore_id: z.coerce.number().int().optional(),
});

/** Columns that are returned. */
const COLS = `c.id, c.company_id, c.type, c.name, c.phone, c.email, c.tax_id, c.document, c.birth_date, c.address, c.notes,
    c.credit_limit, c.active, c.created_at, NULL AS last_login_at, 0 AS has_account`;

const UNIQUE_FIELDS = [['phone', 'phone'], ['email', 'email'], ['tax_id', 'NUIT'], ['document', 'document']] as const;
type Unique = Partial<Pick<CustomerData, 'phone' | 'email' | 'tax_id' | 'document'>>;

/** Per field, the customer that already uses that value. */
async function searchDuplicates(companyId: number, d: Unique, ignorarId = 0) {
    const found: Record<string, { id: number; name: string; active: boolean; message: string }> = {};
    for (const [field, label] of UNIQUE_FIELDS) {
        const v = d[field];
        if (!v) continue;
        const c = await q1<{ id: number; name: string; active: boolean; created_at: string }>(
            `SELECT id, name, active, created_at FROM customers WHERE company_id = ? AND ${field} = ? AND id <> ?`, companyId, v, ignorarId);
        if (c) {
            const when = new Date(c.created_at).toLocaleDateString('pt-PT');
            found[field] = {
                id: c.id, name: c.name, active: c.active,
                message: `Este ${label} já pertence ao cliente "${c.name}" (registado em ${when})${c.active ? '' : ' — está desactivado, pode reactivá-lo'}.`,
            };
        }
    }
    return found;
}

async function uniqueEnsure(companyId: number, d: CustomerData, ignorarId = 0) {
    const fields = Object.fromEntries(Object.entries(await searchDuplicates(companyId, d, ignorarId)).map(([k, v]) => [k, v.message]));
    if (Object.keys(fields).length) throw conflict('Este cliente já está registado. ' + Object.values(fields)[0], fields);
}

const FIELDS = ['type', 'name', 'phone', 'email', 'tax_id', 'document', 'birth_date', 'address', 'notes'] as const;
const choose = (d: CustomerData) => Object.fromEntries(FIELDS.map((k) => [k, d[k]]));

const r = new Routes('/customers');

r.get('/', async (req) => {
    const companyId = req.session.companyId;
    const term = `%${String(req.query.q || '').trim().toLowerCase()}%`;
    return await q(
        `SELECT ${COLS}, (SELECT COALESCE(SUM(amount - amount_paid), 0) FROM receivables cr WHERE cr.customer_id = c.id AND cr.status = 'open') AS debt,
                COALESCE(s.purchases, 0) AS purchases, COALESCE(s.total_spent, 0) AS total_spent, s.last_purchase_at
         FROM customers c
         LEFT JOIN (SELECT customer_id, COUNT(*) AS purchases, SUM(total) AS total_spent, MAX(created_at) AS last_purchase_at
                    FROM sales WHERE company_id = ? AND status = 'completed' GROUP BY customer_id) s ON s.customer_id = c.id
         WHERE c.company_id = ? AND (? OR c.active = 1)
           AND (? = '%%' OR LOWER(c.name) LIKE ? OR c.phone LIKE ? OR c.tax_id LIKE ? OR c.email LIKE ? OR LOWER(c.document) LIKE ?)
         ORDER BY LOWER(c.name) LIMIT 300`,
        companyId, companyId, req.query.inactive === '1', term, term, term, term, term, term);
});

// GET /customers/check?phone=841234567 → { phone: { id, name, message } } if it already exists
r.get('/check', async (req) => {
    const d = checkSchema.parse(req.query);
    return await searchDuplicates(req.session.companyId, d, d.ignore_id || 0);
});

r.get('/:id', async (req) => {
    const companyId = req.session.companyId;
    const id = idParam(req.params.id);
    const c = await q1<any>(`SELECT ${COLS} FROM customers c WHERE c.id = ? AND c.company_id = ?`, id, companyId);
    if (!c) throw notFound('Cliente não encontrado.');
    const purchases = await q(`SELECT id, number, total, status, created_at FROM sales WHERE customer_id = ? AND company_id = ? ORDER BY created_at DESC LIMIT 20`, id, companyId);
    const summary = await q1(`SELECT COUNT(*) AS purchases, COALESCE(SUM(total), 0) AS total_spent, COALESCE(AVG(total), 0) AS average_ticket
        FROM sales WHERE customer_id = ? AND company_id = ? AND status = 'completed'`, id, companyId);
    const accounts = await q(`SELECT id, description, amount, amount_paid, due_date, status FROM receivables
        WHERE customer_id = ? ORDER BY (status = 'open') DESC, due_date DESC LIMIT 30`, id);
    return { ...c, recent_purchases: purchases, summary, accounts };
});

r.post('/', validateBody(customerSchema), async (req) => {
    const d = req.body as CustomerData;
    const companyId = req.session.companyId;
    await uniqueEnsure(companyId, d);
    const id = await insert('customers', { ...choose(d), company_id: companyId, credit_limit: isManager(req.session) ? d.credit_limit : 0 });
    return await q1(`SELECT ${COLS} FROM customers c WHERE c.id = ?`, id);
});

r.put('/:id', validateBody(customerSchema), async (req) => {
    const d = req.body as CustomerData;
    const companyId = req.session.companyId;
    const id = idParam(req.params.id);
    await uniqueEnsure(companyId, d, id);
    // only a manager/administrator changes the credit limit
    if (!await update('customers', { ...choose(d), credit_limit: isManager(req.session) ? d.credit_limit : undefined }, 'id = ? AND company_id = ?', id, companyId))
        throw notFound('Cliente não encontrado.');
    return await q1(`SELECT ${COLS} FROM customers c WHERE c.id = ?`, id);
});

r.patch('/:id/active', requireRole('manager'), async (req) => {
    const id = idParam(req.params.id);
    const active = req.body?.active !== false;
    if (!await update('customers', { active }, 'id = ? AND company_id = ?', id, req.session.companyId)) throw notFound('Cliente não encontrado.');
    return { id, active };
});
