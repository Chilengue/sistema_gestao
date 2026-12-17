// modules/notificacoes/notificacoes.routes.ts — /api/notificacoes: o que o sino mostra.
//   reservas a vencer, crédito a receber (a vencer/vencido), stock baixo, validades (farmácia), contas a pagar, licença.
import { query, um } from '../../db/connection';
import { isManager } from '../../middleware/auth';
import { routerCompany } from '../../middleware/tenant';
import { configFull } from '../company/defaults';
import { expireReservations } from '../reservations/reservations.routes';

const r = routerCompany();

r.get('/', async (req, res) => {
    const s = req.session;
    await expireReservations(s);
    const e = await um<any>('SELECT config, license_until, (license_until - CURRENT_DATE) AS days_license FROM companies WHERE id = $1', [
        s.eid,
    ]);
    const config = configFull(e.config);
    const warnings: {
        type: string;
        level: 'erro' | 'aviso' | 'info';
        title: string;
        text: string;
        link: string;
        phone?: string;
        products?: { id: number; name: string; stock: number; minimum: number; unidade: string }[];
    }[] = [];

    // stock esgotado ou abaixo do mínimo: aparece a TODOS (quem está a vender também ouve o bip);
    // a lista de produtos permite à interface tocar o bip só quando um produto NOVO entra na lista
    const low_items = await query<{ id: number; name: string; stock: number; minimum: number; unidade: string }>(
        `SELECT id, name, stock, min_stock AS minimum, unidade FROM products
         WHERE active AND track_stock AND (stock <= 0 OR stock <= min_stock) ORDER BY stock <= 0 DESC, name LIMIT 50`,
    );
    if (low_items.length) {
        const zero = low_items.filter((p) => p.stock <= 0);
        const names =
            low_items
                .slice(0, 3)
                .map((p) => p.name)
                .join(', ') + (low_items.length > 3 ? '…' : '');
        warnings.push({
            type: 'stock',
            level: zero.length ? 'erro' : 'aviso',
            title: zero.length
                ? `${zero.length} produto(s) sem stock${low_items.length > zero.length ? ` · ${low_items.length - zero.length} no mínimo` : ''}`
                : `${low_items.length} produto(s) no stock mínimo`,
            text: names,
            link: isManager(s) ? '/purchases' : '/sell',
            products: low_items,
        });
    }

    if (s.type === 'restaurante') {
        const p =
            await um(`SELECT COUNT(*) FILTER (WHERE status = 'novo') AS new_ones, COUNT(*) FILTER (WHERE status = 'novo' AND origin = 'online') AS online,
            COUNT(*) FILTER (WHERE status = 'pronto') AS ready FROM orders WHERE created_at > now() - interval '1 day'`);
        if (p.new_ones)
            warnings.push({
                type: 'order',
                level: 'erro',
                title: `${p.new_ones} pedido(s) novo(s)`,
                text: p.online ? `${p.online} feito(s) online pelo cliente` : 'À espera da cozinha',
                link: '/orders',
            });
        if (p.ready)
            warnings.push({
                type: 'order',
                level: 'aviso',
                title: `${p.ready} pedido(s) pronto(s)`,
                text: 'Servir / entregar ao cliente',
                link: '/orders',
            });
    }

    for (const x of await query(`SELECT id, number, customer_name, phone, expiry, (expiry - CURRENT_DATE) AS days, total - sinal AS missing
        FROM reservations WHERE status = 'ativa' AND expiry <= CURRENT_DATE + 2 ORDER BY expiry`))
        warnings.push({
            type: 'reserva',
            level: x.days <= 0 ? 'erro' : 'aviso',
            title: `Reserva nº ${x.number} · ${x.customer_name}`,
            text: x.days <= 0 ? 'Vence hoje' : `Vence em ${x.days} dia(s)`,
            link: '/reservations',
            phone: x.phone,
        });

    for (const x of await query(`SELECT cr.id, c.name, c.phone, cr.due_date, (cr.due_date - CURRENT_DATE) AS days, cr.value - cr.amount_paid AS missing
        FROM receivables cr JOIN customers c ON c.id = cr.customer_id WHERE cr.status = 'aberta' AND cr.due_date <= CURRENT_DATE + 3 ORDER BY cr.due_date LIMIT 20`))
        warnings.push({
            type: 'credito',
            level: x.days < 0 ? 'erro' : 'aviso',
            title: `Crédito · ${x.name}`,
            text: `${Number(x.missing).toFixed(2)} ${x.days < 0 ? `venceu há ${-x.days} dia(s)` : x.days === 0 ? 'vence hoje' : `vence em ${x.days} dia(s)`}`,
            link: '/finance',
            phone: x.phone,
        });

    if (isManager(s)) {
        if (s.type === 'farmacia') {
            const v = await um(
                `SELECT COUNT(*) FILTER (WHERE expiry < CURRENT_DATE) AS exp, COUNT(*) FILTER (WHERE expiry >= CURRENT_DATE AND expiry <= CURRENT_DATE + $1::int) AS almost
                FROM batches WHERE quantity > 0`,
                [config.expiry_alert_days],
            );
            if (v.exp)
                warnings.push({
                    type: 'expiry',
                    level: 'erro',
                    title: `${v.exp} lote(s) expirado(s)`,
                    text: 'Retirar da venda e abater',
                    link: '/expiries',
                });
            if (v.almost)
                warnings.push({
                    type: 'expiry',
                    level: 'aviso',
                    title: `${v.almost} lote(s) a expirar`,
                    text: `Nos próximos ${config.expiry_alert_days} dias`,
                    link: '/expiries',
                });
        }
        const pay =
            await um(`SELECT COUNT(*) AS n, COALESCE(SUM(value),0) AS total, COUNT(*) FILTER (WHERE due_date < CURRENT_DATE) AS overdue_count
            FROM payables WHERE status = 'aberta' AND due_date <= CURRENT_DATE + 3`);
        if (pay.n)
            warnings.push({
                type: 'pay',
                level: pay.overdue_count ? 'erro' : 'aviso',
                title: `${pay.n} conta(s) a pagar`,
                text: `${Number(pay.total).toFixed(2)}${pay.overdue_count ? ` · ${pay.overdue_count} vencida(s)` : ' nos próximos 3 dias'}`,
                link: '/finance',
            });
        if (e.license_until && e.days_license <= 15)
            warnings.push({
                type: 'license',
                level: e.days_license <= 3 ? 'erro' : 'aviso',
                title: e.days_license < 0 ? 'Licença terminada' : 'Licença a terminar',
                text:
                    e.days_license < 0
                        ? 'Algumas funções estão bloqueadas. Pague para desbloquear.'
                        : `Termina em ${e.days_license} dia(s). Pague para não ter funções bloqueadas.`,
                link: '/support',
            });
        const answers = await um(`SELECT COUNT(*) AS n FROM support_requests WHERE status = 'respondido'`);
        if (answers.n)
            warnings.push({
                type: 'support',
                level: 'info',
                title: `${answers.n} resposta(s) do suporte`,
                text: 'Veja em Ajuda e suporte',
                link: '/support',
            });
    }
    res.json(warnings);
});

export default r;
