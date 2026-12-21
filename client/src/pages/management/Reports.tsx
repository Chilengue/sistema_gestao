// pages/management/Reports.tsx — reports with period, chart, table, A4 / PDF printing and CSV (Excel) export.
import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import LockedFeature from '@/shared/components/LockedFeature';
import { HorizontalBarChart } from '@/shared/components/Charts';
import { Header, Loading, Entry, Empty, Choice, SearchBox } from '@/shared/components/ui';
import { useData } from '@/shared/hooks';
import { exportCsv, formatCell, printReport, type Rel } from '@/shared/utils/print';
import { todayIso } from '@/shared/utils/format';

export default function Reports() {
    const { company, s: session } = useSession();
    const locked = session.license.status === 'em_atraso';
    const { data: list } = useData<any[]>(() => (locked ? Promise.resolve([]) : api.get('/reports')), [locked]);
    const [id, setId] = useState('sales-by-day');
    const [from, setFrom] = useState(todayIso().slice(0, 8) + '01');
    const [to, setTo] = useState(todayIso());
    const [userId, setUserId] = useState('');
    const [term, setTerm] = useState('');
    const { data: users } = useData<{ id: number; name: string; active: boolean }[]>(() => (locked ? Promise.resolve([]) : api.get('/reports/users')), [locked]);
    const current = list?.find((r) => r.id === id) || list?.[0];
    const byUser = !!current?.byUser && !!users?.length;
    const { data: rel, loading } = useData<Rel & { chart?: { label: string; amount: string } }>(
        () => (current && !locked ? api.get(`/reports/${current.id}` + qs({ from, to, user_id: byUser ? userId : '' })) : Promise.resolve(null as any)), [current?.id, from, to, userId, byUser]);
    // quick periods (days in the store's calendar)
    const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const PERIODS: [string, string, string][] = [['Hoje', day(0), day(0)], ['Ontem', day(-1), day(-1)], ['7 dias', day(-6), day(0)], ['Este mês', day(0).slice(0, 8) + '01', day(0)]];
    // search in the lines (any column)
    const t = term.trim().toLowerCase();
    const lines = !rel ? [] : !t ? rel.lines : rel.lines.filter((l: any) => rel.columns.some((c) => formatCell(l[c.k], c.type).toLowerCase().includes(t)));
    const totals: Record<string, number> = !rel ? {} : !t ? rel.totals : Object.fromEntries(Object.keys(rel.totals).map((k) => [k, lines.reduce((s: number, l: any) => s + (Number(l[k]) || 0), 0)]));
    const shown = rel ? { ...rel, lines, totals } : null;
    const groups = [...new Set((list || []).map((r) => r.group))];
    const right = (t: string) => ['money', 'qty', 'integer', 'pct'].includes(t);
    const colChart = rel?.chart && rel.columns.find((c) => c.k === rel.chart!.amount);
    if (locked) return <LockedFeature name="Relatórios" />;

    return (
        <>
            <Header title="Relatórios" sub="Escolha o relatório e o período. Pode imprimir em A4 (ou guardar em PDF) e exportar para Excel." />
            <div className="grade" style={{ gridTemplateColumns: '240px minmax(0, 1fr)', alignItems: 'start' }}>
                <div className="cartao" style={{ padding: 10 }}>
                    {groups.map((g) => (
                        <div key={g} style={{ marginBottom: 8 }}>
                            <div className="secao" style={{ border: 0, padding: '6px 10px' }}>{g}</div>
                            <div className="lista-rel">{list!.filter((r) => r.group === g).map((r) => (
                                <button key={r.id} className={current?.id === r.id ? 'on' : ''} onClick={() => setId(r.id)}>{r.title}</button>
                            ))}</div>
                        </div>
                    ))}
                </div>
                <div className="pilha">
                    <div className="cartao">
                        <div className="linha entre quebra">
                            <div><h2>{current?.title}</h2><p className="mudo">{current?.description}</p></div>
                            <div className="linha quebra">
                                {current?.period && <>
                                    <Entry type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 155 }} />
                                    <Entry type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 155 }} />
                                </>}
                                <button className="bt" disabled={!shown?.lines?.length} onClick={() => shown && exportCsv(shown)}><Download size={16} />Excel (CSV)</button>
                                <button className="bt pri" disabled={!shown} onClick={() => shown && printReport(shown, company)}><Printer size={16} />Imprimir / PDF</button>
                            </div>
                        </div>
                        <div className="linha quebra" style={{ marginTop: 12, gap: 8 }}>
                            {current?.period && PERIODS.map(([n, a, b]) => (
                                <button key={n} className={`bt p ${from === a && to === b ? 'pri' : ''}`} onClick={() => { setFrom(a); setTo(b); }}>{n}</button>
                            ))}
                            {byUser && (
                                <Choice value={userId} onChange={(e) => setUserId(e.target.value)} style={{ width: 200 }}>
                                    <option value="">Todos os vendedores / caixas</option>
                                    {users!.map((u) => <option key={u.id} value={u.id}>{u.name}{u.active ? '' : ' (inactivo)'}</option>)}
                                </Choice>
                            )}
                            <div style={{ minWidth: 200, flex: 1 }}><SearchBox value={term} onChange={setTerm} placeholder="Filtrar as linhas (produto, cliente, motivo…)" /></div>
                        </div>
                        {shown && Object.keys(shown.totals).length > 0 && (
                            <div className="mini-kpis" style={{ marginTop: 12 }}>
                                <div><span>Linhas</span><b>{shown.lines.length}</b></div>
                                {shown.columns.filter((c) => c.k in shown.totals).map((c) => <div key={c.k}><span>{c.label}</span><b className="num">{formatCell(shown.totals[c.k], c.type)}</b></div>)}
                            </div>
                        )}
                    </div>
                    {shown?.chart && colChart && shown.lines.length > 0 && (
                        <div className="cartao">
                            <HorizontalBarChart format={(n) => formatCell(n, colChart.type)} items={shown.lines.slice(0, 12).map((l: any) => ({
                                name: formatCell(l[shown.chart!.label], shown.columns.find((c) => c.k === shown.chart!.label)?.type || 'text'), amount: Number(l[shown.chart!.amount]) || 0 }))} />
                        </div>
                    )}
                    <div className="cartao sem-padding">
                        {loading && !shown ? <Loading /> : !shown?.lines?.length ? <Empty text="Sem dados para este período." /> : (
                            <div className="tabela-wrap"><table className="tabela">
                                <thead><tr>{shown.columns.map((c) => <th key={c.k} className={right(c.type) ? 'direita' : ''}>{c.label}</th>)}</tr></thead>
                                <tbody>{shown.lines.map((l: any, i: number) => (
                                    <tr key={i}>{shown.columns.map((c) => <td key={c.k} className={`${right(c.type) ? 'direita num' : ''}`}>{formatCell(l[c.k], c.type)}</td>)}</tr>
                                ))}</tbody>
                                {Object.keys(shown.totals).length > 0 && <tfoot><tr>{shown.columns.map((c, i) => (
                                    <td key={c.k} className={right(c.type) ? 'direita num' : ''} style={{ fontWeight: 700, background: 'var(--sup2)' }}>{i === 0 ? 'Total' : c.k in shown.totals ? formatCell(shown.totals[c.k], c.type) : ''}</td>
                                ))}</tr></tfoot>}
                            </table></div>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}
