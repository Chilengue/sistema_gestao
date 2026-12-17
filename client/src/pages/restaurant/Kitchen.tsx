// pages/restaurante/Cozinha.tsx — ecrã da cozinha: só o que há para fazer, em letra grande. Ideal num tablet ou TV.
import { useState } from 'react';
import { ChefHat, Maximize2, Minimize2, Printer } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Header } from '@/shared/components/ui';
import { useError } from '@/shared/contexts/WarningsContext';
import { printHtml } from '@/shared/utils/print';
import { CardOrder, slipKitchen, useOrdersActiveOnes, type Order } from './Orders';

export default function Kitchen() {
    const { company } = useSession();
    const showError = useError();
    const { orders, reload } = useOrdersActiveOnes(6000);
    const [screenWhole, setScreenWhole] = useState(false);
    const queue = (orders || []).filter((p) => p.status === 'novo' || p.status === 'preparacao');
    const ready = (orders || []).filter((p) => p.status === 'pronto');

    const change = async (p: Order, status: string) => {
        try {
            await api.patch(`/restaurant/orders/${p.id}/status`, { status });
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const flipScreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen?.().catch(() => undefined);
            setScreenWhole(true);
        } else {
            document.exitFullscreen?.();
            setScreenWhole(false);
        }
    };

    return (
        <div className="kitchen">
            <Header title="Cozinha" sub={`${queue.length} pedido(s) por fazer · ${ready.length} pronto(s) à espera de servir`}>
                <button className="bt" onClick={flipScreen}>
                    {screenWhole ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                    {screenWhole ? 'Sair do ecrã inteiro' : 'Ecrã inteiro'}
                </button>
            </Header>
            {!queue.length && (
                <div className="vazio" style={{ padding: 60 }}>
                    <ChefHat size={48} />
                    <div style={{ fontSize: 18 }}>Sem pedidos por fazer. 👌</div>
                </div>
            )}
            <div className="grelha-cozinha">
                {queue.map((p) => (
                    <CardOrder key={p.id} p={p} large>
                        <div className="linha" style={{ gap: 6, marginTop: 8 }}>
                            {p.status === 'novo' ? (
                                <button className="bt pri g cresce" onClick={() => change(p, 'preparacao')}>
                                    Começar a fazer
                                </button>
                            ) : (
                                <button className="bt ok g cresce" onClick={() => change(p, 'pronto')}>
                                    ✔ Pronto
                                </button>
                            )}
                            <button className="bt fantasma" title="Imprimir talão" onClick={() => printHtml(slipKitchen(p, company.name))}>
                                <Printer size={16} />
                            </button>
                        </div>
                    </CardOrder>
                ))}
            </div>
            {ready.length > 0 && (
                <>
                    <div className="secao">Prontos · à espera de servir</div>
                    <div className="linha quebra">
                        {ready.map((p) => (
                            <button key={p.id} className="bt" title="Voltou para a cozinha" onClick={() => change(p, 'preparacao')}>
                                #{p.number}
                                {p.mesa ? ` · mesa ${p.mesa}` : ''} ↩
                            </button>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}
