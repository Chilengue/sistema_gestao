// pages/management/Access.tsx — Settings → Access and audit (administrator only).
//   · who is using the system NOW (activity in the last 5 minutes);
//   · each sign-in: user, device (name given on the device or model), system, browser, IP,
//     location (if the person allowed it in the browser), sign-in time and last activity;
//   · end the session of a device (e.g. lost phone, someone forgot to sign out);
//   · action log (sign-ins, cancellations, created users, closed cash registers…).
import { useEffect, useState } from 'react';
import { LogOut, MapPin, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Avatar } from '@/shared/components/Icons';
import { Loading, Choice, Modal, Segments, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { dateTime, roleName } from '@/shared/utils/format';

interface Access {
    id: number; user_id: number; name: string; username: string; role: string; photo: string; ip: string; device: string; device_id: string;
    system: string; browser: string; device_type: string; details: Record<string, any>; latitude: number | null; longitude: number | null; precision_m: number | null;
    entered_at: string; last_seen_at: string; ended_at: string | null; online: boolean; this_session: boolean;
}

const ACTIONS: Record<string, string> = {
    login: 'Entrou', 'company.created': 'Empresa criada', 'user.created': 'Utilizador criado', 'user.updated': 'Utilizador alterado',
    'sale.cancelled': 'Venda cancelada', 'return.exchange': 'Devolução (troca)', 'company.type': 'Tipo de negócio mudado', 'return.refund': 'Devolução (dinheiro)', 'cash_register.closed': 'Caixa fechado', 'session.ended': 'Sessão terminada pelo administrador',
};

/** "há 3 min", "há 2 h", "ontem 14:05" */
function howLongAgo(v: string) {
    const s = (Date.now() - new Date(v).getTime()) / 1000;
    if (s < 60) return 'agora mesmo';
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
    return dateTime(v);
}
const DeviceIcon = ({ t }: { t: string }) => (t === 'telemóvel' ? <Smartphone size={15} /> : t === 'tablet' ? <Tablet size={15} /> : <Monitor size={15} />);
const map = (a: Access) => `https://www.openstreetmap.org/?mlat=${a.latitude}&mlon=${a.longitude}#map=17/${a.latitude}/${a.longitude}`;

export default function AccessTab() {
    const { type } = useSession();
    const notify = useNotice();
    const showError = useError();
    const [view, setView] = useState<'access' | 'actions'>('access');
    const [who, setWho] = useState('');
    const [viewing, setViewing] = useState<Access | null>(null);
    const { data: users } = useData<any[]>(() => api.get('/users'), []);
    const { data: access, loading, reload } = useData<Access[]>(() => api.get('/access-logs' + qs({ user_id: who })), [who]);
    const { data: actions, reload: recActions } = useData<any[]>(() => api.get('/access-logs/actions' + qs({ user_id: who })), [who]);

    // refreshes on its own every 30 seconds
    useEffect(() => { const t = setInterval(() => { reload(); recActions(); }, 30_000); return () => clearInterval(t); }, [reload, recActions]);

    const end = async (a: Access) => {
        if (!confirm(`Terminar a sessão de ${a.name} em "${a.device || a.system}"? Esse aparelho vai ter de entrar outra vez.`)) return;
        try { await api.post(`/access-logs/${a.id}/terminate`); notify('Sessão terminada.'); setViewing(null); reload(); recActions(); } catch (e) { showError(e); }
    };

    const list = access || [];
    const online = list.filter((a) => a.online);
    const today = new Date().toDateString();
    const peopleToday = new Set(list.filter((a) => new Date(a.last_seen_at).toDateString() === today).map((a) => a.user_id)).size;
    const devices = new Set(list.map((a) => a.device_id || `${a.system}|${a.browser}|${a.ip}`)).size;

    return (
        <div className="pilha">
            <div className="mini-kpis">
                <div style={{ borderColor: 'var(--ok)' }}><span>Em linha agora</span><b className="num">{online.length}</b></div>
                <div><span>Pessoas hoje</span><b className="num">{peopleToday}</b></div>
                <div><span>Aparelhos diferentes</span><b className="num">{devices}</b></div>
            </div>
            {online.length > 0 && (
                <div className="cartao">
                    <h2 style={{ marginBottom: 10 }}>A usar o sistema agora</h2>
                    <div className="linha quebra" style={{ gap: 10 }}>
                        {online.map((a) => (
                            <button key={a.id} className="bt" style={{ height: 'auto', padding: '6px 10px' }} onClick={() => setViewing(a)}>
                                <Avatar name={a.name} photo={a.photo} size={28} />
                                <span style={{ textAlign: 'left' }}><b>{a.name}</b><br /><small className="fraco"><DeviceIcon t={a.device_type} /> {a.device || a.system}</small></span>
                                <span className="ponto-online" title="Em linha" />
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="linha entre quebra" style={{ gap: 10 }}>
                <Segments value={view} onChange={setView} options={[['access', 'Entradas e aparelhos'], ['actions', 'Registo de acções']]} />
                <div className="linha" style={{ gap: 8 }}>
                    <Choice value={who} onChange={(e) => setWho(e.target.value)} style={{ minWidth: 200 }}>
                        <option value="">Todos os utilizadores</option>
                        {users?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </Choice>
                    <button className="bt" onClick={() => { reload(); recActions(); }} title="Actualizar"><RefreshCw size={15} /></button>
                </div>
            </div>

            {view === 'access' ? (
                <div className="cartao sem-padding">
                    {loading && !access ? <Loading /> : !list.length ? <Empty text="Ainda não há entradas registadas (começam a ser registadas a partir desta versão)." /> : (
                        <div className="tabela-wrap">
                            <table className="tabela">
                                <thead><tr><th>Utilizador</th><th>Estado</th><th>Dispositivo</th><th>IP</th><th>Localização</th><th>Entrou</th><th>Última actividade</th><th /></tr></thead>
                                <tbody>{list.map((a) => (
                                    <tr key={a.id} className="clicavel" onClick={() => setViewing(a)}>
                                        <td><div className="utilizador-celula"><Avatar name={a.name} photo={a.photo} size={28} />
                                            <div><b>{a.name}</b><div className="fraco">{roleName(a.role, type)}</div></div></div></td>
                                        <td>{a.online ? <span className="tag ok">em linha{a.this_session ? ' (você)' : ''}</span>
                                            : a.ended_at ? <span className="tag">saiu</span> : <span className="tag aviso">inactivo</span>}</td>
                                        <td><div className="linha" style={{ gap: 6 }}><DeviceIcon t={a.device_type} /><div><b>{a.device || '—'}</b>
                                            <div className="fraco">{[a.system, a.browser].filter(Boolean).join(' · ')}{a.details?.installed ? ' · app instalada' : ''}</div></div></div></td>
                                        <td className="num">{a.ip || '—'}</td>
                                        <td onClick={(e) => e.stopPropagation()}>{a.latitude !== null
                                            ? <a href={map(a)} target="_blank" rel="noreferrer"><MapPin size={14} style={{ verticalAlign: -2 }} /> Ver no mapa</a>
                                            : <span className="fraco">não autorizada</span>}{a.precision_m ? <div className="fraco">± {a.precision_m.toLocaleString('pt-PT')} m</div> : null}</td>
                                        <td>{dateTime(a.entered_at)}</td>
                                        <td>{howLongAgo(a.last_seen_at)}</td>
                                        <td className="direita" onClick={(e) => e.stopPropagation()}>
                                            {!a.ended_at && !a.this_session && <button className="bt p fantasma" title="Terminar esta sessão" onClick={() => end(a)}><LogOut size={15} /></button>}
                                        </td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </div>
                    )}
                </div>
            ) : (
                <div className="cartao sem-padding">
                    {!actions ? <Loading /> : !actions.length ? <Empty text="Sem acções registadas." /> : (
                        <div className="tabela-wrap">
                            <table className="tabela">
                                <thead><tr><th>Quando</th><th>Utilizador</th><th>Acção</th><th>Detalhe</th></tr></thead>
                                <tbody>{actions.map((x) => (
                                    <tr key={x.id}>
                                        <td>{dateTime(x.created_at)}</td>
                                        <td><div className="utilizador-celula"><Avatar name={x.name || '?'} photo={x.photo} size={24} />{x.name || '—'}</div></td>
                                        <td><b>{ACTIONS[x.action] || x.action}</b></td>
                                        <td className="fraco">{x.details || '—'}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
            <p className="fraco" style={{ margin: 0 }}>
                O navegador não revela o nome do computador: o dispositivo é o nome dado em «A minha foto e este dispositivo» (menu do utilizador) ou o modelo indicado pelo navegador.
                A localização só aparece se a pessoa autorizar quando o navegador perguntar. Numa rede local, o IP é o do aparelho na loja.
            </p>

            {viewing && (
                <Modal title={`${viewing.name} · ${viewing.device || viewing.system}`} close={() => setViewing(null)}
                    footer={<>{!viewing.ended_at && !viewing.this_session && <button className="bt perigo" onClick={() => end(viewing)}><LogOut size={16} />Terminar sessão</button>}
                        <button className="bt pri" onClick={() => setViewing(null)}>Fechar</button></>}>
                    <table className="tabela"><tbody>
                        {([
                            ['Utilizador', `${viewing.name} (${viewing.username}) · ${roleName(viewing.role, type)}`],
                            ['Estado', viewing.online ? 'Em linha agora' : viewing.ended_at ? `Saiu em ${dateTime(viewing.ended_at)}` : 'Inactivo (não saiu)'],
                            ['Entrou', dateTime(viewing.entered_at)], ['Última actividade', `${dateTime(viewing.last_seen_at)} (${howLongAgo(viewing.last_seen_at)})`],
                            ['Dispositivo', viewing.device || '—'], ['Tipo', viewing.device_type || '—'], ['Modelo', viewing.details?.template || '—'],
                            ['Sistema', viewing.system || '—'], ['Navegador', viewing.browser || '—'], ['Aplicação instalada', viewing.details?.installed ? 'Sim' : 'Não'],
                            ['IP', viewing.ip || '—'],
                            ['Localização', viewing.latitude !== null ? `${viewing.latitude}, ${viewing.longitude}${viewing.precision_m ? ` (± ${viewing.precision_m} m)` : ''}` : 'Não autorizada'],
                            ['Ecrã', viewing.details?.screen || '—'], ['Idioma', viewing.details?.language || '—'], ['Fuso horário', viewing.details?.timezone || '—'],
                            ['Ecrã táctil', viewing.details?.touch ? 'Sim' : 'Não'], ['Identificador do aparelho', viewing.device_id || '—'],
                        ] as [string, string][]).map(([k, v]) => <tr key={k}><td className="mudo" style={{ width: 190 }}>{k}</td><td><b>{v}</b></td></tr>)}
                    </tbody></table>
                    {viewing.latitude !== null && <p><a href={map(viewing)} target="_blank" rel="noreferrer"><MapPin size={14} style={{ verticalAlign: -2 }} /> Abrir no mapa</a></p>}
                </Modal>
            )}
        </div>
    );
}
