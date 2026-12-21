// server/src/modules/cashRegister.ts — /cash-register: opening, cash out/cash in and closing with a count per payment method.
import { z } from 'zod';
import { insert, q, q1, run, today } from '../db/database';
import { conflict, notFound, invalidRequest, forbidden } from '../http/errors';
import { isManager, idParam, Routes, validateBody, type Session } from '../http/router';
import { money, r2, text } from '../shared/validation';
import { audit } from '../shared/common';
import { serverDrawer } from '../shared/drawer';

export const METHODS_CASH_REGISTER = ['cash', 'mpesa', 'emola', 'card', 'transfer'] as const;

export async function findOpenCashRegister(userId: number) {
    return await q1<{ id: number; opened_at: string; opening_float: number }>(
        `SELECT id, opened_at, opening_float FROM cash_registers WHERE user_id = ? AND status = 'open'`, userId);
}

export async function movement(companyId: number, m: { cash_register_id: number; type: string; method: string; amount: number; reason?: string; reference?: string; userId: number }) {
    if (!m.amount) return;
    await insert('cash_movements', {
        company_id: companyId, cash_register_id: m.cash_register_id, type: m.type, method: m.method, amount: r2(m.amount),
        reason: m.reason || '', reference: m.reference || '', user_id: m.userId,
    });
}

/** How much there should be for each payment method (the opening float goes into cash). */
export async function expected(cashRegisterId: number) {
    const cx = await q1<{ opening_float: number }>('SELECT opening_float FROM cash_registers WHERE id = ?', cashRegisterId);
    const mov = await q<{ method: string; total: number }>(`SELECT method, SUM(amount) AS total FROM cash_movements WHERE cash_register_id = ? GROUP BY method`, cashRegisterId);
    const r: Record<string, number> = Object.fromEntries(METHODS_CASH_REGISTER.map((f) => [f, 0]));
    r.cash = cx?.opening_float || 0;
    for (const m of mov) r[m.method] = r2((r[m.method] || 0) + m.total);
    return r;
}

/**
 * Sales report of the cash register (for the end of the day): how many, total sold, discounts, VAT,
 * how much came in per payment method (cash already net of change) and the total paid.
 * Credit ("on account") and reservation down payments appear separately and do not count in the total paid.
 */
export async function cashRegisterSales(cashRegisterId: number) {
    const t = (await q1<{ n: number; total: number; subtotal: number; discounts: number; vat: number; change_due: number; cancelled_count: number }>(
        `SELECT COUNT(CASE WHEN status = 'completed' THEN 1 END) AS n,
                COALESCE(SUM(CASE WHEN status = 'completed' THEN total END), 0) AS total,
                COALESCE(SUM(CASE WHEN status = 'completed' THEN subtotal END), 0) AS subtotal,
                COALESCE(SUM(CASE WHEN status = 'completed' THEN discount END), 0) AS discounts,
                COALESCE(SUM(CASE WHEN status = 'completed' THEN vat_amount END), 0) AS vat,
                COALESCE(SUM(CASE WHEN status = 'completed' THEN change_due END), 0) AS change_due,
                COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled_count
         FROM sales WHERE cash_register_id = ?`, cashRegisterId))!;
    const methods = await q<{ method: string; amount: number }>(
        `SELECT vp.method, SUM(vp.amount) AS amount FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
         WHERE v.cash_register_id = ? AND v.status = 'completed' GROUP BY vp.method`, cashRegisterId);
    const by_method: Record<string, number> = {};
    for (const f of methods) by_method[f.method] = r2(f.amount);
    if (by_method.cash) by_method.cash = r2(by_method.cash - (t.change_due || 0));
    const paid = r2(Object.entries(by_method).filter(([f]) => f !== 'credit' && f !== 'down_payment' && f !== 'exchange').reduce((s, [, v]) => s + v, 0));
    // returns handled in this cash register: money given back and exchange vouchers
    const rt = (await q1<{ refunds: number; exchanges: number; n: number }>(
        `SELECT COALESCE(SUM(CASE WHEN type = 'refund' THEN total END), 0) AS refunds,
                COALESCE(SUM(CASE WHEN type = 'exchange' THEN total END), 0) AS exchanges, COUNT(*) AS n
         FROM returns WHERE cash_register_id = ?`, cashRegisterId))!;
    return {
        ...t, by_method, paid, credit: by_method.credit || 0, down_payment: by_method.down_payment || 0, exchange: by_method.exchange || 0,
        returns_count: rt.n, refunds: r2(rt.refunds), exchanges: r2(rt.exchanges),
    };
}

export async function summary(s: Session, id: number) {
    const cx = await q1<any>(`SELECT c.*, u.name AS user_name FROM cash_registers c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND c.company_id = ?`, id, s.companyId);
    if (!cx) throw notFound('Caixa não encontrado.');
    if (!isManager(s) && cx.user_id !== s.userId) throw forbidden('Só pode ver o seu caixa.');
    // the cashier only sees today's cash register (and the one still open)
    if (!isManager(s) && cx.status !== 'open' && localDayOf(cx.opened_at) !== today()) throw forbidden('Só pode ver o caixa de hoje.');
    const movements = await q(`SELECT m.*, u.name AS user_name FROM cash_movements m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.cash_register_id = ? ORDER BY m.created_at DESC, m.id DESC`, id);
    return { ...cx, expected_now: cx.status === 'open' ? await expected(id) : cx.expected, movements, sales: await cashRegisterSales(id) };
}

const localDayOf = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// ---------------------------------------------------------------- routes
const r = new Routes('/cash-register');

r.get('/', async (req) => {
    const manager = isManager(req.session);
    return await q(
        `SELECT c.id, c.opened_at, c.closed_at, c.status, c.opening_float, c.difference, u.name AS user_name,
                (SELECT COALESCE(SUM(total), 0) FROM sales v WHERE v.cash_register_id = c.id AND v.status = 'completed') AS sales
         FROM cash_registers c JOIN users u ON u.id = c.user_id
         WHERE c.company_id = ? AND (? IS NULL OR c.user_id = ?)
           AND (? = 1 OR c.status = 'open' OR local_day(c.opened_at) = ?)
         ORDER BY c.opened_at DESC LIMIT 200`,
        req.session.companyId, manager ? null : req.session.userId, req.session.userId, manager ? 1 : 0, today());
});

/** Drawer: whether this server opens it itself on every sale (DRAWER_DEVICE in .env). */
r.get('/drawer', async () => ({ server: serverDrawer() }));

r.get('/current', async (req) => {
    const cx = await findOpenCashRegister(req.session.userId);
    return cx ? await summary(req.session, cx.id) : null;
});

r.get('/:id', async (req) => await summary(req.session, idParam(req.params.id)));

r.post('/open', validateBody(z.object({ opening_float: money.default(0), notes: text(200) })), async (req) => {
    const s = req.session;
    if (await findOpenCashRegister(s.userId)) throw conflict('Já tem um caixa aberto.');
    const id = await insert('cash_registers', { company_id: s.companyId, user_id: s.userId, opening_float: r2(req.body.opening_float), notes: req.body.notes });
    return await summary(s, id);
});

const movSchema = z.object({
    amount: money.refine((v) => v > 0, 'O valor deve ser maior que zero.'),
    reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v), z.string().min(3, 'Indique o motivo.').max(200)),
});

async function cashOutCashIn(s: Session, type: 'cash_out' | 'cash_in', amount: number, reason: string) {
    const cx = await findOpenCashRegister(s.userId);
    if (!cx) throw conflict('Abra o caixa primeiro.');
    if (type === 'cash_out') {
        const e = await expected(cx.id);
        if (amount > e.cash + 1e-9) throw invalidRequest(`Só há ${e.cash.toFixed(2)} em numerário no caixa.`);
    }
    await movement(s.companyId, { cash_register_id: cx.id, type, method: 'cash', amount: type === 'cash_out' ? -amount : amount, reason, userId: s.userId });
    return await summary(s, cx.id);
}
r.post('/withdrawal', validateBody(movSchema), async (req) => await cashOutCashIn(req.session, 'cash_out', req.body.amount, req.body.reason));
r.post('/deposit', validateBody(movSchema), async (req) => await cashOutCashIn(req.session, 'cash_in', req.body.amount, req.body.reason));

r.post('/close', validateBody(z.object({ counted: z.record(z.string(), money), notes: text(300) })), async (req) => {
    const s = req.session;
    const cx = await findOpenCashRegister(s.userId);
    if (!cx) throw conflict('Não tem nenhum caixa aberto.');
    const expectedAmounts = await expected(cx.id);
    const count: Record<string, number> = {};
    for (const f of METHODS_CASH_REGISTER) count[f] = r2(Number(req.body.counted[f]) || 0);
    const difference = r2(METHODS_CASH_REGISTER.reduce((t, f) => t + count[f] - (expectedAmounts[f] || 0), 0));
    await run(`UPDATE cash_registers SET status = 'closed', closed_at = ?, expected = ?, counted = ?, difference = ?,
         notes = CASE WHEN ? = '' THEN notes ELSE ? END WHERE id = ?`, new Date(), expectedAmounts, count, difference, req.body.notes, req.body.notes, cx.id);
    await audit(s.companyId, s.userId, 'cash_register.closed', `Caixa ${cx.id}: diferença ${difference}`);
    return await summary(s, cx.id);
});
