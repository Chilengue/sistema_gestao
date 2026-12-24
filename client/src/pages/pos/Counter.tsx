// pages/pos/Counter.tsx — the "4 em 1" of the point of sale: besides selling, without leaving the screen:
//   Devolução → the customer brings products back: exchange (voucher for other products) or money back
//   Caixa     → open, cash in / cash out, close and print; drawer of this computer
//   Hoje      → what this cashier sold today (reprint) and the sales waiting to be sent (made without connection)
//   Pedidos   → snack bar only ("5 em 1"): orders being prepared, ready to call, delivered
// The cashier never sees yesterday's sales: the server only gives them today's.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownCircle, ArrowUpCircle, Lock, Printer, RefreshCw, Trash2, Undo2, Unlock, Archive, ChefHat, BellRing, CheckCheck, RotateCcw } from 'lucide-react';
import { api, ApiError } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Field, Entry, Modal, Segments, Loading, Empty, Choice } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { printCashRegisterClosing, printKitchen, printReceipt, printReturn, ORDER_TYPES } from '@/shared/utils/print';
import { dateTime, money, METHODS, qty, todayIso } from '@/shared/utils/format';
import { CloseCashRegister, Movement, SalesReport, PrintButtons } from './CashRegister';
import { isOffline, pending, removePending, retryPending, sendPending } from '@/shared/services/offline';
import { chooseSerialPort, drawerBaud, drawerMode, hasSerialPort, serialSupported, setDrawerBaud, setDrawerMode, testDrawer, type DrawerMode } from '@/shared/utils/drawer';

const num = (s: string) => Number(String(s).replace(',', '.')) || 0;
export interface Voucher { number: number; credit_left: number }

// ---------------------------------------------------------------- return
const REASONS = ['Defeito / avariado', 'Tamanho ou modelo errado', 'Cliente desistiu', 'Produto errado'];

export function ReturnDialog({ close, useVoucher }: { close: () => void; useVoucher: (v: Voucher) => void }) {
    const { company } = useSession();
    const showError = useError();
    const notify = useNotice();
    const [number, setNumber] = useState('');
    const [sale, setSale] = useState<any>(null);
    const [qtys, setQtys] = useState<Record<number, string>>({});
    const [type, setType] = useState<'exchange' | 'refund'>('exchange');
    const [method, setMethod] = useState('cash');
    const [reason, setReason] = useState('');
    const [done, setDone] = useState<any>(null);
    const [busy, setBusy] = useState(false);

    const find = async () => {
        if (!num(number)) return;
        setBusy(true);
        try { const v = await api.get(`/returns/sale/${num(number)}`); setSale(v); setQtys({}); if (v.on_credit) setType('exchange'); }
        catch (e) { showError(e); setSale(null); }
        finally { setBusy(false); }
    };
    const chosen = sale ? sale.items.filter((i: any) => num(qtys[i.id] || '') > 0) : [];
    const invalid = chosen.some((i: any) => num(qtys[i.id]) > i.returnable + 1e-9);
    const total = chosen.reduce((t: number, i: any) => t + Math.round(i.unit_value * num(qtys[i.id]) * 100) / 100, 0);
    const go = async () => {
        if (!chosen.length || invalid || reason.trim().length < 3) return;
        setBusy(true);
        try {
            const rv = await api.post('/returns', {
                sale_id: sale.id, type, reason, refund_method: method,
                items: chosen.map((i: any) => ({ sale_item_id: i.id, qty: num(qtys[i.id]) })),
            });
            setDone(rv);
            printReturn(rv, company);
            notify(type === 'exchange' ? `Vale de troca nº ${rv.number}: ${money(rv.total)}.` : `Devolvido ${money(rv.total)} ao cliente.`);
            window.dispatchEvent(new Event('dados-mudaram'));
        } catch (e) { showError(e); }
        finally { setBusy(false); }
    };

    if (done) return (
        <Modal title={done.type === 'exchange' ? `Vale de troca nº ${done.number}` : `Devolução nº ${done.number}`} size="estreito" close={close}
            footer={<>
                <button className="bt" onClick={() => printReturn(done, company)}><Printer size={16} />Imprimir talão</button>
                {done.type === 'exchange'
                    ? <button className="bt pri" autoFocus onClick={() => { useVoucher({ number: done.number, credit_left: done.credit_left }); close(); }}>Escolher os produtos da troca</button>
                    : <button className="bt pri" autoFocus onClick={close}>Concluir</button>}
            </>}>
            <div className="pilha" style={{ textAlign: 'center' }}>
                <h2 className="num">{money(done.total)}</h2>
                {done.type === 'exchange'
                    ? <div className="fraco">Os produtos voltaram ao stock. O cliente leva outros produtos com este vale (pode usá-lo agora ou depois, com o nº {done.number}).</div>
                    : <div className="troco">Entregue ao cliente<b className="num">{money(done.total)}</b></div>}
            </div>
        </Modal>
    );

    return (
        <Modal title="Devolução de produtos" size="largo" close={close} onSubmit={sale ? go : find}
            footer={sale ? <>
                <button type="button" className="bt" onClick={() => setSale(null)}>Outra venda</button>
                <button className="bt pri" disabled={!chosen.length || invalid || reason.trim().length < 3 || busy}>
                    <Undo2 size={16} />{type === 'exchange' ? `Dar vale de ${money(total)}` : `Devolver ${money(total)}`}</button>
            </> : <><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={!num(number) || busy}>Procurar venda</button></>}>
            {!sale ? (
                <div className="pilha">
                    <Field label="Número da venda (no recibo)" help="Só pode aceitar devoluções das vendas que fez (o gerente aceita de qualquer venda).">
                        <Entry autoFocus inputMode="numeric" className="num" style={{ fontSize: 20 }} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} />
                    </Field>
                </div>
            ) : (
                <div className="pilha">
                    <div className="mudo">Venda nº <b>{sale.number}</b> · {dateTime(sale.created_at)} · {sale.seller}{sale.customer && <> · {sale.customer}</>} · total {money(sale.total)}</div>
                    <div>
                        {sale.items.map((i: any) => (
                            <div key={i.id} className="devolucao-linha">
                                <div><b>{i.name}</b><div className="fraco">Vendido {qty(i.sale_qty)} {i.sale_unit}{i.returned_qty > 0 && ` · já devolvido ${qty(i.returned_qty)}`} · {money(i.unit_value)} / {i.sale_unit}</div></div>
                                <button type="button" className="bt p" disabled={!(i.returnable > 0)} onClick={() => setQtys({ ...qtys, [i.id]: String(i.returnable).replace('.', ',') })}>Tudo</button>
                                <Entry inputMode="decimal" className="num" style={{ textAlign: 'right' }} placeholder="0" disabled={!(i.returnable > 0)}
                                    value={qtys[i.id] || ''} onChange={(e) => setQtys({ ...qtys, [i.id]: e.target.value })} />
                                <span className="direita num">{num(qtys[i.id] || '') > 0 ? money(i.unit_value * num(qtys[i.id])) : <span className="fraco">—</span>}</span>
                            </div>
                        ))}
                    </div>
                    {invalid && <Alert>Não pode devolver mais do que foi vendido (veja o que falta devolver em cada produto).</Alert>}
                    <Segments value={type} onChange={setType} options={[['exchange', 'Troca: leva outros produtos (vale)'], ...(sale.on_credit ? [] : [['refund', 'Leva o dinheiro'] as ['refund', string]])]} />
                    {sale.on_credit && <div className="fraco">Venda a crédito: só troca (para anular a dívida o gerente cancela a venda).</div>}
                    {type === 'refund' && <div className="formas">{Object.entries(METHODS).map(([k, n]) => <button type="button" key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>{n}</button>)}</div>}
                    <Field label="Motivo" required>
                        <Entry value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Porque devolve?" />
                    </Field>
                    <div className="linha quebra" style={{ gap: 6 }}>{REASONS.map((r) => <button type="button" key={r} className="bt p" onClick={() => setReason(r)}>{r}</button>)}</div>
                </div>
            )}
        </Modal>
    );
}

// ---------------------------------------------------------------- cash register (compact)
export function CashPanel({ close }: { close: () => void }) {
    const { company, manager } = useSession();
    const navigate = useNavigate();
    const notify = useNotice();
    const showError = useError();
    const { data: cx, loading, reload } = useData<any>(() => api.get('/cash-register/current'), []);
    const [openingFloat, setOpeningFloat] = useState('');
    const [mov, setMov] = useState<'cash_out' | 'cash_in' | null>(null);
    const [closing, setClosing] = useState(false);
    const update = () => { reload(); window.dispatchEvent(new Event('dados-mudaram')); };
    const open = async () => {
        try { await api.post('/cash-register/open', { opening_float: num(openingFloat) }); notify('Caixa aberto.'); setOpeningFloat(''); update(); } catch (e) { showError(e); }
    };
    const expectedTotal = cx ? Object.values<number>(cx.expected_now).reduce((a, b) => a + b, 0) : 0;

    return (
        <Modal title="Caixa" size="largo" close={close}
            footer={<>
                {manager && <button className="bt fantasma" onClick={() => { close(); navigate('/cash-register'); }}>Histórico dos caixas</button>}
                <span className="cresce" />
                {cx && <>
                    <PrintButtons cx={cx} />
                    <button className="bt" onClick={() => setMov('cash_in')}><ArrowDownCircle size={16} />Suprimento</button>
                    <button className="bt" onClick={() => setMov('cash_out')}><ArrowUpCircle size={16} />Sangria</button>
                    <button className="bt pri" onClick={() => setClosing(true)}><Lock size={16} />Fechar caixa</button>
                </>}
            </>}>
            {loading && cx === null ? <Loading /> : !cx ? (
                <form className="pilha" style={{ maxWidth: 420 }} onSubmit={(e) => { e.preventDefault(); open(); }}>
                    <Field label="Fundo de caixa (numerário para trocos)" help="Pode ser 0">
                        <Entry autoFocus inputMode="decimal" className="num" style={{ fontSize: 18 }} value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} placeholder="0,00" />
                    </Field>
                    <button className="bt pri g"><Unlock size={16} />Abrir caixa</button>
                </form>
            ) : (
                <div className="pilha">
                    <div className="mudo">Aberto às {dateTime(cx.opened_at)}{isOffline() && ' · sem ligação: valores da última vez que o servidor respondeu'}</div>
                    <div className="mini-kpis">
                        <div><span>Vendas ({cx.sales.n})</span><b className="num">{money(cx.sales.total)}</b></div>
                        {Object.entries(METHODS).map(([k, n]) => (cx.expected_now[k] || k === 'cash') ? <div key={k}><span>{n}</span><b className="num">{money(cx.expected_now[k] || 0)}</b></div> : null)}
                        <div style={{ borderColor: 'var(--pri)' }}><span>Total no caixa</span><b className="num">{money(expectedTotal)}</b></div>
                    </div>
                    <SalesReport v={cx.sales} />
                </div>
            )}
            <DrawerSettings />
            {mov && <Movement type={mov} close={() => setMov(null)} done={() => { setMov(null); update(); }} />}
            {closing && cx && <CloseCashRegister cx={cx} close={() => setClosing(false)} done={(r, format) => {
                setClosing(false); update(); notify('Caixa fechado.');
                if (format) printCashRegisterClosing(r, company, format);
            }} />}
        </Modal>
    );
}

/** Drawer of this computer: how it opens (on every sale, never by itself). */
function DrawerSettings() {
    const showError = useError();
    const notify = useNotice();
    const [mode, setMode] = useState<DrawerMode>(drawerMode());
    const [baud, setBaud] = useState(drawerBaud());
    const [port, setPort] = useState(false);
    const { data: srv } = useData<{ server: boolean }>(() => api.get('/cash-register/drawer'), []);
    useEffect(() => { void hasSerialPort().then(setPort); }, []);
    const change = (m: DrawerMode) => { setMode(m); setDrawerMode(m); };
    return (
        <div className="pilha" style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--borda)' }}>
            <h3 style={{ margin: 0 }}><Archive size={16} style={{ verticalAlign: -3 }} /> Gaveta de dinheiro (neste computador)</h3>
            <div className="fraco">Abre sozinha a cada venda concluída. Sem venda, não abre.</div>
            <Segments value={mode} onChange={change} options={[['off', 'Sem gaveta'], ['serial', 'Pela impressora (USB / COM)'], ['server', 'Pelo servidor']]} />
            {mode === 'serial' && (!serialSupported()
                ? <Alert type="aviso">Este navegador não liga à impressora. Use o Chrome ou o Edge, com o endereço em https ou localhost.</Alert>
                : <div className="linha quebra" style={{ gap: 8 }}>
                    <button type="button" className="bt" onClick={async () => { try { await chooseSerialPort(); setPort(true); } catch (e) { if ((e as Error)?.name !== 'NotFoundError') showError(e); } }}>
                        {port ? 'Mudar a porta da impressora' : 'Escolher a porta da impressora'}</button>
                    <Choice value={baud} onChange={(e) => { setBaud(Number(e.target.value)); setDrawerBaud(Number(e.target.value)); }} style={{ width: 130 }}>
                        {[9600, 19200, 38400, 115200].map((b) => <option key={b} value={b}>{b} baud</option>)}
                    </Choice>
                    <button type="button" className="bt" disabled={!port} onClick={async () => { try { await testDrawer(); notify('Comando enviado à gaveta.'); } catch (e) { showError(e); } }}>Testar</button>
                </div>)}
            {mode === 'server' && (srv?.server
                ? <div className="fraco">O servidor abre a gaveta da impressora dele a cada venda.</div>
                : <Alert type="aviso">O servidor não tem a gaveta configurada (DRAWER_DEVICE no ficheiro .env). Peça ao técnico.</Alert>)}
        </div>
    );
}

// ---------------------------------------------------------------- today
export function TodaySales({ close }: { close: () => void }) {
    const { company, manager, s } = useSession();
    const showError = useError();
    const notify = useNotice();
    const today = todayIso();
    const { data, loading, reload } = useData<any[]>(() => api.get(`/sales?from=${today}&to=${today}`), []);
    const [, tick] = useState(0);
    useEffect(() => {
        const r = () => tick((n) => n + 1);
        window.addEventListener('offline-mudou', r);
        return () => window.removeEventListener('offline-mudou', r);
    }, []);
    const mine = pending().filter((p) => p.userId === s.user.id);
    // manager: only their own sales here (everyone's sales are in «Vendas»)
    const list = (data || []).filter((v) => !manager || v.seller === s.user.name);
    const valid = list.filter((v) => v.status === 'completed');
    const total = valid.reduce((t, v) => t + v.total - (v.returned || 0), 0);
    const reprint = async (id: number) => { try { printReceipt(await api.get(`/sales/${id}`), company); } catch (e) { showError(e); } };
    const send = async () => {
        const r = await sendPending(s.user.id, (url, body) => api.post(url, body));
        if (r.sent) { notify(`${r.sent} venda(s) enviada(s).`); reload(); window.dispatchEvent(new Event('dados-mudaram')); }
        else if (isOffline()) notify('Ainda sem ligação.', 'info');
    };

    return (
        <Modal title={`As minhas vendas de hoje`} size="largo" close={close}>
            <div className="pilha">
                {mine.length > 0 && (
                    <div className="cartao pilha" style={{ borderColor: 'var(--aviso, #f59e0b)' }}>
                        <div className="linha entre quebra">
                            <b>{mine.length} venda(s) feitas sem ligação, por enviar</b>
                            <button className="bt p" onClick={send}><RefreshCw size={14} />Enviar agora</button>
                        </div>
                        {mine.map((p) => (
                            <div key={p.id} className="linha entre quebra" style={{ gap: 8 }}>
                                <span>{dateTime(p.at)} · <b className="num">{money(p.preview.total)}</b> · {p.preview.items.length} produto(s)</span>
                                {p.error ? <span className="linha" style={{ gap: 6 }}>
                                    <span className="tag erro" title={p.error}>{p.error}</span>
                                    <button className="bt p" onClick={() => { retryPending(p.id); void send(); }}>Tentar de novo</button>
                                    <button className="bt p perigo" onClick={() => { if (window.confirm('Apagar esta venda? Não será registada (o stock e o caixa não a contam).')) removePending(p.id); }}><Trash2 size={14} /></button>
                                </span> : <span className="tag aviso">por enviar</span>}
                                <button className="bt p fantasma" onClick={() => printReceipt(p.preview, company)}><Printer size={14} /></button>
                            </div>
                        ))}
                    </div>
                )}
                <div className="linha" style={{ gap: 16 }}>
                    <span className="mudo">{valid.length} vendas</span><span>Total: <b className="num">{money(total)}</b></span>
                </div>
                {loading && !data ? <Loading /> : !list.length ? <Empty text="Ainda sem vendas hoje." /> : (
                    <table className="tabela">
                        <thead><tr><th>Nº</th><th>Hora</th><th>Pagamento</th><th className="direita">Total</th><th /></tr></thead>
                        <tbody>{list.map((v) => (
                            <tr key={v.id} className={v.status === 'cancelled' ? 'inativo' : ''}>
                                <td className="num">{v.number}</td><td>{dateTime(v.created_at)}</td>
                                <td>{(v.methods || '').split(', ').filter(Boolean).map((f: string) => METHODS[f] || (f === 'exchange' ? 'Vale' : f === 'credit' ? 'Crédito' : f)).join(', ')}</td>
                                <td className="direita num"><b>{money(v.total)}</b>{v.returned > 0 && <div className="fraco">devolvido {money(v.returned)}</div>}</td>
                                <td className="direita">
                                    {v.status === 'cancelled' && <span className="tag erro">cancelada</span>}
                                    <button className="bt p fantasma" title="Imprimir o recibo de novo" onClick={() => reprint(v.id)}><Printer size={14} /></button>
                                </td>
                            </tr>
                        ))}</tbody>
                    </table>
                )}
            </div>
        </Modal>
    );
}

/** Exchange voucher typed at the payment (voucher number on the slip). */
export async function findVoucher(number: number): Promise<Voucher> {
    const v = await api.get<{ number: number; credit_left: number }>(`/returns/voucher/${number}`);
    if (!(v.credit_left > 0)) throw new ApiError(409, `O vale nº ${number} já foi todo usado.`);
    return v;
}

// ---------------------------------------------------------------- snack bar: orders
/** Today's orders that are still open (preparing / ready): for the button counter. Refreshed every 15 s. */
export function useOpenOrders(enabled: boolean) {
    const [orders, setOrders] = useState<any[]>([]);
    useEffect(() => {
        if (!enabled) return;
        let stop = false;
        const load = () => { if (!isOffline()) api.get<any[]>('/orders').then((l) => { if (!stop) setOrders(l); }).catch(() => undefined); };
        load();
        const t = window.setInterval(load, 15_000);
        window.addEventListener('dados-mudaram', load);
        return () => { stop = true; window.clearInterval(t); window.removeEventListener('dados-mudaram', load); };
    }, [enabled]);
    return orders.filter((o) => o.order_status !== 'delivered');
}

const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));

export function OrdersPanel({ close }: { close: () => void }) {
    const { company } = useSession();
    const showError = useError();
    const { data, reload, setData } = useData<any[]>(() => api.get('/orders'), []);
    useEffect(() => { const t = window.setInterval(() => { void reload(); }, 10_000); return () => window.clearInterval(t); }, [reload]);
    const move = async (o: any, status: string) => {
        try {
            await api.post(`/orders/${o.id}/status`, { status });
            setData((data || []).map((x) => (x.id === o.id ? { ...x, order_status: status } : x)));
            void reload();
            window.dispatchEvent(new Event('dados-mudaram'));
        } catch (e) { showError(e); }
    };
    const kitchen = async (o: any) => { try { printKitchen(await api.get(`/sales/${o.id}`), company); } catch (e) { showError(e); } };
    const preparing = (data || []).filter((o) => o.order_status === 'preparing');
    const ready = (data || []).filter((o) => o.order_status === 'ready');
    const delivered = (data || []).filter((o) => o.order_status === 'delivered');

    const Card = ({ o }: { o: any }) => (
        <div className={`pedido ${o.order_status}`}>
            <div className="linha entre">
                <b className="pedido-num num">{o.order_number}</b>
                <span className="fraco">{ORDER_TYPES[o.order_type] || ''} · {minutesSince(o.created_at)} min</span>
            </div>
            {o.order_name && <div className="pedido-nome">{o.order_name}</div>}
            <div className="pedido-itens">{(o.items || []).map((i: any, k: number) => <div key={k}><b>{qty(i.sale_qty)}×</b> {i.name}</div>)}</div>
            <div className="linha quebra" style={{ gap: 6 }}>
                {o.order_status === 'preparing' && <button className="bt pri p cresce" onClick={() => move(o, 'ready')}><BellRing size={14} />Pronto</button>}
                {o.order_status === 'ready' && <button className="bt ok p cresce" onClick={() => move(o, 'delivered')}><CheckCheck size={14} />Entregue</button>}
                {o.order_status !== 'preparing' && <button className="bt p" title="Voltar a preparar" onClick={() => move(o, 'preparing')}><RotateCcw size={14} /></button>}
                <button className="bt p fantasma" title="Talão da cozinha" onClick={() => kitchen(o)}><Printer size={14} /></button>
            </div>
        </div>
    );
    return (
        <Modal title="Pedidos de hoje" size="largo" close={close}>
            {!data ? <Loading /> : (
                <div className="pilha">
                    <div className="pedidos-colunas">
                        <div><h3><ChefHat size={16} style={{ verticalAlign: -3 }} /> A preparar ({preparing.length})</h3>
                            {preparing.length ? preparing.map((o) => <Card key={o.id} o={o} />) : <div className="fraco">Nada a preparar.</div>}</div>
                        <div><h3><BellRing size={16} style={{ verticalAlign: -3 }} /> Prontos: chamar ({ready.length})</h3>
                            {ready.length ? ready.map((o) => <Card key={o.id} o={o} />) : <div className="fraco">Nenhum pedido à espera.</div>}</div>
                    </div>
                    {delivered.length > 0 && <div className="fraco">Entregues há pouco: {delivered.map((o) => o.order_number).join(', ')}</div>}
                </div>
            )}
        </Modal>
    );
}
