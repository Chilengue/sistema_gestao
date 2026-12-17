// pages/balcao/Orcamentos.tsx — cotações / proformas (feitas no ecrã Vender). "Vender" abre a cotação no carrinho.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Printer, ShoppingCart, XCircle } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { printQuote, ivaDoc, TYPES_PURCHASE } from '@/shared/utils/print';
import { api } from '@/shared/services/api';
import { Header, Loading, Modal, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { date, dateHour, money, qty } from '@/shared/utils/formatting';

const STATUSES: Record<string, [string, string]> = {
    aberto: ['Em aberto', 'info'],
    convertido: ['Vendido', 'ok'],
    cancelado: ['Cancelado', ''],
    expirado: ['Expirado', 'aviso'],
};

export default function Quotes() {
    const { terms } = useSession();
    const t = terms.quote.toLowerCase();
    const navigate = useNavigate();
    const alert_listeners = useWarning();
    const showError = useError();
    const [ver, setVer] = useState<number | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/quotes'), []);

    const cancel = async (id: number) => {
        if (!confirm(`Cancelar esta ${t}?`)) return;
        try {
            await api.post(`/quotes/${id}/cancel`);
            alert_listeners(`${terms.quote} cancelada.`);
            setVer(null);
            reload();
        } catch (e) {
            showError(e);
        }
    };

    return (
        <>
            <Header
                title={terms.quotes}
                sub="Não mexem no stock. Dentro da validade o preço fica garantido ao passar para venda. Use «Simular» no ecrã Vender para imprimir sem gravar."
            >
                <button className="bt pri" onClick={() => navigate('/sell')}>
                    <Plus size={16} />
                    Novo (no ecrã Vender)
                </button>
            </Header>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text={`Ainda não há ${terms.quotes.toLowerCase()}. Junte produtos no carrinho e carregue em «Guardar ${t}».`} />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Nº</th>
                                <th>Cliente / obra</th>
                                <th>Data</th>
                                <th>Válido até</th>
                                <th>Estado</th>
                                <th className="direita">Total</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((o) => (
                                <tr key={o.id} className="clicavel" onClick={() => setVer(o.id)}>
                                    <td className="num">{o.number}</td>
                                    <td>
                                        <b>{o.customer_name}</b>
                                    </td>
                                    <td>{dateHour(o.created_at)}</td>
                                    <td>{date(o.expiry)}</td>
                                    <td>
                                        <span className={`tag ${STATUSES[o.status][1]}`}>{STATUSES[o.status][0]}</span>
                                    </td>
                                    <td className="direita num">{money(o.total)}</td>
                                    <td className="direita" onClick={(e) => e.stopPropagation()}>
                                        {(o.status === 'aberto' || o.status === 'expirado') && (
                                            <button className="bt p pri" onClick={() => navigate(`/sell?quote=${o.id}`)}>
                                                <ShoppingCart size={14} />
                                                Vender
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {ver && <DetailQuote id={ver} close={() => setVer(null)} cancel={cancel} />}
        </>
    );
}

function DetailQuote({ id, close, cancel }: { id: number; close: () => void; cancel: (id: number) => void }) {
    const navigate = useNavigate();
    const { company, terms } = useSession();
    const { data: o } = useData<any>(() => api.get(`/quotes/${id}`), [id]);
    return (
        <Modal
            title={o ? `${terms.quote} nº ${o.number} · ${o.customer_name}` : terms.quote}
            size="largo"
            close={close}
            rodape={
                o && (
                    <>
                        <button className="bt" onClick={() => printQuote(o, company)}>
                            <Printer size={16} />
                            Imprimir / PDF
                        </button>
                        {o.status === 'aberto' && (
                            <>
                                <button className="bt perigo" onClick={() => cancel(o.id)}>
                                    <XCircle size={16} />
                                    Cancelar {terms.quote.toLowerCase()}
                                </button>
                                <button className="bt pri" onClick={() => navigate(`/sell?quote=${o.id}`)}>
                                    <ShoppingCart size={16} />
                                    Passar para venda
                                </button>
                            </>
                        )}
                    </>
                )
            }
        >
            {!o ? (
                <Loading />
            ) : (
                <div className="pilha">
                    <div className="mudo">
                        Feito em {dateHour(o.created_at)} · tipo de compra{' '}
                        <b>{TYPES_PURCHASE[o.purchase_type] || TYPES_PURCHASE.individual}</b> · válido até <b>{date(o.expiry)}</b>
                        {!o.valid && o.status === 'aberto' && (
                            <span className="tag aviso" style={{ marginLeft: 6 }}>
                                expirado — usa preços actuais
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
                            </tr>
                        </thead>
                        <tbody>
                            {o.items.map((i: any) => (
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
                        {o.discount > 0 && <div className="mudo">Desconto: {money(o.discount)}</div>}
                        {(() => {
                            const iv = ivaDoc(o, company);
                            if (!iv) return <div className="mudo">Sem IVA</div>;
                            return (
                                <div className="mudo">
                                    {iv.acrescido
                                        ? `IVA (${iv.rate}%): + ${money(iv.value)}`
                                        : `IVA incluído (${iv.rate}%): ${money(iv.value)}`}
                                </div>
                            );
                        })()}
                        <h2 className="num">Total {money(o.total)}</h2>
                    </div>
                </div>
            )}
        </Modal>
    );
}
