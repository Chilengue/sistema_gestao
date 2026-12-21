// server/src/modules/notifications.ts — /notifications: what the bell shows.
//   low/out-of-stock products, reservations about to expire, credit to collect (due/overdue) and payables.
import { today, todayPlus, q, q1 } from '../db/database';
import { isManager, Routes } from '../http/router';
import { expireReservations } from './reservations';

type Notice = {
    type: string; level: 'erro' | 'aviso' | 'info'; title: string; text: string; link: string; phone?: string;
    products?: { id: number; name: string; stock: number; minimum: number; unit: string }[];
};

new Routes('/notifications').get('/', async (req) => {
    const s = req.session;
    await expireReservations(s);
    const h = today();
    const notices: Notice[] = [];

    // out of stock or below the minimum: shown to EVERYONE (whoever is selling also hears the beep);
    // the product list lets the client beep only when a NEW product enters the list
    const low = await q<{ id: number; name: string; stock: number; minimum: number; unit: string }>(
        `SELECT id, name, stock, min_stock AS minimum, unit FROM products
         WHERE company_id = ? AND active = 1 AND tracks_stock = 1 AND (stock <= 0 OR stock <= min_stock)
         ORDER BY stock <= 0 DESC, name LIMIT 50`, s.companyId);
    if (low.length) {
        const zero = low.filter((p) => p.stock <= 0);
        const names = low.slice(0, 3).map((p) => p.name).join(', ') + (low.length > 3 ? '…' : '');
        notices.push({
            type: 'stock', level: zero.length ? 'erro' : 'aviso',
            title: zero.length ? `${zero.length} produto(s) sem stock${low.length > zero.length ? ` · ${low.length - zero.length} no mínimo` : ''}` : `${low.length} produto(s) no stock mínimo`,
            text: names, link: isManager(s) ? '/purchases' : '/sell', products: low,
        });
    }

    for (const x of await q<any>(`SELECT id, number, customer_name, phone, valid_until, DATEDIFF(valid_until, ?) AS days
        FROM reservations WHERE company_id = ? AND status = 'active' AND valid_until <= ? ORDER BY valid_until`, h, s.companyId, todayPlus(2)))
        notices.push({ type: 'reservation', level: x.days <= 0 ? 'erro' : 'aviso', title: `Reserva nº ${x.number} · ${x.customer_name}`,
            text: x.days <= 0 ? 'Vence hoje' : `Vence em ${x.days} dia(s)`, link: '/reservations', phone: x.phone });

    for (const x of await q<any>(`SELECT cr.id, c.name, c.phone, cr.due_date, DATEDIFF(cr.due_date, ?) AS days,
            cr.amount - cr.amount_paid AS outstanding
        FROM receivables cr JOIN customers c ON c.id = cr.customer_id
        WHERE cr.company_id = ? AND cr.status = 'open' AND cr.due_date <= ? ORDER BY cr.due_date LIMIT 20`, h, s.companyId, todayPlus(3)))
        notices.push({ type: 'credit', level: x.days < 0 ? 'erro' : 'aviso', title: `Crédito · ${x.name}`,
            text: `${Number(x.outstanding).toFixed(2)} ${x.days < 0 ? `venceu há ${-x.days} dia(s)` : x.days === 0 ? 'vence hoje' : `vence em ${x.days} dia(s)`}`,
            link: '/finance', phone: x.phone });

    if (isManager(s)) {
        const pay = await q1<any>(`SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total, COUNT(CASE WHEN due_date < ? THEN 1 END) AS overdue_count
            FROM payables WHERE company_id = ? AND status = 'open' AND due_date <= ?`, h, s.companyId, todayPlus(3))!;
        if (pay.n) notices.push({ type: 'pagar', level: pay.overdue_count ? 'erro' : 'aviso', title: `${pay.n} conta(s) a pagar`,
            text: `${Number(pay.total).toFixed(2)}${pay.overdue_count ? ` · ${pay.overdue_count} vencida(s)` : ' nos próximos 3 dias'}`, link: '/finance' });
    }
    return notices;
});
