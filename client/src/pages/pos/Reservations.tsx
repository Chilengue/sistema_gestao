// pages/pos/Reservations.tsx — the customer pays a down payment and the products are set aside until the deadline.
// Made on the sale screen ("Reserve" button). Here: pick up (sells with the down payment deducted), print, WhatsApp, cancel.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, MessageCircle, Plus, Printer, XCircle } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Loading, Entry, Field, Switch, Modal, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { linkWhatsApp } from '@/shared/components/Notifications';
import { printReceipt, printReservation } from '@/shared/utils/print';
import { date, money, METHODS, qty, prettyPhone } from '@/shared/utils/format';

const STATUSES: Record<string, [string, string]> = { active: ['Activa', 'info'], picked_up: ['Levantada', 'ok'], cancelled: ['Cancelada', ''], expired: ['Expirada', 'aviso'] };

export default function Reservations() {
    const navigate = useNavigate();
    const [version, setView] = useState<number | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/reservations'), []);
    return (
        <>
            <Header title="Reservas" sub="O sinal entra no caixa e os produtos saem do stock disponível até à data limite. Depois disso a reserva expira e volta tudo ao stock.">
                <button className="bt pri" onClick={() => navigate('/sell')}><Plus size={16} />Nova (no ecrã Vender)</button>
            </Header>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Sem reservas. Junte produtos no carrinho e carregue em «Reservar»." /> : (
                    <table className="tabela"><thead><tr><th>Nº</th><th>Cliente</th><th>Telefone</th><th>Até</th><th>Estado</th><th className="direita">Total</th><th className="direita">Sinal</th><th className="direita">Falta</th></tr></thead>
                        <tbody>{data.map((r) => (
                            <tr key={r.id} className="clicavel" onClick={() => setView(r.id)}>
                                <td className="num">{r.number}</td><td><b>{r.customer_name}</b></td><td>{prettyPhone(r.phone) || '—'}</td>
                                <td>{date(r.valid_until)}{r.status === 'active' && <span className={`tag ${r.days <= 1 ? 'erro' : r.days <= 2 ? 'aviso' : ''}`} style={{ marginLeft: 6 }}>{r.days <= 0 ? 'hoje' : `${r.days} d`}</span>}</td>
                                <td><span className={`tag ${STATUSES[r.status][1]}`}>{STATUSES[r.status][0]}</span></td>
                                <td className="direita num">{money(r.total)}</td><td className="direita num">{money(r.down_payment)}</td>
                                <td className="direita num"><b>{r.status === 'active' ? money(r.total - r.down_payment) : '—'}</b></td>
                            </tr>
                        ))}</tbody></table>
                )}
            </div>
            {version && <ReservationDetail id={version} close={() => setView(null)} changed={() => { reload(); window.dispatchEvent(new Event('dados-mudaram')); }} />}
        </>
    );
}

function ReservationDetail({ id, close, changed }: { id: number; close: () => void; changed: () => void }) {
    const { company } = useSession();
    const notify = useNotice();
    const showError = useError();
    const { data: r, reload } = useData<any>(() => api.get(`/reservations/${id}`), [id]);
    const [pickUp, setPickUp] = useState(false);
    const [cancel, setCancel] = useState(false);
    const [refundDownPayment, setRefundDownPayment] = useState(false);
    const msg = r && `Olá ${r.customer_name}! A sua reserva nº ${r.number} na ${company.name} está pronta. Falta pagar ${money(r.total - r.down_payment)}. Pode levantar até ${date(r.valid_until)}.`;

    const confirmCancel = async () => {
        try { await api.post(`/reservations/${id}/cancel`, { refund_down_payment: refundDownPayment }); notify('Reserva cancelada. Os produtos voltaram ao stock.'); setCancel(false); reload(); changed(); }
        catch (e) { showError(e); }
    };

    return (
        <Modal title={r ? `Reserva nº ${r.number} · ${r.customer_name}` : 'Reserva'} size="largo" close={close}
            footer={r && <>
                {r.phone && <a className="bt" target="_blank" rel="noreferrer" href={linkWhatsApp(r.phone, msg)}><MessageCircle size={16} />WhatsApp</a>}
                <button className="bt" onClick={() => printReservation(r, company)}><Printer size={16} />Comprovativo</button>
                {r.status === 'active' && <>
                    <button className="bt perigo" onClick={() => setCancel(true)}><XCircle size={16} />Cancelar</button>
                    <button className="bt pri" onClick={() => setPickUp(true)}><CheckCircle2 size={16} />Levantar</button>
                </>}
            </>}>
            {!r ? <Loading /> : (
                <div className="pilha">
                    <div className="mudo">Feita em {date(r.created_at)} por {r.user_name} · levantar até <b>{date(r.valid_until)}</b> · <span className={`tag ${STATUSES[r.status][1]}`}>{STATUSES[r.status][0]}</span></div>
                    <table className="tabela"><thead><tr><th>Produto</th><th className="direita">Quantidade</th><th className="direita">Preço</th><th className="direita">Total</th></tr></thead>
                        <tbody>{r.items.map((i: any) => <tr key={i.id}><td>{i.name}</td><td className="direita num">{qty(i.sale_qty)} {i.sale_unit}</td><td className="direita num">{money(i.unit_price)}</td><td className="direita num">{money(i.total)}</td></tr>)}</tbody></table>
                    <div className="direita"><div>Total {money(r.total)} · Sinal {money(r.down_payment)}{r.down_payment_method && ` (${METHODS[r.down_payment_method]})`}</div><h2 className="num">Falta pagar {money(r.total - r.down_payment)}</h2></div>
                    {r.notes && <Alert type="info">{r.notes}</Alert>}
                </div>
            )}
            {pickUp && r && <PickUp reservation={r} close={() => setPickUp(false)} done={(v) => { setPickUp(false); reload(); changed(); notify('Reserva levantada e venda registada.'); printReceipt(v, company); }} />}
            {cancel && (
                <Modal title="Cancelar reserva" size="estreito" close={() => setCancel(false)}
                    footer={<><button className="bt" onClick={() => setCancel(false)}>Voltar</button><button className="bt perigo" onClick={confirmCancel}>Cancelar reserva</button></>}>
                    <div className="pilha">
                        <p>Os produtos voltam ao stock.</p>
                        {r?.down_payment > 0 && <Switch checked={refundDownPayment} onChange={setRefundDownPayment} label={`Devolver o sinal (${money(r.down_payment)}) ao cliente`} help="Sai do seu caixa aberto" />}
                    </div>
                </Modal>
            )}
        </Modal>
    );
}

function PickUp({ reservation: r, close, done }: { reservation: any; close: () => void; done: (v: any) => void }) {
    const showError = useError();
    const outstanding = Math.round((r.total - r.down_payment) * 100) / 100;
    const [method, setMethod] = useState('cash');
    const [amount, setAmount] = useState(outstanding.toFixed(2).replace('.', ','));
    const n = Number(amount.replace(',', '.')) || 0;
    const go = async () => {
        try { done(await api.post(`/reservations/${r.id}/pick-up`, { payments: outstanding > 0 ? [{ method, amount: n }] : [] })); } catch (e) { showError(e); }
    };
    return (
        <Modal title="Levantar reserva" size="estreito" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Voltar</button><button className="bt ok" disabled={outstanding > 0 && n < outstanding}>Confirmar venda</button></>}>
            <div className="pilha">
                <div>O sinal de <b>{money(r.down_payment)}</b> já foi pago. Falta <b>{money(outstanding)}</b>.</div>
                {outstanding > 0 && <>
                    <div className="formas">{Object.entries({ ...METHODS, credit: 'Crédito' }).map(([k, name]) => <button type="button" key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>{name}</button>)}</div>
                    <Field label="Valor recebido"><Entry autoFocus inputMode="decimal" className="num" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
                    {method === 'cash' && n > outstanding && <div className="troco">Troco<b className="num">{money(n - outstanding)}</b></div>}
                </>}
            </div>
        </Modal>
    );
}
