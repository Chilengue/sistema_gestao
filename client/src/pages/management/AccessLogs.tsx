// pages/gestao/Acessos.tsx — Configurações → Acessos e auditoria (só administrador).
//   · quem está a usar o sistema AGORA (actividade nos últimos 5 minutos);
//   · cada entrada: utilizador, dispositivo (nome dado no aparelho ou modelo), sistema, navegador, IP,
//     localização (se a pessoa autorizou no navegador), hora de entrada e última actividade;
//   · terminar a sessão de um aparelho (ex.: telemóvel perdido, alguém esqueceu-se de sair);
//   · registo das acções (entradas, cancelamentos, utilizadores criados, caixas fechados…).
import { useEffect, useState } from 'react';
import { LogOut, MapPin, Monitor, RefreshCw, Smartphone, Tablet } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Avatar } from '@/shared/components/Icons';
import { Loading, Choice, Modal, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { dateHour, nameRole } from '@/shared/utils/formatting';

interface Access {
    id: number;
    user_id: number;
    name: string;
    user: string;
    role: string;
    photo: string;
    ip: string;
    device: string;
    device_id: string;
    system: string;
    browser: string;
    device_type: string;
    details: Record<string, any>;
    latitude: number | null;
    longitude: number | null;
    accuracy_m: number | null;
    signed_in_at: string;
    last_seen_at: string;
    ended_at: string | null;
    online: boolean;
    current_session: boolean;
}

const ACTIONS: Record<string, string> = {
    login: 'Entrou',
    'company.created': 'Empresa criada',
    'user.created': 'Utilizador criado',
    'user.changed': 'Utilizador alterado',
    'sale.cancelled': 'Venda cancelada',
    'cash_register.closed': 'Caixa fechado',
    'session.terminada': 'Sessão terminada pelo administrador',
};

/** "há 3 min", "há 2 h", "ontem 14:05" */
function agoHowMuch(v: string) {
    const s = (Date.now() - new Date(v).getTime()) / 1000;
    if (s < 60) return 'agora mesmo';
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
    return dateHour(v);
}
const IconDevice = ({ t }: { t: string }) =>
    t === 'telemóvel' ? <Smartphone size={15} /> : t === 'tablet' ? <Tablet size={15} /> : <Monitor size={15} />;
const mapa = (a: Access) => `https://www.openstreetmap.org/?mlat=${a.latitude}&mlon=${a.longitude}#map=17/${a.latitude}/${a.longitude}`;

export default function AbaAccessLogs() {
    const { type } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const [view, setView] = useState<'access_logs' | 'actions'>('access_logs');
    const [who, setWho] = useState('');
    const [ver, setVer] = useState<Access | null>(null);
    const { data: users } = useData<any[]>(() => api.get('/users'), []);
    const { data: access_logs, loading, reload } = useData<Access[]>(() => api.get('/access-logs' + qs({ user: who })), [who]);
    const { data: actions, reload: recActions } = useData<any[]>(() => api.get('/access-logs/actions' + qs({ user: who })), [who]);

    // actualiza sozinho de 30 em 30 segundos
    useEffect(() => {
        const t = setInterval(() => {
            reload();
            recActions();
        }, 30_000);
        return () => clearInterval(t);
    }, [reload, recActions]);

    const end = async (a: Access) => {
        if (!confirm(`Terminar a sessão de ${a.name} em "${a.device || a.system}"? Esse aparelho vai ter de entrar outra vez.`)) return;
        try {
            await api.post(`/access-logs/${a.id}/terminate`);
            alert_listeners('Sessão terminada.');
            setVer(null);
            reload();
            recActions();
        } catch (e) {
            showError(e);
        }
    };

    const list = access_logs || [];
    const online = list.filter((a) => a.online);
    const today = new Date().toDateString();
    const peopleToday = new Set(list.filter((a) => new Date(a.last_seen_at).toDateString() === today).map((a) => a.user_id)).size;
    const devices = new Set(list.map((a) => a.device_id || `${a.system}|${a.browser}|${a.ip}`)).size;

    return (
        <div className="pilha">
            <div className="mini-kpis">
                <div style={{ borderColor: 'var(--ok)' }}>
                    <span>Em linha agora</span>
                    <b className="num">{online.length}</b>
                </div>
                <div>
                    <span>Pessoas hoje</span>
                    <b className="num">{peopleToday}</b>
                </div>
                <div>
                    <span>Aparelhos diferentes</span>
                    <b className="num">{devices}</b>
                </div>
            </div>
            {online.length > 0 && (
                <div className="cartao">
                    <h2 style={{ marginBottom: 10 }}>A usar o sistema agora</h2>
                    <div className="linha quebra" style={{ gap: 10 }}>
                        {online.map((a) => (
                            <button key={a.id} className="bt" style={{ height: 'auto', padding: '6px 10px' }} onClick={() => setVer(a)}>
                                <Avatar name={a.name} photo={a.photo} size={28} />
                                <span style={{ textAlign: 'left' }}>
                                    <b>{a.name}</b>
                                    <br />
                                    <small className="fraco">
                                        <IconDevice t={a.device_type} /> {a.device || a.system}
                                    </small>
                                </span>
                                <span className="ponto-online" title="Em linha" />
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="linha entre quebra" style={{ gap: 10 }}>
                <Segments
                    value={view}
                    change={setView}
                    options={[
                        ['access_logs', 'Entradas e aparelhos'],
                        ['actions', 'Registo de acções'],
                    ]}
                />
                <div className="linha" style={{ gap: 8 }}>
                    <Choice value={who} onChange={(e) => setWho(e.target.value)} style={{ minWidth: 200 }}>
                        <option value="">Todos os utilizadores</option>
                        {users?.map((u) => (
                            <option key={u.id} value={u.id}>
                                {u.name}
                            </option>
                        ))}
                    </Choice>
                    <button
                        className="bt"
                        onClick={() => {
                            reload();
                            recActions();
                        }}
                        title="Actualizar"
                    >
                        <RefreshCw size={15} />
                    </button>
                </div>
            </div>

            {view === 'access_logs' ? (
                <div className="cartao sem-padding">
                    {loading && !access_logs ? (
                        <Loading />
                    ) : !list.length ? (
                        <Empty text="Ainda não há entradas registadas (começam a ser registadas a partir desta versão)." />
                    ) : (
                        <div className="tabela-wrap">
                            <table className="tabela">
                                <thead>
                                    <tr>
                                        <th>Utilizador</th>
                                        <th>Estado</th>
                                        <th>Dispositivo</th>
                                        <th>IP</th>
                                        <th>Localização</th>
                                        <th>Entrou</th>
                                        <th>Última actividade</th>
                                        <th />
                                    </tr>
                                </thead>
                                <tbody>
                                    {list.map((a) => (
                                        <tr key={a.id} className="clicavel" onClick={() => setVer(a)}>
                                            <td>
                                                <div className="utilizador-celula">
                                                    <Avatar name={a.name} photo={a.photo} size={28} />
                                                    <div>
                                                        <b>{a.name}</b>
                                                        <div className="fraco">{nameRole(a.role, type)}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                {a.online ? (
                                                    <span className="tag ok">em linha{a.current_session ? ' (você)' : ''}</span>
                                                ) : a.ended_at ? (
                                                    <span className="tag">saiu</span>
                                                ) : (
                                                    <span className="tag aviso">inactivo</span>
                                                )}
                                            </td>
                                            <td>
                                                <div className="linha" style={{ gap: 6 }}>
                                                    <IconDevice t={a.device_type} />
                                                    <div>
                                                        <b>{a.device || '—'}</b>
                                                        <div className="fraco">
                                                            {[a.system, a.browser].filter(Boolean).join(' · ')}
                                                            {a.details?.installed ? ' · app instalada' : ''}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="num">{a.ip || '—'}</td>
                                            <td onClick={(e) => e.stopPropagation()}>
                                                {a.latitude !== null ? (
                                                    <a href={mapa(a)} target="_blank" rel="noreferrer">
                                                        <MapPin size={14} style={{ verticalAlign: -2 }} /> Ver no mapa
                                                    </a>
                                                ) : (
                                                    <span className="fraco">não autorizada</span>
                                                )}
                                                {a.accuracy_m ? (
                                                    <div className="fraco">± {a.accuracy_m.toLocaleString('pt-PT')} m</div>
                                                ) : null}
                                            </td>
                                            <td>{dateHour(a.signed_in_at)}</td>
                                            <td>{agoHowMuch(a.last_seen_at)}</td>
                                            <td className="direita" onClick={(e) => e.stopPropagation()}>
                                                {!a.ended_at && !a.current_session && (
                                                    <button className="bt p fantasma" title="Terminar esta sessão" onClick={() => end(a)}>
                                                        <LogOut size={15} />
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            ) : (
                <div className="cartao sem-padding">
                    {!actions ? (
                        <Loading />
                    ) : !actions.length ? (
                        <Empty text="Sem acções registadas." />
                    ) : (
                        <div className="tabela-wrap">
                            <table className="tabela">
                                <thead>
                                    <tr>
                                        <th>Quando</th>
                                        <th>Utilizador</th>
                                        <th>Acção</th>
                                        <th>Detalhe</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {actions.map((x) => (
                                        <tr key={x.id}>
                                            <td>{dateHour(x.created_at)}</td>
                                            <td>
                                                <div className="utilizador-celula">
                                                    <Avatar name={x.name || '?'} photo={x.photo} size={24} />
                                                    {x.name || '—'}
                                                </div>
                                            </td>
                                            <td>
                                                <b>{ACTIONS[x.action] || x.action}</b>
                                            </td>
                                            <td className="fraco">{x.detail || '—'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}
            <p className="fraco" style={{ margin: 0 }}>
                O navegador não revela o nome do computador: o dispositivo é o nome dado em «A minha foto e este dispositivo» (menu do
                utilizador) ou o modelo indicado pelo navegador. A localização só aparece se a pessoa autorizar quando o navegador
                perguntar. Numa rede local, o IP é o do aparelho na loja.
            </p>

            {ver && (
                <Modal
                    title={`${ver.name} · ${ver.device || ver.system}`}
                    close={() => setVer(null)}
                    rodape={
                        <>
                            {!ver.ended_at && !ver.current_session && (
                                <button className="bt perigo" onClick={() => end(ver)}>
                                    <LogOut size={16} />
                                    Terminar sessão
                                </button>
                            )}
                            <button className="bt pri" onClick={() => setVer(null)}>
                                Fechar
                            </button>
                        </>
                    }
                >
                    <table className="tabela">
                        <tbody>
                            {(
                                [
                                    ['Utilizador', `${ver.name} (${ver.user}) · ${nameRole(ver.role, type)}`],
                                    [
                                        'Estado',
                                        ver.online
                                            ? 'Em linha agora'
                                            : ver.ended_at
                                              ? `Saiu em ${dateHour(ver.ended_at)}`
                                              : 'Inactivo (não saiu)',
                                    ],
                                    ['Entrou', dateHour(ver.signed_in_at)],
                                    ['Última actividade', `${dateHour(ver.last_seen_at)} (${agoHowMuch(ver.last_seen_at)})`],
                                    ['Dispositivo', ver.device || '—'],
                                    ['Tipo', ver.device_type || '—'],
                                    ['Modelo', ver.details?.layout || '—'],
                                    ['Sistema', ver.system || '—'],
                                    ['Navegador', ver.browser || '—'],
                                    ['Aplicação instalada', ver.details?.installed ? 'Sim' : 'Não'],
                                    ['IP', ver.ip || '—'],
                                    [
                                        'Localização',
                                        ver.latitude !== null
                                            ? `${ver.latitude}, ${ver.longitude}${ver.accuracy_m ? ` (± ${ver.accuracy_m} m)` : ''}`
                                            : 'Não autorizada',
                                    ],
                                    ['Ecrã', ver.details?.screen || '—'],
                                    ['Idioma', ver.details?.language || '—'],
                                    ['Fuso horário', ver.details?.timezone || '—'],
                                    ['Ecrã táctil', ver.details?.tap ? 'Sim' : 'Não'],
                                    ['Identificador do aparelho', ver.device_id || '—'],
                                ] as [string, string][]
                            ).map(([k, v]) => (
                                <tr key={k}>
                                    <td className="mudo" style={{ width: 190 }}>
                                        {k}
                                    </td>
                                    <td>
                                        <b>{v}</b>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {ver.latitude !== null && (
                        <p>
                            <a href={mapa(ver)} target="_blank" rel="noreferrer">
                                <MapPin size={14} style={{ verticalAlign: -2 }} /> Abrir no mapa
                            </a>
                        </p>
                    )}
                </Modal>
            )}
        </div>
    );
}
