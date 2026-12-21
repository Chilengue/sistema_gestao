// pages/dashboard/Dashboard.tsx — dashboard: daily/monthly/quarterly/yearly earnings, KPIs, sales per unit (kg, tablets…) and charts.
import { Link } from 'react-router-dom';
import {
    AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, CalendarX, FileText, Minus, Percent, Receipt,
    ShoppingCart, Stethoscope, TrendingUp, Users, Wallet, CalendarCheck, HandCoins, Landmark, ClipboardCheck, ChefHat, Globe, HandPlatter, Timer,
} from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { BarChart, HorizontalBarChart } from '@/shared/components/Charts';
import { Alert, Header, Loading, Empty } from '@/shared/components/ui';
import { useData } from '@/shared/hooks';
import { date, money, shortMonth, methodName, qty, qtyUnit, greeting } from '@/shared/utils/format';
import { currentLocale, t, useLanguage } from '@/shared/i18n';
import { textIcon } from '@/shared/components/Icons';

interface Gain {
    start: string; revenue: number; profit: number | null; margin: number | null; sales: number; ticket: number;
    previous: { revenue: number; profit: number | null; sales: number }; revenue_change: number; profit_change: number | null;
}

const PERIODS: { k: 'day' | 'month' | 'quarter' | 'year'; name: string; compare: string }[] = [
    { k: 'day', name: 'Hoje', compare: 'vs ontem à mesma hora' },
    { k: 'month', name: 'Este mês', compare: 'vs mês passado (mesmos dias)' },
    { k: 'quarter', name: 'Este trimestre', compare: 'vs trimestre anterior' },
    { k: 'year', name: 'Este ano', compare: 'vs ano passado (até hoje)' },
];

function Change({ v }: { v: number | null }) {
    if (v === null) return null;
    const c = v > 0.05 ? 'sobe' : v < -0.05 ? 'desce' : 'igual';
    const I = c === 'sobe' ? ArrowUpRight : c === 'desce' ? ArrowDownRight : Minus;
    return <span className={`variacao ${c}`}><I size={13} />{Math.abs(v).toLocaleString(currentLocale(), { maximumFractionDigits: 1 })}%</span>;
}

function quarter(start: string) {
    const m = Number(start.slice(5, 7));
    return t('{q}º trim. {year}', { q: Math.ceil(m / 3), year: start.slice(0, 4) });
}

export default function Dashboard() {
    const { s, type, terms, manager } = useSession();
    useLanguage();   // re-renders when the language changes
    const { data: d, error, loading } = useData(() => api.get('/dashboard'), []);

    if (loading && !d) return <Loading />;
    if (error) return <Alert>{error}</Alert>;
    if (!d) return null;

    const g = d.earnings as Record<string, Gain>;
    const gainColor = 'var(--destaque)';

    const subtitle = (k: string, x: Gain) =>
        k === 'day' ? date(x.start) : k === 'month' ? `${shortMonth(Number(x.start.slice(5, 7)) - 1)} ${x.start.slice(0, 4)}` : k === 'quarter' ? quarter(x.start) : x.start.slice(0, 4);

    const withoutSales = g.year.sales === 0;

    return (
        <div className="pilha" style={{ gap: 16 }}>
            <Header title={`${greeting()}, ${s.user.name.split(' ')[0]}`}
                sub={<>{new Date().toLocaleDateString(currentLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{!manager && t(' · os números mostram só as suas vendas')}</>}>
                {type === 'restaurant'
                    ? <><Link to="/daily-menu" className="bt">⭐ {t('Menu do dia')}</Link><Link to="/orders" className="bt pri"><ClipboardCheck size={16} />{t('Pedidos')}</Link></>
                    : <Link to="/sell" className="bt pri"><ShoppingCart size={16} />{t(terms.sell)}</Link>}
            </Header>

            {withoutSales && (
                <Alert type="info">
                    {t('Ainda não há vendas.')}{' '}
                    {t(type === 'pharmacy' ? 'Comece por registar os medicamentos (com lote e validade), abra o caixa e depois faça a primeira venda.'
                        : type === 'hardware' ? 'Comece por registar os materiais (ao kg, metro, saco…), abra o caixa e depois faça a primeira venda.'
                        : type === 'restaurant' ? 'Comece por registar os pratos e bebidas no Cardápio (com ícone e preço), defina o Menu do dia, abra o caixa e depois registe o primeiro pedido em Pedidos.'
                        : 'Comece por registar os produtos (à unidade, caixa, fardo…), abra o caixa e depois faça a primeira venda.')}
                </Alert>
            )}

            {/* ------------------------------------------------ restaurant: today's orders */}
            {type === 'restaurant' && d.restaurant && (
                <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)' }}>
                    <div className="grade g3" style={{ alignContent: 'start' }}>
                        <Kpi icon={<ClipboardCheck size={19} />} tone="destaque" value={`${d.restaurant.orders_today}`} label={t('Pedidos hoje · {amount}', { amount: money(d.restaurant.amount_today) })} to="/orders" />
                        <Kpi icon={<Globe size={19} />} tone="info" value={`${d.restaurant.online_today}`} label={t('Feitos online pelos clientes')} to="/orders" />
                        <Kpi icon={<Receipt size={19} />} value={money(d.restaurant.average_ticket)} label={t('Valor médio por pedido (hoje)')} />
                        <Kpi icon={<AlertTriangle size={19} />} tone={d.restaurant.ordered ? 'erro' : ''} value={`${d.restaurant.ordered}`} label={t('Novos · à espera da cozinha')} to="/kitchen" />
                        <Kpi icon={<ChefHat size={19} />} tone={d.restaurant.in_preparation ? 'aviso' : ''} value={`${d.restaurant.in_preparation}`} label={t('Em preparação')} to="/kitchen" />
                        <Kpi icon={<HandPlatter size={19} />} tone={d.restaurant.ready ? 'aviso' : ''} value={`${d.restaurant.ready}`} label={t('Prontos para servir')} to="/orders" />
                        <Kpi icon={<Wallet size={19} />} tone={d.restaurant.uncollected ? 'erro' : ''} value={`${d.restaurant.uncollected}`} label={t('Entregues por cobrar')} to="/orders" />
                        <Kpi icon={<Timer size={19} />} value={`${Math.round(d.restaurant.average_minutes)} min`} label={t('Tempo médio até ficar pronto')} />
                    </div>
                    <div className="cartao">
                        <div className="cartao-titulo"><h2>{t('Pratos mais pedidos hoje')}</h2></div>
                        {d.restaurant.dishes_today.length
                            ? <HorizontalBarChart items={d.restaurant.dishes_today.map((p: any) => ({ name: `${textIcon(p.icon)} ${p.name}`.trim(), amount: Number(p.qty), extra: money(p.total) }))} format={(v: number) => `${qty(v)}×`} />
                            : <Empty text={t('Ainda sem pedidos hoje.')} />}
                    </div>
                </div>
            )}

            {/* ------------------------------------------------ earnings per period */}
            <div className="grade g4">
                {PERIODS.map(({ k, name, compare }) => {
                    const x = g[k];
                    return (
                        <div key={k} className={`cartao ganho ${k === 'day' ? '' : ''}`}>
                            <div className="rotulo"><span>{t(name)}</span><span className="fraco" style={{ textTransform: 'none', letterSpacing: 0 }}>{subtitle(k, x)}</span></div>
                            <div className="valor num">{money(x.revenue)}</div>
                            <div className="linha" title={t('Antes: {amount}', { amount: money(x.previous.revenue) })}>
                                <Change v={x.revenue_change} /><span className="fraco">{t(compare)}</span>
                            </div>
                            <div className="sub">
                                {x.profit !== null && (
                                    <span>{t('Ganho')} <b className="num" style={{ color: x.profit >= 0 ? 'var(--ok)' : 'var(--erro)' }}>{money(x.profit)}</b></span>
                                )}
                                {x.margin !== null && <span>{t('Margem')} <b>{x.margin.toLocaleString(currentLocale(), { maximumFractionDigits: 1 })}%</b></span>}
                                <span>{t('Vendas')} <b>{x.sales}</b></span>
                                <span>{t('Ticket')} <b className="num">{money(x.ticket)}</b></span>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* ------------------------------------------------ KPIs */}
            <div className="grade g4">
                <Kpi icon={<Receipt size={19} />} value={money(g.month.ticket)} label={t('Ticket médio do mês')} />
                {manager && <Kpi icon={<Percent size={19} />} tone="destaque" value={`${(g.month.margin ?? 0).toLocaleString(currentLocale(), { maximumFractionDigits: 1 })}%`} label={t('Margem de lucro do mês')} />}
                <Kpi icon={<Users size={19} />} tone="info" value={`${d.customers.total}`} label={t('Clientes · {newCount} novos · {bought} compraram este mês', { newCount: d.customers.new_this_month, bought: d.customers.bought_this_month })} />
                {d.stock && <Kpi icon={<Wallet size={19} />} value={money(d.stock.cost_value)} label={t('Valor do stock (custo) · {n} {products}', { n: d.stock.products, products: t(terms.products).toLowerCase() })} />}
                {d.stock && <Kpi icon={<Boxes size={19} />} tone={d.stock.low ? 'aviso' : ''} value={`${d.stock.low}`} label={t('Com stock no mínimo')} to="/products" />}
                {type === 'pharmacy' && d.pharmacy && <>
                    <Kpi icon={<CalendarX size={19} />} tone={d.pharmacy.expired_batches ? 'erro' : ''} value={t('{n} lotes', { n: d.pharmacy.expired_batches })}
                         label={t('Expirados · {amount} parados', { amount: money(d.pharmacy.amount_expired) })} to="/expiries" />
                    <Kpi icon={<AlertTriangle size={19} />} tone={d.pharmacy.batches_expiring ? 'aviso' : ''} value={t('{n} lotes', { n: d.pharmacy.batches_expiring })}
                         label={t('Expiram em {days} dias · {amount}', { days: d.pharmacy.days_alert, amount: money(d.pharmacy.amount_expiring) })} to="/expiries" />
                    <Kpi icon={<Stethoscope size={19} />} tone="info" value={`${d.pharmacy.prescriptions_month}`} label={t('Vendas com receita médica este mês')} />
                </>}
                {type !== 'pharmacy' && type !== 'restaurant' && d.quotes && <>
                    <Kpi icon={<FileText size={19} />} tone="info" value={`${d.quotes.open_quotes}`} label={t('Cotações em aberto · {amount}', { amount: money(d.quotes.open_quotes_value) })} to="/quotes" />
                    <Kpi icon={<TrendingUp size={19} />} tone="destaque" value={`${d.quotes.conversion_rate.toLocaleString(currentLocale(), { maximumFractionDigits: 1 })}%`}
                         label={t('Cotações → venda este mês ({a} de {b})', { a: d.quotes.converted_this_month, b: d.quotes.quotes_this_month })} />
                </>}
                {d.operations && <>
                    {type !== 'restaurant' && <Kpi icon={<CalendarCheck size={19} />} tone="info" value={`${d.operations.active_reservations}`} label={t('Reservas activas · {amount} por receber', { amount: money(d.operations.reservations_outstanding) })} to="/reservations" />}
                    {d.operations.receivable_open !== null && <Kpi icon={<HandCoins size={19} />} tone={d.operations.receivable_overdue ? 'erro' : 'aviso'} value={money(d.operations.receivable_open)}
                        label={t('Crédito a receber') + (d.operations.receivable_overdue ? t(' · {amount} vencido', { amount: money(d.operations.receivable_overdue) }) : '')} to="/finance" />}
                    {d.operations.payable_this_week !== null && <Kpi icon={<Landmark size={19} />} value={money(d.operations.payable_this_week)} label={t('A pagar nos próximos 7 dias')} to="/finance" />}
                    <Kpi icon={<Wallet size={19} />} tone={d.operations.my_cash_register ? '' : 'aviso'} value={d.operations.my_cash_register ? t('Aberto') : t('Fechado')} label={t('O meu caixa')} to="/cash-register" />
                </>}
            </div>

            {/* ------------------------------------------------ charts */}
            <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)' }}>
                <div className="cartao">
                    <h2>{t('Últimos 30 dias')}</h2>
                    <BarChart labelsEach={5}
                        points={d.days.map((x: any) => ({ label: date(x.day).slice(0, 5), hint: t('{date} · {n} vendas', { date: date(x.day), n: x.sales }), amounts: manager ? [x.revenue, x.profit] : [x.revenue] }))}
                        series={manager ? [{ name: t('Faturação'), color: 'var(--pri)' }, { name: t('Ganho'), color: gainColor }] : [{ name: t('Faturação'), color: 'var(--pri)' }]} />
                </div>
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>{t('Vendido por unidade')}</h2><span className="fraco">{t('este mês')}</span>
                    </div>
                    <p className="fraco" style={{ marginBottom: 10 }}>
                        {t(type === 'pharmacy' ? 'Comprimidos, cápsulas, caixas, frascos…' : type === 'hardware' ? 'Quilos, metros, sacos, unidades…' : type === 'restaurant' ? 'Pratos, doses, copos, garrafas…' : 'Unidades, caixas, fardos, quilos…')}
                    </p>
                    {d.units.length ? (
                        <div className="unidades">
                            {d.units.map((u: any) => (
                                <div className="unidade" key={u.unit}>
                                    <span className="u">{u.unit}</span>
                                    <b className="num">{qty(u.quantity)}</b>
                                    <small className="num">{money(u.total)} · {u.products} {t(u.products === 1 ? 'product' : 'products')}</small>
                                </div>
                            ))}
                        </div>
                    ) : <Empty text={t('Sem vendas este mês.')} />}
                </div>
            </div>

            <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)' }}>
                <div className="cartao">
                    <div className="cartao-titulo"><h2>{t('Meses de {year}', { year: new Date().getFullYear() })}</h2></div>
                    <BarChart
                        points={d.months.map((x: any) => ({ label: shortMonth(Number(x.month.slice(5, 7)) - 1), hint: t('{date} · {n} vendas', { date: shortMonth(Number(x.month.slice(5, 7)) - 1), n: x.sales }), amounts: manager ? [x.revenue, x.profit] : [x.revenue] }))}
                        series={manager ? [{ name: t('Faturação'), color: 'var(--pri)' }, { name: t('Ganho'), color: gainColor }] : [{ name: t('Faturação'), color: 'var(--pri)' }]} />
                </div>
                <div className="cartao">
                    <div className="cartao-titulo"><h2>{t('Mais vendidos')}</h2><span className="fraco">{t('este mês')}</span></div>
                    {d.top.length ? <HorizontalBarChart items={d.top.map((t: any) => ({ name: t.name, amount: t.total, extra: qtyUnit(t.quantity, t.unit) }))} />
                        : <Empty text={t('Sem vendas este mês.')} />}
                </div>
            </div>

            <div className="grade g3">
                <div className="cartao">
                    <div className="cartao-titulo"><h2>{t('Formas de pagamento')}</h2><span className="fraco">{t('este mês')}</span></div>
                    {d.methods.length ? <HorizontalBarChart items={d.methods.map((f: any) => ({ name: methodName(f.method), amount: f.total, color: 'var(--destaque)' }))} /> : <Empty text={t('Sem dados.')} />}
                </div>
                <div className="cartao">
                    <div className="cartao-titulo"><h2>{t('Por categoria')}</h2><span className="fraco">{t('este mês')}</span></div>
                    {d.categories.length ? <HorizontalBarChart items={d.categories.map((c: any) => ({ name: c.name, amount: c.total, color: c.color }))} /> : <Empty text={t('Sem dados.')} />}
                </div>
                {manager && d.sellers.length > 0 ? (
                    <div className="cartao">
                        <div className="cartao-titulo"><h2>{t('Vendedores')}</h2><span className="fraco">{t('este mês')}</span></div>
                        <HorizontalBarChart items={d.sellers.map((v: any) => ({ name: v.name, amount: v.total, extra: t('{n} vendas', { n: v.sales }) }))} />
                    </div>
                ) : (
                    <StockList items={d.low_stock} />
                )}
            </div>

            {(manager || type === 'pharmacy') && (
                <div className="grade g2">
                    {manager && d.sellers.length > 0 && <StockList items={d.low_stock} />}
                    {type === 'pharmacy' && d.pharmacy && (
                        <div className="cartao">
                            <div className="cartao-titulo"><h2>{t('Validades a vigiar')}</h2><Link to="/expiries" className="bt p">{t('Ver todos')}</Link></div>
                            {d.pharmacy.next_expiries.length ? (
                                <ul className="lista-simples">
                                    {d.pharmacy.next_expiries.map((l: any) => (
                                        <li key={l.id}>
                                            <span>{l.name} <span className="fraco">· {t('lote {n}', { n: l.number })} · {qtyUnit(l.quantity, l.unit)}</span></span>
                                            <span className={`tag ${l.days < 0 ? 'erro' : 'aviso'}`}>{l.days < 0 ? t('expirou {date}', { date: date(l.valid_until) }) : t('{n} dias', { n: l.days })}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : <Empty text={t('Nenhum lote perto da validade.')} />}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function Kpi({ icon, value, label, tone = '', to }: { icon: React.ReactNode; value: string; label: string; tone?: string; to?: string }) {
    const body = (
        <div className="cartao kpi" style={to ? { cursor: 'pointer' } : undefined}>
            <div className={`kpi-icone ${tone}`}>{icon}</div>
            <div style={{ minWidth: 0 }}><b className="num">{value}</b><span>{label}</span></div>
        </div>
    );
    return to ? <Link to={to} style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : body;
}

function StockList({ items }: { items: any[] }) {
    return (
        <div className="cartao">
            <div className="cartao-titulo"><h2>{t('Stock no mínimo')}</h2></div>
            {items.length ? (
                <ul className="lista-simples">
                    {items.map((p) => (
                        <li key={p.id}>
                            <span>{p.name}</span>
                            <span className={`tag ${p.stock <= 0 ? 'erro' : 'aviso'}`}>{qtyUnit(p.stock, p.unit)} / {t('mín.')} {qty(p.min_stock)}</span>
                        </li>
                    ))}
                </ul>
            ) : <Empty text={t('Tudo com stock suficiente.')} />}
        </div>
    );
}
