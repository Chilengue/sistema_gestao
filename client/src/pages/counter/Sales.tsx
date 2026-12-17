// pages/balcao/Vendas.tsx — histórico de vendas, detalhe, reimpressão e cancelamento (gerente).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ban, Printer, Undo2 } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Choice, Modal, SearchBox, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { printReceipt } from '@/shared/utils/print';
import { dateHour, money, METHODS, todayIso, qty } from '@/shared/utils/formatting';

export default function Sales() {
    const { manager } = useSession();
    const homeMonth = todayIso().slice(0, 8) + '01';
    const [from, setFrom] = useState(homeMonth);
    const [until, setUntil] = useState(todayIso());
    const [q, setQ] = useState('');
    const [status, setStatus] = useState('');
    const [ver, setVer] = useState<number | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/sales' + qs({ from, until, q, status })), [from, until, q, status]);
    const valid_ones = (data || []).filter((v) => v.status === 'concluida');
    const total = valid_ones.reduce((t, v) => t + v.total, 0);

    return (
        <>
            <Header title="Vendas" sub={manager ? 'Todas as vendas da empresa.' : 'As suas vendas.'} />
            <div className="linha quebra" style={{ marginBottom: 12 }}>
                <SearchBox value={q} change={setQ} placeholder="Nº da venda ou nome do cliente" />
                <Entry type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />
                <Entry type="date" value={until} onChange={(e) => setUntil(e.target.value)} style={{ width: 160 }} />
                <Choice value={status} onChange={(e) => setStatus(e.target.value)} style={{ width: 160 }}>
                    <option value="">Todas</option>
                    <option value="concluida">Concluídas</option>
                    <option value="cancelada">Canceladas</option>
                </Choice>
            </div>
            <div className="linha" style={{ marginBottom: 12, gap: 16 }}>
                <span className="mudo">{valid_ones.length} vendas</span>
                <span>
                    Total: <b className="num">{money(total)}</b>
                </span>
                {valid_ones.length > 0 && (
                    <span className="mudo">
                        Ticket médio: <b className="num">{money(total / valid_ones.length)}</b>
                    </span>
                )}
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Sem vendas no período." />
                ) : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead>
                                <tr>
                                    <th>Nº</th>
                                    <th>Data</th>
                                    <th>Cliente</th>
                                    <th>Vendedor</th>
                                    <th>Pagamento</th>
                                    <th className="direita">Total</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {data.map((v) => (
                                    <tr
                                        key={v.id}
                                        className={`clicavel ${v.status === 'cancelada' ? 'inativo' : ''}`}
                                        onClick={() => setVer(v.id)}
                                    >
                                        <td className="num">{v.number}</td>
                                        <td>{dateHour(v.created_at)}</td>
                                        <td>{v.customer || <span className="fraco">—</span>}</td>
                                        <td>{v.seller}</td>
                                        <td>
                                            {(v.methods || '')
                                                .split(', ')
                                                .map((f: string) => METHODS[f] || f)
                                                .join(', ')}
                                        </td>
                                        <td className="direita num">
                                            <b>{money(v.total)}</b>
                                        </td>
                                        <td>
                                            {v.status === 'cancelada' && <span className="tag erro">cancelada</span>}
                                            {v.prescription_number && <span className="tag info">receita</span>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {ver && <DetailSale id={ver} close={() => setVer(null)} changed={reload} />}
        </>
    );
}

function DetailSale({ id, close, changed }: { id: number; close: () => void; changed: () => void }) {
    const { manager, company } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const { data: v, setData } = useData<any>(() => api.get(`/sales/${id}`), [id]);
    const [cancel, setCancel] = useState(false);
    const [reason, setReason] = useState('');
    const [give_back, setGiveBack] = useState(false);
    // ainda há alguma coisa por devolver nesta venda?
    const canGiveBack = v?.status === 'concluida' && v.items.some((i: any) => i.sale_qty - (i.returned_qty || 0) > 1e-9);

    const confirmCancellation = async () => {
        try {
            const r = await api.post(`/sales/${id}/cancel`, { reason });
            setData(r);
            setCancel(false);
            alert_listeners('Venda cancelada. O stock foi reposto.');
            changed();
        } catch (e) {
            showError(e);
        }
    };

    return (
        <Modal
            title={v ? `Venda nº ${v.number}` : 'Venda'}
            size="largo"
            close={close}
            rodape={
                v && (
                    <>
                        {manager && v.status === 'concluida' && !v.sale_returns?.length && (
                            <button className="bt perigo" onClick={() => setCancel(true)}>
                                <Ban size={16} />
                                Cancelar venda
                            </button>
                        )}
                        {canGiveBack && (
                            <button className="bt" onClick={() => setGiveBack(true)}>
                                <Undo2 size={16} />
                                Devolver / trocar
                            </button>
                        )}
                        <button className="bt" onClick={() => printReceipt(v, company)}>
                            <Printer size={16} />
                            Imprimir recibo
                        </button>
                    </>
                )
            }
        >
            {!v ? (
                <Loading />
            ) : (
                <div className="pilha">
                    {v.status === 'cancelada' && (
                        <Alert>
                            Cancelada em {dateHour(v.cancelled_at)}: {v.cancel_reason}
                        </Alert>
                    )}
                    <div className="grade g3 mudo">
                        <span>
                            Data: <b>{dateHour(v.created_at)}</b>
                        </span>
                        <span>
                            Vendedor: <b>{v.seller}</b>
                        </span>
                        <span>
                            Cliente: <b>{v.customer || '—'}</b>
                        </span>
                        {v.prescription_number && (
                            <span>
                                Receita: <b>{v.prescription_number}</b>
                                {v.prescription_doctor && ` · ${v.prescription_doctor}`}
                            </span>
                        )}
                    </div>
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Produto</th>
                                <th className="direita">Quantidade</th>
                                <th className="direita">Preço</th>
                                <th className="direita">Total</th>
                                <th>Lote</th>
                            </tr>
                        </thead>
                        <tbody>
                            {v.items.map((i: any) => (
                                <tr key={i.id}>
                                    <td>
                                        {i.name}
                                        {i.returned_qty > 0 && (
                                            <div>
                                                <span className="tag aviso">
                                                    devolvido {qty(i.returned_qty)} {i.sale_unit}
                                                </span>
                                            </div>
                                        )}
                                    </td>
                                    <td className="direita num">
                                        {qty(i.sale_qty)} {i.sale_unit}
                                        {i.mode === 'embalagem' && <div className="fraco">= {qty(i.quantity)} unid. base</div>}
                                    </td>
                                    <td className="direita num">{money(i.unit_price)}</td>
                                    <td className="direita num">{money(i.total)}</td>
                                    <td>{i.batches?.map((l: any) => l.number).join(', ') || '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="grade g2">
                        <div>
                            {v.payments.map((p: any, k: number) => (
                                <div key={k} className="linha entre">
                                    <span>{METHODS[p.method] || (p.method === 'troca' ? 'Crédito de troca' : p.method)}</span>
                                    <span className="num">{money(p.value)}</span>
                                </div>
                            ))}
                            {v.change_due > 0 && (
                                <div className="linha entre mudo">
                                    <span>Troco</span>
                                    <span className="num">{money(v.change_due)}</span>
                                </div>
                            )}
                        </div>
                        <div className="direita">
                            {v.discount > 0 && (
                                <div className="mudo">
                                    Subtotal {money(v.subtotal)} · desconto {money(v.discount)}
                                </div>
                            )}
                            <h2 className="num">Total {money(v.total)}</h2>
                            {manager && v.total_cost !== undefined && (
                                <div className="fraco">Ganho: {money(v.total - (v.vat_added ? v.vat_amount : 0) - v.total_cost)}</div>
                            )}
                        </div>
                    </div>
                    {v.sale_returns?.length > 0 && (
                        <div className="pilha" style={{ gap: 6 }}>
                            <h3>Devoluções</h3>
                            {v.sale_returns.map((d: any) => (
                                <div key={d.id} className="linha entre caixa-suave">
                                    <span>
                                        Nº {d.number} · {dateHour(d.created_at)} · {d.user} · <i>{d.reason}</i>
                                    </span>
                                    <span className="num">
                                        {money(d.value)} ·{' '}
                                        {d.type === 'troca' ? (
                                            d.credit_used > 0 ? (
                                                'trocado'
                                            ) : (
                                                <>crédito de troca {money(d.credito - d.credit_used)}</>
                                            )
                                        ) : d.credit_deducted > 0 && !d.refunded ? (
                                            'abateu a dívida'
                                        ) : (
                                            `devolvido em ${METHODS[d.method] || d.method}`
                                        )}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
            {give_back && v && (
                <GiveBack
                    venda={v}
                    close={() => setGiveBack(false)}
                    done={(r) => {
                        setGiveBack(false);
                        changed();
                        api.get(`/sales/${id}`).then(setData);
                        return r;
                    }}
                />
            )}
            {cancel && (
                <Modal
                    title="Cancelar venda"
                    size="estreito"
                    close={() => setCancel(false)}
                    onSubmit={confirmCancellation}
                    rodape={
                        <>
                            <button type="button" className="bt" onClick={() => setCancel(false)}>
                                Voltar
                            </button>
                            <button className="bt perigo" disabled={reason.trim().length < 5}>
                                Cancelar venda
                            </button>
                        </>
                    }
                >
                    <div className="pilha">
                        <Alert type="aviso">Os produtos voltam ao stock (aos mesmos lotes) e a venda deixa de contar nos ganhos.</Alert>
                        <Field label="Motivo" required help="Mínimo 5 letras">
                            <Entry autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
                        </Field>
                    </div>
                </Modal>
            )}
        </Modal>
    );
}

/**
 * Devolver / trocar produtos desta venda: escolhe-se o que volta e quanto, se está em bom estado e o motivo.
 * Dinheiro de volta → sai do caixa (ou abate a dívida da venda a crédito). Troca → o valor fica como crédito
 * e abre-se o ecrã Vender para o cliente levar outro produto (paga só a diferença, ou recebe-a de volta).
 */
function GiveBack({ venda: sale, close, done }: { venda: any; close: () => void; done: (r: any) => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const navigate = useNavigate();
    const items = sale.items.filter((i: any) => i.sale_qty - (i.returned_qty || 0) > 1e-9);
    const [qtys, setQtys] = useState<Record<number, string>>({});
    const [damaged, setDamaged] = useState<Record<number, boolean>>({});
    const [type, setType] = useState<'reembolso' | 'troca'>('reembolso');
    const [method, setMethod] = useState('numerario');
    const [reason, setReason] = useState('');
    const [aSend, setASend] = useState(false);
    // o que o cliente pagou por unidade (o desconto da venda repartido pelos produtos)
    const sum = sale.items.reduce((t: number, i: any) => t + i.total, 0);
    const factor = sum > 0 ? sale.total / sum : 0;
    const num = (v: string) => Number(String(v || '').replace(',', '.')) || 0;
    const selected = items.filter((i: any) => num(qtys[i.id]) > 0);
    const value = selected.reduce((t: number, i: any) => t + (i.total / i.sale_qty) * num(qtys[i.id]) * factor, 0);
    const exceeds = items.find((i: any) => num(qtys[i.id]) > i.sale_qty - (i.returned_qty || 0) + 1e-9);

    const confirm = async () => {
        setASend(true);
        try {
            const r = await api.post(`/sales/${sale.id}/returns`, {
                items: selected.map((i: any) => ({ sale_item_id: i.id, qty: num(qtys[i.id]), restock: !damaged[i.id] })),
                type,
                method,
                reason,
            });
            done(r);
            if (type === 'troca' && r.credit_available > 0) {
                alert_listeners(`Crédito de ${money(r.credit_available)} para a troca. Escolha o produto novo.`);
                navigate(`/sell?exchange=${r.id}`);
            } else {
                alert_listeners(
                    r.refunded > 0
                        ? `Devolva ${money(r.refunded)} ao cliente (${METHODS[r.method] || r.method}).`
                        : 'Devolução registada: abateu a dívida do cliente.',
                );
            }
        } catch (e) {
            showError(e);
        } finally {
            setASend(false);
        }
    };

    return (
        <Modal
            title={`Devolver produtos · venda nº ${sale.number}`}
            size="largo"
            close={close}
            onSubmit={confirm}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Voltar
                    </button>
                    <button className="bt pri" disabled={aSend || !selected.length || !!exceeds || reason.trim().length < 3}>
                        {aSend ? 'A registar…' : type === 'troca' ? `Trocar (crédito ${money(value)})` : `Devolver ${money(value)}`}
                    </button>
                </>
            }
        >
            <div className="pilha">
                <table className="tabela">
                    <thead>
                        <tr>
                            <th>Produto</th>
                            <th className="direita">Vendido</th>
                            <th className="direita">Devolver</th>
                            <th>Estado</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((i: any) => {
                            const remaining = i.sale_qty - (i.returned_qty || 0);
                            return (
                                <tr key={i.id}>
                                    <td>
                                        {i.name}
                                        <div className="fraco">
                                            {money((i.total / i.sale_qty) * factor)} / {i.sale_unit}
                                        </div>
                                    </td>
                                    <td className="direita num">
                                        {qty(remaining)} {i.sale_unit}
                                    </td>
                                    <td className="direita">
                                        <Entry
                                            inputMode="decimal"
                                            style={{ width: 90, textAlign: 'right' }}
                                            placeholder="0"
                                            value={qtys[i.id] || ''}
                                            onChange={(e) => setQtys({ ...qtys, [i.id]: e.target.value })}
                                        />
                                        <button
                                            type="button"
                                            className="bt p fantasma"
                                            onClick={() => setQtys({ ...qtys, [i.id]: String(remaining) })}
                                        >
                                            tudo
                                        </button>
                                    </td>
                                    <td>
                                        <label className="interruptor">
                                            <input
                                                type="checkbox"
                                                checked={!!damaged[i.id]}
                                                onChange={(e) => setDamaged({ ...damaged, [i.id]: e.target.checked })}
                                            />
                                            <span>Estragado (não volta ao stock)</span>
                                        </label>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {exceeds && (
                    <Alert>
                        De «{exceeds.name}» só pode devolver {qty(exceeds.sale_qty - (exceeds.returned_qty || 0))} {exceeds.sale_unit}.
                    </Alert>
                )}
                <div className="segmentos">
                    <button type="button" className={type === 'reembolso' ? 'on' : ''} onClick={() => setType('reembolso')}>
                        Devolver o dinheiro
                    </button>
                    <button type="button" className={type === 'troca' ? 'on' : ''} onClick={() => setType('troca')}>
                        Trocar por outro produto
                    </button>
                </div>
                {type === 'reembolso' ? (
                    <Field
                        label="Como devolve o dinheiro"
                        help="Sai do seu caixa aberto. Se a venda foi a crédito, primeiro abate o que o cliente ainda deve."
                    >
                        <Choice value={method} onChange={(e) => setMethod(e.target.value)}>
                            {Object.entries(METHODS).map(([k, n]) => (
                                <option key={k} value={k}>
                                    {n}
                                </option>
                            ))}
                        </Choice>
                    </Field>
                ) : (
                    <Alert type="info">
                        O valor fica como crédito e abre o ecrã Vender: o cliente escolhe o produto novo e paga só a diferença (ou recebe-a
                        de volta, se o novo for mais barato).
                    </Alert>
                )}
                <Field label="Motivo" required help="Ex.: produto errado, tamanho errado, avariado">
                    <Entry value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Produto errado" />
                </Field>
            </div>
        </Modal>
    );
}
