// pages/gestao/Relatorios.tsx — relatórios com período, gráfico, tabela, impressão A4 / PDF e exportação CSV (Excel).
import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import BlockedFeature from '@/shared/components/BlockedFeature';
import { BarsH } from '@/shared/components/Charts';
import { Header, Loading, Entry, Empty } from '@/shared/components/ui';
import { useData } from '@/shared/hooks';
import { exportDataCsv, formattingCell, printReport, type Rel } from '@/shared/utils/print';
import { todayIso } from '@/shared/utils/formatting';

export default function Reports() {
    const { company, s: session } = useSession();
    const blocked = session.license.status === 'at_overdue';
    const { data: list } = useData<any[]>(() => (blocked ? Promise.resolve([]) : api.get('/reports')), [blocked]);
    const [id, setId] = useState('sales-by-day');
    const [from, setFrom] = useState(todayIso().slice(0, 8) + '01');
    const [until, setUntil] = useState(todayIso());
    const current = list?.find((r) => r.id === id) || list?.[0];
    const { data: rel, loading } = useData<Rel & { chart?: { label: string; value: string } }>(
        () => (current && !blocked ? api.get(`/reports/${current.id}` + qs({ from, until })) : Promise.resolve(null as any)),
        [current?.id, from, until],
    );
    const groups = [...new Set((list || []).map((r) => r.group))];
    const right = (t: string) => ['money', 'qty', 'whole', 'pct'].includes(t);
    const colGraf = rel?.chart && rel.columns.find((c) => c.k === rel.chart!.value);
    if (blocked) return <BlockedFeature name="Relatórios" />;

    return (
        <>
            <Header
                title="Relatórios"
                sub="Escolha o relatório e o período. Pode imprimir em A4 (ou guardar em PDF) e exportar para Excel."
            />
            <div className="grade" style={{ gridTemplateColumns: '240px minmax(0, 1fr)', alignItems: 'start' }}>
                <div className="cartao" style={{ padding: 10 }}>
                    {groups.map((g) => (
                        <div key={g} style={{ marginBottom: 8 }}>
                            <div className="secao" style={{ border: 0, padding: '6px 10px' }}>
                                {g}
                            </div>
                            <div className="lista-rel">
                                {list!
                                    .filter((r) => r.group === g)
                                    .map((r) => (
                                        <button key={r.id} className={current?.id === r.id ? 'on' : ''} onClick={() => setId(r.id)}>
                                            {r.title}
                                        </button>
                                    ))}
                            </div>
                        </div>
                    ))}
                </div>
                <div className="pilha">
                    <div className="cartao">
                        <div className="linha entre quebra">
                            <div>
                                <h2>{current?.title}</h2>
                                <p className="mudo">{current?.description}</p>
                            </div>
                            <div className="linha quebra">
                                {current?.period && (
                                    <>
                                        <Entry type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 155 }} />
                                        <Entry
                                            type="date"
                                            value={until}
                                            onChange={(e) => setUntil(e.target.value)}
                                            style={{ width: 155 }}
                                        />
                                    </>
                                )}
                                <button className="bt" disabled={!rel?.lines?.length} onClick={() => rel && exportDataCsv(rel)}>
                                    <Download size={16} />
                                    Excel (CSV)
                                </button>
                                <button className="bt pri" disabled={!rel} onClick={() => rel && printReport(rel, company)}>
                                    <Printer size={16} />
                                    Imprimir / PDF
                                </button>
                            </div>
                        </div>
                        {rel && Object.keys(rel.totals).length > 0 && (
                            <div className="mini-kpis" style={{ marginTop: 12 }}>
                                <div>
                                    <span>Linhas</span>
                                    <b>{rel.lines.length}</b>
                                </div>
                                {rel.columns
                                    .filter((c) => c.k in rel.totals)
                                    .map((c) => (
                                        <div key={c.k}>
                                            <span>{c.label}</span>
                                            <b className="num">{formattingCell(rel.totals[c.k], c.type)}</b>
                                        </div>
                                    ))}
                            </div>
                        )}
                    </div>
                    {rel?.chart && colGraf && rel.lines.length > 0 && (
                        <div className="cartao">
                            <BarsH
                                formatting={(n) => formattingCell(n, colGraf.type)}
                                items={rel.lines.slice(0, 12).map((l: any) => ({
                                    name: formattingCell(
                                        l[rel.chart!.label],
                                        rel.columns.find((c) => c.k === rel.chart!.label)?.type || 'text',
                                    ),
                                    value: Number(l[rel.chart!.value]) || 0,
                                }))}
                            />
                        </div>
                    )}
                    <div className="cartao sem-padding">
                        {loading && !rel ? (
                            <Loading />
                        ) : !rel?.lines?.length ? (
                            <Empty text="Sem dados para este período." />
                        ) : (
                            <div className="tabela-wrap">
                                <table className="tabela">
                                    <thead>
                                        <tr>
                                            {rel.columns.map((c) => (
                                                <th key={c.k} className={right(c.type) ? 'direita' : ''}>
                                                    {c.label}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rel.lines.map((l: any, i: number) => (
                                            <tr key={i}>
                                                {rel.columns.map((c) => (
                                                    <td key={c.k} className={`${right(c.type) ? 'direita num' : ''}`}>
                                                        {formattingCell(l[c.k], c.type)}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                    {Object.keys(rel.totals).length > 0 && (
                                        <tfoot>
                                            <tr>
                                                {rel.columns.map((c, i) => (
                                                    <td
                                                        key={c.k}
                                                        className={right(c.type) ? 'direita num' : ''}
                                                        style={{ fontWeight: 700, background: 'var(--sup2)' }}
                                                    >
                                                        {i === 0
                                                            ? 'Total'
                                                            : c.k in rel.totals
                                                              ? formattingCell(rel.totals[c.k], c.type)
                                                              : ''}
                                                    </td>
                                                ))}
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}
