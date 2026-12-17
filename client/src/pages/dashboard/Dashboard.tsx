// pages/painel/Painel.tsx — dashboard: ganhos diário/mensal/trimestral/anual, KPIs, vendas por unidade (kg, comprimidos…) e gráficos.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import CashierHome from './CashierHome';
import {
    AlertTriangle,
    ArrowDownRight,
    ArrowUpRight,
    Boxes,
    CalendarX,
    FileText,
    Minus,
    Percent,
    Receipt,
    ShoppingCart,
    Stethoscope,
    TrendingUp,
    Users,
    Wallet,
    CalendarCheck,
    HandCoins,
    Landmark,
    ClipboardCheck,
    ChefHat,
    Globe,
    HandPlatter,
    Timer,
} from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Bars, BarsH } from '@/shared/components/Charts';
import { Alert, Header, Loading, Empty } from '@/shared/components/ui';
import { useData } from '@/shared/hooks';
import { date, money, monthShort, nameMethod, qty, qtyUnit, greeting, todayIso, now, timezoneCountry } from '@/shared/utils/formatting';
import { localeCurrent, t, useLanguage } from '@/shared/i18n';
import { iconText } from '@/shared/components/Icons';

interface Gain {
    home: string;
    revenue: number;
    profit: number | null;
    margin: number | null;
    sales: number;
    ticket: number;
    previous: { revenue: number; profit: number | null; sales: number };
    variation_revenue: number;
    variation_profit: number | null;
}

const PERIODS: { k: 'dia' | 'mes' | 'trimestre' | 'ano'; name: string; compare: string }[] = [
    { k: 'dia', name: 'Hoje', compare: 'vs ontem à mesma hora' },
    { k: 'mes', name: 'Este mês', compare: 'vs mês passado (mesmos dias)' },
    { k: 'trimestre', name: 'Este trimestre', compare: 'vs trimestre anterior' },
    { k: 'ano', name: 'Este ano', compare: 'vs ano passado (até hoje)' },
];

function Variation({ v }: { v: number | null }) {
    if (v === null) return null;
    const c = v > 0.05 ? 'sobe' : v < -0.05 ? 'desce' : 'equal';
    const I = c === 'sobe' ? ArrowUpRight : c === 'desce' ? ArrowDownRight : Minus;
    return (
        <span className={`variacao ${c}`}>
            <I size={13} />
            {Math.abs(v).toLocaleString(localeCurrent(), { maximumFractionDigits: 1 })}%
        </span>
    );
}

function quarter(home: string) {
    const m = Number(home.slice(5, 7));
    return t('{q}º trim. {ano}', { q: Math.ceil(m / 3), ano: home.slice(0, 4) });
}

/**
 * Início: quem está ao caixa (operador) vê o ecrã simples do balcão; o gerente/administrador vê o painel de gestão
 * e pode passar ao ecrã do caixa (a escolha fica guardada neste aparelho). O restaurante tem o seu próprio início.
 */
export default function Dashboard() {
    const { manager, type } = useSession();
    const [modeCashRegister, setModeCashRegister] = useState(() => {
        try {
            return localStorage.getItem('inicio-caixa') === '1';
        } catch {
            return false;
        }
    });
    const change = (v: boolean) => {
        setModeCashRegister(v);
        try {
            localStorage.setItem('inicio-caixa', v ? '1' : '0');
        } catch {
            /* */
        }
    };
    if (type !== 'restaurante' && (!manager || modeCashRegister))
        return <CashierHome backDashboard={manager ? () => change(false) : undefined} />;
    return <DashboardManagement irCashRegister={type !== 'restaurante' ? () => change(true) : undefined} />;
}

function DashboardManagement({ irCashRegister }: { irCashRegister?: () => void }) {
    const { s, type, terms, manager } = useSession();
    useLanguage(); // volta a desenhar-se ao mudar de idioma
    const { data: d, erro: error, loading } = useData(() => api.get('/dashboard'), []);

    if (loading && !d) return <Loading />;
    if (error) return <Alert>{error}</Alert>;
    if (!d) return null;

    const g = d.earnings as Record<string, Gain>;
    const colorGain = 'var(--destaque)';

    const subtitle = (k: string, x: Gain) =>
        k === 'dia'
            ? date(x.home)
            : k === 'mes'
              ? `${monthShort(Number(x.home.slice(5, 7)) - 1)} ${x.home.slice(0, 4)}`
              : k === 'trimestre'
                ? quarter(x.home)
                : x.home.slice(0, 4);

    const withoutSales = g.ano.sales === 0;

    return (
        <div className="pilha" style={{ gap: 16 }}>
            <Header
                title={`${greeting()}, ${s.user.name.split(' ')[0]}`}
                sub={
                    <>
                        {now().toLocaleDateString(localeCurrent(), {
                            timeZone: timezoneCountry(),
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                        })}
                        {!manager && t(' · os números mostram só as suas vendas')}
                    </>
                }
            >
                {type === 'restaurante' ? (
                    <>
                        <Link to="/daily-menu" className="bt">
                            ⭐ {t('Menu do dia')}
                        </Link>
                        <Link to="/orders" className="bt pri">
                            <ClipboardCheck size={16} />
                            {t('Pedidos')}
                        </Link>
                    </>
                ) : (
                    <>
                        {irCashRegister && (
                            <button className="bt" onClick={irCashRegister}>
                                {t('Ecrã do caixa')}
                            </button>
                        )}
                        <Link to="/sell" className="bt pri">
                            <ShoppingCart size={16} />
                            {t(terms.sell)}
                        </Link>
                    </>
                )}
            </Header>

            {withoutSales && (
                <Alert type="info">
                    {t('Ainda não há vendas.')}{' '}
                    {t(
                        type === 'farmacia'
                            ? 'Comece por registar os medicamentos (com lote e validade), abra o caixa e depois faça a primeira venda.'
                            : type === 'ferragem'
                              ? 'Comece por registar os materiais (ao kg, metro, saco…), abra o caixa e depois faça a primeira venda.'
                              : type === 'restaurante'
                                ? 'Comece por registar os pratos e bebidas no Cardápio (com ícone e preço), defina o Menu do dia, abra o caixa e depois registe o primeiro pedido em Pedidos.'
                                : 'Comece por registar os produtos (à unidade, caixa, fardo…), abra o caixa e depois faça a primeira venda.',
                    )}
                </Alert>
            )}

            {/* ------------------------------------------------ restaurante: pedidos de hoje */}
            {type === 'restaurante' && d.restaurante && (
                <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)' }}>
                    <div className="grade g3" style={{ alignContent: 'start' }}>
                        <Kpi
                            icon={<ClipboardCheck size={19} />}
                            class_name="highlight"
                            value={`${d.restaurante.orders_today}`}
                            label={t('Pedidos hoje · {valor}', { valor: money(d.restaurante.value_today) })}
                            to="/orders"
                        />
                        <Kpi
                            icon={<Globe size={19} />}
                            class_name="info"
                            value={`${d.restaurante.online_today}`}
                            label={t('Feitos online pelos clientes')}
                            to="/orders"
                        />
                        <Kpi
                            icon={<Receipt size={19} />}
                            value={money(d.restaurante.ticket_average)}
                            label={t('Valor médio por pedido (hoje)')}
                        />
                        <Kpi
                            icon={<AlertTriangle size={19} />}
                            class_name={d.restaurante.new_ones ? 'erro' : ''}
                            value={`${d.restaurante.new_ones}`}
                            label={t('Novos · à espera da cozinha')}
                            to="/kitchen"
                        />
                        <Kpi
                            icon={<ChefHat size={19} />}
                            class_name={d.restaurante.at_preparation ? 'aviso' : ''}
                            value={`${d.restaurante.at_preparation}`}
                            label={t('Em preparação')}
                            to="/kitchen"
                        />
                        <Kpi
                            icon={<HandPlatter size={19} />}
                            class_name={d.restaurante.ready ? 'aviso' : ''}
                            value={`${d.restaurante.ready}`}
                            label={t('Prontos para servir')}
                            to="/orders"
                        />
                        <Kpi
                            icon={<Wallet size={19} />}
                            class_name={d.restaurante.by_charge ? 'erro' : ''}
                            value={`${d.restaurante.by_charge}`}
                            label={t('Entregues por cobrar')}
                            to="/orders"
                        />
                        <Kpi
                            icon={<Timer size={19} />}
                            value={`${Math.round(d.restaurante.minutes_average)} min`}
                            label={t('Tempo médio até ficar pronto')}
                        />
                    </div>
                    <div className="cartao">
                        <div className="cartao-titulo">
                            <h2>{t('Pratos mais pedidos hoje')}</h2>
                        </div>
                        {d.restaurante.dishes_today.length ? (
                            <BarsH
                                items={d.restaurante.dishes_today.map((p: any) => ({
                                    name: `${iconText(p.icon)} ${p.name}`.trim(),
                                    value: Number(p.qty),
                                    extra: money(p.total),
                                }))}
                                formatting={(v: number) => `${qty(v)}×`}
                            />
                        ) : (
                            <Empty text={t('Ainda sem pedidos hoje.')} />
                        )}
                    </div>
                </div>
            )}

            {/* ------------------------------------------------ ganhos por período */}
            <div className="grade g4">
                {PERIODS.map(({ k, name, compare }) => {
                    const x = g[k];
                    return (
                        <div key={k} className={`cartao ganho ${k === 'dia' ? '' : ''}`}>
                            <div className="rotulo">
                                <span>{t(name)}</span>
                                <span className="fraco" style={{ textTransform: 'none', letterSpacing: 0 }}>
                                    {subtitle(k, x)}
                                </span>
                            </div>
                            <div className="valor num">{money(x.revenue)}</div>
                            <div className="linha" title={t('Antes: {valor}', { valor: money(x.previous.revenue) })}>
                                <Variation v={x.variation_revenue} />
                                <span className="fraco">{t(compare)}</span>
                            </div>
                            <div className="sub">
                                {x.profit !== null && (
                                    <span>
                                        {t('Ganho')}{' '}
                                        <b className="num" style={{ color: x.profit >= 0 ? 'var(--ok)' : 'var(--erro)' }}>
                                            {money(x.profit)}
                                        </b>
                                    </span>
                                )}
                                {x.margin !== null && (
                                    <span>
                                        {t('Margem')} <b>{x.margin.toLocaleString(localeCurrent(), { maximumFractionDigits: 1 })}%</b>
                                    </span>
                                )}
                                <span>
                                    {t('Vendas')} <b>{x.sales}</b>
                                </span>
                                <span>
                                    {t('Ticket')} <b className="num">{money(x.ticket)}</b>
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* ------------------------------------------------ KPIs */}
            <div className="grade g4">
                <Kpi icon={<Receipt size={19} />} value={money(g.mes.ticket)} label={t('Ticket médio do mês')} />
                {manager && (
                    <Kpi
                        icon={<Percent size={19} />}
                        class_name="highlight"
                        value={`${(g.mes.margin ?? 0).toLocaleString(localeCurrent(), { maximumFractionDigits: 1 })}%`}
                        label={t('Margem de lucro do mês')}
                    />
                )}
                <Kpi
                    icon={<Users size={19} />}
                    class_name="info"
                    value={`${d.customers.total}`}
                    label={t('Clientes · {novos} novos · {compraram} compraram este mês', {
                        novos: d.customers.new_this_month,
                        compraram: d.customers.bought_this_month,
                    })}
                />
                {d.stock && (
                    <Kpi
                        icon={<Wallet size={19} />}
                        value={money(d.stock.cost_value)}
                        label={t('Valor do stock (custo) · {n} {produtos}', {
                            n: d.stock.products,
                            produtos: t(terms.products).toLowerCase(),
                        })}
                    />
                )}
                {d.stock && (
                    <Kpi
                        icon={<Boxes size={19} />}
                        class_name={d.stock.low ? 'aviso' : ''}
                        value={`${d.stock.low}`}
                        label={t('Com stock no mínimo')}
                        to="/products"
                    />
                )}
                {type === 'farmacia' && d.farmacia && (
                    <>
                        <Kpi
                            icon={<CalendarX size={19} />}
                            class_name={d.farmacia.expired_batches ? 'erro' : ''}
                            value={t('{n} lotes', { n: d.farmacia.expired_batches })}
                            label={t('Expirados · {valor} parados', { valor: money(d.farmacia.expired_value) })}
                            to="/expiries"
                        />
                        <Kpi
                            icon={<AlertTriangle size={19} />}
                            class_name={d.farmacia.expiring_batches ? 'aviso' : ''}
                            value={t('{n} lotes', { n: d.farmacia.expiring_batches })}
                            label={t('Expiram em {dias} dias · {valor}', {
                                dias: d.farmacia.alert_days,
                                valor: money(d.farmacia.expiring_value),
                            })}
                            to="/expiries"
                        />
                        <Kpi
                            icon={<Stethoscope size={19} />}
                            class_name="info"
                            value={`${d.farmacia.prescriptions_this_month}`}
                            label={t('Vendas com receita médica este mês')}
                        />
                    </>
                )}
                {type !== 'farmacia' && type !== 'restaurante' && d.quotes && (
                    <>
                        <Kpi
                            icon={<FileText size={19} />}
                            class_name="info"
                            value={`${d.quotes.open_quotes}`}
                            label={t('Cotações em aberto · {valor}', { valor: money(d.quotes.quotes_value) })}
                            to="/quotes"
                        />
                        <Kpi
                            icon={<TrendingUp size={19} />}
                            class_name="highlight"
                            value={`${d.quotes.conversion_rate.toLocaleString(localeCurrent(), { maximumFractionDigits: 1 })}%`}
                            label={t('Cotações → venda este mês ({a} de {b})', {
                                a: d.quotes.converted_this_month,
                                b: d.quotes.quotes_this_month,
                            })}
                        />
                    </>
                )}
                {d.operation && (
                    <>
                        {type !== 'restaurante' && (
                            <Kpi
                                icon={<CalendarCheck size={19} />}
                                class_name="info"
                                value={`${d.operation.active_reservations}`}
                                label={t('Reservas activas · {valor} por receber', { valor: money(d.operation.reservations_to_collect) })}
                                to="/reservations"
                            />
                        )}
                        {d.operation.open_receivables !== null && (
                            <Kpi
                                icon={<HandCoins size={19} />}
                                class_name={d.operation.overdue_receivables ? 'erro' : 'aviso'}
                                value={money(d.operation.open_receivables)}
                                label={
                                    t('Crédito a receber') +
                                    (d.operation.overdue_receivables
                                        ? t(' · {valor} vencido', { valor: money(d.operation.overdue_receivables) })
                                        : '')
                                }
                                to="/finance"
                            />
                        )}
                        {d.operation.payables_this_week !== null && (
                            <Kpi
                                icon={<Landmark size={19} />}
                                value={money(d.operation.payables_this_week)}
                                label={t('A pagar nos próximos 7 dias')}
                                to="/finance"
                            />
                        )}
                        <Kpi
                            icon={<Wallet size={19} />}
                            class_name={d.operation.my_cash_register ? '' : 'aviso'}
                            value={d.operation.my_cash_register ? t('Aberto') : t('Fechado')}
                            label={t('O meu caixa')}
                            to="/cash-register"
                        />
                    </>
                )}
            </div>

            {/* ------------------------------------------------ gráficos */}
            <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)' }}>
                <div className="cartao">
                    <h2>{t('Últimos 30 dias')}</h2>
                    <Bars
                        labelsEach={5}
                        points={d.days.map((x: any) => ({
                            label: date(x.day).slice(0, 5),
                            hint: t('{data} · {n} vendas', { data: date(x.day), n: x.sales }),
                            values: manager ? [x.revenue, x.profit] : [x.revenue],
                        }))}
                        series={
                            manager
                                ? [
                                      { name: t('Faturação'), color: 'var(--pri)' },
                                      { name: t('Ganho'), color: colorGain },
                                  ]
                                : [{ name: t('Faturação'), color: 'var(--pri)' }]
                        }
                    />
                </div>
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>{t('Vendido por unidade')}</h2>
                        <span className="fraco">{t('este mês')}</span>
                    </div>
                    <p className="fraco" style={{ marginBottom: 10 }}>
                        {t(
                            type === 'farmacia'
                                ? 'Comprimidos, cápsulas, caixas, frascos…'
                                : type === 'ferragem'
                                  ? 'Quilos, metros, sacos, unidades…'
                                  : type === 'restaurante'
                                    ? 'Pratos, doses, copos, garrafas…'
                                    : 'Unidades, caixas, fardos, quilos…',
                        )}
                    </p>
                    {d.units.length ? (
                        <div className="unidades">
                            {d.units.map((u: any) => (
                                <div className="unidade" key={u.unidade}>
                                    <span className="u">{u.unidade}</span>
                                    <b className="num">{qty(u.quantity)}</b>
                                    <small className="num">
                                        {money(u.total)} · {u.products} {t(u.products === 1 ? 'product' : 'products')}
                                    </small>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <Empty text={t('Sem vendas este mês.')} />
                    )}
                </div>
            </div>

            <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.7fr) minmax(0, 1fr)' }}>
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>{t('Meses de {ano}', { ano: Number(todayIso().slice(0, 4)) })}</h2>
                    </div>
                    <Bars
                        points={d.months.map((x: any) => ({
                            label: monthShort(Number(x.month.slice(5, 7)) - 1),
                            hint: t('{data} · {n} vendas', { data: monthShort(Number(x.month.slice(5, 7)) - 1), n: x.sales }),
                            values: manager ? [x.revenue, x.profit] : [x.revenue],
                        }))}
                        series={
                            manager
                                ? [
                                      { name: t('Faturação'), color: 'var(--pri)' },
                                      { name: t('Ganho'), color: colorGain },
                                  ]
                                : [{ name: t('Faturação'), color: 'var(--pri)' }]
                        }
                    />
                </div>
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>{t('Mais vendidos')}</h2>
                        <span className="fraco">{t('este mês')}</span>
                    </div>
                    {d.top.length ? (
                        <BarsH items={d.top.map((t: any) => ({ name: t.name, value: t.total, extra: qtyUnit(t.quantity, t.unidade) }))} />
                    ) : (
                        <Empty text={t('Sem vendas este mês.')} />
                    )}
                </div>
            </div>

            <div className="grade g3">
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>{t('Formas de pagamento')}</h2>
                        <span className="fraco">{t('este mês')}</span>
                    </div>
                    {d.methods.length ? (
                        <BarsH
                            items={d.methods.map((f: any) => ({ name: nameMethod(f.method), value: f.total, color: 'var(--destaque)' }))}
                        />
                    ) : (
                        <Empty text={t('Sem dados.')} />
                    )}
                </div>
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>{t('Por categoria')}</h2>
                        <span className="fraco">{t('este mês')}</span>
                    </div>
                    {d.categories.length ? (
                        <BarsH items={d.categories.map((c: any) => ({ name: c.name, value: c.total, color: c.color }))} />
                    ) : (
                        <Empty text={t('Sem dados.')} />
                    )}
                </div>
                {manager && d.sellers.length > 0 ? (
                    <div className="cartao">
                        <div className="cartao-titulo">
                            <h2>{t('Vendedores')}</h2>
                            <span className="fraco">{t('este mês')}</span>
                        </div>
                        <BarsH
                            items={d.sellers.map((v: any) => ({ name: v.name, value: v.total, extra: t('{n} vendas', { n: v.sales }) }))}
                        />
                    </div>
                ) : (
                    <ListStock items={d.low_stock} />
                )}
            </div>

            {(manager || type === 'farmacia') && (
                <div className="grade g2">
                    {manager && d.sellers.length > 0 && <ListStock items={d.low_stock} />}
                    {type === 'farmacia' && d.farmacia && (
                        <div className="cartao">
                            <div className="cartao-titulo">
                                <h2>{t('Validades a vigiar')}</h2>
                                <Link to="/expiries" className="bt p">
                                    {t('Ver todos')}
                                </Link>
                            </div>
                            {d.farmacia.upcoming_expiries.length ? (
                                <ul className="lista-simples">
                                    {d.farmacia.upcoming_expiries.map((l: any) => (
                                        <li key={l.id}>
                                            <span>
                                                {l.name}{' '}
                                                <span className="fraco">
                                                    · {t('lote {n}', { n: l.number })} · {qtyUnit(l.quantity, l.unidade)}
                                                </span>
                                            </span>
                                            <span className={`tag ${l.days < 0 ? 'erro' : 'aviso'}`}>
                                                {l.days < 0 ? t('expirou {data}', { data: date(l.expiry) }) : t('{n} dias', { n: l.days })}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <Empty text={t('Nenhum lote perto da validade.')} />
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function Kpi({
    icon,
    value,
    label,
    class_name = '',
    to,
}: {
    icon: React.ReactNode;
    value: string;
    label: string;
    class_name?: string;
    to?: string;
}) {
    const body = (
        <div className="cartao kpi" style={to ? { cursor: 'pointer' } : undefined}>
            <div className={`kpi-icone ${class_name}`}>{icon}</div>
            <div style={{ minWidth: 0 }}>
                <b className="num">{value}</b>
                <span>{label}</span>
            </div>
        </div>
    );
    return to ? (
        <Link to={to} style={{ textDecoration: 'none', color: 'inherit' }}>
            {body}
        </Link>
    ) : (
        body
    );
}

function ListStock({ items }: { items: any[] }) {
    return (
        <div className="cartao">
            <div className="cartao-titulo">
                <h2>{t('Stock no mínimo')}</h2>
            </div>
            {items.length ? (
                <ul className="lista-simples">
                    {items.map((p) => (
                        <li key={p.id}>
                            <span>{p.name}</span>
                            <span className={`tag ${p.stock <= 0 ? 'erro' : 'aviso'}`}>
                                {qtyUnit(p.stock, p.unidade)} / {t('mín.')} {qty(p.min_stock)}
                            </span>
                        </li>
                    ))}
                </ul>
            ) : (
                <Empty text={t('Tudo com stock suficiente.')} />
            )}
        </div>
    );
}
