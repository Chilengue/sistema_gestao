// pages/gestao/Financeiro.tsx — contas a receber (crédito dos clientes), contas a pagar (fornecedores e despesas) e fluxo de caixa.
import { useState } from 'react';
import { HandCoins, MessageCircle, Plus } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Bars } from '@/shared/components/Charts';
import { Header, Field, Loading, Entry, Choice, Toggle, Modal, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { linkWhatsApp } from '@/shared/components/Notifications';
import { date, money, METHODS, todayIso, phonePretty } from '@/shared/utils/formatting';

const CATEGORIES = [
    'Fornecedores',
    'Renda',
    'Salários',
    'Energia',
    'Água',
    'Transporte',
    'Comunicações',
    'Impostos',
    'Manutenção',
    'Outras despesas',
];

export default function Finance() {
    const { manager } = useSession();
    const [aba, setAba] = useState<'receive' | 'pay' | 'flow'>('receive');
    return (
        <>
            <Header title="Financeiro" sub="Crédito dos clientes, contas a pagar e o dinheiro que entra e sai." />
            {manager && (
                <div style={{ marginBottom: 14 }}>
                    <Segments
                        value={aba}
                        change={setAba}
                        options={[
                            ['receive', 'Contas a receber'],
                            ['pay', 'Contas a pagar'],
                            ['flow', 'Fluxo de caixa'],
                        ]}
                    />
                </div>
            )}
            {aba === 'receive' && <Receive />}
            {aba === 'pay' && manager && <Pay />}
            {aba === 'flow' && manager && <Flow />}
        </>
    );
}

function Receive() {
    const { company } = useSession();
    const [all_of, setAllOf] = useState(false);
    const [receive, setReceive] = useState<any>(null);
    const { data, loading, reload } = useData<any[]>(
        () => api.get('/finance/receivables' + qs({ status: all_of ? 'todas' : '' })),
        [all_of],
    );
    const open_ones = (data || []).filter((c) => c.status === 'aberta');
    const total = open_ones.reduce((t, c) => t + c.missing_amount, 0);
    const overdue = open_ones.filter((c) => c.days < 0).reduce((t, c) => t + c.missing_amount, 0);
    return (
        <>
            <div className="linha entre" style={{ marginBottom: 12 }}>
                <div className="mini-kpis" style={{ flex: 1, maxWidth: 520 }}>
                    <div>
                        <span>Em aberto</span>
                        <b className="num">{money(total)}</b>
                    </div>
                    <div>
                        <span>Vencido</span>
                        <b className="num" style={{ color: overdue ? 'var(--erro)' : undefined }}>
                            {money(overdue)}
                        </b>
                    </div>
                    <div>
                        <span>Contas</span>
                        <b>{open_ones.length}</b>
                    </div>
                </div>
                <Toggle checked={all_of} change={setAllOf} label="Mostrar pagas e anuladas" />
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Nenhum cliente a dever. As vendas a crédito aparecem aqui." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Cliente</th>
                                <th>Documento</th>
                                <th>Vence</th>
                                <th className="direita">Valor</th>
                                <th className="direita">Pago</th>
                                <th className="direita">Em falta</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((c) => (
                                <tr key={c.id} className={c.status !== 'aberta' ? 'inativo' : ''}>
                                    <td>
                                        <b>{c.customer}</b>
                                        <div className="fraco">{phonePretty(c.phone)}</div>
                                    </td>
                                    <td>{c.description}</td>
                                    <td>
                                        {date(c.due_date)}
                                        {c.status === 'aberta' && (
                                            <span
                                                className={`tag ${c.days < 0 ? 'erro' : c.days <= 3 ? 'aviso' : ''}`}
                                                style={{ marginLeft: 6 }}
                                            >
                                                {c.days < 0 ? `${-c.days} d atraso` : c.days === 0 ? 'today' : `${c.days} d`}
                                            </span>
                                        )}
                                    </td>
                                    <td className="direita num">{money(c.value)}</td>
                                    <td className="direita num">{money(c.amount_paid)}</td>
                                    <td className="direita num">
                                        <b>{money(c.missing_amount)}</b>
                                    </td>
                                    <td className="direita">
                                        {c.status === 'aberta' && (
                                            <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                                {c.phone && (
                                                    <a
                                                        className="bt p"
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        title="Lembrar por WhatsApp"
                                                        href={linkWhatsApp(
                                                            c.phone,
                                                            `Olá ${c.customer}! Lembramos que tem ${money(c.missing_amount)} em aberto na ${company.name} (${c.description}), com pagamento até ${date(c.due_date)}. Obrigado.`,
                                                        )}
                                                    >
                                                        <MessageCircle size={14} />
                                                    </a>
                                                )}
                                                <button className="bt p pri" onClick={() => setReceive(c)}>
                                                    <HandCoins size={14} />
                                                    Receber
                                                </button>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {receive && (
                <ReceivePayment
                    account={receive}
                    close={() => setReceive(null)}
                    done={() => {
                        setReceive(null);
                        reload();
                        window.dispatchEvent(new Event('dados-mudaram'));
                    }}
                />
            )}
        </>
    );
}

function ReceivePayment({ account, close, done }: { account: any; close: () => void; done: () => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const [value, setValue] = useState(account.missing_amount.toFixed(2).replace('.', ','));
    const [method, setMethod] = useState('numerario');
    const n = Number(value.replace(',', '.')) || 0;
    const ir = async () => {
        try {
            await api.post(`/finance/receivables/${account.id}/payment`, { value: n, method });
            alert_listeners('Pagamento recebido.');
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={`Receber de ${account.customer}`}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt ok" disabled={!(n > 0) || n > account.missing_amount + 0.001}>
                        Receber {money(n)}
                    </button>
                </>
            }
        >
            <div className="pilha">
                <div className="mudo">
                    Deve {money(account.missing_amount)} · {account.description}
                </div>
                <div className="formas">
                    {Object.entries(METHODS).map(([k, name]) => (
                        <button type="button" key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>
                            {name}
                        </button>
                    ))}
                </div>
                <Field label="Valor" help="Pode receber só uma parte">
                    <Entry autoFocus inputMode="decimal" className="num" value={value} onChange={(e) => setValue(e.target.value)} />
                </Field>
            </div>
        </Modal>
    );
}

function Pay() {
    const alert_listeners = useWarning();
    const showError = useError();
    const [all_of, setAllOf] = useState(false);
    const [new_one, setNewOne] = useState(false);
    const [pay, setPay] = useState<any>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/finance/payables' + qs({ status: all_of ? 'todas' : '' })), [all_of]);
    const open_ones = (data || []).filter((c) => c.status === 'aberta');
    const cancel_out = async (c: any) => {
        if (!confirm(`Anular "${c.description}"?`)) return;
        try {
            await api.post(`/finance/payables/${c.id}/void`);
            alert_listeners('Anulada.');
            reload();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <>
            <div className="linha entre" style={{ marginBottom: 12 }}>
                <div className="mini-kpis" style={{ flex: 1, maxWidth: 520 }}>
                    <div>
                        <span>Por pagar</span>
                        <b className="num">{money(open_ones.reduce((t, c) => t + c.value, 0))}</b>
                    </div>
                    <div>
                        <span>Vencido</span>
                        <b className="num" style={{ color: 'var(--erro)' }}>
                            {money(open_ones.filter((c) => c.days < 0).reduce((t, c) => t + c.value, 0))}
                        </b>
                    </div>
                </div>
                <div className="linha">
                    <Toggle checked={all_of} change={setAllOf} label="Mostrar pagas" />
                    <button className="bt pri" onClick={() => setNewOne(true)}>
                        <Plus size={16} />
                        Nova despesa
                    </button>
                </div>
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Sem contas a pagar." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Descrição</th>
                                <th>Categoria</th>
                                <th>Vence</th>
                                <th>Estado</th>
                                <th className="direita">Valor</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((c) => (
                                <tr key={c.id} className={c.status === 'anulada' ? 'inativo' : ''}>
                                    <td>
                                        <b>{c.description}</b>
                                        {c.supplier && <div className="fraco">{c.supplier}</div>}
                                    </td>
                                    <td>{c.category}</td>
                                    <td>
                                        {date(c.due_date)}
                                        {c.status === 'aberta' && c.days < 0 && (
                                            <span className="tag erro" style={{ marginLeft: 6 }}>
                                                vencida
                                            </span>
                                        )}
                                    </td>
                                    <td>
                                        <span className={`tag ${c.status === 'paga' ? 'ok' : c.status === 'aberta' ? 'info' : ''}`}>
                                            {c.status}
                                            {c.method && ` · ${METHODS[c.method]}`}
                                        </span>
                                    </td>
                                    <td className="direita num">
                                        <b>{money(c.value)}</b>
                                    </td>
                                    <td className="direita">
                                        {c.status === 'aberta' && (
                                            <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                                <button className="bt p fantasma" onClick={() => cancel_out(c)}>
                                                    Anular
                                                </button>
                                                <button className="bt p pri" onClick={() => setPay(c)}>
                                                    Pagar
                                                </button>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {new_one && (
                <NewOneExpense
                    close={() => setNewOne(false)}
                    done={() => {
                        setNewOne(false);
                        reload();
                    }}
                />
            )}
            {pay && (
                <PayAccount
                    account={pay}
                    close={() => setPay(null)}
                    done={() => {
                        setPay(null);
                        reload();
                    }}
                />
            )}
        </>
    );
}

function NewOneExpense({ close, done }: { close: () => void; done: () => void }) {
    const showError = useError();
    const { data: suppliers } = useData<any[]>(() => api.get('/suppliers'), []);
    const [d, setD] = useState({
        description: '',
        category: 'Renda',
        value: '',
        due_date: todayIso(),
        supplier_id: '',
        paga: false,
        method: 'numerario',
        from_cash_register: false,
    });
    const ir = async () => {
        try {
            await api.post('/finance/payables', { ...d, value: Number(d.value.replace(',', '.')), supplier_id: d.supplier_id || null });
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title="Nova despesa / conta a pagar"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={d.description.trim().length < 3 || !(Number(d.value.replace(',', '.')) > 0)}>
                        Guardar
                    </button>
                </>
            }
        >
            <div className="pilha">
                <Field label="Descrição" required>
                    <Entry
                        autoFocus
                        value={d.description}
                        onChange={(e) => setD({ ...d, description: e.target.value })}
                        placeholder="Renda de Dezembro, factura EDM…"
                    />
                </Field>
                <div className="grade g3">
                    <Field label="Categoria">
                        <Choice value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}>
                            {CATEGORIES.map((c) => (
                                <option key={c}>{c}</option>
                            ))}
                        </Choice>
                    </Field>
                    <Field label="Valor" required>
                        <Entry inputMode="decimal" value={d.value} onChange={(e) => setD({ ...d, value: e.target.value })} />
                    </Field>
                    <Field label="Vence">
                        <Entry type="date" value={d.due_date} onChange={(e) => setD({ ...d, due_date: e.target.value })} />
                    </Field>
                </div>
                <Field label="Fornecedor (opcional)">
                    <Choice value={d.supplier_id} onChange={(e) => setD({ ...d, supplier_id: e.target.value })}>
                        <option value="">—</option>
                        {suppliers?.map((f) => (
                            <option key={f.id} value={f.id}>
                                {f.name}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Toggle checked={d.paga} change={(v) => setD({ ...d, paga: v })} label="Já está paga" />
                {d.paga && (
                    <div className="grade g2">
                        <Field label="Forma">
                            <Choice value={d.method} onChange={(e) => setD({ ...d, method: e.target.value })}>
                                {Object.entries(METHODS).map(([k, n]) => (
                                    <option key={k} value={k}>
                                        {n}
                                    </option>
                                ))}
                            </Choice>
                        </Field>
                        <div style={{ paddingTop: 24 }}>
                            <Toggle
                                checked={d.from_cash_register}
                                change={(v) => setD({ ...d, from_cash_register: v })}
                                label="Tirar do meu caixa"
                            />
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}

function PayAccount({ account, close, done }: { account: any; close: () => void; done: () => void }) {
    const showError = useError();
    const [method, setMethod] = useState('transferencia');
    const [fromCashRegister, setFromCashRegister] = useState(false);
    const ir = async () => {
        try {
            await api.post(`/finance/payables/${account.id}/payment`, { method, from_cash_register: fromCashRegister });
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={`Pagar · ${money(account.value)}`}
            size="estreito"
            close={close}
            rodape={
                <>
                    <button className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" onClick={ir}>
                        Marcar como paga
                    </button>
                </>
            }
        >
            <div className="pilha">
                <div>{account.description}</div>
                <Field label="Forma">
                    <Choice value={method} onChange={(e) => setMethod(e.target.value)}>
                        {Object.entries(METHODS).map(([k, n]) => (
                            <option key={k} value={k}>
                                {n}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Toggle
                    checked={fromCashRegister}
                    change={setFromCashRegister}
                    label="Tirar do meu caixa"
                    help="Regista a saída no caixa aberto"
                />
            </div>
        </Modal>
    );
}

function Flow() {
    const [from, setFrom] = useState(todayIso().slice(0, 8) + '01');
    const [until, setUntil] = useState(todayIso());
    const { data } = useData<any>(() => api.get('/finance/cash-flow' + qs({ from, until })), [from, until]);
    const ent = (data?.lines || []).reduce((t: number, l: any) => t + l.entries, 0);
    const out = (data?.lines || []).reduce((t: number, l: any) => t + l.outflows, 0);
    return (
        <div className="pilha">
            <div className="linha">
                <Entry type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />
                <Entry type="date" value={until} onChange={(e) => setUntil(e.target.value)} style={{ width: 160 }} />
            </div>
            {!data ? (
                <Loading />
            ) : (
                <>
                    <div className="mini-kpis">
                        <div>
                            <span>Entradas</span>
                            <b className="num" style={{ color: 'var(--ok)' }}>
                                {money(ent)}
                            </b>
                        </div>
                        <div>
                            <span>Saídas</span>
                            <b className="num" style={{ color: 'var(--erro)' }}>
                                {money(out)}
                            </b>
                        </div>
                        <div>
                            <span>Saldo do período</span>
                            <b className="num">{money(ent - out)}</b>
                        </div>
                        <div>
                            <span>A receber</span>
                            <b className="num">{money(data.summary.a_receive)}</b>
                        </div>
                        <div>
                            <span>A pagar</span>
                            <b className="num">{money(data.summary.a_pay)}</b>
                        </div>
                    </div>
                    <div className="cartao">
                        <h2>Entradas e saídas por dia</h2>
                        <Bars
                            labelsEach={Math.max(1, Math.ceil(data.lines.length / 10))}
                            points={data.lines.map((l: any) => ({
                                label: date(l.day).slice(0, 5),
                                hint: date(l.day),
                                values: [l.entries, l.outflows],
                            }))}
                            series={[
                                { name: 'Entradas', color: 'var(--ok)' },
                                { name: 'Saídas', color: 'var(--erro)' },
                            ]}
                        />
                    </div>
                </>
            )}
        </div>
    );
}
