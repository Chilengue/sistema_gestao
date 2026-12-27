// pages/balcao/Reservas.tsx — o cliente paga um sinal e os produtos ficam separados até à data limite.
// Feitas no ecrã Vender (botão "Reservar"). Aqui: levantar (vende com o sinal descontado), imprimir, WhatsApp, cancelar.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, MessageCircle, Plus, Printer, XCircle } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Loading, Entry, Field, Toggle, Modal, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { linkWhatsApp } from '@/shared/components/Notifications';
import { printReservation } from '@/shared/utils/print';
import { SaleDone } from '@/shared/components/SaleDone';
import { date, money, METHODS, qty, phonePretty } from '@/shared/utils/formatting';

const STATUSES: Record<string, [string, string]> = {
    ativa: ['Activa', 'info'],
    levantada: ['Levantada', 'ok'],
    cancelada: ['Cancelada', ''],
    expirada: ['Expirada', 'aviso'],
};

export default function Reservations() {
    const navigate = useNavigate();
    const [ver, setVer] = useState<number | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/reservations'), []);
    return (
        <>
            <Header
                title="Reservas"
                sub="O sinal entra no caixa e os produtos saem do stock disponível até à data limite. Depois disso a reserva expira e volta tudo ao stock."
            >
                <button className="bt pri" onClick={() => navigate('/sell')}>
                    <Plus size={16} />
                    Nova (no ecrã Vender)
                </button>
            </Header>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Sem reservas. Junte produtos no carrinho e carregue em «Reservar»." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Nº</th>
                                <th>Cliente</th>
                                <th>Telefone</th>
                                <th>Até</th>
                                <th>Estado</th>
                                <th className="direita">Total</th>
                                <th className="direita">Sinal</th>
                                <th className="direita">Falta</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((r) => (
                                <tr key={r.id} className="clicavel" onClick={() => setVer(r.id)}>
                                    <td className="num">{r.number}</td>
                                    <td>
                                        <b>{r.customer_name}</b>
                                    </td>
                                    <td>{phonePretty(r.phone) || '—'}</td>
                                    <td>
                                        {date(r.expiry)}
                                        {r.status === 'ativa' && (
                                            <span
                                                className={`tag ${r.days <= 1 ? 'erro' : r.days <= 2 ? 'aviso' : ''}`}
                                                style={{ marginLeft: 6 }}
                                            >
                                                {r.days <= 0 ? 'today' : `${r.days} d`}
                                            </span>
                                        )}
                                    </td>
                                    <td>
                                        <span className={`tag ${STATUSES[r.status][1]}`}>{STATUSES[r.status][0]}</span>
                                    </td>
                                    <td className="direita num">{money(r.total)}</td>
                                    <td className="direita num">{money(r.sinal)}</td>
                                    <td className="direita num">
                                        <b>{r.status === 'ativa' ? money(r.total - r.sinal) : '—'}</b>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {ver && (
                <DetailReservation
                    id={ver}
                    close={() => setVer(null)}
                    changed={() => {
                        reload();
                        window.dispatchEvent(new Event('dados-mudaram'));
                    }}
                />
            )}
        </>
    );
}

function DetailReservation({ id, close, changed }: { id: number; close: () => void; changed: () => void }) {
    const { company } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const { data: r, reload } = useData<any>(() => api.get(`/reservations/${id}`), [id]);
    const [pick_up, setPickUp] = useState(false);
    const [sale, setSale] = useState<any>(null);
    const [cancel, setCancel] = useState(false);
    const [giveBackDeposit, setGiveBackDeposit] = useState(false);
    const msg =
        r &&
        `Olá ${r.customer_name}! A sua reserva nº ${r.number} na ${company.name} está pronta. Falta pagar ${money(r.total - r.sinal)}. Pode levantar até ${date(r.expiry)}.`;

    const confirmCancel = async () => {
        try {
            await api.post(`/reservations/${id}/cancel`, { give_back_deposit: giveBackDeposit });
            alert_listeners('Reserva cancelada. Os produtos voltaram ao stock.');
            setCancel(false);
            reload();
            changed();
        } catch (e) {
            showError(e);
        }
    };

    return (
        <Modal
            title={r ? `Reserva nº ${r.number} · ${r.customer_name}` : 'Reserva'}
            size="largo"
            close={close}
            rodape={
                r && (
                    <>
                        {r.phone && (
                            <a className="bt" target="_blank" rel="noreferrer" href={linkWhatsApp(r.phone, msg)}>
                                <MessageCircle size={16} />
                                WhatsApp
                            </a>
                        )}
                        <button className="bt" onClick={() => printReservation(r, company)}>
                            <Printer size={16} />
                            Comprovativo
                        </button>
                        {r.status === 'ativa' && (
                            <>
                                <button className="bt perigo" onClick={() => setCancel(true)}>
                                    <XCircle size={16} />
                                    Cancelar
                                </button>
                                <button className="bt pri" onClick={() => setPickUp(true)}>
                                    <CheckCircle2 size={16} />
                                    Levantar
                                </button>
                            </>
                        )}
                    </>
                )
            }
        >
            {!r ? (
                <Loading />
            ) : (
                <div className="pilha">
                    <div className="mudo">
                        Feita em {date(r.created_at)} por {r.user} · levantar até <b>{date(r.expiry)}</b> ·{' '}
                        <span className={`tag ${STATUSES[r.status][1]}`}>{STATUSES[r.status][0]}</span>
                    </div>
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Produto</th>
                                <th className="direita">Quantidade</th>
                                <th className="direita">Preço</th>
                                <th className="direita">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {r.items.map((i: any) => (
                                <tr key={i.id}>
                                    <td>{i.name}</td>
                                    <td className="direita num">
                                        {qty(i.sale_qty)} {i.sale_unit}
                                    </td>
                                    <td className="direita num">{money(i.unit_price)}</td>
                                    <td className="direita num">{money(i.total)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="direita">
                        <div>
                            Total {money(r.total)} · Sinal {money(r.sinal)}
                            {r.deposit_method && ` (${METHODS[r.deposit_method]})`}
                        </div>
                        <h2 className="num">Falta pagar {money(r.total - r.sinal)}</h2>
                    </div>
                    {r.obs && <Alert type="info">{r.obs}</Alert>}
                </div>
            )}
            {pick_up && r && (
                <PickUp
                    reserva={r}
                    close={() => setPickUp(false)}
                    done={(v) => {
                        setPickUp(false);
                        reload();
                        changed();
                        alert_listeners('Reserva levantada e venda registada.');
                        setSale(v);
                    }}
                />
            )}
            {sale && <SaleDone sale={sale} next="Fechar" close={() => setSale(null)} />}
            {cancel && (
                <Modal
                    title="Cancelar reserva"
                    size="estreito"
                    close={() => setCancel(false)}
                    rodape={
                        <>
                            <button className="bt" onClick={() => setCancel(false)}>
                                Voltar
                            </button>
                            <button className="bt perigo" onClick={confirmCancel}>
                                Cancelar reserva
                            </button>
                        </>
                    }
                >
                    <div className="pilha">
                        <p>Os produtos voltam ao stock.</p>
                        {r?.sinal > 0 && (
                            <Toggle
                                checked={giveBackDeposit}
                                change={setGiveBackDeposit}
                                label={`Devolver o sinal (${money(r.sinal)}) ao cliente`}
                                help="Sai do seu caixa aberto"
                            />
                        )}
                    </div>
                </Modal>
            )}
        </Modal>
    );
}

function PickUp({ reserva: r, close, done }: { reserva: any; close: () => void; done: (v: any) => void }) {
    const showError = useError();
    const missing = Math.round((r.total - r.sinal) * 100) / 100;
    const [method, setMethod] = useState('numerario');
    const [value, setValue] = useState(missing.toFixed(2).replace('.', ','));
    const n = Number(value.replace(',', '.')) || 0;
    const ir = async () => {
        try {
            done(await api.post(`/reservations/${r.id}/pick-up`, { payments: missing > 0 ? [{ method, value: n }] : [] }));
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title="Levantar reserva"
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Voltar
                    </button>
                    <button className="bt ok" disabled={missing > 0 && n < missing}>
                        Confirmar venda
                    </button>
                </>
            }
        >
            <div className="pilha">
                <div>
                    O sinal de <b>{money(r.sinal)}</b> já foi pago. Falta <b>{money(missing)}</b>.
                </div>
                {missing > 0 && (
                    <>
                        <div className="formas">
                            {Object.entries({ ...METHODS, credito: 'Crédito' }).map(([k, name]) => (
                                <button type="button" key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>
                                    {name}
                                </button>
                            ))}
                        </div>
                        <Field label="Valor recebido">
                            <Entry autoFocus inputMode="decimal" className="num" value={value} onChange={(e) => setValue(e.target.value)} />
                        </Field>
                        {method === 'numerario' && n > missing && (
                            <div className="troco">
                                Troco<b className="num">{money(n - missing)}</b>
                            </div>
                        )}
                    </>
                )}
            </div>
        </Modal>
    );
}
