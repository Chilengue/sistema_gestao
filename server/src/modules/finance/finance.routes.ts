// modules/financeiro/financeiro.routes.ts — /api/financeiro: contas a receber (crédito de clientes), contas a pagar e fluxo de caixa.
import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { query, transaction, um } from '../../db/connection';
import { requireRole } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { conflict, notFound, badRequest } from '../../shared/errors';
import { idParam, validateBody } from '../../middleware/validate';
import { date, money, idOptional, nameRequired, r2, text } from '../../shared/utils/validation';
import { openCashRegister, movement } from '../cash-register/cash-register.service';

const r = routerCompany();
const METHOD = z.enum(['numerario', 'mpesa', 'emola', 'cartao', 'transferencia']);

// ---------------------------------------------------------------- contas a receber
r.get('/receivables', async (req, res) => {
    const status = req.query.status === 'todas' ? '' : 'aberta';
    res.json(
        await query(
            `SELECT cr.*, (cr.value - cr.amount_paid) AS missing_amount, (cr.due_date - CURRENT_DATE) AS days,
                c.name AS customer, c.phone, v.number AS sale_number
         FROM receivables cr JOIN customers c ON c.id = cr.customer_id LEFT JOIN sales v ON v.id = cr.sale_id
         WHERE ($1 = '' OR cr.status = $1) ORDER BY (cr.status = 'aberta') DESC, cr.due_date LIMIT 500`,
            [status],
        ),
    );
});

// qualquer perfil pode receber (o dinheiro entra no caixa de quem recebe)
r.post(
    '/receivables/:id/payment',
    validateBody(z.object({ value: money.refine((v) => v > 0, 'Valor inválido.'), method: METHOD })),
    async (req, res) => {
        const s = req.session;
        const id = idParam(req.params.id);
        await transaction(async (c) => {
            const cr = await um<any>(
                `SELECT cr.*, cl.name FROM receivables cr JOIN customers cl ON cl.id = cr.customer_id WHERE cr.id = $1 FOR UPDATE`,
                [id],
                c,
            );
            if (!cr) throw notFound('Conta não encontrada.');
            if (cr.status !== 'aberta') throw conflict('Esta conta já está fechada.');
            const missing = r2(cr.value - cr.amount_paid);
            if (req.body.value > missing + 1e-9) throw badRequest(`O cliente só deve ${missing.toFixed(2)}.`);
            const cx = await openCashRegister(s.uid, c);
            await c.query('INSERT INTO collections (account_id, value, method, cash_register_id, user_id) VALUES ($1,$2,$3,$4,$5)', [
                id,
                req.body.value,
                req.body.method,
                cx?.id ?? null,
                s.uid,
            ]);
            await c.query(
                `UPDATE receivables SET amount_paid = amount_paid + $1, status = CASE WHEN amount_paid + $1 >= value - 0.001 THEN 'paga' ELSE 'aberta' END WHERE id = $2`,
                [req.body.value, id],
            );
            if (cx)
                await movement(c, {
                    cash_register_id: cx.id,
                    type: 'recebimento',
                    method: req.body.method,
                    value: req.body.value,
                    reference: `Recebimento de ${cr.name} (${cr.description})`,
                    uid: s.uid,
                });
        });
        res.json({ ok: true });
    },
);

// ---------------------------------------------------------------- contas a pagar (gestão)
const expenseSchema = z.object({
    description: nameRequired('A descrição', 3, 200),
    category: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : 'Outras despesas'), z.string().max(60)),
    value: money.refine((v) => v > 0, 'O valor deve ser maior que zero.'),
    due_date: date,
    supplier_id: idOptional.default(null),
    paga: z.boolean().default(false),
    method: METHOD.default('numerario'),
    from_cash_register: z.boolean().default(false),
});

r.get('/payables', requireRole('gerente'), async (req, res) => {
    const status = req.query.status === 'todas' ? '' : 'aberta';
    res.json(
        await query(
            `SELECT cp.*, (cp.due_date - CURRENT_DATE) AS days, f.name AS supplier FROM payables cp
         LEFT JOIN suppliers f ON f.id = cp.supplier_id WHERE ($1 = '' OR cp.status = $1)
         ORDER BY (cp.status = 'aberta') DESC, cp.due_date LIMIT 500`,
            [status],
        ),
    );
});

r.post('/payables', requireRole('gerente'), validateBody(expenseSchema), async (req, res) => {
    const d = req.body as z.infer<typeof expenseSchema>;
    const s = req.session;
    const new_one = await transaction(async (c) => {
        const {
            rows: [cp],
        } = await c.query(
            `INSERT INTO payables (supplier_id, description, category, value, due_date, status, paid_at, method)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
            [
                d.supplier_id,
                d.description,
                d.category,
                d.value,
                d.due_date,
                d.paga ? 'paga' : 'aberta',
                d.paga ? new Date() : null,
                d.paga ? d.method : null,
            ],
        );
        if (d.paga && d.from_cash_register) await payFromCashRegister(c, s.uid, d.method, d.value, d.description);
        return cp;
    });
    res.status(StatusCodes.CREATED).json(new_one);
});

async function payFromCashRegister(c: any, uid: number, method: string, value: number, description: string) {
    const cx = await openCashRegister(uid, c);
    if (!cx) throw conflict('Para pagar com dinheiro do caixa, abra o caixa primeiro.');
    await movement(c, { cash_register_id: cx.id, type: 'pagamento', method, value: -value, reference: description, uid });
}

r.post(
    '/payables/:id/payment',
    requireRole('gerente'),
    validateBody(z.object({ method: METHOD, from_cash_register: z.boolean().default(false) })),
    async (req, res) => {
        const id = idParam(req.params.id);
        await transaction(async (c) => {
            const cp = await um<any>('SELECT * FROM payables WHERE id = $1 FOR UPDATE', [id], c);
            if (!cp) throw notFound('Conta não encontrada.');
            if (cp.status !== 'aberta') throw conflict('Esta conta já está fechada.');
            await c.query(`UPDATE payables SET status = 'paga', paid_at = now(), method = $1 WHERE id = $2`, [req.body.method, id]);
            if (req.body.from_cash_register) await payFromCashRegister(c, req.session.uid, req.body.method, cp.value, cp.description);
        });
        res.json({ ok: true });
    },
);

r.post('/payables/:id/void', requireRole('gerente'), async (req, res) => {
    const cp = await um(`UPDATE payables SET status = 'anulada' WHERE id = $1 AND status = 'aberta' RETURNING id`, [
        idParam(req.params.id),
    ]);
    if (!cp) throw conflict('Só se pode anular uma conta em aberto.');
    res.json(cp);
});

// ---------------------------------------------------------------- fluxo de caixa
r.get('/cash-flow', requireRole('gerente'), async (req, res) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? String(req.query.from) : null;
    const until = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.until)) ? String(req.query.until) : null;
    const lines = await query(
        `WITH days AS (SELECT d::date AS day FROM generate_series(COALESCE($1::date, date_trunc('month', now())::date), COALESCE($2::date, CURRENT_DATE), interval '1 day') d),
         ent AS (SELECT created_at::date AS day, SUM(vp.value) AS v FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
                 WHERE v.status = 'concluida' AND vp.method NOT IN ('credito') GROUP BY 1
                 UNION ALL SELECT created_at::date, SUM(value) FROM collections GROUP BY 1),
         out AS (SELECT paid_at::date AS day, SUM(value) AS v FROM payables WHERE status = 'paga' GROUP BY 1)
         SELECT to_char(d.day, 'YYYY-MM-DD') AS day, COALESCE((SELECT SUM(v) FROM ent WHERE ent.day = d.day),0) AS entries,
                COALESCE((SELECT SUM(v) FROM out WHERE out.day = d.day),0) AS outflows
         FROM days d ORDER BY d.day`,
        [from, until],
    );
    const summary = await um(
        `SELECT (SELECT COALESCE(SUM(value - amount_paid),0) FROM receivables WHERE status = 'aberta') AS a_receive,
                (SELECT COALESCE(SUM(value - amount_paid),0) FROM receivables WHERE status = 'aberta' AND due_date < CURRENT_DATE) AS overdue_receive,
                (SELECT COALESCE(SUM(value),0) FROM payables WHERE status = 'aberta') AS a_pay,
                (SELECT COALESCE(SUM(value),0) FROM payables WHERE status = 'aberta' AND due_date < CURRENT_DATE) AS overdue_pay`,
    );
    res.json({ lines, summary });
});

export default r;
