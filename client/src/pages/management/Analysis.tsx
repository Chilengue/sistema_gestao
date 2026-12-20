// pages/management/Analysis.tsx — análise de vendas: mais vendidos, nunca vendidos, parados, categorias, horas de movimento,
// o que se leva junto e recomendações. Os números vêm prontos do servidor (modules/reports/analysis.service.ts).
import { useState, type ReactNode } from 'react';
import {
    AlertTriangle,
    ArrowDownRight,
    ArrowUpRight,
    CalendarX,
    Clock,
    Download,
    Lightbulb,
    Link2,
    Minus,
    PackagePlus,
    PackageX,
    Percent,
    Star,
    TrendingDown,
} from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import BlockedFeature from '@/shared/components/BlockedFeature';
import { Bars, BarsH, HeatWeek } from '@/shared/components/Charts';
import { Alert, Empty, Entry, Header, Loading, Segments } from '@/shared/components/ui';
import { useData } from '@/shared/hooks';
import { localeCurrent, t } from '@/shared/i18n';
import { exportDataCsv, formattingCell, type Rel } from '@/shared/utils/print';
import { date, money, monthShort, qtyUnit, todayIso, todayMoreIso } from '@/shared/utils/formatting';

type Metric = 'total' | 'quantity' | 'profit' | 'times';
type Tab = 'sold' | 'low' | 'never' | 'idle' | 'rising' | 'falling';
type Period = '7' | '30' | 'month' | '90' | 'year' | 'other';

const WEEKDAYS = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const percent = (n: number) => `${n.toLocaleString(localeCurrent(), { maximumFractionDigits: 1 })}%`;

function range(p: Period): [string, string] {
    const today = todayIso();
    if (p === 'month') return [today.slice(0, 8) + '01', today];
    if (p === 'year') return [today.slice(0, 4) + '-01-01', today];
    return [todayMoreIso(1 - Number(p)), today];
}

/** Colunas de cada lista: só o que ajuda a decidir. */
const COLUMNS: Record<Tab, Rel['columns']> = (() => {
    const c = (k: string, label: string, type: string) => ({ k, label, type });
    const name = c('name', 'Produto', 'text');
    const category = c('category', 'Categoria', 'text');
    const unit = c('unidade', 'Unid.', 'text');
    const sold = [
        name,
        category,
        c('times', 'Nº de vendas', 'whole'),
        c('quantity', 'Quantidade', 'qty'),
        unit,
        c('total', 'Faturação', 'money'),
        c('profit', 'Ganho', 'money'),
        c('margin', 'Margem', 'pct'),
    ];
    const stopped = [c('stock', 'Stock', 'qty'), unit, c('stuck', 'Dinheiro parado', 'money')];
    const moved = [
        name,
        category,
        c('previous', 'Antes', 'money'),
        c('total', 'Agora', 'money'),
        c('change', 'Diferença', 'money'),
        c('stock', 'Stock', 'qty'),
        unit,
    ];
    return {
        sold,
        low: sold,
        never: [name, category, c('created', 'Registado em', 'date'), ...stopped],
        idle: [name, category, c('last_sale', 'Última venda', 'date'), ...stopped],
        rising: moved,
        falling: moved,
    };
})();
const isRight = (type: string) => ['money', 'qty', 'whole', 'pct'].includes(type);

export default function Analysis() {
    const { type, s: session } = useSession();
    const restaurant = type === 'restaurante';
    const blocked = session.license.status === 'at_overdue';
    const [period, setPeriod] = useState<Period>('30');
    const [[from, until], setRange] = useState(() => range('30'));
    // no restaurante interessa primeiro o que mais se consome; nos outros, o que mais factura
    const [metric, setMetric] = useState<Metric>(restaurant ? 'quantity' : 'total');
    const [byCategory, setByCategory] = useState<'total' | 'profit'>('total');
    const [tab, setTab] = useState<Tab>('sold');
    const valid = !!from && !!until && from <= until;
    const {
        data: d,
        loading,
        erro: error,
    } = useData<any>(
        () => (blocked || !valid ? Promise.resolve(null) : api.get('/reports/analysis' + qs({ from, until }))),
        [from, until, blocked],
    );
    if (blocked) return <BlockedFeature name="Análise" />;

    const choose = (p: Period) => {
        setPeriod(p);
        if (p !== 'other') setRange(range(p));
    };
    const tabs: [Tab, string][] = [
        ['sold', restaurant ? t('Mais consumidos') : t('Mais vendidos')],
        ['low', restaurant ? t('Menos consumidos') : t('Menos vendidos')],
        ['never', t('Nunca vendidos')],
        ['idle', t('Parados')],
        ['rising', t('A subir')],
        ['falling', t('A descer')],
    ];
    const helpTab: Record<Tab, string> = {
        sold: t('Do que mais facturou para o que menos facturou no período.'),
        low: t('Venderam no período, mas pouco.'),
        never: t('Estão registados e activos, mas ainda não têm nenhuma venda.'),
        idle: t('Já se venderam antes, mas não neste período.'),
        rising: t('Venderam mais do que no período anterior.'),
        falling: t('Venderam menos do que no período anterior.'),
    };
    const l = d?.lists[tab];
    const columns = COLUMNS[tab];
    const exportTab = () =>
        exportDataCsv({
            title: tabs.find(([k]) => k === tab)![1],
            description: '',
            columns: columns.map((c) => ({ ...c, label: t(c.label) })),
            lines: l.lines,
            totals: {},
            from,
            until,
            generated_at: new Date().toISOString(),
        });

    return (
        <div className="pilha" style={{ gap: 14 }}>
            <Header
                title={t('Análise')}
                sub={
                    restaurant
                        ? t('O que os clientes mais consomem, o que não sai e o que pode fazer para vender mais.')
                        : t('O que mais se vende, o que está parado e o que pode fazer para vender mais.')
                }
            />
            <div className="linha quebra">
                <Segments<Period>
                    value={period}
                    change={choose}
                    options={[
                        ['7', t('7 dias')],
                        ['30', t('30 dias')],
                        ['month', t('Este mês')],
                        ['90', t('90 dias')],
                        ['year', t('Este ano')],
                        ['other', t('Outro')],
                    ]}
                />
                {period === 'other' && (
                    <>
                        <Entry
                            type="date"
                            aria-label={t('De')}
                            value={from}
                            max={until}
                            onChange={(e) => setRange([e.target.value, until])}
                            style={{ width: 155 }}
                        />
                        <Entry
                            type="date"
                            aria-label={t('Até')}
                            value={until}
                            min={from}
                            onChange={(e) => setRange([from, e.target.value])}
                            style={{ width: 155 }}
                        />
                    </>
                )}
                {d && (
                    <span className="fraco">
                        {t('Comparado com {de} a {ate}', { de: date(d.previous.from), ate: date(d.previous.until) })}
                    </span>
                )}
            </div>
            {!valid && <Alert type="aviso">{t('Escolha duas datas: a primeira tem de ser antes da segunda.')}</Alert>}
            {error && <Alert>{error}</Alert>}
            {loading && !d && <Loading />}

            {d && (
                <div className="pilha" style={{ gap: 14, opacity: loading ? 0.6 : 1 }}>
                    <div className="grade g4">
                        <Stat label={t('Faturação')} value={money(d.totals.revenue)} now={d.totals.revenue} before={d.before?.revenue} />
                        <Stat label={t('Ganho')} value={money(d.totals.profit)} now={d.totals.profit} before={d.before?.profit} />
                        <Stat label={t('Vendas')} value={String(d.totals.sales)} now={d.totals.sales} before={d.before?.sales} />
                        <Stat label={t('Ticket médio')} value={money(d.totals.ticket)} now={d.totals.ticket} before={d.before?.ticket} />
                    </div>

                    {d.advice.length > 0 && (
                        <div className="cartao">
                            <div className="cartao-titulo">
                                <h2>{t('Recomendações')}</h2>
                                <span className="fraco">{t('tiradas das suas vendas')}</span>
                            </div>
                            <ul className="conselhos">
                                {d.advice.map((a: any) => (
                                    <AdviceItem key={a.kind} a={a} restaurant={restaurant} open={setTab} />
                                ))}
                            </ul>
                        </div>
                    )}

                    {d.totals.sales === 0 ? (
                        <div className="cartao">
                            <Empty text={t('Sem vendas neste período.')} />
                        </div>
                    ) : (
                        <>
                            <div className="grade g2">
                                <div className="cartao">
                                    <div className="linha entre quebra" style={{ marginBottom: 10 }}>
                                        <h2>{restaurant ? t('Pratos e bebidas mais consumidos') : t('Produtos mais vendidos')}</h2>
                                        <Segments<Metric>
                                            value={metric}
                                            change={setMetric}
                                            options={[
                                                ['quantity', t('Quantidade')],
                                                ['total', t('Valor')],
                                                ['profit', t('Ganho')],
                                                ['times', t('Nº de vendas')],
                                            ]}
                                        />
                                    </div>
                                    <TopProducts lines={d.top[metric]} metric={metric} />
                                </div>
                                <div className="cartao">
                                    <div className="linha entre quebra" style={{ marginBottom: 10 }}>
                                        <h2>{t('Top categorias')}</h2>
                                        <Segments<'total' | 'profit'>
                                            value={byCategory}
                                            change={setByCategory}
                                            options={[
                                                ['total', t('Valor')],
                                                ['profit', t('Ganho')],
                                            ]}
                                        />
                                    </div>
                                    <BarsH
                                        items={d.categories[byCategory].map((c: any) => ({
                                            name: c.name ? t(c.name) : t('Outras categorias'),
                                            value: c[byCategory],
                                            extra:
                                                byCategory === 'total' && d.categories.sum > 0
                                                    ? percent((c.total / d.categories.sum) * 100)
                                                    : undefined,
                                        }))}
                                    />
                                </div>
                            </div>

                            <div className="cartao">
                                <h2>
                                    {t({ day: 'Vendas por dia', week: 'Vendas por semana', month: 'Vendas por mês' }[d.unit as string]!)}
                                </h2>
                                <Bars
                                    width={window.innerWidth < 700 ? 420 : 1040}
                                    labelsEach={Math.ceil(d.trend.length / (window.innerWidth < 700 ? 6 : 12))}
                                    points={d.trend.map((x: any) => ({
                                        label: d.unit === 'month' ? monthShort(Number(x.day.slice(5, 7)) - 1) : date(x.day).slice(0, 5),
                                        hint:
                                            (d.unit === 'week' ? t('Semana de {data}', { data: date(x.day) }) : date(x.day)) +
                                            ' · ' +
                                            t('{n} vendas', { n: x.sales }),
                                        values: [x.revenue, x.profit],
                                    }))}
                                    series={[
                                        { name: t('Faturação'), color: 'var(--pri)' },
                                        { name: t('Ganho'), color: 'var(--destaque)' },
                                    ]}
                                />
                            </div>

                            <div className="grade g2">
                                <div className="cartao">
                                    <h2>{t('Dias e horas com mais vendas')}</h2>
                                    <p className="fraco" style={{ marginBottom: 10 }}>
                                        {t('Quanto mais escuro, mais vendas. Toque num quadrado para ver o número.')}
                                    </p>
                                    <HeatWeek cells={d.heat} days={WEEKDAYS.map((x) => t(x))} />
                                </div>
                                <div className="pilha" style={{ gap: 14 }}>
                                    <div className="cartao">
                                        <h2>{restaurant ? t('Pedidos juntos') : t('Levados juntos')}</h2>
                                        <p className="fraco" style={{ marginBottom: 8 }}>
                                            {t('Aparecem muitas vezes na mesma venda: bons para um combo ou promoção.')}
                                        </p>
                                        {d.pairs.length ? (
                                            <ul className="lista-simples">
                                                {d.pairs.slice(0, 5).map((p: any, i: number) => (
                                                    <li key={i}>
                                                        <span>
                                                            {p.a} + {p.b}
                                                        </span>
                                                        <b className="num">{t('{n} vezes', { n: p.times })}</b>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <Empty text={t('Ainda não há produtos que se repitam juntos.')} />
                                        )}
                                    </div>
                                    <Abc abc={d.abc} />
                                </div>
                            </div>
                        </>
                    )}

                    <div className="cartao">
                        <div className="linha entre quebra" style={{ marginBottom: 8 }}>
                            <div className="rolar-x">
                                <Segments<Tab>
                                    value={tab}
                                    change={setTab}
                                    options={tabs.map(([k, n]) => [k, `${n} (${d.lists[k].count})`])}
                                />
                            </div>
                            <button className="bt" disabled={!l.lines.length} onClick={exportTab}>
                                <Download size={16} />
                                <span>Excel (CSV)</span>
                            </button>
                        </div>
                        <p className="fraco" style={{ marginBottom: 10 }}>
                            {helpTab[tab]}
                            {l.stuck > 0 && (tab === 'never' || tab === 'idle') && (
                                <b> {t('Dinheiro parado em stock: {valor}.', { valor: money(l.stuck) })}</b>
                            )}
                            {l.count > l.lines.length && ' ' + t('A mostrar {a} de {b}.', { a: l.lines.length, b: l.count })}
                        </p>
                        {!l.lines.length ? (
                            <Empty
                                text={
                                    !d.before && (tab === 'rising' || tab === 'falling')
                                        ? t('Não há vendas no período anterior para comparar.')
                                        : t('Nenhum produto nesta lista.')
                                }
                            />
                        ) : (
                            <div className="tabela-wrap" style={{ maxHeight: 460, overflow: 'auto' }}>
                                <table className="tabela">
                                    <thead>
                                        <tr>
                                            {columns.map((c) => (
                                                <th key={c.k} className={isRight(c.type) ? 'direita' : ''}>
                                                    {t(c.label)}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {l.lines.map((p: any) => (
                                            <tr key={p.id}>
                                                {columns.map((c) => (
                                                    <td key={c.k} className={isRight(c.type) ? 'direita num' : ''}>
                                                        {c.k === 'stock' && !p.track_stock ? '—' : formattingCell(p[c.k], c.type)}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                    <p className="fraco">
                        {t('Os valores por produto são antes do desconto dado no total da venda.')}
                        {d.totals.returned > 0 &&
                            ' ' + t('As devoluções ({valor}) não estão descontadas.', { valor: money(d.totals.returned) })}
                    </p>
                </div>
            )}
        </div>
    );
}

function Stat({ label, value, now, before }: { label: string; value: string; now: number; before?: number }) {
    const v = before && before > 0 ? ((now - before) / before) * 100 : null;
    const c = v === null ? '' : v > 0.05 ? 'sobe' : v < -0.05 ? 'desce' : 'igual';
    const Icon = c === 'sobe' ? ArrowUpRight : c === 'desce' ? ArrowDownRight : Minus;
    return (
        <div className="cartao analise-num">
            <span className="fraco">{label}</span>
            <b>{value}</b>
            {v === null ? (
                <span className="fraco">{t('sem comparação')}</span>
            ) : (
                <span className={`variacao ${c}`}>
                    <Icon size={13} />
                    {percent(Math.abs(v))}
                </span>
            )}
        </div>
    );
}

function TopProducts({ lines, metric }: { lines: any[]; metric: Metric }) {
    // a unidade vai no nome: 10 kg e 10 caixas não são a mesma coisa
    return (
        <BarsH
            formatting={metric === 'total' || metric === 'profit' ? money : (n) => n.toLocaleString(localeCurrent())}
            items={lines.map((p) => ({
                name: p.name,
                value: p[metric],
                extra: metric === 'quantity' ? p.unidade : metric === 'times' ? undefined : qtyUnit(p.quantity, p.unidade),
            }))}
        />
    );
}

/** Regra 80/20: quantos produtos fazem a maior parte das vendas. */
function Abc({ abc }: { abc: Record<'A' | 'B' | 'C', { products: number; total: number }> }) {
    const sum = abc.A.total + abc.B.total + abc.C.total;
    const rows: ['A' | 'B' | 'C', string][] = [
        ['A', 'Essenciais'],
        ['B', 'Importantes'],
        ['C', 'Vendem pouco'],
    ];
    return (
        <div className="cartao">
            <h2>{t('Quem faz as vendas')}</h2>
            <p className="fraco" style={{ marginBottom: 8 }}>
                {t('{n} produtos fazem {p} das vendas.', { n: abc.A.products, p: percent(sum ? (abc.A.total / sum) * 100 : 0) })}
            </p>
            <BarsH
                formatting={percent}
                max={100}
                items={rows.map(([k, text]) => ({
                    name: t(text),
                    value: sum ? (abc[k].total / sum) * 100 : 0,
                    extra: t('{n} produtos', { n: abc[k].products }),
                }))}
            />
        </div>
    );
}

function AdviceItem({ a, restaurant, open }: { a: any; restaurant: boolean; open: (tab: Tab) => void }) {
    const names = (a.names || []).join(', ') + (a.count > 3 && a.kind !== 'combo' ? ' ' + t('e mais {n}', { n: a.count - 3 }) : '');
    const day = a.weekday ? t(WEEKDAYS[a.weekday - 1]) : '';
    const list: Record<string, [ReactNode, string, string, Tab?]> = {
        restock: [<PackagePlus size={18} />, t('Reponha o stock'), t('Vendem muito e estão a acabar: {nomes}.', { nomes: names })],
        promote: [
            <Star size={18} />,
            restaurant ? t('Destaque no menu do dia') : t('Mostre mais estes produtos'),
            t('Dão boa margem mas saem pouco: {nomes}.', { nomes: names }),
        ],
        low_margin: [<Percent size={18} />, t('Reveja o preço'), t('Vendem bem mas a margem é menor que 10%: {nomes}.', { nomes: names })],
        no_cost: [
            <AlertTriangle size={18} />,
            t('Preencha o custo'),
            t('Sem o custo, o ganho aparece maior do que é: {nomes}.', { nomes: names }),
        ],
        never: [
            <PackageX size={18} />,
            restaurant ? t('Promova ou tire do cardápio') : t('Nunca se venderam'),
            t('Registados há mais de 30 dias e sem nenhuma venda: {nomes}.', { nomes: names }) +
                (a.value > 0 ? ' ' + t('Valem {valor} em stock.', { valor: money(a.value) }) : ''),
            'never',
        ],
        idle: [
            <CalendarX size={18} />,
            t('Deixaram de sair'),
            t('Sem vendas neste período: {nomes}.', { nomes: names }) +
                (a.value > 0 ? ' ' + t('Valem {valor} em stock: pense numa promoção.', { valor: money(a.value) }) : ''),
            'idle',
        ],
        falling: [<TrendingDown size={18} />, t('Vendas a cair'), t('Caíram para metade ou menos: {nomes}.', { nomes: names }), 'falling'],
        combo: [
            <Link2 size={18} />,
            t('Faça um combo'),
            t('{a} e {b} saíram juntos em {n} vendas.', { a: a.names?.[0], b: a.names?.[1], n: a.count }),
        ],
        peak: [
            <Clock size={18} />,
            t('Prepare a hora de ponta'),
            t('O momento mais forte é {dia} entre as {h}h e as {h2}h.', { dia: day, h: a.hour, h2: a.hour + 1 }),
        ],
        weak_day: [
            <Lightbulb size={18} />,
            t('Anime o dia mais fraco'),
            t('{dia} vende {p} menos do que a média: bom dia para uma promoção.', { dia: day, p: percent(a.value || 0) }),
        ],
    };
    const [icon, title, text, tab] = list[a.kind];
    return (
        <li>
            <span className="conselho-icone">{icon}</span>
            <div>
                <b>{title}</b>
                <span>{text}</span>
                {tab && (
                    <button
                        type="button"
                        className="ligacao"
                        onClick={() => {
                            open(tab);
                            document.querySelector('.rolar-x')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        }}
                    >
                        {t('Ver a lista')}
                    </button>
                )}
            </div>
        </li>
    );
}
