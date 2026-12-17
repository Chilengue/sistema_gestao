// pages/painel/InicioCaixa.tsx — Início simples para quem está ao balcão (caixa): o que faz durante o dia,
// em botões grandes, e as vendas de HOJE. O gerente/administrador vê o painel de gestão (com atalho para este ecrã).
import { Link } from 'react-router-dom';
import { LayoutDashboard, Lock, Receipt, ShoppingCart, Undo2, Unlock, Wallet } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { useData } from '@/shared/hooks';
import { Header } from '@/shared/components/ui';
import { OpenDrawer, TodaysSales, SalesOffline } from '@/shared/components/CashierToday';
import { now, dateHour, money, timezoneCountry, greeting } from '@/shared/utils/formatting';
import { localeCurrent } from '@/shared/i18n';

export default function CashierHome({ backDashboard }: { backDashboard?: () => void }) {
    const { s } = useSession();
    const { data: cx } = useData<any>(() => api.get('/cash-register/current').catch(() => null), []);
    return (
        <>
            <Header
                title={`${greeting()}, ${s.user.name.split(' ')[0]}`}
                sub={now().toLocaleDateString(localeCurrent(), {
                    timeZone: timezoneCountry(),
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                })}
            >
                {backDashboard && (
                    <button className="bt" onClick={backDashboard}>
                        <LayoutDashboard size={16} />
                        Painel de gestão
                    </button>
                )}
            </Header>
            <div className="inicio-caixa">
                <Link to="/sell" className="atalho principal">
                    <ShoppingCart size={30} />
                    <b>Vender</b>
                    <small>Nova venda</small>
                </Link>
                <Link to="/cash-register" className={`atalho ${cx ? '' : 'aviso'}`}>
                    {cx ? <Lock size={28} /> : <Unlock size={28} />}
                    <b>{cx ? 'O meu caixa' : 'Abrir caixa'}</b>
                    <small>
                        {cx
                            ? `Aberto às ${dateHour(cx.opened_at).slice(-5)} · ${money(cx.sales?.total || 0)}`
                            : 'Fechado: abra para vender'}
                    </small>
                </Link>
                <Link to="/sales" className="atalho">
                    <Undo2 size={28} />
                    <b>Devolver / trocar</b>
                    <small>Abra a venda e escolha o que volta</small>
                </Link>
                <Link to="/sales" className="atalho">
                    <Receipt size={28} />
                    <b>Vendas feitas</b>
                    <small>Reimprimir recibos</small>
                </Link>
                <div className="atalho sem-link">
                    <Wallet size={28} />
                    <b>Gaveta</b>
                    <OpenDrawer class_name="bt p" />
                </div>
            </div>
            <div className="pilha" style={{ marginTop: 16 }}>
                <SalesOffline />
                <TodaysSales />
            </div>
        </>
    );
}
