// server/src/modules/finance.ts — /finance: receivables (customer credit), payables and cash flow.
import { z } from 'zod';
import { localDay, today, insert, q, q1, run } from '../db/database';
import { conflict, notFound, invalidRequest } from '../http/errors';
import { requireRole, idParam, Routes, validateBody } from '../http/router';
import { date, money, optionalId, requiredName, r2 } from '../shared/validation';
import { findOpenCashRegister, movement } from './cashRegister';

const r = new Routes('/finance');
const manager = requireRole('manager');
const METHOD = z.enum(['cash', 'mpesa', 'emola', 'card', 'transfer']);
/** Days until the due date (negative = overdue). */
const DAYS = (col: string) => `DATEDIFF(${col}, ?)`;

// ---------------------------------------------------------------- receivables
r.get('/receivables', async (req) => {
    const status = req.query.status === 'all' ? '' : 'open';
    return await q(`SELECT cr.*, (cr.amount - cr.amount_paid) AS outstanding, ${DAYS('cr.due_date')} AS days,
                     c.name AS customer, c.phone, v.number AS sale_number
              FROM receivables cr JOIN customers c ON c.id = cr.customer_id LEFT JOIN sales v ON v.id = cr.sale_id
              WHERE cr.company_id = ? AND (? = '' OR cr.status = ?) ORDER BY (cr.status = 'open') DESC, cr.due_date LIMIT 500`,
        today(), req.session.companyId, status, status);
});

// any role can collect (the money goes into the cash register of whoever collects it)
r.post('/receivables/:id/payment', validateBody(z.object({ amount: money.refine((v) => v > 0, 'Valor inválido.'), method: METHOD })), async (req) => {
    const s = req.session;
    const id = idParam(req.params.id);
    const cr = await q1<any>(`SELECT cr.*, cl.name FROM receivables cr JOIN customers cl ON cl.id = cr.customer_id WHERE cr.id = ? AND cr.company_id = ?`, id, s.companyId);
    if (!cr) throw notFound('Conta não encontrada.');
    if (cr.status !== 'open') throw conflict('Esta conta já está fechada.');
    const outstanding = r2(cr.amount - cr.amount_paid);
    if (req.body.amount > outstanding + 1e-9) throw invalidRequest(`O cliente só deve ${outstanding.toFixed(2)}.`);
    const cx = await findOpenCashRegister(s.userId);
    await insert('receivable_payments', { company_id: s.companyId, receivable_id: id, amount: req.body.amount, method: req.body.method, cash_register_id: cx?.id ?? null, user_id: s.userId });
    await run(`UPDATE receivables SET amount_paid = round(amount_paid + ?, 2),
         status = CASE WHEN amount_paid + ? >= amount - 0.001 THEN 'paid' ELSE 'open' END WHERE id = ?`, req.body.amount, req.body.amount, id);
    if (cx) await movement(s.companyId, { cash_register_id: cx.id, type: 'collection', method: req.body.method, amount: req.body.amount, reference: `Recebimento de ${cr.name} (${cr.description})`, userId: s.userId });
    return { ok: true };
});

// ---------------------------------------------------------------- payables (management)
const expenseSchema = z.object({
    description: requiredName('A descrição', 3, 200),
    category: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : 'Outras despesas'), z.string().max(60)),
    amount: money.refine((v) => v > 0, 'O valor deve ser maior que zero.'),
    due_date: date,
    supplier_id: optionalId.default(null),
    paid: z.boolean().default(false),
    method: METHOD.default('cash'),
    from_cash_register: z.boolean().default(false),
});

async function payFromCashRegister(companyId: number, userId: number, method: string, amount: number, description: string) {
    const cx = await findOpenCashRegister(userId);
    if (!cx) throw conflict('Para pagar com dinheiro do caixa, abra o caixa primeiro.');
    await movement(companyId, { cash_register_id: cx.id, type: 'payment', method, amount: -amount, reference: description, userId });
}

r.get('/payables', manager, async (req) => {
    const status = req.query.status === 'all' ? '' : 'open';
    return await q(`SELECT cp.*, ${DAYS('cp.due_date')} AS days, f.name AS supplier FROM payables cp
              LEFT JOIN suppliers f ON f.id = cp.supplier_id WHERE cp.company_id = ? AND (? = '' OR cp.status = ?)
              ORDER BY (cp.status = 'open') DESC, cp.due_date LIMIT 500`, today(), req.session.companyId, status, status);
});

r.post('/payables', manager, validateBody(expenseSchema), async (req) => {
    const d = req.body as z.infer<typeof expenseSchema>;
    const s = req.session;
    if (d.supplier_id && !await q1('SELECT 1 FROM suppliers WHERE id = ? AND company_id = ?', d.supplier_id, s.companyId)) throw notFound('Fornecedor não encontrado.');
    const id = await insert('payables', {
        company_id: s.companyId, supplier_id: d.supplier_id, description: d.description, category: d.category, amount: d.amount, due_date: d.due_date,
        status: d.paid ? 'paid' : 'open', paid_at: d.paid ? new Date() : null, method: d.paid ? d.method : null,
    });
    if (d.paid && d.from_cash_register) await payFromCashRegister(s.companyId, s.userId, d.method, d.amount, d.description);
    return await q1('SELECT * FROM payables WHERE id = ?', id);
});

r.post('/payables/:id/payment', manager, validateBody(z.object({ method: METHOD, from_cash_register: z.boolean().default(false) })), async (req) => {
    const id = idParam(req.params.id);
    const cp = await q1<any>('SELECT * FROM payables WHERE id = ? AND company_id = ?', id, req.session.companyId);
    if (!cp) throw notFound('Conta não encontrada.');
    if (cp.status !== 'open') throw conflict('Esta conta já está fechada.');
    await run(`UPDATE payables SET status = 'paid', paid_at = ?, method = ? WHERE id = ?`, new Date(), req.body.method, id);
    if (req.body.from_cash_register) await payFromCashRegister(req.session.companyId, req.session.userId, req.body.method, cp.amount, cp.description);
    return { ok: true };
});

r.post('/payables/:id/void', manager, async (req) => {
    const id = idParam(req.params.id);
    const cp = (await run(`UPDATE payables SET status = 'voided' WHERE id = ? AND company_id = ? AND status = 'open'`, id, req.session.companyId)).changes ? { id } : null;
    if (!cp) throw conflict('Só se pode anular uma conta em aberto.');
    return cp;
});

// ---------------------------------------------------------------- cash flow (day by day)
r.get('/cash-flow', manager, async (req) => {
    const companyId = req.session.companyId;
    const valid = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
    const to = valid(req.query.to) || today();
    const from = valid(req.query.from) || `${today().slice(0, 7)}-01`;
    const sum = (lines: { day: string; v: number }[]) => {
        const m = new Map<string, number>();
        for (const l of lines) m.set(l.day, (m.get(l.day) || 0) + l.v);
        return m;
    };
    const entry = sum([
        ...await q<{ day: string; v: number }>(`SELECT local_day(v.created_at) AS day, SUM(vp.amount) AS v FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
            WHERE v.company_id = ? AND v.status = 'completed' AND vp.method <> 'credit' AND local_day(v.created_at) BETWEEN ? AND ? GROUP BY 1`, companyId, from, to),
        ...await q<{ day: string; v: number }>(`SELECT local_day(created_at) AS day, SUM(amount) AS v FROM receivable_payments
            WHERE company_id = ? AND local_day(created_at) BETWEEN ? AND ? GROUP BY 1`, companyId, from, to),
    ]);
    const out = sum(await q<{ day: string; v: number }>(`SELECT local_day(paid_at) AS day, SUM(amount) AS v FROM payables
        WHERE company_id = ? AND status = 'paid' AND local_day(paid_at) BETWEEN ? AND ? GROUP BY 1`, companyId, from, to));
    const lines: { day: string; entries: number; exits: number }[] = [];
    for (const d = new Date(`${from}T00:00:00`); localDay(d) <= to && lines.length < 1000; d.setDate(d.getDate() + 1)) {
        const day = localDay(d);
        lines.push({ day, entries: r2(entry.get(day) || 0), exits: r2(out.get(day) || 0) });
    }
    const h = today();
    const summary = await q1(
        `SELECT (SELECT COALESCE(SUM(amount - amount_paid), 0) FROM receivables WHERE company_id = ? AND status = 'open') AS to_receive,
                (SELECT COALESCE(SUM(amount - amount_paid), 0) FROM receivables WHERE company_id = ? AND status = 'open' AND due_date < ?) AS overdue_receivable,
                (SELECT COALESCE(SUM(amount), 0) FROM payables WHERE company_id = ? AND status = 'open') AS to_pay,
                (SELECT COALESCE(SUM(amount), 0) FROM payables WHERE company_id = ? AND status = 'open' AND due_date < ?) AS overdue_payable`,
        companyId, companyId, h, companyId, companyId, h);
    return { lines, summary };
});
