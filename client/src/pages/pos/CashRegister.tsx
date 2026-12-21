// pages/pos/CashRegister.tsx — open the cash register with a float, cash out/cash in, closing with a count per method and the difference.
import { useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, FileText, Lock, Printer, Receipt, Unlock } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Switch, Modal, Segments, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { printCashRegisterClosing } from '@/shared/utils/print';
import { dateTime, money, METHODS } from '@/shared/utils/format';

type Format = 'talao' | 'a4';
const METHODS_SALE: Record<string, string> = { ...METHODS, credit: 'Crédito (a receber)', down_payment: 'Sinal de reservas', exchange: 'Vales de troca' };

/** Print the summary / closing: on the slip (like the receipt) or on an A4 sheet. */
export function PrintButtons({ cx }: { cx: any }) {
    const { company } = useSession();
    return <>
        <button className="bt" onClick={() => printCashRegisterClosing(cx, company, 'talao')} title="Relatório do dia no talão, como o recibo"><Receipt size={16} />Imprimir talão</button>
        <button className="bt" onClick={() => printCashRegisterClosing(cx, company, 'a4')} title="Relatório do dia em folha A4"><FileText size={16} />A4</button>
    </>;
}

/** Sales report of the cash register: total sold, each payment method and the total paid. */
export function SalesReport({ v }: { v: any }) {
    if (!v) return null;
    const byMethod: Record<string, number> = v.by_method || {};
    const methods = [...Object.keys(METHODS), 'credit', 'down_payment', 'exchange'].filter((f) => byMethod[f]);
    return (
        <div className="grade g2" style={{ alignItems: 'start' }}>
            <table className="tabela"><thead><tr><th colSpan={2}>Vendas</th></tr></thead><tbody>
                <tr><td>Nº de vendas</td><td className="direita num">{v.n}{v.cancelled_count ? <span className="fraco"> (+{v.cancelled_count} canceladas)</span> : null}</td></tr>
                {v.discounts > 0 && <tr><td>Descontos</td><td className="direita num">-{money(v.discounts)}</td></tr>}
                {v.vat > 0 && <tr><td>IVA</td><td className="direita num">{money(v.vat)}</td></tr>}
                <tr><td><b>Total vendido</b></td><td className="direita num"><b>{money(v.total)}</b></td></tr>
                {v.returns_count > 0 && <>
                    {v.refunds > 0 && <tr><td>Dinheiro devolvido ({v.returns_count} devol.)</td><td className="direita num" style={{ color: 'var(--erro)' }}>-{money(v.refunds)}</td></tr>}
                    {v.exchanges > 0 && <tr><td>Trocas (vales dados)</td><td className="direita num">{money(v.exchanges)}</td></tr>}
                </>}
            </tbody></table>
            <table className="tabela"><thead><tr><th colSpan={2}>Tipos de pagamento</th></tr></thead><tbody>
                {methods.length ? methods.map((f) => <tr key={f}><td>{METHODS_SALE[f] || f}</td><td className="direita num">{money(byMethod[f])}</td></tr>)
                    : <tr><td colSpan={2} className="fraco">Ainda sem vendas.</td></tr>}
                <tr><td><b>Total pago</b></td><td className="direita num"><b>{money(v.paid)}</b></td></tr>
            </tbody></table>
        </div>
    );
}

const TYPES: Record<string, string> = { refund: 'Devolução', sale: 'Venda', cash_out: 'Sangria', cash_in: 'Suprimento', collection: 'Recebimento', down_payment: 'Sinal de reserva', cancellation: 'Cancelamento', payment: 'Pagamento' };
const num = (s: string) => Number(String(s).replace(',', '.')) || 0;

export default function CashRegister() {
    const { company, manager } = useSession();
    const notify = useNotice();
    const showError = useError();
    const { data: cx, loading, reload } = useData<any>(() => api.get('/cash-register/current'), []);
    const { data: history, reload: recHistory } = useData<any[]>(() => api.get('/cash-register'), []);
    const [openingFloat, setOpeningFloat] = useState('');
    const [mov, setMov] = useState<'cash_out' | 'cash_in' | null>(null);
    const [close, setClose] = useState(false);
    const [version, setView] = useState<number | null>(null);
    const update = () => { reload(); recHistory(); window.dispatchEvent(new Event('dados-mudaram')); };

    const open = async () => {
        try { await api.post('/cash-register/open', { opening_float: num(openingFloat) }); notify('Caixa aberto.'); setOpeningFloat(''); update(); } catch (e) { showError(e); }
    };

    if (loading && cx === null && !history) return <Loading />;
    const expectedTotal = cx ? Object.values<number>(cx.expected_now).reduce((a, b) => a + b, 0) : 0;

    return (
        <>
            <Header title="Caixa" sub={cx ? `Aberto às ${dateTime(cx.opened_at)}` : 'Abra o caixa para começar a vender.'}>
                {cx && <>
                    <PrintButtons cx={cx} />
                    <button className="bt" onClick={() => setMov('cash_in')}><ArrowDownCircle size={16} />Suprimento</button>
                    <button className="bt" onClick={() => setMov('cash_out')}><ArrowUpCircle size={16} />Sangria</button>
                    <button className="bt pri" onClick={() => setClose(true)}><Lock size={16} />Fechar caixa</button>
                </>}
            </Header>

            {!cx ? (
                <form className="cartao pilha" style={{ maxWidth: 440 }} onSubmit={(e) => { e.preventDefault(); open(); }}>
                    <h2><Unlock size={18} style={{ verticalAlign: -3 }} /> Abrir caixa</h2>
                    <Field label="Fundo de caixa (numerário para trocos)" help="Pode ser 0">
                        <Entry autoFocus inputMode="decimal" className="num" style={{ fontSize: 18 }} value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} placeholder="0,00" />
                    </Field>
                    <button className="bt pri g">Abrir caixa</button>
                </form>
            ) : (
                <div className="pilha">
                    <div className="mini-kpis">
                        <div><span>Fundo inicial</span><b className="num">{money(cx.opening_float)}</b></div>
                        <div><span>Vendas ({cx.sales.n})</span><b className="num">{money(cx.sales.total)}</b></div>
                        {Object.entries(METHODS).map(([k, n]) => <div key={k}><span>{n}</span><b className="num">{money(cx.expected_now[k] || 0)}</b></div>)}
                        <div style={{ borderColor: 'var(--pri)' }}><span>Total esperado</span><b className="num">{money(expectedTotal)}</b></div>
                    </div>
                    <div className="cartao pilha">
                        <h2>Relatório do dia</h2>
                        <SalesReport v={cx.sales} />
                    </div>
                    <div className="cartao sem-padding">
                        <div style={{ padding: '14px 16px 0' }}><h2>Movimentos</h2></div>
                        {!cx.movements.length ? <Empty text="Ainda sem movimentos." /> : (
                            <table className="tabela"><thead><tr><th>Hora</th><th>Tipo</th><th>Forma</th><th>Referência / motivo</th><th className="direita">Valor</th></tr></thead>
                                <tbody>{cx.movements.map((m: any) => (
                                    <tr key={m.id}><td>{dateTime(m.created_at)}</td><td>{TYPES[m.type] || m.type}</td><td>{METHODS[m.method] || m.method}</td>
                                        <td>{m.reference || m.reason}</td><td className="direita num" style={{ color: m.amount < 0 ? 'var(--erro)' : undefined }}>{money(m.amount)}</td></tr>
                                ))}</tbody></table>
                        )}
                    </div>
                </div>
            )}

            <h2 style={{ margin: '22px 0 10px' }}>{manager ? 'Caixas anteriores (todos)' : 'Os meus caixas'}</h2>
            <div className="cartao sem-padding">
                {!history?.length ? <Empty text="Sem caixas." /> : (
                    <table className="tabela"><thead><tr><th>Aberto</th><th>Fechado</th><th>Operador</th><th className="direita">Vendas</th><th className="direita">Diferença</th><th /></tr></thead>
                        <tbody>{history.map((h) => (
                            <tr key={h.id} className="clicavel" onClick={() => setView(h.id)}>
                                <td>{dateTime(h.opened_at)}</td><td>{h.closed_at ? dateTime(h.closed_at) : <span className="tag ok">aberto</span>}</td><td>{h.user_name}</td>
                                <td className="direita num">{money(h.sales)}</td>
                                <td className="direita">{h.difference === null ? '—' : <span className={`tag ${h.difference < 0 ? 'erro' : h.difference > 0 ? 'aviso' : 'ok'}`}>{money(h.difference)}</span>}</td>
                                <td className="direita"><Printer size={15} /></td>
                            </tr>
                        ))}</tbody></table>
                )}
            </div>

            {mov && <Movement type={mov} close={() => setMov(null)} done={() => { setMov(null); update(); }} />}
            {close && cx && <CloseCashRegister cx={cx} close={() => setClose(false)} done={(r, format) => {
                setClose(false); update(); notify('Caixa fechado.');
                if (format) printCashRegisterClosing(r, company, format);
            }} />}
            {version && <ViewCashRegister id={version} close={() => setView(null)} />}
        </>
    );
}

export function Movement({ type, close, done }: { type: 'cash_out' | 'cash_in'; close: () => void; done: () => void }) {
    const showError = useError();
    const [amount, setAmount] = useState('');
    const [reason, setReason] = useState('');
    const go = async () => {
        try { await api.post(`/cash-register/${type === 'cash_out' ? 'withdrawal' : 'deposit'}`, { amount: num(amount), reason }); done(); } catch (e) { showError(e); }
    };
    return (
        <Modal title={type === 'cash_out' ? 'Sangria (retirar dinheiro)' : 'Suprimento (pôr dinheiro)'} size="estreito" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={!(num(amount) > 0) || reason.trim().length < 3}>Registar</button></>}>
            <div className="pilha">
                <Field label="Valor em numerário"><Entry autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
                <Field label="Motivo"><Entry value={reason} onChange={(e) => setReason(e.target.value)} placeholder={type === 'cash_out' ? 'Depósito no banco, pagamento…' : 'Reforço de trocos'} /></Field>
            </div>
        </Modal>
    );
}

export function CloseCashRegister({ cx, close, done }: { cx: any; close: () => void; done: (r: any, format: Format | null) => void }) {
    const showError = useError();
    const [print, setPrint] = useState(true);
    const [format, setFormat] = useState<Format>('talao');
    const [counted, setCounted] = useState<Record<string, string>>(Object.fromEntries(Object.keys(METHODS).map((f) => [f, f === 'cash' ? '' : String(cx.expected_now[f] || 0)])));
    const [notes, setNotes] = useState('');
    const diff = Object.keys(METHODS).reduce((t, f) => t + num(counted[f]) - (cx.expected_now[f] || 0), 0);
    const go = async () => {
        try { done(await api.post('/cash-register/close', { counted: Object.fromEntries(Object.entries(counted).map(([k, v]) => [k, num(v)])), notes }), print ? format : null); }
        catch (e) { showError(e); }
    };
    return (
        <Modal title="Fechar caixa" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Voltar</button>
                <button className="bt pri" disabled={counted.cash === ''}>{print ? 'Fechar e imprimir' : 'Fechar caixa'}</button></>}>
            <div className="pilha">
                <SalesReport v={cx.sales} />
                <p className="mudo">Conte o dinheiro e confirme os valores de cada forma de pagamento.</p>
                <table className="tabela"><thead><tr><th>Forma</th><th className="direita">Esperado</th><th className="direita">Contado</th></tr></thead>
                    <tbody>{Object.entries(METHODS).map(([k, n]) => (
                        <tr key={k}><td>{n}</td><td className="direita num">{money(cx.expected_now[k] || 0)}</td>
                            <td className="direita"><Entry autoFocus={k === 'cash'} inputMode="decimal" className="num" style={{ width: 140, textAlign: 'right' }}
                                value={counted[k]} onChange={(e) => setCounted({ ...counted, [k]: e.target.value })} /></td></tr>
                    ))}</tbody></table>
                {counted.cash !== '' && (
                    <Alert type={Math.abs(diff) < 0.005 ? 'ok' : diff < 0 ? 'erro' : 'aviso'}>
                        {Math.abs(diff) < 0.005 ? 'O caixa está certo.' : diff < 0 ? `Quebra de caixa: falta ${money(-diff)}.` : `Sobra: ${money(diff)} a mais.`}
                    </Alert>
                )}
                <Field label="Observações"><Entry value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
                <div className="linha entre quebra" style={{ gap: 10 }}>
                    <Switch checked={print} onChange={setPrint} label="Imprimir o relatório do dia"
                        help="Total vendido, cada tipo de pagamento, total pago e a contagem" />
                    {print && <Segments value={format} onChange={setFormat} options={[['talao', 'Talão (recibo)'], ['a4', 'Folha A4']]} />}
                </div>
            </div>
        </Modal>
    );
}

function ViewCashRegister({ id, close }: { id: number; close: () => void }) {
    const { data: cx } = useData<any>(() => api.get(`/cash-register/${id}`), [id]);
    return (
        <Modal title={`Caixa de ${cx?.user_name || ''}`} close={close} size="largo" footer={cx && <PrintButtons cx={cx} />}>
            {!cx ? <Loading /> : (
                <div className="pilha">
                    <div className="mudo">Aberto {dateTime(cx.opened_at)}{cx.closed_at && <> · fechado {dateTime(cx.closed_at)}</>} · fundo {money(cx.opening_float)} · vendas {money(cx.sales.total)}</div>
                    <SalesReport v={cx.sales} />
                    <table className="tabela"><thead><tr><th>Forma</th><th className="direita">Esperado</th><th className="direita">Contado</th></tr></thead>
                        <tbody>{Object.entries(METHODS).map(([k, n]) => {
                            const expectedAmounts = (cx.expected || cx.expected_now || {})[k] || 0;
                            return <tr key={k}><td>{n}</td><td className="direita num">{money(expectedAmounts)}</td><td className="direita num">{cx.counted ? money(cx.counted[k] || 0) : '—'}</td></tr>;
                        })}</tbody></table>
                    {cx.difference !== null && <Alert type={cx.difference === 0 ? 'ok' : cx.difference < 0 ? 'erro' : 'aviso'}>Diferença no fecho: {money(cx.difference)}</Alert>}
                </div>
            )}
        </Modal>
    );
}
