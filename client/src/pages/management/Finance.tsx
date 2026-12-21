// pages/management/Finance.tsx — receivables (customer credit), payables (suppliers and expenses) and cash flow.
import { useState } from 'react';
import { HandCoins, MessageCircle, Plus } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { BarChart } from '@/shared/components/Charts';
import { Header, Field, Loading, Entry, Choice, Switch, Modal, Segments, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { linkWhatsApp } from '@/shared/components/Notifications';
import { date, money, METHODS, todayIso, prettyPhone } from '@/shared/utils/format';

const CATEGORIES = ['Fornecedores', 'Renda', 'Salários', 'Energia', 'Água', 'Transporte', 'Comunicações', 'Impostos', 'Manutenção', 'Outras despesas'];

export default function Finance() {
    const { manager } = useSession();
    const [tab, setTab] = useState<'receber' | 'pagar' | 'fluxo'>('receber');
    return (
        <>
            <Header title="Financeiro" sub="Crédito dos clientes, contas a pagar e o dinheiro que entra e sai." />
            {manager && <div style={{ marginBottom: 14 }}><Segments value={tab} onChange={setTab} options={[['receber', 'Contas a receber'], ['pagar', 'Contas a pagar'], ['fluxo', 'Fluxo de caixa']]} /></div>}
            {tab === 'receber' && <Receive />}
            {tab === 'pagar' && manager && <Pay />}
            {tab === 'fluxo' && manager && <Fluxo />}
        </>
    );
}

function Receive() {
    const { company } = useSession();
    const [all, setAll] = useState(false);
    const [receive, setReceive] = useState<any>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/finance/receivables' + qs({ status: all ? 'all' : '' })), [all]);
    const open = (data || []).filter((c) => c.status === 'open');
    const total = open.reduce((t, c) => t + c.outstanding, 0);
    const overdue = open.filter((c) => c.days < 0).reduce((t, c) => t + c.outstanding, 0);
    return (
        <>
            <div className="linha entre" style={{ marginBottom: 12 }}>
                <div className="mini-kpis" style={{ flex: 1, maxWidth: 520 }}>
                    <div><span>Em aberto</span><b className="num">{money(total)}</b></div>
                    <div><span>Vencido</span><b className="num" style={{ color: overdue ? 'var(--erro)' : undefined }}>{money(overdue)}</b></div>
                    <div><span>Contas</span><b>{open.length}</b></div>
                </div>
                <Switch checked={all} onChange={setAll} label="Mostrar pagas e anuladas" />
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Nenhum cliente a dever. As vendas a crédito aparecem aqui." /> : (
                    <table className="tabela"><thead><tr><th>Cliente</th><th>Documento</th><th>Vence</th><th className="direita">Valor</th><th className="direita">Pago</th><th className="direita">Em falta</th><th /></tr></thead>
                        <tbody>{data.map((c) => (
                            <tr key={c.id} className={c.status !== 'open' ? 'inativo' : ''}>
                                <td><b>{c.customer}</b><div className="fraco">{prettyPhone(c.phone)}</div></td><td>{c.description}</td>
                                <td>{date(c.due_date)}{c.status === 'open' && <span className={`tag ${c.days < 0 ? 'erro' : c.days <= 3 ? 'aviso' : ''}`} style={{ marginLeft: 6 }}>{c.days < 0 ? `${-c.days} d atraso` : c.days === 0 ? 'hoje' : `${c.days} d`}</span>}</td>
                                <td className="direita num">{money(c.amount)}</td><td className="direita num">{money(c.amount_paid)}</td><td className="direita num"><b>{money(c.outstanding)}</b></td>
                                <td className="direita">{c.status === 'open' && <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                    {c.phone && <a className="bt p" target="_blank" rel="noreferrer" title="Lembrar por WhatsApp"
                                        href={linkWhatsApp(c.phone, `Olá ${c.customer}! Lembramos que tem ${money(c.outstanding)} em aberto na ${company.name} (${c.description}), com pagamento até ${date(c.due_date)}. Obrigado.`)}><MessageCircle size={14} /></a>}
                                    <button className="bt p pri" onClick={() => setReceive(c)}><HandCoins size={14} />Receber</button></div>}</td>
                            </tr>
                        ))}</tbody></table>
                )}
            </div>
            {receive && <ReceivePayment account={receive} close={() => setReceive(null)} done={() => { setReceive(null); reload(); window.dispatchEvent(new Event('dados-mudaram')); }} />}
        </>
    );
}

function ReceivePayment({ account, close, done }: { account: any; close: () => void; done: () => void }) {
    const notify = useNotice();
    const showError = useError();
    const [amount, setAmount] = useState(account.outstanding.toFixed(2).replace('.', ','));
    const [method, setMethod] = useState('cash');
    const n = Number(amount.replace(',', '.')) || 0;
    const go = async () => {
        try { await api.post(`/finance/receivables/${account.id}/payment`, { amount: n, method }); notify('Pagamento recebido.'); done(); } catch (e) { showError(e); }
    };
    return (
        <Modal title={`Receber de ${account.customer}`} size="estreito" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt ok" disabled={!(n > 0) || n > account.outstanding + 0.001}>Receber {money(n)}</button></>}>
            <div className="pilha">
                <div className="mudo">Deve {money(account.outstanding)} · {account.description}</div>
                <div className="formas">{Object.entries(METHODS).map(([k, name]) => <button type="button" key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>{name}</button>)}</div>
                <Field label="Valor" help="Pode receber só uma parte"><Entry autoFocus inputMode="decimal" className="num" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
            </div>
        </Modal>
    );
}

function Pay() {
    const notify = useNotice();
    const showError = useError();
    const [all, setAll] = useState(false);
    const [isNew, setCreating] = useState(false);
    const [pay, setPay] = useState<any>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/finance/payables' + qs({ status: all ? 'all' : '' })), [all]);
    const open = (data || []).filter((c) => c.status === 'open');
    const voidEntry = async (c: any) => {
        if (!confirm(`Anular "${c.description}"?`)) return;
        try { await api.post(`/finance/payables/${c.id}/void`); notify('Anulada.'); reload(); } catch (e) { showError(e); }
    };
    return (
        <>
            <div className="linha entre" style={{ marginBottom: 12 }}>
                <div className="mini-kpis" style={{ flex: 1, maxWidth: 520 }}>
                    <div><span>Por pagar</span><b className="num">{money(open.reduce((t, c) => t + c.amount, 0))}</b></div>
                    <div><span>Vencido</span><b className="num" style={{ color: 'var(--erro)' }}>{money(open.filter((c) => c.days < 0).reduce((t, c) => t + c.amount, 0))}</b></div>
                </div>
                <div className="linha"><Switch checked={all} onChange={setAll} label="Mostrar pagas" /><button className="bt pri" onClick={() => setCreating(true)}><Plus size={16} />Nova despesa</button></div>
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Sem contas a pagar." /> : (
                    <table className="tabela"><thead><tr><th>Descrição</th><th>Categoria</th><th>Vence</th><th>Estado</th><th className="direita">Valor</th><th /></tr></thead>
                        <tbody>{data.map((c) => (
                            <tr key={c.id} className={c.status === 'voided' ? 'inativo' : ''}>
                                <td><b>{c.description}</b>{c.supplier && <div className="fraco">{c.supplier}</div>}</td><td>{c.category}</td>
                                <td>{date(c.due_date)}{c.status === 'open' && c.days < 0 && <span className="tag erro" style={{ marginLeft: 6 }}>vencida</span>}</td>
                                <td><span className={`tag ${c.status === 'paid' ? 'ok' : c.status === 'open' ? 'info' : ''}`}>{c.status}{c.method && ` · ${METHODS[c.method]}`}</span></td>
                                <td className="direita num"><b>{money(c.amount)}</b></td>
                                <td className="direita">{c.status === 'open' && <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                    <button className="bt p fantasma" onClick={() => voidEntry(c)}>Anular</button><button className="bt p pri" onClick={() => setPay(c)}>Pagar</button></div>}</td>
                            </tr>
                        ))}</tbody></table>
                )}
            </div>
            {isNew && <NewExpense close={() => setCreating(false)} done={() => { setCreating(false); reload(); }} />}
            {pay && <PayAccount account={pay} close={() => setPay(null)} done={() => { setPay(null); reload(); }} />}
        </>
    );
}

function NewExpense({ close, done }: { close: () => void; done: () => void }) {
    const showError = useError();
    const { data: suppliers } = useData<any[]>(() => api.get('/suppliers'), []);
    const [d, setD] = useState({ description: '', category: 'Renda', amount: '', due_date: todayIso(), supplier_id: '', paid: false, method: 'cash', from_cash_register: false });
    const go = async () => {
        try { await api.post('/finance/payables', { ...d, amount: Number(d.amount.replace(',', '.')), supplier_id: d.supplier_id || null }); done(); } catch (e) { showError(e); }
    };
    return (
        <Modal title="Nova despesa / conta a pagar" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={d.description.trim().length < 3 || !(Number(d.amount.replace(',', '.')) > 0)}>Guardar</button></>}>
            <div className="pilha">
                <Field label="Descrição" required><Entry autoFocus value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="Renda de Dezembro, factura EDM…" /></Field>
                <div className="grade g3">
                    <Field label="Categoria"><Choice value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Choice></Field>
                    <Field label="Valor" required><Entry inputMode="decimal" value={d.amount} onChange={(e) => setD({ ...d, amount: e.target.value })} /></Field>
                    <Field label="Vence"><Entry type="date" value={d.due_date} onChange={(e) => setD({ ...d, due_date: e.target.value })} /></Field>
                </div>
                <Field label="Fornecedor (opcional)"><Choice value={d.supplier_id} onChange={(e) => setD({ ...d, supplier_id: e.target.value })}><option value="">—</option>{suppliers?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Choice></Field>
                <Switch checked={d.paid} onChange={(v) => setD({ ...d, paid: v })} label="Já está paga" />
                {d.paid && <div className="grade g2">
                    <Field label="Forma"><Choice value={d.method} onChange={(e) => setD({ ...d, method: e.target.value })}>{Object.entries(METHODS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Choice></Field>
                    <div style={{ paddingTop: 24 }}><Switch checked={d.from_cash_register} onChange={(v) => setD({ ...d, from_cash_register: v })} label="Tirar do meu caixa" /></div>
                </div>}
            </div>
        </Modal>
    );
}

function PayAccount({ account, close, done }: { account: any; close: () => void; done: () => void }) {
    const showError = useError();
    const [method, setMethod] = useState('transfer');
    const [fromCashRegister, setFromCashRegister] = useState(false);
    const go = async () => { try { await api.post(`/finance/payables/${account.id}/payment`, { method, from_cash_register: fromCashRegister }); done(); } catch (e) { showError(e); } };
    return (
        <Modal title={`Pagar · ${money(account.amount)}`} size="estreito" close={close}
            footer={<><button className="bt" onClick={close}>Cancelar</button><button className="bt pri" onClick={go}>Marcar como paga</button></>}>
            <div className="pilha">
                <div>{account.description}</div>
                <Field label="Forma"><Choice value={method} onChange={(e) => setMethod(e.target.value)}>{Object.entries(METHODS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Choice></Field>
                <Switch checked={fromCashRegister} onChange={setFromCashRegister} label="Tirar do meu caixa" help="Regista a saída no caixa aberto" />
            </div>
        </Modal>
    );
}

function Fluxo() {
    const [from, setFrom] = useState(todayIso().slice(0, 8) + '01');
    const [to, setTo] = useState(todayIso());
    const { data } = useData<any>(() => api.get('/finance/cash-flow' + qs({ from, to })), [from, to]);
    const entry = (data?.lines || []).reduce((t: number, l: any) => t + l.entries, 0);
    const out = (data?.lines || []).reduce((t: number, l: any) => t + l.exits, 0);
    return (
        <div className="pilha">
            <div className="linha"><Entry type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} /><Entry type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} /></div>
            {!data ? <Loading /> : <>
                <div className="mini-kpis">
                    <div><span>Entradas</span><b className="num" style={{ color: 'var(--ok)' }}>{money(entry)}</b></div>
                    <div><span>Saídas</span><b className="num" style={{ color: 'var(--erro)' }}>{money(out)}</b></div>
                    <div><span>Saldo do período</span><b className="num">{money(entry - out)}</b></div>
                    <div><span>A receber</span><b className="num">{money(data.summary.to_receive)}</b></div>
                    <div><span>A pagar</span><b className="num">{money(data.summary.to_pay)}</b></div>
                </div>
                <div className="cartao"><h2>Entradas e saídas por dia</h2>
                    <BarChart labelsEach={Math.max(1, Math.ceil(data.lines.length / 10))} points={data.lines.map((l: any) => ({ label: date(l.day).slice(0, 5), hint: date(l.day), amounts: [l.entries, l.exits] }))}
                        series={[{ name: 'Entradas', color: 'var(--ok)' }, { name: 'Saídas', color: 'var(--erro)' }]} />
                </div>
            </>}
        </div>
    );
}
