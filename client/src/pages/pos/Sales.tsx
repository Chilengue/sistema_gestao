// pages/pos/Sales.tsx — sales history, details, reprint and cancellation (manager).
import { useState } from 'react';
import { Ban, Printer } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Choice, Modal, SearchBox, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { printReceipt } from '@/shared/utils/print';
import { dateTime, money, METHODS, todayIso, qty } from '@/shared/utils/format';

export default function Sales() {
    const { manager } = useSession();
    const monthStart = todayIso().slice(0, 8) + '01';
    const [from, setFrom] = useState(monthStart);
    const [to, setTo] = useState(todayIso());
    const [q, setQ] = useState('');
    const [status, setStatus] = useState('');
    const [version, setView] = useState<number | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/sales' + qs({ from, to, q, status })), [from, to, q, status]);
    const valid = (data || []).filter((v) => v.status === 'completed');
    const total = valid.reduce((t, v) => t + v.total, 0);

    return (
        <>
            <Header title="Vendas" sub={manager ? 'Todas as vendas da empresa.' : 'As suas vendas.'} />
            <div className="linha quebra" style={{ marginBottom: 12 }}>
                <SearchBox value={q} onChange={setQ} placeholder="Nº da venda ou nome do cliente" />
                <Entry type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />
                <Entry type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} />
                <Choice value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 160 }}>
                    <option value="">Todas</option><option value="completed">Concluídas</option><option value="cancelled">Canceladas</option>
                </Choice>
            </div>
            <div className="linha" style={{ marginBottom: 12, gap: 16 }}>
                <span className="mudo">{valid.length} vendas</span><span>Total: <b className="num">{money(total)}</b></span>
                {valid.length > 0 && <span className="mudo">Ticket médio: <b className="num">{money(total / valid.length)}</b></span>}
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Sem vendas no período." /> : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Vendedor</th><th>Pagamento</th><th className="direita">Total</th><th /></tr></thead>
                            <tbody>
                                {data.map((v) => (
                                    <tr key={v.id} className={`clicavel ${v.status === 'cancelled' ? 'inativo' : ''}`} onClick={() => setView(v.id)}>
                                        <td className="num">{v.number}</td><td>{dateTime(v.created_at)}</td><td>{v.customer || <span className="fraco">—</span>}</td>
                                        <td>{v.seller}</td><td>{(v.methods || '').split(', ').map((f: string) => METHODS[f] || f).join(', ')}</td>
                                        <td className="direita num"><b>{money(v.total)}</b></td>
                                        <td>{v.status === 'cancelled' && <span className="tag erro">cancelada</span>}{v.prescription_number && <span className="tag info">receita</span>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {version && <SaleDetail id={version} close={() => setView(null)} changed={reload} />}
        </>
    );
}

function SaleDetail({ id, close, changed }: { id: number; close: () => void; changed: () => void }) {
    const { manager, company } = useSession();
    const notify = useNotice();
    const showError = useError();
    const { data: v, setData } = useData<any>(() => api.get(`/sales/${id}`), [id]);
    const [cancel, setCancel] = useState(false);
    const [reason, setReason] = useState('');

    const confirmCancellation = async () => {
        try {
            const r = await api.post(`/sales/${id}/cancel`, { reason });
            setData(r); setCancel(false); notify('Venda cancelada. O stock foi reposto.'); changed();
        } catch (e) { showError(e); }
    };

    return (
        <Modal title={v ? `Venda nº ${v.number}` : 'Venda'} size="largo" close={close}
            footer={v && <>
                {manager && v.status === 'completed' && <button className="bt perigo" onClick={() => setCancel(true)}><Ban size={16} />Cancelar venda</button>}
                <button className="bt" onClick={() => printReceipt(v, company)}><Printer size={16} />Imprimir recibo</button>
            </>}>
            {!v ? <Loading /> : (
                <div className="pilha">
                    {v.status === 'cancelled' && <Alert>Cancelada em {dateTime(v.cancelled_at)}: {v.cancel_reason}</Alert>}
                    <div className="grade g3 mudo">
                        <span>Data: <b>{dateTime(v.created_at)}</b></span><span>Vendedor: <b>{v.seller}</b></span><span>Cliente: <b>{v.customer || '—'}</b></span>
                        {v.prescription_number && <span>Receita: <b>{v.prescription_number}</b>{v.prescription_doctor && ` · ${v.prescription_doctor}`}</span>}
                    </div>
                    <table className="tabela">
                        <thead><tr><th>Produto</th><th className="direita">Quantidade</th><th className="direita">Preço</th><th className="direita">Total</th><th>Lote</th></tr></thead>
                        <tbody>
                            {v.items.map((i: any) => (
                                <tr key={i.id}>
                                    <td>{i.name}</td>
                                    <td className="direita num">{qty(i.sale_qty)} {i.sale_unit}{i.mode === 'pack' && <div className="fraco">= {qty(i.quantity)} unid. base</div>}</td>
                                    <td className="direita num">{money(i.unit_price)}</td><td className="direita num">{money(i.total)}</td>
                                    <td>{i.batches?.map((l: any) => l.number).join(', ') || '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="grade g2">
                        <div>{v.payments.map((p: any, k: number) => <div key={k} className="linha entre"><span>{METHODS[p.method]}</span><span className="num">{money(p.amount)}</span></div>)}
                            {v.change_due > 0 && <div className="linha entre mudo"><span>Troco</span><span className="num">{money(v.change_due)}</span></div>}</div>
                        <div className="direita">
                            {v.discount > 0 && <div className="mudo">Subtotal {money(v.subtotal)} · desconto {money(v.discount)}</div>}
                            <h2 className="num">Total {money(v.total)}</h2>
                            {manager && v.total_cost !== undefined && <div className="fraco">Ganho: {money(v.total - (v.vat_added ? v.vat_amount : 0) - v.total_cost)}</div>}
                        </div>
                    </div>
                </div>
            )}
            {cancel && (
                <Modal title="Cancelar venda" size="estreito" close={() => setCancel(false)} onSubmit={confirmCancellation}
                    footer={<><button type="button" className="bt" onClick={() => setCancel(false)}>Voltar</button><button className="bt perigo" disabled={reason.trim().length < 5}>Cancelar venda</button></>}>
                    <div className="pilha">
                        <Alert type="aviso">Os produtos voltam ao stock (aos mesmos lotes) e a venda deixa de contar nos ganhos.</Alert>
                        <Field label="Motivo" required help="Mínimo 5 letras"><Entry autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                    </div>
                </Modal>
            )}
        </Modal>
    );
}
