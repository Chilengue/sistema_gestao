// pages/balcao/Caixa.tsx — abrir o caixa com fundo, sangria/suprimento, fecho com contagem por forma e quebra de caixa.
import { useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, FileText, Lock, Printer, Receipt, Unlock } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Toggle, Modal, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { printClosingCashRegister } from '@/shared/utils/print';
import { dateHour, money, METHODS } from '@/shared/utils/formatting';
import { OpenDrawer, TodaysSales, SalesOffline } from '@/shared/components/CashierToday';

type Format = 'slip' | 'a4';
const METHODS_SALE: Record<string, string> = { ...METHODS, credito: 'Crédito (a receber)', sinal: 'Sinal de reservas' };

/** Imprimir o resumo / fecho: no talão (como o recibo) ou em folha A4. */
function ButtonsPrint({ cx }: { cx: any }) {
    const { company } = useSession();
    return (
        <>
            <button
                className="bt"
                onClick={() => printClosingCashRegister(cx, company, 'slip')}
                title="Relatório do dia no talão, como o recibo"
            >
                <Receipt size={16} />
                Imprimir talão
            </button>
            <button className="bt" onClick={() => printClosingCashRegister(cx, company, 'a4')} title="Relatório do dia em folha A4">
                <FileText size={16} />
                A4
            </button>
        </>
    );
}

/** Relatório das vendas do caixa: total vendido, cada forma de pagamento e o total pago. */
function ReportSales({ v }: { v: any }) {
    if (!v) return null;
    const byMethod: Record<string, number> = v.by_method || {};
    const methods = [...Object.keys(METHODS), 'credito', 'sinal'].filter((f) => byMethod[f]);
    return (
        <div className="grade g2" style={{ alignItems: 'start' }}>
            <table className="tabela">
                <thead>
                    <tr>
                        <th colSpan={2}>Vendas</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td>Nº de vendas</td>
                        <td className="direita num">
                            {v.n}
                            {v.cancelled_count ? <span className="fraco"> (+{v.cancelled_count} canceladas)</span> : null}
                        </td>
                    </tr>
                    {v.discounts > 0 && (
                        <tr>
                            <td>Descontos</td>
                            <td className="direita num">-{money(v.discounts)}</td>
                        </tr>
                    )}
                    {v.iva > 0 && (
                        <tr>
                            <td>IVA</td>
                            <td className="direita num">{money(v.iva)}</td>
                        </tr>
                    )}
                    <tr>
                        <td>
                            <b>Total vendido</b>
                        </td>
                        <td className="direita num">
                            <b>{money(v.total)}</b>
                        </td>
                    </tr>
                </tbody>
            </table>
            <table className="tabela">
                <thead>
                    <tr>
                        <th colSpan={2}>Tipos de pagamento</th>
                    </tr>
                </thead>
                <tbody>
                    {methods.length ? (
                        methods.map((f) => (
                            <tr key={f}>
                                <td>{METHODS_SALE[f] || f}</td>
                                <td className="direita num">{money(byMethod[f])}</td>
                            </tr>
                        ))
                    ) : (
                        <tr>
                            <td colSpan={2} className="fraco">
                                Ainda sem vendas.
                            </td>
                        </tr>
                    )}
                    <tr>
                        <td>
                            <b>Total pago</b>
                        </td>
                        <td className="direita num">
                            <b>{money(v.pago)}</b>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
    );
}

const TYPES: Record<string, string> = {
    devolucao: 'Devolução',
    venda: 'Venda',
    sangria: 'Sangria',
    suprimento: 'Suprimento',
    recebimento: 'Recebimento',
    sinal: 'Sinal de reserva',
    cancelamento: 'Cancelamento',
    pagamento: 'Pagamento',
};
const num = (s: string) => Number(String(s).replace(',', '.')) || 0;

export default function CashRegister() {
    const { company, manager } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const { data: cx, loading, reload } = useData<any>(() => api.get('/cash-register/current'), []);
    const { data: history_list, reload: recHist } = useData<any[]>(() => api.get('/cash-register'), []);
    const [background, setBackground] = useState('');
    const [mov, setMov] = useState<'sangria' | 'suprimento' | null>(null);
    const [close, setClose] = useState(false);
    const [ver, setVer] = useState<number | null>(null);
    const refresh = () => {
        reload();
        recHist();
        window.dispatchEvent(new Event('dados-mudaram'));
    };

    const open = async () => {
        try {
            await api.post('/cash-register/open', { background: num(background) });
            alert_listeners('Caixa aberto.');
            setBackground('');
            refresh();
        } catch (e) {
            showError(e);
        }
    };

    if (loading && cx === null && !history_list) return <Loading />;
    const totalExpected = cx ? Object.values<number>(cx.expected_now).reduce((a, b) => a + b, 0) : 0;

    return (
        <>
            <Header title="Caixa" sub={cx ? `Aberto às ${dateHour(cx.opened_at)}` : 'Abra o caixa para começar a vender.'}>
                <OpenDrawer />
                {cx && (
                    <>
                        <ButtonsPrint cx={cx} />
                        <button className="bt" onClick={() => setMov('suprimento')}>
                            <ArrowDownCircle size={16} />
                            Suprimento
                        </button>
                        <button className="bt" onClick={() => setMov('sangria')}>
                            <ArrowUpCircle size={16} />
                            Sangria
                        </button>
                        <button className="bt pri" onClick={() => setClose(true)}>
                            <Lock size={16} />
                            Fechar caixa
                        </button>
                    </>
                )}
            </Header>

            {!cx ? (
                <form
                    className="cartao pilha"
                    style={{ maxWidth: 440 }}
                    onSubmit={(e) => {
                        e.preventDefault();
                        open();
                    }}
                >
                    <h2>
                        <Unlock size={18} style={{ verticalAlign: -3 }} /> Abrir caixa
                    </h2>
                    <Field label="Fundo de caixa (numerário para trocos)" help="Pode ser 0">
                        <Entry
                            autoFocus
                            inputMode="decimal"
                            className="num"
                            style={{ fontSize: 18 }}
                            value={background}
                            onChange={(e) => setBackground(e.target.value)}
                            placeholder="0,00"
                        />
                    </Field>
                    <button className="bt pri g">Abrir caixa</button>
                </form>
            ) : (
                <div className="pilha">
                    <div className="mini-kpis">
                        <div>
                            <span>Fundo inicial</span>
                            <b className="num">{money(cx.opening_float)}</b>
                        </div>
                        <div>
                            <span>Vendas ({cx.sales.n})</span>
                            <b className="num">{money(cx.sales.total)}</b>
                        </div>
                        {Object.entries(METHODS).map(([k, n]) => (
                            <div key={k}>
                                <span>{n}</span>
                                <b className="num">{money(cx.expected_now[k] || 0)}</b>
                            </div>
                        ))}
                        <div style={{ borderColor: 'var(--pri)' }}>
                            <span>Total esperado</span>
                            <b className="num">{money(totalExpected)}</b>
                        </div>
                    </div>
                    <SalesOffline />
                    <TodaysSales />
                    <div className="cartao pilha">
                        <h2>Relatório do dia</h2>
                        <ReportSales v={cx.sales} />
                    </div>
                    <div className="cartao sem-padding">
                        <div style={{ padding: '14px 16px 0' }}>
                            <h2>Movimentos</h2>
                        </div>
                        {!cx.movements.length ? (
                            <Empty text="Ainda sem movimentos." />
                        ) : (
                            <table className="tabela">
                                <thead>
                                    <tr>
                                        <th>Hora</th>
                                        <th>Tipo</th>
                                        <th>Forma</th>
                                        <th>Referência / motivo</th>
                                        <th className="direita">Valor</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {cx.movements.map((m: any) => (
                                        <tr key={m.id}>
                                            <td>{dateHour(m.created_at)}</td>
                                            <td>{TYPES[m.type] || m.type}</td>
                                            <td>{METHODS[m.method] || m.method}</td>
                                            <td>{m.reference || m.reason}</td>
                                            <td className="direita num" style={{ color: m.value < 0 ? 'var(--erro)' : undefined }}>
                                                {money(m.value)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>
                </div>
            )}

            <h2 style={{ margin: '22px 0 10px' }}>{manager ? 'Caixas anteriores (todos)' : 'Os meus caixas'}</h2>
            <div className="cartao sem-padding">
                {!history_list?.length ? (
                    <Empty text="Sem caixas." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Aberto</th>
                                <th>Fechado</th>
                                <th>Operador</th>
                                <th className="direita">Vendas</th>
                                <th className="direita">Diferença</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {history_list.map((h) => (
                                <tr key={h.id} className="clicavel" onClick={() => setVer(h.id)}>
                                    <td>{dateHour(h.opened_at)}</td>
                                    <td>{h.closed_at ? dateHour(h.closed_at) : <span className="tag ok">aberto</span>}</td>
                                    <td>{h.user}</td>
                                    <td className="direita num">{money(h.sales)}</td>
                                    <td className="direita">
                                        {h.difference === null ? (
                                            '—'
                                        ) : (
                                            <span className={`tag ${h.difference < 0 ? 'erro' : h.difference > 0 ? 'aviso' : 'ok'}`}>
                                                {money(h.difference)}
                                            </span>
                                        )}
                                    </td>
                                    <td className="direita">
                                        <Printer size={15} />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            {mov && (
                <Movement
                    type={mov}
                    close={() => setMov(null)}
                    done={() => {
                        setMov(null);
                        refresh();
                    }}
                />
            )}
            {close && cx && (
                <CloseCashRegister
                    cx={cx}
                    close={() => setClose(false)}
                    done={(r, format) => {
                        setClose(false);
                        refresh();
                        alert_listeners('Caixa fechado.');
                        if (format) printClosingCashRegister(r, company, format);
                    }}
                />
            )}
            {ver && <VerCashRegister id={ver} close={() => setVer(null)} />}
        </>
    );
}

function Movement({ type, close, done }: { type: 'sangria' | 'suprimento'; close: () => void; done: () => void }) {
    const showError = useError();
    const [value, setValue] = useState('');
    const [reason, setReason] = useState('');
    const ir = async () => {
        try {
            await api.post(`/cash-register/${type === 'sangria' ? 'withdrawal' : 'deposit'}`, { value: num(value), reason });
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={type === 'sangria' ? 'Sangria (retirar dinheiro)' : 'Suprimento (pôr dinheiro)'}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={!(num(value) > 0) || reason.trim().length < 3}>
                        Registar
                    </button>
                </>
            }
        >
            <div className="pilha">
                <Field label="Valor em numerário">
                    <Entry autoFocus inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
                </Field>
                <Field label="Motivo">
                    <Entry
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder={type === 'sangria' ? 'Depósito no banco, pagamento…' : 'Reforço de trocos'}
                    />
                </Field>
            </div>
        </Modal>
    );
}

function CloseCashRegister({ cx, close, done }: { cx: any; close: () => void; done: (r: any, format: Format | null) => void }) {
    const showError = useError();
    const [print, setPrint] = useState(true);
    const [format, setFormat] = useState<Format>('slip');
    const [counted, setCounted] = useState<Record<string, string>>(
        Object.fromEntries(Object.keys(METHODS).map((f) => [f, f === 'numerario' ? '' : String(cx.expected_now[f] || 0)])),
    );
    const [obs, setObs] = useState('');
    const diff = Object.keys(METHODS).reduce((t, f) => t + num(counted[f]) - (cx.expected_now[f] || 0), 0);
    const ir = async () => {
        try {
            done(
                await api.post('/cash-register/close', {
                    counted: Object.fromEntries(Object.entries(counted).map(([k, v]) => [k, num(v)])),
                    obs,
                }),
                print ? format : null,
            );
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title="Fechar caixa"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Voltar
                    </button>
                    <button className="bt pri" disabled={counted.numerario === ''}>
                        {print ? 'Fechar e imprimir' : 'Fechar caixa'}
                    </button>
                </>
            }
        >
            <div className="pilha">
                <ReportSales v={cx.sales} />
                <p className="mudo">Conte o dinheiro e confirme os valores de cada forma de pagamento.</p>
                <table className="tabela">
                    <thead>
                        <tr>
                            <th>Forma</th>
                            <th className="direita">Esperado</th>
                            <th className="direita">Contado</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Object.entries(METHODS).map(([k, n]) => (
                            <tr key={k}>
                                <td>{n}</td>
                                <td className="direita num">{money(cx.expected_now[k] || 0)}</td>
                                <td className="direita">
                                    <Entry
                                        autoFocus={k === 'numerario'}
                                        inputMode="decimal"
                                        className="num"
                                        style={{ width: 140, textAlign: 'right' }}
                                        value={counted[k]}
                                        onChange={(e) => setCounted({ ...counted, [k]: e.target.value })}
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {counted.numerario !== '' && (
                    <Alert type={Math.abs(diff) < 0.005 ? 'ok' : diff < 0 ? 'erro' : 'aviso'}>
                        {Math.abs(diff) < 0.005
                            ? 'O caixa está certo.'
                            : diff < 0
                              ? `Quebra de caixa: falta ${money(-diff)}.`
                              : `Sobra: ${money(diff)} a mais.`}
                    </Alert>
                )}
                <Field label="Observações">
                    <Entry value={obs} onChange={(e) => setObs(e.target.value)} />
                </Field>
                <div className="linha entre quebra" style={{ gap: 10 }}>
                    <Toggle
                        checked={print}
                        change={setPrint}
                        label="Imprimir o relatório do dia"
                        help="Total vendido, cada tipo de pagamento, total pago e a contagem"
                    />
                    {print && (
                        <Segments
                            value={format}
                            change={setFormat}
                            options={[
                                ['slip', 'Talão (recibo)'],
                                ['a4', 'Folha A4'],
                            ]}
                        />
                    )}
                </div>
            </div>
        </Modal>
    );
}

function VerCashRegister({ id, close }: { id: number; close: () => void }) {
    const { data: cx } = useData<any>(() => api.get(`/cash-register/${id}`), [id]);
    return (
        <Modal title={`Caixa de ${cx?.user || ''}`} close={close} size="largo" rodape={cx && <ButtonsPrint cx={cx} />}>
            {!cx ? (
                <Loading />
            ) : (
                <div className="pilha">
                    <div className="mudo">
                        Aberto {dateHour(cx.opened_at)}
                        {cx.closed_at && <> · fechado {dateHour(cx.closed_at)}</>} · fundo {money(cx.opening_float)} · vendas{' '}
                        {money(cx.sales.total)}
                    </div>
                    <ReportSales v={cx.sales} />
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Forma</th>
                                <th className="direita">Esperado</th>
                                <th className="direita">Contado</th>
                            </tr>
                        </thead>
                        <tbody>
                            {Object.entries(METHODS).map(([k, n]) => {
                                const esp = (cx.expected || cx.expected_now || {})[k] || 0;
                                return (
                                    <tr key={k}>
                                        <td>{n}</td>
                                        <td className="direita num">{money(esp)}</td>
                                        <td className="direita num">{cx.counted ? money(cx.counted[k] || 0) : '—'}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                    {cx.difference !== null && (
                        <Alert type={cx.difference === 0 ? 'ok' : cx.difference < 0 ? 'erro' : 'aviso'}>
                            Diferença no fecho: {money(cx.difference)}
                        </Alert>
                    )}
                </div>
            )}
        </Modal>
    );
}
