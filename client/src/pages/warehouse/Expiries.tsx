// pages/armazem/Validades.tsx — farmácia: lotes por data de validade (expirados, a expirar, em dia) e abate de expirados.
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Header, Loading, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { date, money, qty } from '@/shared/utils/formatting';

export default function Expiries() {
    const { company } = useSession();
    const days = company.config.expiry_alert_days;
    const [filter, setFilter] = useState<'todos' | 'expirado' | 'a_expirar' | 'ok'>('todos');
    const alert_listeners = useWarning();
    const showError = useError();
    const { data, loading, reload } = useData<any[]>(() => api.get(`/stock/expiries?days=${days}`), [days]);
    const list = (data || []).filter((l) => filter === 'todos' || l.status === filter);
    const account = (e: string) => (data || []).filter((l) => l.status === e).length;
    const value = (e: string) => (data || []).filter((l) => l.status === e).reduce((t, l) => t + l.quantity * l.cost_price, 0);

    const write_off = async (l: any) => {
        if (!confirm(`Abater o lote ${l.number} de ${l.name} (${qty(l.quantity)} ${l.unidade})? Sai do stock como perda.`)) return;
        try {
            await api.post(`/stock/batches/${l.id}/write-off`);
            alert_listeners('Lote abatido.');
            reload();
        } catch (e) {
            showError(e);
        }
    };

    return (
        <>
            <Header
                title="Lotes e validades"
                sub={`Na venda sai sempre primeiro o lote que expira primeiro. Os expirados não se vendem. Aviso: ${days} dias antes (muda em Definições).`}
            />
            <div className="grade g3" style={{ marginBottom: 14 }}>
                <div className="cartao kpi">
                    <div className="kpi-icone erro">{account('expirado')}</div>
                    <div>
                        <b className="num">{money(value('expirado'))}</b>
                        <span>Lotes expirados (valor de custo)</span>
                    </div>
                </div>
                <div className="cartao kpi">
                    <div className="kpi-icone aviso">{account('a_expirar')}</div>
                    <div>
                        <b className="num">{money(value('a_expirar'))}</b>
                        <span>Expiram nos próximos {days} dias</span>
                    </div>
                </div>
                <div className="cartao kpi">
                    <div className="kpi-icone">{account('ok')}</div>
                    <div>
                        <b className="num">{money(value('ok'))}</b>
                        <span>Lotes em dia</span>
                    </div>
                </div>
            </div>
            <div style={{ marginBottom: 12 }}>
                <Segments
                    value={filter}
                    change={setFilter}
                    options={[
                        ['todos', 'Todos'],
                        ['expirado', 'Expirados'],
                        ['a_expirar', 'A expirar'],
                        ['ok', 'Em dia'],
                    ]}
                />
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !list.length ? (
                    <Empty text="Nenhum lote." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Medicamento</th>
                                <th>Lote</th>
                                <th>Validade</th>
                                <th>Estado</th>
                                <th className="direita">Quantidade</th>
                                <th className="direita">Valor (custo)</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {list.map((l) => (
                                <tr key={l.id}>
                                    <td>
                                        <b>{l.name}</b>
                                    </td>
                                    <td className="num">{l.number}</td>
                                    <td>{date(l.expiry)}</td>
                                    <td>
                                        {l.status === 'expirado' ? (
                                            <span className="tag erro">Expirou há {-l.days_left} dias</span>
                                        ) : l.status === 'a_expirar' ? (
                                            <span className="tag aviso">Faltam {l.days_left} dias</span>
                                        ) : (
                                            <span className="tag ok">{l.days_left} dias</span>
                                        )}
                                    </td>
                                    <td className="direita num">
                                        {qty(l.quantity)} {l.unidade}
                                    </td>
                                    <td className="direita num">{money(l.quantity * l.cost_price)}</td>
                                    <td className="direita">
                                        {l.status === 'expirado' && (
                                            <button className="bt p perigo" onClick={() => write_off(l)}>
                                                <Trash2 size={14} />
                                                Abater
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </>
    );
}
