// pages/plataforma/PlataformaApp.tsx — painel do DONO do sistema (/plataforma): gerir as empresas que usam a plataforma.
// Sessão separada da sessão das empresas. Empresas: criar, suspender/reactivar, licença e plano, repor senha,
// terminar sessões, ver uso. Também: administradores da plataforma e registo de auditoria.
import Layout from '@/shared/components/Layout';
import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import {
    Building2,
    Check,
    ClipboardList,
    CreditCard,
    Hammer,
    KeyRound,
    LayoutDashboard,
    LifeBuoy,
    Pill,
    Plus,
    Power,
    Settings2,
    ShieldCheck,
    Store,
    Hamburger,
    Trash2,
    UserCog,
    UtensilsCrossed,
    X,
} from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { applyTheme } from '@/shared/themes/theme';
import { Bars, BarsH } from '@/shared/components/Charts';
import { Alert, Header, Field, Loading, Entry, Choice, Toggle, Modal, SearchBox, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { R, validate } from '@/shared/utils/validation';
import { date, dateHour, money, MONTHS, nameRole, phonePretty } from '@/shared/utils/formatting';
import { BarDisk } from '@/shared/components/Disk';
import { aba, warningLogin, textInactivity, watchInactivity } from '@/shared/utils/inactivity';

const TYPES: Record<string, { name: string; Icon: typeof Pill; color: string }> = {
    farmacia: { name: 'Farmácia', Icon: Pill, color: '#059669' },
    ferragem: { name: 'Ferragem', Icon: Hammer, color: '#c2410c' },
    comercio: { name: 'Comércio', Icon: Store, color: '#2563eb' },
    restaurante: { name: 'Restaurante', Icon: UtensilsCrossed, color: '#be123c' },
    lanchonete: { name: 'Lanchonete', Icon: Hamburger, color: '#ea580c' },
};
const PLANS: Record<string, string> = {
    teste: 'Período grátis',
    basico: 'Básico',
    profissional: 'Profissional',
    empresarial: 'Empresarial',
};
const LIC: Record<string, [string, string]> = {
    teste: ['Grátis', 'info'],
    ativa: ['Activa', 'ok'],
    a_end: ['A terminar', 'aviso'],
    at_overdue: ['Em atraso', 'erro'],
    blocked: ['Bloqueada', 'erro'],
};
const METHODS: Record<string, string> = { mpesa: 'M-Pesa', emola: 'e-Mola', transferencia: 'Transferência', numerario: 'Numerário' };
const moreDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

export default function PlatformApp() {
    const [admin, setAdmin] = useState<any>(undefined);
    useEffect(() => {
        applyTheme({ primary: '#4f46e5', menu: '#0f172a', highlight: '#f59e0b', background: '#f4f5f9' });
        document.title = 'Plataforma — administração';
        // separador reaberto: pede o login de novo, mesmo que o cookie ainda exista
        if (!aba.has('platform')) {
            setAdmin(null);
            return;
        }
        api.get('/platform/me')
            .then(setAdmin)
            .catch(() => {
                aba.clear('platform');
                setAdmin(null);
            });
    }, []);
    useEffect(() => {
        const did_expire = () => {
            aba.clear('platform');
            warningLogin.save('A sessão expirou. Entre novamente.');
            setAdmin(null);
        };
        window.addEventListener('plataforma-expirada', did_expire);
        return () => window.removeEventListener('plataforma-expirada', did_expire);
    }, []);
    const on = !!admin;
    useEffect(() => {
        if (!on) return;
        let stop = () => {};
        let cancelled = false;
        api.get<{ inactivity_min?: number }>('/auth/options')
            .catch(() => ({}) as { inactivity_min?: number })
            .then((o) => {
                if (cancelled) return;
                const min = o.inactivity_min || 30;
                stop = watchInactivity(min, () => {
                    void end(textInactivity(min));
                });
            });
        return () => {
            cancelled = true;
            stop();
        };
    }, [on]);
    const entered = (a: any) => {
        aba.mark('platform');
        setAdmin(a);
    };
    async function end(reason?: string) {
        aba.clear('platform');
        if (reason) warningLogin.save(reason);
        await api.post('/platform/logout').catch(() => undefined);
        setAdmin(null);
    }
    if (admin === undefined) return <div className="carregar">A abrir…</div>;
    if (!admin) return <SignInPlatform entered={entered} />;
    const sign_out = () => {
        void end();
    };
    const MENU = [
        { route: '/platform', name: 'Visão geral', icon: LayoutDashboard },
        { route: '/platform/companies', name: 'Empresas', icon: Building2 },
        { route: '/platform/payments', name: 'Pagamentos', icon: CreditCard },
        { route: '/platform/support', name: 'Suporte', icon: LifeBuoy },
        { route: '/platform/billing', name: 'Cobrança e preços', icon: Settings2 },
        { route: '/platform/admins', name: 'Administradores', icon: UserCog },
        { route: '/platform/audit', name: 'Auditoria', icon: ClipboardList },
        { route: '/platform/account', name: 'A minha conta', icon: KeyRound },
    ];
    return (
        <Layout
            brand={{ icon: ShieldCheck, name: 'Plataforma', sub: 'Administração do sistema' }}
            groups={[{ title: '', items: MENU }]}
            root="/platform"
            user={{ name: admin.name, detail: admin.email }}
            menuUser={
                <Link to="/platform/account">
                    <KeyRound size={15} />A minha conta
                </Link>
            }
            sign_out={sign_out}
        >
            <Routes>
                <Route path="/platform" element={<Overview />} />
                <Route path="/platform/companies" element={<Companies />} />
                <Route path="/platform/payments" element={<Payments />} />
                <Route path="/platform/support" element={<SupportPlat />} />
                <Route path="/platform/billing" element={<Billing />} />
                <Route path="/platform/admins" element={<Admins />} />
                <Route path="/platform/audit" element={<Audit />} />
                <Route
                    path="/platform/account"
                    element={
                        <Account
                            sign_out={() => {
                                aba.clear('platform');
                                setAdmin(null);
                            }}
                        />
                    }
                />
                <Route path="*" element={<Navigate to="/platform" replace />} />
            </Routes>
        </Layout>
    );
}

function SignInPlatform({ entered }: { entered: (a: any) => void }) {
    const f = useForm({ email: '', password: '' });
    const [error, setError] = useState('');
    const [warning] = useState(() => warningLogin.read());
    useEffect(() => {
        warningLogin.clear();
    }, []);
    const ir = () =>
        f.submit(
            async () => entered(await api.post('/platform/login', f.v)),
            (x: any) => setError(x.message),
        );
    return (
        <div className="entrar" style={{ gridTemplateColumns: '1fr' }}>
            <section className="entrar-form">
                <form
                    className="entrar-caixa pilha"
                    style={{ maxWidth: 400 }}
                    onSubmit={(e) => {
                        e.preventDefault();
                        ir();
                    }}
                >
                    <div className="linha">
                        <div className="marca-icone">
                            <ShieldCheck size={20} />
                        </div>
                        <div>
                            <h1>Plataforma</h1>
                            <p className="mudo">Administração das empresas</p>
                        </div>
                    </div>
                    {warning && !error && <Alert type="aviso">{warning}</Alert>}
                    {error && <Alert>{error}</Alert>}
                    <Field label="Email">
                        <Entry
                            type="email"
                            autoFocus
                            autoComplete="username"
                            value={f.v.email}
                            onChange={(e) => f.change('email', e.target.value)}
                        />
                    </Field>
                    <Field label="Palavra-passe">
                        <Entry
                            type="password"
                            autoComplete="current-password"
                            value={f.v.password}
                            onChange={(e) => f.change('password', e.target.value)}
                        />
                    </Field>
                    <button className="bt pri g" disabled={f.aSave}>
                        Entrar
                    </button>
                    <a href="/" className="fraco" style={{ textAlign: 'center' }}>
                        Voltar à entrada das empresas
                    </a>
                </form>
            </section>
        </div>
    );
}

// ---------------------------------------------------------------- visão geral
function Overview() {
    const { data: d } = useData<any>(() => api.get('/platform/dashboard'), []);
    if (!d) return <Loading />;
    const t = d.totals;
    return (
        <div className="pilha">
            <Header title="Visão geral" sub="Empresas que usam a plataforma, licenças e actividade." />
            <div className="mini-kpis">
                <div>
                    <span>Empresas</span>
                    <b>{t.companies}</b>
                </div>
                <div>
                    <span>Activas</span>
                    <b style={{ color: 'var(--ok)' }}>{t.active_ones}</b>
                </div>
                <div>
                    <span>Suspensas</span>
                    <b style={{ color: t.suspended ? 'var(--erro)' : undefined }}>{t.suspended}</b>
                </div>
                <div>
                    <span>Licença expirada</span>
                    <b style={{ color: t.expired_items ? 'var(--erro)' : undefined }}>{t.expired_items}</b>
                </div>
                <div>
                    <span>Expira em 15 dias</span>
                    <b style={{ color: t.a_expire ? 'var(--aviso)' : undefined }}>{t.a_expire}</b>
                </div>
                <div>
                    <span>Usaram nos últimos 7 dias</span>
                    <b>{t.active_ones_7d}</b>
                </div>
                <div>
                    <span>Novas este mês</span>
                    <b>{t.new_ones_month}</b>
                </div>
                <div>
                    <span>Utilizadores activos</span>
                    <b>{t.users}</b>
                </div>
                <div>
                    <span>Em período grátis</span>
                    <b style={{ color: 'var(--info)' }}>{t.at_test}</b>
                </div>
                <div style={{ borderColor: t.payments_pending ? 'var(--aviso)' : undefined }}>
                    <span>Pagamentos por confirmar</span>
                    <b style={{ color: t.payments_pending ? 'var(--aviso)' : undefined }}>{t.payments_pending}</b>
                </div>
                <div>
                    <span>Recebido este mês</span>
                    <b className="num" style={{ color: 'var(--ok)' }}>
                        {money(t.prescription_month)}
                    </b>
                </div>
                <div>
                    <span>Pedidos de suporte abertos</span>
                    <b>{t.support_open_ones}</b>
                </div>
            </div>
            <div className="grade g5">
                {(['farmacia', 'ferragem', 'comercio', 'restaurante', 'lanchonete'] as const).map((k) => {
                    const T = TYPES[k];
                    const n =
                        (
                            {
                                farmacia: t.pharmacies,
                                ferragem: t.hardware_stores,
                                comercio: t.retail_stores,
                                restaurante: t.restaurants,
                                lanchonete: t.snack_bars,
                            } as Record<string, number>
                        )[k] ?? 0;
                    return (
                        <div key={k} className="cartao kpi">
                            <div className="kpi-icone" style={{ background: T.color + '18', color: T.color }}>
                                <T.Icon size={19} />
                            </div>
                            <div>
                                <b>{n}</b>
                                <span>
                                    {T.name}
                                    {n === 1 ? '' : 's'}
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>
            <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)' }}>
                <div className="cartao">
                    <h2>Licenças pagas por mês (MZN)</h2>
                    <Bars
                        points={d.records.map((r: any) => ({
                            label: MONTHS[Number(r.month.slice(5, 7)) - 1],
                            hint: `${r.new_ones} empresas novas`,
                            values: [r.prescription],
                        }))}
                        series={[{ name: 'Recebido', color: 'var(--ok)' }]}
                    />
                </div>
                <div className="cartao">
                    <div className="cartao-titulo">
                        <h2>Mais vendas este mês</h2>
                        <span className="fraco">{money(d.sales.total)} no total</span>
                    </div>
                    {d.top.some((x: any) => x.total > 0) ? (
                        <BarsH
                            items={d.top
                                .filter((x: any) => x.total > 0)
                                .map((x: any) => ({
                                    name: x.name,
                                    value: x.total,
                                    color: TYPES[x.type].color,
                                    extra: `${x.sales} vendas`,
                                }))}
                        />
                    ) : (
                        <Empty text="Sem vendas este mês." />
                    )}
                </div>
            </div>
            <div className="cartao">
                <h2>A precisar de atenção</h2>
                {!d.alerts.length ? (
                    <Empty text="Nenhuma empresa suspensa ou com licença a terminar." />
                ) : (
                    <ul className="lista-simples">
                        {d.alerts.map((a: any) => (
                            <li key={a.id}>
                                <span>
                                    {a.name} <span className="fraco">· {TYPES[a.type].name}</span>
                                </span>
                                {!a.active ? (
                                    <span className="tag erro">suspensa</span>
                                ) : (
                                    <span className={`tag ${a.days < 0 ? 'erro' : 'aviso'}`}>
                                        {a.days < 0 ? `licença expirou ${date(a.license_until)}` : `licença termina em ${a.days} dias`}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </div>
    );
}

// ---------------------------------------------------------------- empresas
function statusCompany(e: any) {
    if (!e.active) return <span className="tag erro">Desactivada</span>;
    const l = e.license;
    return (
        <span className={`tag ${LIC[l.status][1]}`}>
            {LIC[l.status][0]}
            {l.days !== null && l.status !== 'ativa' ? ` · ${l.days < 0 ? `${-l.days} d atraso` : `${l.days} d`}` : ''}
        </span>
    );
}

function Companies() {
    const [q, setQ] = useState('');
    const [type, setType] = useState('');
    const [ver, setVer] = useState<number | null>(null);
    const [new_one, setNewOne] = useState(false);
    const [turn_off, setTurnOff] = useState<any>(null);
    const alert_listeners = useWarning();
    const showError = useError();
    const { data, loading, reload } = useData<any[]>(() => api.get('/platform/companies' + qs({ q, type })), [q, type]);
    const turn_on = async (e: any) => {
        try {
            await api.patch(`/platform/companies/${e.id}/status`, { active: true, reason: '' });
            alert_listeners(`${e.name} activada.`);
            reload();
        } catch (x) {
            showError(x);
        }
    };
    return (
        <>
            <Header title="Empresas">
                <button className="bt pri" onClick={() => setNewOne(true)}>
                    <Plus size={16} />
                    Nova empresa
                </button>
            </Header>
            <div className="linha" style={{ marginBottom: 12 }}>
                <SearchBox value={q} change={setQ} placeholder="Nome, NUIT, telefone ou email" />
                <Choice value={type} onChange={(e) => setType(e.target.value)} style={{ width: 180 }}>
                    <option value="">Todos os tipos</option>
                    {Object.entries(TYPES).map(([k, t]) => (
                        <option key={k} value={k}>
                            {t.name}
                        </option>
                    ))}
                </Choice>
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Nenhuma empresa." />
                ) : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead>
                                <tr>
                                    <th>Empresa</th>
                                    <th>Tipo</th>
                                    <th>Plano</th>
                                    <th>Licença</th>
                                    <th>Estado</th>
                                    <th className="direita">Utiliz.</th>
                                    <th className="direita">Vendas (mês)</th>
                                    <th>Disco</th>
                                    <th>Último acesso</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {data.map((e) => {
                                    const T = TYPES[e.type];
                                    return (
                                        <tr key={e.id} className={`clicavel ${e.active ? '' : 'inativo'}`} onClick={() => setVer(e.id)}>
                                            <td>
                                                <b>{e.name}</b>
                                                {e.payments_pending > 0 && (
                                                    <span className="tag aviso" style={{ marginLeft: 6 }}>
                                                        pagamento por confirmar
                                                    </span>
                                                )}
                                                {e.duplicates > 0 && (
                                                    <span
                                                        className="tag erro"
                                                        style={{ marginLeft: 6 }}
                                                        title="Outra empresa tem o mesmo telefone, email ou NUIT: corrija os dados ou apague a repetida"
                                                    >
                                                        repetida ×{e.duplicates + 1}
                                                    </span>
                                                )}
                                                <div className="fraco">
                                                    <span className="codigo">{e.admin_code}</span>
                                                    {e.phone && ` · ${phonePretty(e.phone)}`}
                                                </div>
                                            </td>
                                            <td>
                                                <span className="linha" style={{ gap: 6, color: T.color }}>
                                                    <T.Icon size={15} />
                                                    {T.name}
                                                </span>
                                            </td>
                                            <td>{PLANS[e.plan]}</td>
                                            <td>{e.license_until ? date(e.license_until) : 'sem prazo'}</td>
                                            <td>{statusCompany(e)}</td>
                                            <td className="direita">{e.users}</td>
                                            <td className="direita num">{money(e.sales_month)}</td>
                                            <td>{e.disk && <BarDisk compact used={e.disk.used} limitMb={e.disk.limit_mb} />}</td>
                                            <td>{e.last_access ? dateHour(e.last_access) : 'nunca'}</td>
                                            <td className="direita" onClick={(x) => x.stopPropagation()}>
                                                {e.active ? (
                                                    <button
                                                        className="bt p perigo"
                                                        title="Desactivar (ninguém consegue entrar)"
                                                        onClick={() => setTurnOff(e)}
                                                    >
                                                        <Power size={14} />
                                                        Desactivar
                                                    </button>
                                                ) : (
                                                    <button className="bt p ok" onClick={() => turn_on(e)}>
                                                        <Power size={14} />
                                                        Activar
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {new_one && (
                <NewOneCompany
                    close={() => setNewOne(false)}
                    made={() => {
                        setNewOne(false);
                        reload();
                    }}
                />
            )}
            {ver && <DetailCompany id={ver} close={() => setVer(null)} changed={reload} />}
            {turn_off && (
                <Deactivate
                    company={turn_off}
                    close={() => setTurnOff(null)}
                    done={() => {
                        setTurnOff(null);
                        reload();
                    }}
                />
            )}
        </>
    );
}

function Deactivate({ company, close, done }: { company: any; close: () => void; done: () => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const [reason, setReason] = useState('Pagamento em atraso');
    const ir = async () => {
        try {
            await api.patch(`/platform/companies/${company.id}/status`, { active: false, reason });
            alert_listeners(`${company.name} desactivada.`);
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={`Desactivar ${company.name}?`}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt perigo">Desactivar agora</button>
                </>
            }
        >
            <div className="pilha">
                <p>Ninguém desta empresa consegue entrar até a voltar a activar. Os dados ficam guardados.</p>
                <Field label="Motivo (os utilizadores vêem esta mensagem)">
                    <Entry autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
                </Field>
            </div>
        </Modal>
    );
}

function DetailCompany({ id, close, changed }: { id: number; close: () => void; changed: () => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const { data: e, reload } = useData<any>(() => api.get(`/platform/companies/${id}`), [id]);
    const [f, setF] = useState<any>(null);
    const [restore, setRestore] = useState<any>(null);
    const [remove, setRemove] = useState(false);
    const [errorsF, setErrorsF] = useState<Record<string, string>>({});
    const { data: cfg } = useData<any>(() => api.get('/platform/config'), []);
    useEffect(() => {
        if (e)
            setF({
                name: e.name,
                nuit: e.nuit,
                phone: e.phone,
                email: e.email,
                plan: e.plan,
                license_until: e.license_until || '',
                active: e.active,
                block_reason: e.block_reason,
                disk_limit_mb: e.disk_limit_mb ? String(e.disk_limit_mb) : '',
            });
    }, [e]);
    const save = async () => {
        setErrorsF({});
        try {
            await api.put(`/platform/companies/${id}`, { ...f, disk_limit_mb: f.disk_limit_mb === '' ? null : Number(f.disk_limit_mb) });
            alert_listeners('Empresa actualizada.');
            reload();
            changed();
        } catch (x: any) {
            setErrorsF(x?.fields || {});
            showError(x);
        }
    };
    const recalculate = async () => {
        try {
            await api.post(`/platform/companies/${id}/storage`);
            reload();
            changed();
        } catch (x) {
            showError(x);
        }
    };
    const extend = (months: number) => {
        const base =
            f.license_until && f.license_until > new Date().toISOString().slice(0, 10)
                ? new Date(f.license_until + 'T00:00:00')
                : new Date();
        base.setMonth(base.getMonth() + months);
        setF({ ...f, license_until: base.toISOString().slice(0, 10) });
    };
    const end = async () => {
        if (!confirm('Terminar as sessões de todos os utilizadores desta empresa?')) return;
        try {
            await api.post(`/platform/companies/${id}/terminate-sessions`);
            alert_listeners('Sessões terminadas.');
        } catch (x) {
            showError(x);
        }
    };
    return (
        <Modal
            title={e ? e.name : 'Empresa'}
            size="largo"
            close={close}
            rodape={
                f && (
                    <>
                        <button className="bt" onClick={end}>
                            Terminar sessões
                        </button>
                        <button className="bt pri" onClick={save}>
                            Guardar alterações
                        </button>
                    </>
                )
            }
        >
            {!e || !f ? (
                <Loading />
            ) : (
                <div className="pilha">
                    <div className="mini-kpis">
                        <div>
                            <span>Tipo</span>
                            <b style={{ color: TYPES[e.type].color }}>{TYPES[e.type].name}</b>
                        </div>
                        <div>
                            <span>Licença</span>
                            <b>
                                <span className={`tag ${LIC[e.license.status][1]}`}>{LIC[e.license.status][0]}</span>
                            </b>
                        </div>
                        <div>
                            <span>Criada</span>
                            <b>{date(e.created_at)}</b>
                        </div>
                        <div>
                            <span>Produtos</span>
                            <b>{e.counts.products}</b>
                        </div>
                        <div>
                            <span>Clientes</span>
                            <b>{e.counts.customers}</b>
                        </div>
                        <div>
                            <span>Vendas</span>
                            <b>{e.counts.sales}</b>
                        </div>
                        <div>
                            <span>Faturação total</span>
                            <b className="num">{money(e.counts.revenue_total)}</b>
                        </div>
                    </div>
                    <div className="cartao">
                        <h3 style={{ marginBottom: 8 }}>Vendas nos últimos 12 meses</h3>
                        <Bars
                            height={150}
                            points={e.months.map((m: any) => ({ label: MONTHS[Number(m.month.slice(5, 7)) - 1], values: [m.total] }))}
                            series={[{ name: 'Faturação', color: TYPES[e.type].color }]}
                        />
                    </div>
                    <div className="secao">Licença e estado</div>
                    <div className="grade g3">
                        <Field label="Plano">
                            <Choice value={f.plan} onChange={(x) => setF({ ...f, plan: x.target.value })}>
                                {Object.entries(PLANS).map(([k, n]) => (
                                    <option key={k} value={k}>
                                        {n}
                                    </option>
                                ))}
                            </Choice>
                        </Field>
                        <Field label="Licença válida até" help="Vazio = sem prazo">
                            <Entry type="date" value={f.license_until} onChange={(x) => setF({ ...f, license_until: x.target.value })} />
                        </Field>
                        <div className="linha" style={{ paddingTop: 22, gap: 6 }}>
                            {[1, 3, 12].map((m) => (
                                <button key={m} type="button" className="bt p" onClick={() => extend(m)}>
                                    +{m} {m === 1 ? 'mês' : 'months'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="secao">Espaço em disco</div>
                    <div className="grade g3" style={{ alignItems: 'end' }}>
                        <div>
                            <BarDisk used={e.armazenamento.used} limitMb={e.armazenamento.limit_mb} />
                            <div className="fraco" style={{ marginTop: 4 }}>
                                {e.armazenamento.do_plan ? `Limite do plano ${PLANS[e.plan]}` : 'Limite próprio desta empresa'}
                                {e.armazenamento.exceeded && <b style={{ color: 'var(--erro)' }}> · cheio</b>}
                            </div>
                        </div>
                        <Field
                            label="Limite próprio (MB)"
                            erro={errorsF.disk_limit_mb}
                            help={`Vazio = o do plano escolhido (${cfg?.armazenamento?.[f.plan] ?? '…'} MB)`}
                        >
                            <Entry
                                inputMode="numeric"
                                value={f.disk_limit_mb}
                                placeholder={String(cfg?.armazenamento?.[f.plan] ?? '')}
                                onChange={(x) => setF({ ...f, disk_limit_mb: x.target.value.replace(/\D/g, '') })}
                            />
                        </Field>
                        <div className="linha" style={{ gap: 6, paddingBottom: 2 }}>
                            <button type="button" className="bt p" onClick={recalculate}>
                                Recalcular agora
                            </button>
                        </div>
                    </div>
                    <RegisterPayment
                        companyId={id}
                        done={() => {
                            reload();
                            changed();
                        }}
                    />
                    {e.payments.length > 0 && (
                        <table className="tabela">
                            <tbody>
                                {e.payments.map((p: any) => (
                                    <tr key={p.id}>
                                        <td>{dateHour(p.created_at)}</td>
                                        <td>
                                            {PLANS[p.plan]} · {p.months} mês(es)
                                        </td>
                                        <td>
                                            {METHODS[p.method]} <span className="codigo">{p.reference}</span>
                                        </td>
                                        <td className="direita num">{money(p.value)}</td>
                                        <td>
                                            <span
                                                className={`tag ${p.status === 'confirmado' ? 'ok' : p.status === 'pendente' ? 'aviso' : 'erro'}`}
                                            >
                                                {p.status}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    <Toggle
                        checked={f.active}
                        change={(v) => setF({ ...f, active: v })}
                        label="Empresa activa"
                        help="Desligado: ninguém desta empresa consegue entrar (efeito imediato)"
                    />
                    {!f.active && (
                        <Field label="Motivo da suspensão (aparece aos utilizadores)">
                            <Entry
                                value={f.block_reason}
                                onChange={(x) => setF({ ...f, block_reason: x.target.value })}
                                placeholder="Pagamento em atraso"
                            />
                        </Field>
                    )}
                    <div className="secao">Dados</div>
                    <div className="grade g2">
                        <Field label="Nome" help="Pode repetir-se noutra empresa" erro={errorsF.name}>
                            <Entry value={f.name} onChange={(x) => setF({ ...f, name: x.target.value })} />
                        </Field>
                        <Field label="NUIT" help="Único: identifica a empresa" erro={errorsF.nuit}>
                            <Entry value={f.nuit} onChange={(x) => setF({ ...f, nuit: x.target.value })} />
                        </Field>
                        <Field label="Telefone" help="Único: identifica a empresa" erro={errorsF.phone}>
                            <Entry value={f.phone} onChange={(x) => setF({ ...f, phone: x.target.value })} />
                        </Field>
                        <Field label="Email" help="Único: identifica a empresa" erro={errorsF.email}>
                            <Entry value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} />
                        </Field>
                    </div>
                    <div className="secao">Utilizadores</div>
                    <table className="tabela">
                        <tbody>
                            {e.users.map((u: any) => (
                                <tr key={u.id} className={u.active ? '' : 'inativo'}>
                                    <td>
                                        <span className="codigo">{u.user}</span>
                                    </td>
                                    <td>
                                        <b>{u.name}</b>
                                        <div className="fraco">{u.email}</div>
                                    </td>
                                    <td>{nameRole(u.role, e.type)}</td>
                                    <td>{u.last_login ? dateHour(u.last_login) : 'nunca entrou'}</td>
                                    <td className="direita">
                                        <button className="bt p" onClick={() => setRestore(u)}>
                                            <KeyRound size={14} />
                                            Repor senha
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <div className="secao" style={{ color: 'var(--erro)' }}>
                        Zona perigosa
                    </div>
                    <div className="linha entre quebra cartao" style={{ borderColor: 'var(--erro)' }}>
                        <div>
                            <b>Apagar esta empresa</b>
                            <div className="fraco">
                                Para empresas repetidas ou de teste. Apaga todos os dados (produtos, vendas, clientes…). Não tem volta.
                            </div>
                        </div>
                        <button className="bt perigo" onClick={() => setRemove(true)}>
                            <Trash2 size={15} />
                            Apagar empresa
                        </button>
                    </div>
                    <div className="secao">Actividade recente</div>
                    {!e.audit.length ? (
                        <div className="fraco">Sem registos.</div>
                    ) : (
                        <table className="tabela">
                            <tbody>
                                {e.audit.map((a: any, i: number) => (
                                    <tr key={i}>
                                        <td>{dateHour(a.created_at)}</td>
                                        <td>{a.user || '—'}</td>
                                        <td>{a.action}</td>
                                        <td className="fraco">{a.detail}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
            {restore && <RestorePassword companyId={id} user={restore} close={() => setRestore(null)} />}
            {remove && e && (
                <RemoveCompany
                    company={e}
                    close={() => setRemove(false)}
                    done={() => {
                        setRemove(false);
                        changed();
                        close();
                        alert_listeners(`${e.name} apagada.`);
                    }}
                />
            )}
        </Modal>
    );
}

function RemoveCompany({ company, close, done }: { company: any; close: () => void; done: () => void }) {
    const showError = useError();
    const [name, setName] = useState('');
    const [aRemove, setARemove] = useState(false);
    const ir = async () => {
        setARemove(true);
        try {
            await api.del(`/platform/companies/${company.id}`, { confirm_name: name });
            done();
        } catch (e) {
            showError(e);
        } finally {
            setARemove(false);
        }
    };
    return (
        <Modal
            title={`Apagar ${company.name}?`}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt perigo" disabled={name.trim() !== company.name || aRemove}>
                        {aRemove ? 'A apagar…' : 'Apagar para sempre'}
                    </button>
                </>
            }
        >
            <div className="pilha">
                <Alert>
                    Vai apagar a empresa e <b>todos</b> os dados: {company.counts.products} produtos, {company.counts.customers} clientes,{' '}
                    {company.counts.sales} vendas e {company.users.length} utilizador(es). Não é possível recuperar.
                </Alert>
                <Field label={`Para confirmar, escreva o nome: ${company.name}`}>
                    <Entry autoFocus value={name} onChange={(e) => setName(e.target.value)} />
                </Field>
            </div>
        </Modal>
    );
}

function RestorePassword({ companyId, user, close }: { companyId: number; user: any; close: () => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const [password, setPassword] = useState('');
    const error = password ? R.password()(password, {}) : undefined;
    const ir = async () => {
        try {
            await api.post(`/platform/companies/${companyId}/reset-password`, { user_id: user.id, password });
            alert_listeners(`Senha de ${user.user} reposta. As sessões abertas foram terminadas.`);
            close();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={`Repor senha · ${user.name}`}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={!password || !!error}>
                        Repor
                    </button>
                </>
            }
        >
            <div className="pilha">
                <Field label="Nova palavra-passe" erro={error} help="Comunique-a ao utilizador por um canal seguro">
                    <Entry autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
            </div>
        </Modal>
    );
}

function NewOneCompany({ close, made }: { close: () => void; made: () => void }) {
    const f = useForm({
        type: 'farmacia',
        name: '',
        phone: '',
        nuit: '',
        email_company: '',
        address: '',
        admin_name: '',
        email: '',
        password: '',
        plan: 'teste',
        license_until: moreDays(60),
    });
    const [error, setError] = useState('');
    const [code, setCode] = useState('');
    const ir = () => {
        const e = validate(f.v, {
            name: [R.minimum(2, 'Escreva o nome.')],
            phone: [R.phone(true)],
            nuit: [R.nuit()],
            email_company: [R.email()],
            admin_name: [R.namePerson()],
            email: [R.email()],
            password: [R.password()],
        });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(
            async () => {
                const r = await api.post('/platform/companies', {
                    company: {
                        name: f.v.name,
                        type: f.v.type,
                        nuit: f.v.nuit,
                        phone: f.v.phone,
                        email: f.v.email_company,
                        address: f.v.address,
                    },
                    admin: { name: f.v.admin_name, email: f.v.email, password: f.v.password, confirm: f.v.password },
                    plan: f.v.plan,
                    license_until: f.v.license_until || null,
                });
                setCode(r.user);
            },
            (x: any) => {
                setError(x.message);
                // "empresa.email" → campo email_empresa; "admin.email" → email do administrador
                const c = x.fields || {};
                f.setErrors({
                    ...(c['company.name'] && { name: c['company.name'] }),
                    ...(c['company.phone'] && { phone: c['company.phone'] }),
                    ...(c['company.nuit'] && { nuit: c['company.nuit'] }),
                    ...(c['company.email'] && { email_company: c['company.email'] }),
                    ...(c['admin.email'] && { email: c['admin.email'] }),
                });
            },
        );
    };
    if (code)
        return (
            <Modal
                title="Empresa criada"
                size="estreito"
                close={made}
                rodape={
                    <button className="bt pri" onClick={made}>
                        Fechar
                    </button>
                }
            >
                <div className="pilha">
                    <p>
                        Utilizador do administrador <b>{f.v.admin_name}</b> (com a palavra-passe que definiu):
                    </p>
                    <div className="codigo-grande">{code}</div>
                </div>
            </Modal>
        );
    return (
        <Modal
            title="Nova empresa"
            size="largo"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={f.aSave}>
                        Criar empresa
                    </button>
                </>
            }
        >
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                <Alert type="info">
                    O nome pode repetir-se, mas o <b>NUIT</b>, o <b>email</b> e o <b>telefone</b> são únicos: identificam cada empresa e os
                    dados dela.
                </Alert>
                <div className="escolha-tipo">
                    {Object.entries(TYPES).map(([k, t]) => (
                        <button
                            type="button"
                            key={k}
                            className={f.v.type === k ? 'on' : ''}
                            style={{ ['--cor-tipo' as any]: t.color }}
                            onClick={() => f.change('type', k)}
                        >
                            <span className="ic">
                                <t.Icon size={20} />
                            </span>
                            <b>{t.name}</b>
                        </button>
                    ))}
                </div>
                <div className="grade g2">
                    <Field label="Nome da empresa" required erro={f.errors.name}>
                        <Entry value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
                    </Field>
                    <Field label="Telefone" required erro={f.errors.phone}>
                        <Entry value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} />
                    </Field>
                    <Field label="NUIT" erro={f.errors.nuit}>
                        <Entry value={f.v.nuit} onChange={(e) => f.change('nuit', e.target.value)} />
                    </Field>
                    <Field label="Email da empresa" erro={f.errors.email_company}>
                        <Entry value={f.v.email_company} onChange={(e) => f.change('email_company', e.target.value)} />
                    </Field>
                </div>
                <div className="secao">Administrador da empresa</div>
                <div className="grade g3">
                    <Field label="Nome" required erro={f.errors.admin_name}>
                        <Entry value={f.v.admin_name} onChange={(e) => f.change('admin_name', e.target.value)} />
                    </Field>
                    <Field label="Email (opcional)" erro={f.errors.email} help="O utilizador (código) é gerado">
                        <Entry value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                    </Field>
                    <Field label="Palavra-passe inicial" required erro={f.errors.password}>
                        <Entry value={f.v.password} onChange={(e) => f.change('password', e.target.value)} />
                    </Field>
                </div>
                <div className="secao">Licença</div>
                <div className="grade g2">
                    <Field label="Plano">
                        <Choice value={f.v.plan} onChange={(e) => f.change('plan', e.target.value)}>
                            {Object.entries(PLANS).map(([k, n]) => (
                                <option key={k} value={k}>
                                    {n}
                                </option>
                            ))}
                        </Choice>
                    </Field>
                    <Field label="Válida até" help="Por omissão: 2 meses grátis. Vazio = sem prazo">
                        <Entry type="date" value={f.v.license_until} onChange={(e) => f.change('license_until', e.target.value)} />
                    </Field>
                </div>
            </div>
        </Modal>
    );
}

// ---------------------------------------------------------------- administradores, auditoria, conta
function Admins() {
    const alert_listeners = useWarning();
    const showError = useError();
    const { data, reload } = useData<any[]>(() => api.get('/platform/admins'), []);
    const f = useForm({ name: '', email: '', password: '' });
    const create = () => {
        const e = validate(f.v, { name: [R.namePerson()], email: [R.email(true)], password: [R.password()] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(async () => {
            await api.post('/platform/admins', f.v);
            alert_listeners('Administrador criado.');
            f.setV({ name: '', email: '', password: '' });
            reload();
        }, showError);
    };
    const flip = async (a: any) => {
        try {
            await api.put(`/platform/admins/${a.id}`, { active: !a.active });
            reload();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <>
            <Header title="Administradores da plataforma" sub="Pessoas que podem gerir todas as empresas. Use palavras-passe fortes." />
            <div className="cartao sem-padding" style={{ marginBottom: 14 }}>
                <table className="tabela">
                    <thead>
                        <tr>
                            <th>Nome</th>
                            <th>Email</th>
                            <th>Último acesso</th>
                            <th />
                        </tr>
                    </thead>
                    <tbody>
                        {data?.map((a) => (
                            <tr key={a.id} className={a.active ? '' : 'inativo'}>
                                <td>
                                    <b>{a.name}</b>
                                </td>
                                <td>{a.email}</td>
                                <td>{dateHour(a.last_login)}</td>
                                <td className="direita">
                                    <button className="bt p" onClick={() => flip(a)}>
                                        {a.active ? 'Desactivar' : 'Reactivar'}
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <form
                className="cartao pilha"
                style={{ maxWidth: 680 }}
                onSubmit={(e) => {
                    e.preventDefault();
                    create();
                }}
            >
                <h2>Novo administrador</h2>
                <div className="grade g3">
                    <Field label="Nome" erro={f.errors.name}>
                        <Entry value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
                    </Field>
                    <Field label="Email" erro={f.errors.email}>
                        <Entry value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                    </Field>
                    <Field label="Palavra-passe" erro={f.errors.password}>
                        <Entry
                            type="password"
                            autoComplete="new-password"
                            value={f.v.password}
                            onChange={(e) => f.change('password', e.target.value)}
                        />
                    </Field>
                </div>
                <div>
                    <button className="bt pri">Criar</button>
                </div>
            </form>
        </>
    );
}

function Audit() {
    const { data } = useData<any[]>(() => api.get('/platform/audit'), []);
    return (
        <>
            <Header title="Auditoria" sub="Tudo o que os administradores da plataforma fizeram." />
            <div className="cartao sem-padding">
                {!data ? (
                    <Loading />
                ) : !data.length ? (
                    <Empty text="Sem registos." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Administrador</th>
                                <th>Acção</th>
                                <th>Empresa</th>
                                <th>Detalhe</th>
                                <th>IP</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((a) => (
                                <tr key={a.id}>
                                    <td>{dateHour(a.created_at)}</td>
                                    <td>{a.admin || '—'}</td>
                                    <td>
                                        <span className="tag">{a.action}</span>
                                    </td>
                                    <td>{a.company || '—'}</td>
                                    <td>{a.detail}</td>
                                    <td className="fraco">{a.ip}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </>
    );
}

function Account({ sign_out }: { sign_out: () => void }) {
    const alert_listeners = useWarning();
    const f = useForm({ current: '', new_one: '', confirm: '' });
    const [error, setError] = useState('');
    const ir = () => {
        const e = validate(f.v, { current: [R.required()], new_one: [R.password()], confirm: [R.equal('new_one', 'Não coincide.')] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(
            async () => {
                await api.put('/platform/my-password', { current: f.v.current, new_one: f.v.new_one });
                alert_listeners('Palavra-passe alterada. Entre de novo.');
                sign_out();
            },
            (x: any) => setError(x.message),
        );
    };
    return (
        <>
            <Header title="A minha conta" />
            <form
                className="cartao pilha"
                style={{ maxWidth: 440 }}
                onSubmit={(e) => {
                    e.preventDefault();
                    ir();
                }}
            >
                <h2>Mudar palavra-passe</h2>
                {error && <Alert>{error}</Alert>}
                <Field label="Actual" erro={f.errors.current}>
                    <Entry type="password" value={f.v.current} onChange={(e) => f.change('current', e.target.value)} />
                </Field>
                <Field label="Nova" erro={f.errors.new_one} help="8+ caracteres, letras e números">
                    <Entry
                        type="password"
                        autoComplete="new-password"
                        value={f.v.new_one}
                        onChange={(e) => f.change('new_one', e.target.value)}
                    />
                </Field>
                <Field label="Confirmar" erro={f.errors.confirm}>
                    <Entry
                        type="password"
                        autoComplete="new-password"
                        value={f.v.confirm}
                        onChange={(e) => f.change('confirm', e.target.value)}
                    />
                </Field>
                <div>
                    <button className="bt pri" disabled={f.aSave}>
                        Guardar
                    </button>
                </div>
            </form>
        </>
    );
}

// ---------------------------------------------------------------- pagamentos
function RegisterPayment({ companyId, done }: { companyId: number; done: () => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const [is_open, setIsOpen] = useState(false);
    const [p, setP] = useState({ plan: 'basico', months: 1, value: '', method: 'numerario', reference: '', phone: '' });
    const ir = async () => {
        try {
            const r = await api.post(`/platform/companies/${companyId}/payments`, {
                ...p,
                value: Number(String(p.value).replace(',', '.')),
            });
            alert_listeners(`Pagamento registado. Licença até ${date(r.license_until)}.`);
            setIsOpen(false);
            done();
        } catch (e) {
            showError(e);
        }
    };
    if (!is_open)
        return (
            <div>
                <button type="button" className="bt" onClick={() => setIsOpen(true)}>
                    <CreditCard size={16} />
                    Registar pagamento recebido
                </button>
            </div>
        );
    return (
        <div className="cartao pilha" style={{ background: 'var(--sup2)' }}>
            <div className="grade g3">
                <Field label="Plano">
                    <Choice value={p.plan} onChange={(e) => setP({ ...p, plan: e.target.value })}>
                        {['basico', 'profissional', 'empresarial'].map((k) => (
                            <option key={k} value={k}>
                                {PLANS[k]}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Field label="Meses">
                    <Choice value={p.months} onChange={(e) => setP({ ...p, months: Number(e.target.value) })}>
                        {[1, 3, 6, 12].map((m) => (
                            <option key={m} value={m}>
                                {m}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Field label="Valor recebido (MZN)">
                    <Entry inputMode="decimal" value={p.value} onChange={(e) => setP({ ...p, value: e.target.value })} />
                </Field>
                <Field label="Forma">
                    <Choice value={p.method} onChange={(e) => setP({ ...p, method: e.target.value })}>
                        {Object.entries(METHODS).map(([k, n]) => (
                            <option key={k} value={k}>
                                {n}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Field label="Referência">
                    <Entry value={p.reference} onChange={(e) => setP({ ...p, reference: e.target.value.toUpperCase() })} />
                </Field>
                <div className="linha" style={{ paddingTop: 22 }}>
                    <button type="button" className="bt" onClick={() => setIsOpen(false)}>
                        Cancelar
                    </button>
                    <button type="button" className="bt pri" disabled={!(Number(String(p.value).replace(',', '.')) > 0)} onClick={ir}>
                        Registar e prolongar
                    </button>
                </div>
            </div>
        </div>
    );
}

function Payments() {
    const alert_listeners = useWarning();
    const showError = useError();
    const [status, setStatus] = useState('pendente');
    const [reject, setReject] = useState<any>(null);
    const [reason, setReason] = useState('');
    const { data, reload } = useData<any[]>(() => api.get('/platform/payments' + qs({ status })), [status]);
    const confirm = async (p: any) => {
        if (!confirm(`Confirmar ${money(p.value)} de ${p.company}? A licença é prolongada ${p.months} mês(es).`)) return;
        try {
            const r = await api.post(`/platform/payments/${p.id}/confirm`);
            alert_listeners(`Confirmado. Licença até ${date(r.license_until)}.`);
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const confirmRejection = async () => {
        try {
            await api.post(`/platform/payments/${reject.id}/reject`, { reason });
            setReject(null);
            setReason('');
            reload();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <>
            <Header
                title="Pagamentos de licença"
                sub="As empresas informam o código da transacção M-Pesa/e-Mola. Confira no seu telemóvel/extracto e confirme."
            />
            <div style={{ marginBottom: 12 }}>
                <div className="segmentos">
                    {[
                        ['pendente', 'Por confirmar'],
                        ['confirmado', 'Confirmados'],
                        ['rejeitado', 'Rejeitados'],
                        ['', 'Todos'],
                    ].map(([k, n]) => (
                        <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>
                            {n}
                        </button>
                    ))}
                </div>
            </div>
            <div className="cartao sem-padding">
                {!data ? (
                    <Loading />
                ) : !data.length ? (
                    <Empty text="Nada aqui." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Empresa</th>
                                <th>Plano</th>
                                <th>Forma</th>
                                <th>Código</th>
                                <th>Número</th>
                                <th className="direita">Valor</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((p) => (
                                <tr key={p.id}>
                                    <td>{dateHour(p.created_at)}</td>
                                    <td>
                                        <b>{p.company}</b>
                                        <div className="fraco">{p.user}</div>
                                    </td>
                                    <td>
                                        {PLANS[p.plan]} · {p.months} m
                                    </td>
                                    <td>{METHODS[p.method]}</td>
                                    <td className="codigo">{p.reference || '—'}</td>
                                    <td>{phonePretty(p.phone) || '—'}</td>
                                    <td className="direita num">
                                        <b>{money(p.value)}</b>
                                    </td>
                                    <td className="direita">
                                        {p.status === 'pendente' ? (
                                            <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                                <button className="bt p perigo" onClick={() => setReject(p)}>
                                                    <X size={14} />
                                                    Rejeitar
                                                </button>
                                                <button className="bt p ok" onClick={() => confirm(p)}>
                                                    <Check size={14} />
                                                    Confirmar
                                                </button>
                                            </div>
                                        ) : (
                                            <span className={`tag ${p.status === 'confirmado' ? 'ok' : 'erro'}`}>
                                                {p.status}
                                                {p.admin && ` · ${p.admin}`}
                                            </span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {reject && (
                <Modal
                    title="Rejeitar pagamento"
                    size="estreito"
                    close={() => setReject(null)}
                    onSubmit={confirmRejection}
                    rodape={
                        <>
                            <button type="button" className="bt" onClick={() => setReject(null)}>
                                Voltar
                            </button>
                            <button className="bt perigo" disabled={reason.trim().length < 3}>
                                Rejeitar
                            </button>
                        </>
                    }
                >
                    <Field label="Motivo (a empresa vê)">
                        <Entry
                            autoFocus
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Código não encontrado no extracto"
                        />
                    </Field>
                </Modal>
            )}
        </>
    );
}

// ---------------------------------------------------------------- suporte
function SupportPlat() {
    const alert_listeners = useWarning();
    const showError = useError();
    const [status, setStatus] = useState('aberto');
    const [reply, setReply] = useState<any>(null);
    const [response, setResponse] = useState('');
    const { data, reload } = useData<any[]>(() => api.get('/platform/support' + qs({ status })), [status]);
    const send = async (close: boolean) => {
        try {
            await api.post(`/platform/support/${reply.id}/reply`, { response, close });
            alert_listeners('Resposta enviada.');
            setReply(null);
            setResponse('');
            reload();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <>
            <Header title="Pedidos de suporte" />
            <div style={{ marginBottom: 12 }}>
                <div className="segmentos">
                    {[
                        ['aberto', 'Abertos'],
                        ['respondido', 'Respondidos'],
                        ['fechado', 'Fechados'],
                        ['', 'Todos'],
                    ].map(([k, n]) => (
                        <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>
                            {n}
                        </button>
                    ))}
                </div>
            </div>
            <div className="pilha">
                {!data ? (
                    <Loading />
                ) : !data.length ? (
                    <div className="cartao">
                        <Empty text="Sem pedidos." />
                    </div>
                ) : (
                    data.map((p) => (
                        <div key={p.id} className="cartao pilha" style={{ gap: 6 }}>
                            <div className="linha entre">
                                <b>{p.subject}</b>
                                <span className={`tag ${p.status === 'aberto' ? 'aviso' : p.status === 'respondido' ? 'info' : ''}`}>
                                    {p.status}
                                </span>
                            </div>
                            <div className="fraco">
                                {p.company} · {p.user} (<span className="codigo">{p.code}</span>) · {phonePretty(p.company_phone)} ·{' '}
                                {dateHour(p.created_at)}
                            </div>
                            <p>{p.message}</p>
                            {p.response && (
                                <Alert type="info">
                                    <b>Resposta:</b>&nbsp;{p.response}
                                </Alert>
                            )}
                            {p.status !== 'fechado' && (
                                <div>
                                    <button
                                        className="bt p pri"
                                        onClick={() => {
                                            setReply(p);
                                            setResponse(p.response || '');
                                        }}
                                    >
                                        Responder
                                    </button>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
            {reply && (
                <Modal
                    title={`Responder: ${reply.subject}`}
                    close={() => setReply(null)}
                    rodape={
                        <>
                            <button className="bt" onClick={() => send(true)} disabled={response.trim().length < 2}>
                                Responder e fechar
                            </button>
                            <button className="bt pri" onClick={() => send(false)} disabled={response.trim().length < 2}>
                                Enviar resposta
                            </button>
                        </>
                    }
                >
                    <textarea className="entrada" rows={6} autoFocus value={response} onChange={(e) => setResponse(e.target.value)} />
                </Modal>
            )}
        </>
    );
}

// ---------------------------------------------------------------- cobrança e preços
function Billing() {
    const alert_listeners = useWarning();
    const showError = useError();
    const { data } = useData<any>(() => api.get('/platform/config'), []);
    const [c, setC] = useState<any>(null);
    useEffect(() => {
        if (data) setC(data);
    }, [data]);
    if (!c) return <Loading />;
    const mud = (group: string, k: string, v: any) => setC({ ...c, [group]: { ...c[group], [k]: v } });
    const save = async () => {
        try {
            setC(await api.put('/platform/config', c));
            alert_listeners('Definições de cobrança guardadas.');
        } catch (e) {
            showError(e);
        }
    };
    return (
        <>
            <Header title="Cobrança e preços" sub="O que as empresas vêem na faixa de licença e em Ajuda e suporte.">
                <button className="bt pri" onClick={save}>
                    Guardar
                </button>
            </Header>
            <div className="grade g2" style={{ alignItems: 'start' }}>
                <div className="cartao pilha">
                    <h2>Central de pagamentos e suporte</h2>
                    <div className="grade g2">
                        <Field label="Telefone central" required>
                            <Entry value={c.contactos.phone} onChange={(e) => mud('contactos', 'phone', e.target.value)} />
                        </Field>
                        <Field label="WhatsApp">
                            <Entry value={c.contactos.whatsapp} onChange={(e) => mud('contactos', 'whatsapp', e.target.value)} />
                        </Field>
                        <Field label="Número M-Pesa para pagamentos">
                            <Entry value={c.contactos.mpesa} onChange={(e) => mud('contactos', 'mpesa', e.target.value)} />
                        </Field>
                        <Field label="Número e-Mola">
                            <Entry value={c.contactos.emola} onChange={(e) => mud('contactos', 'emola', e.target.value)} />
                        </Field>
                        <Field label="Titular (nome que aparece no M-Pesa)">
                            <Entry value={c.contactos.holder} onChange={(e) => mud('contactos', 'holder', e.target.value)} />
                        </Field>
                        <Field label="Conta bancária / NIB">
                            <Entry value={c.contactos.account_bank} onChange={(e) => mud('contactos', 'account_bank', e.target.value)} />
                        </Field>
                        <Field label="Email de suporte">
                            <Entry value={c.contactos.email} onChange={(e) => mud('contactos', 'email', e.target.value)} />
                        </Field>
                        <Field label="Horário">
                            <Entry value={c.contactos.hours} onChange={(e) => mud('contactos', 'hours', e.target.value)} />
                        </Field>
                    </div>
                </div>
                <div className="pilha">
                    <div className="cartao pilha">
                        <h2>Preço por mês (MZN)</h2>
                        <div className="grade g3">
                            {['basico', 'profissional', 'empresarial'].map((k) => (
                                <Field key={k} label={PLANS[k]}>
                                    <Entry
                                        inputMode="decimal"
                                        value={c.precos[k]}
                                        onChange={(e) => mud('precos', k, Number(e.target.value.replace(',', '.')) || 0)}
                                    />
                                </Field>
                            ))}
                        </div>
                    </div>
                    <div className="cartao pilha">
                        <h2>Espaço em disco por plano (MB)</h2>
                        <div className="grade g4">
                            {['teste', 'basico', 'profissional', 'empresarial'].map((k) => (
                                <Field
                                    key={k}
                                    label={PLANS[k]}
                                    help={
                                        c.armazenamento[k] >= 1024
                                            ? `${(c.armazenamento[k] / 1024).toLocaleString('pt-PT', { maximumFractionDigits: 1 })} GB`
                                            : undefined
                                    }
                                >
                                    <Entry
                                        inputMode="numeric"
                                        value={c.armazenamento[k]}
                                        onChange={(e) => mud('armazenamento', k, Number(e.target.value.replace(/\D/g, '')) || 0)}
                                    />
                                </Field>
                            ))}
                        </div>
                        <Alert type="info">
                            Conta tudo o que a empresa guarda (produtos, vendas, clientes, fotos…). Com o disco cheio continua a vender, mas
                            não carrega fotos nem cria novos produtos, clientes, fornecedores ou compras. Pode dar um limite próprio a uma
                            empresa em Empresas → abrir a empresa.
                        </Alert>
                    </div>
                    <div className="cartao pilha">
                        <h2>Período grátis e bloqueio</h2>
                        <div className="grade g3">
                            <Field label="Dias grátis (novas empresas)" help="60 = 2 meses">
                                <Entry
                                    inputMode="numeric"
                                    value={c.licencas.trial_days}
                                    onChange={(e) => mud('licencas', 'trial_days', Number(e.target.value) || 0)}
                                />
                            </Field>
                            <Field label="Avisar antes (dias)">
                                <Entry
                                    inputMode="numeric"
                                    value={c.licencas.warning_days}
                                    onChange={(e) => mud('licencas', 'warning_days', Number(e.target.value) || 1)}
                                />
                            </Field>
                            <Field label="Tolerância (dias)" help="Funções limitadas; depois bloqueia tudo">
                                <Entry
                                    inputMode="numeric"
                                    value={c.licencas.grace_days}
                                    onChange={(e) => mud('licencas', 'grace_days', Number(e.target.value) || 0)}
                                />
                            </Field>
                        </div>
                        <Alert type="info">
                            Durante a tolerância a empresa continua a vender, abrir/fechar caixa e registar clientes; relatórios, compras e
                            alterações ficam bloqueados.
                        </Alert>
                    </div>
                </div>
            </div>
        </>
    );
}
