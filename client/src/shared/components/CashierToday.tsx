// shared/components/CaixaHoje.tsx — peças do caixa usadas no ecrã Caixa e no Início de quem está ao balcão:
//   · VendasDeHoje   — só as vendas de HOJE (dia do país), com os totais por forma de pagamento e as devoluções
//   · AbrirGaveta    — abre a gaveta do dinheiro (imprime um talão curto: a impressora abre-a) e regista o motivo
//   · VendasOffline  — vendas feitas sem internet que ainda estão neste aparelho (e as recusadas pelo servidor)
import { useEffect, useState } from 'react';
import { CloudOff, Inbox, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/shared/services/api';
import { onChangeQueue, discard, sendPending, pending, type SaleOffline } from '@/shared/services/offline';
import { useSession } from '@/shared/contexts/SessionContext';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { Alert, Field, Loading, Entry, Modal, Empty } from './ui';
import { now, dateHour, money, METHODS } from '@/shared/utils/formatting';
import { printHtml } from '@/shared/utils/print';

const nameMethod = (f: string) =>
    METHODS[f] || (f === 'credito' ? 'Crédito' : f === 'troca' ? 'Crédito de troca' : f === 'sinal' ? 'Sinal de reserva' : f);

/** As vendas de hoje de quem está ao caixa (o gerente vê as de todos). */
export function TodaysSales({ limit }: { limit?: number }) {
    const { data: h, loading, reload } = useData<any>(() => api.get('/cash-register/today'), []);
    useEffect(() => {
        const f = () => reload();
        window.addEventListener('dados-mudaram', f);
        return () => window.removeEventListener('dados-mudaram', f);
    }, [reload]);
    if (loading && !h) return <Loading />;
    if (!h) return null;
    const list = limit ? h.sales.slice(0, limit) : h.sales;
    return (
        <div className="cartao pilha">
            <div className="linha entre quebra">
                <h2>Vendas de hoje</h2>
                <span className="mudo">
                    {h.n} venda(s){h.cancelled_count ? ` · ${h.cancelled_count} cancelada(s)` : ''}
                    {h.sale_returns.n ? ` · ${h.sale_returns.n} devolução(ões): −${money(h.sale_returns.refunded)}` : ''}
                </span>
            </div>
            <div className="mini-kpis">
                <div style={{ borderColor: 'var(--pri)' }}>
                    <span>Total vendido hoje</span>
                    <b className="num">{money(h.total)}</b>
                </div>
                {h.methods.map((f: any) => (
                    <div key={f.method}>
                        <span>{nameMethod(f.method)}</span>
                        <b className="num">{money(f.total)}</b>
                    </div>
                ))}
            </div>
            {!list.length ? (
                <Empty text="Ainda não há vendas hoje." />
            ) : (
                <div className="tabela-wrap">
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Nº</th>
                                <th>Hora</th>
                                <th>Cliente</th>
                                <th>Pagamento</th>
                                <th className="direita">Total</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {list.map((v: any) => (
                                <tr key={v.id} className={v.status === 'cancelada' ? 'inativo' : ''}>
                                    <td className="num">{v.number}</td>
                                    <td>{dateHour(v.created_at).slice(-5)}</td>
                                    <td>{v.customer || <span className="fraco">—</span>}</td>
                                    <td>{(v.methods || '').split(', ').filter(Boolean).map(nameMethod).join(', ')}</td>
                                    <td className="direita num">
                                        <b>{money(v.total)}</b>
                                    </td>
                                    <td>
                                        {v.status === 'cancelada' && <span className="tag erro">cancelada</span>}
                                        {Number(v.sale_returns) > 0 && <span className="tag aviso">devolução</span>}
                                        {v.made_offline_at && <span className="tag info">offline</span>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}

/**
 * Abrir a gaveta à mão. A gaveta liga-se à impressora de talões: com o controlador da impressora configurado para
 * «abrir a gaveta ao imprimir», imprimir este talão curto abre-a. Cada abertura fica registada com o motivo.
 */
export function OpenDrawer({ class_name = 'bt' }: { class_name?: string }) {
    const { s, company } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const [is_open, setIsOpen] = useState(false);
    const [reason, setReason] = useState('');
    const open = async () => {
        try {
            await api.post('/cash-register/drawer', { reason });
            const mm = company.config.receipt.paper === '58' ? 58 : 80;
            const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
            printHtml(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>@page{size:${mm}mm auto;margin:3mm}
                body{font:12px ui-monospace,Consolas,monospace;width:${mm - 6}mm;margin:0 auto;text-align:center}</style></head><body>
                <b>ABERTURA DE GAVETA</b><br>${esc(dateHour(now()))}<br>${esc(s.user.name)}<br>${esc(reason)}</body></html>`);
            alert_listeners('Gaveta aberta (registado).');
            setIsOpen(false);
            setReason('');
        } catch (e) {
            showError(e);
        }
    };
    return (
        <>
            <button className={class_name} onClick={() => setIsOpen(true)}>
                <Inbox size={16} />
                Abrir gaveta
            </button>
            {is_open && (
                <Modal
                    title="Abrir gaveta"
                    size="estreito"
                    close={() => setIsOpen(false)}
                    onSubmit={open}
                    rodape={
                        <>
                            <button type="button" className="bt" onClick={() => setIsOpen(false)}>
                                Voltar
                            </button>
                            <button className="bt pri" disabled={!reason.trim()}>
                                Abrir gaveta
                            </button>
                        </>
                    }
                >
                    <div className="pilha">
                        <Field label="Porque abre a gaveta?" required help="Fica registado no relatório «Aberturas da gaveta».">
                            <Entry
                                autoFocus
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                                placeholder="Ex.: dar troco, conferir o dinheiro"
                            />
                        </Field>
                        <p className="fraco" style={{ margin: 0 }}>
                            A gaveta abre pela impressora de talões: no controlador da impressora (Windows → Impressoras), ligue a opção
                            «Abrir a gaveta ao imprimir» (Cash drawer / Kick drawer).
                        </p>
                    </div>
                </Modal>
            )}
        </>
    );
}

/** Vendas feitas sem internet que ainda estão neste aparelho. */
export function SalesOffline() {
    const [queue, setQueue] = useState<SaleOffline[]>(pending());
    const [aSend, setASend] = useState(false);
    const alert_listeners = useWarning();
    useEffect(() => onChangeQueue(() => setQueue(pending())), []);
    if (!queue.length) return null;
    const rejected = queue.filter((v) => v.erro);
    const send = async () => {
        setASend(true);
        const n = await sendPending();
        setASend(false);
        alert_listeners(n ? `${n} venda(s) enviada(s).` : 'Ainda sem ligação ao servidor.', n ? 'ok' : 'info');
    };
    return (
        <div className="cartao pilha" style={{ borderColor: '#f59e0b' }}>
            <div className="linha entre quebra">
                <h2>
                    <CloudOff size={18} style={{ verticalAlign: -3 }} /> Vendas guardadas neste aparelho ({queue.length})
                </h2>
                <button className="bt" disabled={aSend} onClick={send}>
                    <RefreshCw size={15} />
                    {aSend ? 'A enviar…' : 'Enviar agora'}
                </button>
            </div>
            <p className="mudo" style={{ margin: 0 }}>
                Feitas sem ligação ao servidor. São enviadas sozinhas quando a ligação voltar; não feche esta conta antes disso.
            </p>
            {rejected.length > 0 && (
                <Alert>
                    O servidor recusou {rejected.length} venda(s). Veja o motivo, registe-a outra vez no ecrã Vender e depois apague-a
                    daqui.
                </Alert>
            )}
            <table className="tabela">
                <thead>
                    <tr>
                        <th>Feita em</th>
                        <th className="direita">Total</th>
                        <th>Estado</th>
                        <th />
                    </tr>
                </thead>
                <tbody>
                    {queue.map((v) => (
                        <tr key={v.uuid}>
                            <td>{dateHour(v.made_at)}</td>
                            <td className="direita num">{money(v.total)}</td>
                            <td>
                                {v.erro ? (
                                    <span className="tag erro" title={v.erro}>
                                        recusada: {v.erro}
                                    </span>
                                ) : (
                                    <span className="tag aviso">por enviar</span>
                                )}
                            </td>
                            <td>
                                {v.erro && (
                                    <button className="bt p fantasma" title="Apagar" onClick={() => discard(v.uuid)}>
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
