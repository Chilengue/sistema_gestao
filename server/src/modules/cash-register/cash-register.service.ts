// modules/caixa/caixa.service.ts — abertura, sangria/suprimento, fecho com contagem por forma de pagamento.
import type { Tx } from '../../db/connection';
import { query, transaction, um } from '../../db/connection';
import { conflict, notFound, badRequest, forbidden } from '../../shared/errors';
import { isManager, type Session } from '../../middleware/auth';
import { r2 } from '../../shared/utils/validation';
import { todayNoCountry } from '../../shared/utils/dates';

export const METHODS_CASH_REGISTER = ['numerario', 'mpesa', 'emola', 'cartao', 'transferencia'] as const;

export async function openCashRegister(uid: number, c?: Tx) {
    return um<{ id: number; opened_at: string; opening_float: number }>(
        `SELECT id, opened_at, opening_float FROM cash_registers WHERE user_id = $1 AND status = 'aberto'`,
        [uid],
        c,
    );
}

export async function movement(
    c: Tx,
    m: { cash_register_id: number; type: string; method: string; value: number; reason?: string; reference?: string; uid: number },
) {
    if (!m.value) return;
    await c.query(
        `INSERT INTO cash_movements (cash_register_id, type, method, value, reason, reference, user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [m.cash_register_id, m.type, m.method, r2(m.value), m.reason || '', m.reference || '', m.uid],
    );
}

/** Quanto deve haver em cada forma de pagamento (fundo inicial entra no numerário). */
export async function expected(cashRegisterId: number, c?: Tx) {
    const cx = await um<{ opening_float: number }>('SELECT opening_float FROM cash_registers WHERE id = $1', [cashRegisterId], c);
    const mov = await query<{ method: string; total: number }>(
        `SELECT method, SUM(value) AS total FROM cash_movements WHERE cash_register_id = $1 GROUP BY method`,
        [cashRegisterId],
        c,
    );
    const r: Record<string, number> = Object.fromEntries(METHODS_CASH_REGISTER.map((f) => [f, 0]));
    r.numerario = cx?.opening_float || 0;
    for (const m of mov) r[m.method] = r2((r[m.method] || 0) + m.total);
    return r;
}

export async function summary(s: Session, id: number) {
    const cx = await um(`SELECT c.*, u.name AS "user" FROM cash_registers c JOIN users u ON u.id = c.user_id WHERE c.id = $1`, [id]);
    if (!cx) throw notFound('Caixa não encontrado.');
    if (!isManager(s) && cx.user_id !== s.uid) throw forbidden('Só pode ver o seu caixa.');
    const movements = await query(
        `SELECT m.*, u.name AS "user" FROM cash_movements m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.cash_register_id = $1 ORDER BY m.created_at DESC, m.id DESC`,
        [id],
    );
    return {
        ...cx,
        expected_now: cx.status === 'aberto' ? await expected(id) : cx.expected,
        movements,
        sales: await cashRegisterSales(id),
    };
}

/**
 * Relatório das vendas do caixa (para o fecho do dia): quantas, total vendido, descontos, IVA,
 * quanto entrou em cada forma de pagamento (o numerário já sem o troco) e o total pago.
 * O crédito ("fiado") e o sinal de reservas (pago noutro dia) aparecem à parte e não contam no total pago.
 */
export async function cashRegisterSales(cashRegisterId: number, c?: Tx) {
    const t = await um<{
        n: number;
        total: number;
        subtotal: number;
        discounts: number;
        iva: number;
        change_due: number;
        cancelled_count: number;
    }>(
        `SELECT COUNT(*) FILTER (WHERE status = 'concluida') AS n,
                COALESCE(SUM(total)     FILTER (WHERE status = 'concluida'), 0) AS total,
                COALESCE(SUM(subtotal)  FILTER (WHERE status = 'concluida'), 0) AS subtotal,
                COALESCE(SUM(discount)  FILTER (WHERE status = 'concluida'), 0) AS discounts,
                COALESCE(SUM(vat_amount) FILTER (WHERE status = 'concluida'), 0) AS iva,
                COALESCE(SUM(change_due)     FILTER (WHERE status = 'concluida'), 0) AS change_due,
                COUNT(*) FILTER (WHERE status = 'cancelada') AS cancelled_count
         FROM sales WHERE cash_register_id = $1`,
        [cashRegisterId],
        c,
    );
    const methods = await query<{ method: string; value: number }>(
        `SELECT vp.method, SUM(vp.value) AS value FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
         WHERE v.cash_register_id = $1 AND v.status = 'concluida' GROUP BY vp.method`,
        [cashRegisterId],
        c,
    );
    const by_method: Record<string, number> = {};
    for (const f of methods) by_method[f.method] = r2(f.value);
    if (by_method.numerario) by_method.numerario = r2(by_method.numerario - (t?.change_due || 0));
    const paid = r2(
        Object.entries(by_method)
            .filter(([f]) => f !== 'credito' && f !== 'sinal')
            .reduce((s, [, v]) => s + v, 0),
    );
    return { ...t!, by_method, pago: paid, credito: by_method.credito || 0, sinal: by_method.sinal || 0 };
}

export async function open(s: Session, background: number, obs: string) {
    return transaction(async (c) => {
        if (await openCashRegister(s.uid, c)) throw conflict('Já tem um caixa aberto.');
        const {
            rows: [cx],
        } = await c.query<{ id: number }>(`INSERT INTO cash_registers (user_id, opening_float, obs) VALUES ($1,$2,$3) RETURNING id`, [
            s.uid,
            r2(background),
            obs,
        ]);
        return cx.id;
    }).then((id) => summary(s, id));
}

export async function withdrawalTopUp(s: Session, type: 'sangria' | 'suprimento', value: number, reason: string) {
    return transaction(async (c) => {
        const cx = await openCashRegister(s.uid, c);
        if (!cx) throw conflict('Abra o caixa primeiro.');
        if (type === 'sangria') {
            const e = await expected(cx.id, c);
            if (value > e.numerario + 1e-9) throw badRequest(`Só há ${e.numerario.toFixed(2)} em numerário no caixa.`);
        }
        await movement(c, {
            cash_register_id: cx.id,
            type,
            method: 'numerario',
            value: type === 'sangria' ? -value : value,
            reason,
            uid: s.uid,
        });
        return cx.id;
    }).then((id) => summary(s, id));
}

export async function close(s: Session, counted: Record<string, number>, obs: string) {
    return transaction(async (c) => {
        const cx = await openCashRegister(s.uid, c);
        if (!cx) throw conflict('Não tem nenhum caixa aberto.');
        const esp = await expected(cx.id, c);
        const cont: Record<string, number> = {};
        for (const f of METHODS_CASH_REGISTER) cont[f] = r2(Number(counted[f]) || 0);
        const difference = r2(METHODS_CASH_REGISTER.reduce((t, f) => t + cont[f] - (esp[f] || 0), 0));
        await c.query(
            `UPDATE cash_registers SET status = 'fechado', closed_at = now(), expected = $1, counted = $2, difference = $3,
            obs = CASE WHEN $4 = '' THEN obs ELSE $4 END WHERE id = $5`,
            [esp, cont, difference, obs, cx.id],
        );
        await c.query(`INSERT INTO audit (user_id, action, detail) VALUES ($1, 'caixa.fechado', $2)`, [
            s.uid,
            `Caixa ${cx.id}: diferença ${difference}`,
        ]);
        return cx.id;
    }).then((id) => summary(s, id));
}

/** Vendas de hoje (dia do país) de quem está ao caixa — o gerente vê as de todos — e os totais por forma de pagamento. */
export async function todaysSales(s: Session) {
    const uid = isManager(s) ? null : s.uid;
    const today = todayNoCountry();
    const sales = await query(
        `SELECT v.id, v.number, v.total, v.change_due, v.status, v.created_at, v.made_offline_at, u.name AS seller, cl.name AS customer,
                (SELECT string_agg(DISTINCT method, ', ') FROM sale_payments WHERE sale_id = v.id) AS methods,
                (SELECT COUNT(*) FROM sale_returns d WHERE d.sale_id = v.id) AS sale_returns
         FROM sales v JOIN users u ON u.id = v.user_id LEFT JOIN customers cl ON cl.id = v.customer_id
         WHERE v.created_at >= $1::date AND v.created_at < $1::date + 1 AND ($2::int IS NULL OR v.user_id = $2)
         ORDER BY v.created_at DESC`,
        [today, uid],
    );
    const methods = await query<{ method: string; total: number }>(
        `SELECT vp.method, SUM(vp.value - CASE WHEN vp.method = 'numerario' THEN v.change_due ELSE 0 END) AS total
         FROM sale_payments vp JOIN sales v ON v.id = vp.sale_id
         WHERE v.status = 'concluida' AND v.created_at >= $1::date AND v.created_at < $1::date + 1 AND ($2::int IS NULL OR v.user_id = $2)
         GROUP BY vp.method ORDER BY total DESC`,
        [today, uid],
    );
    const dev = await um<{ n: number; total: number }>(
        `SELECT COUNT(*) AS n, COALESCE(SUM(refunded), 0) AS total FROM sale_returns
         WHERE created_at >= $1::date AND created_at < $1::date + 1 AND ($2::int IS NULL OR user_id = $2)`,
        [today, uid],
    );
    const completed = sales.filter((v: any) => v.status === 'concluida');
    return {
        dia: today,
        sales,
        methods,
        total: r2(completed.reduce((t: number, v: any) => t + Number(v.total), 0)),
        n: completed.length,
        cancelled_count: sales.length - completed.length,
        sale_returns: { n: Number(dev?.n || 0), refunded: r2(Number(dev?.total || 0)) },
    };
}

/** Regista uma abertura da gaveta (a abertura física é feita pela impressora de talões). */
export async function registerDrawer(s: Session, manual: boolean, reason: string, saleId: number | null = null, c?: Tx) {
    const cx = await openCashRegister(s.uid, c);
    if (manual && !reason.trim()) throw badRequest('Indique porque abre a gaveta (ex.: troco, conferência).', { reason: 'Obrigatório.' });
    return um(
        `INSERT INTO drawer_openings (cash_register_id, user_id, sale_id, manual, reason) VALUES ($1,$2,$3,$4,$5) RETURNING id, created_at`,
        [cx?.id ?? null, s.uid, saleId, manual, reason.trim()],
        c,
    );
}

export function listDrawer(f: { from?: string; until?: string }) {
    return query(
        `SELECT g.id, g.manual, g.reason, g.created_at, g.cash_register_id, u.name AS "user", v.number AS sale_number
         FROM drawer_openings g JOIN users u ON u.id = g.user_id LEFT JOIN sales v ON v.id = g.sale_id
         WHERE ($1::date IS NULL OR g.created_at >= $1::date) AND ($2::date IS NULL OR g.created_at < $2::date + 1)
         ORDER BY g.created_at DESC LIMIT 1000`,
        [f.from || null, f.until || null],
    );
}

export function list(s: Session) {
    return query(
        `SELECT c.id, c.opened_at, c.closed_at, c.status, c.opening_float, c.difference, u.name AS "user",
                (SELECT COALESCE(SUM(total),0) FROM sales v WHERE v.cash_register_id = c.id AND v.status = 'concluida') AS sales
         FROM cash_registers c JOIN users u ON u.id = c.user_id
         WHERE ($1::int IS NULL OR c.user_id = $1) ORDER BY c.opened_at DESC LIMIT 200`,
        [isManager(s) ? null : s.uid],
    );
}
