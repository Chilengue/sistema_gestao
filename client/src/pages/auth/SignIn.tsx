// pages/auth/SignIn.tsx — sign-in screen: pick the user and type the password,
// or (on first use) set up the store.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Hammer, Palette, Pill, ShieldCheck, Store, UtensilsCrossed } from 'lucide-react';
import { deviceData } from '@/shared/utils/device';
import { api, ApiError } from '@/shared/services/api';
import { offlineLogin, rememberLogin, storeGet } from '@/shared/services/offline';
import { useSession, type SessionData, type Type } from '@/shared/contexts/SessionContext';
import { applyTheme, PALETTES } from '@/shared/themes/theme';
import { Alert, Field, Entry } from '@/shared/components/ui';
import { useForm } from '@/shared/hooks';
import { R, validate, type Rule } from '@/shared/utils/validation';
import { roleName, prettyPhone } from '@/shared/utils/format';
import { Avatar, Icon } from '@/shared/components/Icons';
import { Copy, Printer } from 'lucide-react';
import { printHtml } from '@/shared/utils/print';
import { tab, noticeLogin } from '@/shared/utils/inactivity';

const TYPES: { type: Type; name: string; text: string; color: string; Icon: typeof Pill }[] = [
    { type: 'pharmacy', name: 'Farmácia', text: 'Medicamentos por caixa ou comprimido, lotes e validades, receitas médicas.', color: '#059669', Icon: Pill },
    { type: 'hardware', name: 'Ferragem', text: 'Materiais ao kg, metro, saco ou unidade, preço de grosso e orçamentos.', color: '#c2410c', Icon: Hammer },
    { type: 'retail', name: 'Comércio', text: 'Loja, mercearia ou armazém: à unidade, caixa ou fardo, preço de grosso.', color: '#2563eb', Icon: Store },
    { type: 'restaurant', name: 'Restaurante', text: 'Cardápio com ícones, menu do dia, pedidos e cozinha, contas do dono, gestor, trabalhadores e clientes.', color: '#be123c', Icon: UtensilsCrossed },
];
const PREFIX: Record<string, string> = { pharmacy: 'FAR', hardware: 'FER', retail: 'COM', restaurant: 'RES' };

interface LoginUser { username: string; name: string; photo: string; role: string }
interface EntryInfo { store: { name: string; logo: string } | null; users: LoginUser[] }
const LAST_KEY = 'ultimo-utilizador';

export default function SignIn() {
    const [info, setInfo] = useState<EntryInfo | null>(null);
    const [mode, setMode] = useState<'entrar' | 'criar' | null>(null);
    useEffect(() => {
        api.get<EntryInfo>('/auth/welcome')
            .then((i) => { setInfo(i); setMode('entrar'); })   // no store yet: SignInForm shows the welcome screen
            .catch(() => { setInfo({ store: null, users: [] }); setMode('entrar'); });
    }, []);
    const store = info?.store;
    return (
        <div className="entrar">
            <aside className="entrar-lado">
                <div>
                    {store ? (
                        <div className="entrar-loja">
                            {store.logo ? <Icon className="entrar-logo" value={store.logo} /> : <span className="entrar-logo vazio"><Store size={40} /></span>}
                            <div><b>{store.name}</b><small>Gestão Comercial</small></div>
                        </div>
                    ) : <div className="linha" style={{ marginBottom: 40 }}><ShieldCheck size={22} /><b>Gestão Comercial</b></div>}
                    <h1>{store ? 'Bom trabalho hoje!' : 'A gestão da sua loja, no seu computador.'}</h1>
                    <p>Vendas, recibos, stock, caixa, clientes e relatórios. Funciona sem internet: os dados ficam guardados neste computador.</p>
                </div>
                <div className="entrar-tipos">
                    <div><Store size={22} color="#60a5fa" /><span><b style={{ color: '#fff' }}>Balcão</b><br /><small>Vender por unidade, caixa ou fardo, cotações, reservas e caixa do dia.</small></span></div>
                    <div><Palette size={22} color="#f59e0b" /><span><b style={{ color: '#fff' }}>Painel de ganhos</b><br /><small>Diário, mensal, trimestral e anual, com lucro e margem.</small></span></div>
                </div>
            </aside>
            <section className="entrar-form">
                <div className="entrar-caixa">
                    {mode === null ? <div className="fraco">A abrir…</div>
                        : mode === 'entrar' ? <SignInForm users={info?.users || []} hasStore={!!store} create={() => setMode('criar')} />
                        : <CreateForm back={() => setMode('entrar')} />}
                </div>
            </section>
        </div>
    );
}

function SignInForm({ users, hasStore, create }: { users: LoginUser[]; hasStore: boolean; create: () => void }) {
    const { set } = useSession();
    const readLast = () => { try { return localStorage.getItem(LAST_KEY) || ''; } catch { return ''; } };
    // the last user who signed in on this computer is already selected
    const [chosen, setChosen] = useState<LoginUser | null>(() => users.find((u) => u.username === readLast()) || null);
    const [byCode, setByCode] = useState(!users.length);
    const f = useForm({ username: chosen?.username || '', password: '' });
    const [error, setError] = useState('');
    const [uppercase, setUppercase] = useState(false);
    const passwordRef = useRef<HTMLInputElement>(null);
    // e.g. "The session ended after 30 minutes without activity" (read once and deleted)
    const [notice] = useState(() => noticeLogin.read());
    useEffect(() => { noticeLogin.clear(); }, []);
    useEffect(() => { if (chosen) setTimeout(() => passwordRef.current?.focus(), 30); }, [chosen]);

    const choose = (u: LoginUser | null) => { setChosen(u); setError(''); f.change('username', u?.username || ''); f.change('password', ''); };
    const viewCaps = (e: React.KeyboardEvent) => setUppercase(e.getModifierState?.('CapsLock') ?? false);

    const signIn = () => {
        const e = validate(f.v, { username: [R.code()], password: [R.required('Escreva a palavra-passe.')] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        setError('');
        f.submeter(async () => {
            let d: SessionData;
            try {
                d = await api.post<SessionData>('/auth/login', { ...f.v, device: await deviceData() });
                void rememberLogin(f.v.username, f.v.password, d);
            } catch (x) {
                // without connection: only someone who already signed in on this computer with this password
                if (!(x instanceof ApiError) || x.status !== 0) throw x;
                const saved = await offlineLogin(f.v.username, f.v.password);
                if (!saved) throw new ApiError(0, 'Sem ligação ao servidor. Sem ligação só entra quem já entrou neste computador (com a mesma palavra-passe).');
                d = saved;
            }
            storeGet('/auth/me', d);   // a reload of this tab without connection keeps the session
            try { localStorage.setItem(LAST_KEY, d.user.username); } catch { /* sem armazenamento */ }
            set(d);
        }, (x: any) => { setError(x.message); f.change('password', ''); passwordRef.current?.focus(); });
    };

    const password = (
        <Field label="Palavra-passe" error={f.errors.password}>
            <Entry ref={passwordRef} type="password" autoComplete="current-password" autoFocus={!!chosen} value={f.v.password}
                onKeyDown={viewCaps} onKeyUp={viewCaps} onChange={(e) => f.change('password', e.target.value)} />
            {uppercase && <small style={{ color: 'var(--aviso, #b45309)' }}>As maiúsculas estão ligadas (Caps Lock).</small>}
        </Field>
    );
    const help = <p className="fraco" style={{ textAlign: 'center', margin: 0 }}>Esqueceu-se da palavra-passe? Peça ao administrador para a repor em Configurações → Utilizadores.</p>;

    // first use on this computer: there is no store yet
    if (!hasStore) return (
        <div className="pilha" style={{ textAlign: 'center', alignItems: 'center' }}>
            <span className="entrar-logo vazio grande"><Store size={48} /></span>
            <h1>Bem-vindo!</h1>
            <p className="mudo">Vamos configurar a sua loja neste computador: o nome, o telefone e o administrador. Demora um minuto.</p>
            <button type="button" className="bt pri g bloco" onClick={create}>Configurar a minha loja <ArrowRight size={16} /></button>
        </div>
    );

    return (
        <form className="pilha" onSubmit={(e) => { e.preventDefault(); signIn(); }} noValidate>
            {notice && !error && <Alert type="aviso">{notice}</Alert>}
            {error && <Alert>{error}</Alert>}

            {chosen && !byCode ? (
                // user picked: only the password is missing
                <>
                    <div className="entrar-escolhido">
                        <Avatar name={chosen.name} photo={chosen.photo} size={84} />
                        <h1>Olá, {chosen.name.split(' ')[0]}</h1>
                        <span className="mudo">{roleName(chosen.role)} · <span className="codigo">{chosen.username}</span></span>
                    </div>
                    {password}
                    <button className="bt pri g bloco" disabled={f.saving}>{f.saving ? 'A entrar…' : 'Entrar'}</button>
                    {users.length > 1 && <button type="button" className="bt fantasma" onClick={() => choose(null)}><ArrowLeft size={16} />Trocar de utilizador</button>}
                    {help}
                </>
            ) : byCode ? (
                // sign in by typing the code
                <>
                    <div><h1>Entrar</h1><p className="mudo">Escreva o seu código de utilizador (ex.: COM-XOPR-ZFTW) e a palavra-passe.</p></div>
                    <Field label="Utilizador" error={f.errors.username}>
                        <Entry autoComplete="username" autoFocus autoCapitalize="none" spellCheck={false} className="codigo" placeholder="COM-XXXX-XXXX"
                            value={f.v.username} onChange={(e) => f.change('username', e.target.value.toUpperCase())} />
                    </Field>
                    {password}
                    <button className="bt pri g bloco" disabled={f.saving}>{f.saving ? 'A entrar…' : 'Entrar'}</button>
                    {users.length > 0 && <button type="button" className="bt fantasma" onClick={() => { setByCode(false); choose(null); }}><ArrowLeft size={16} />Escolher da lista</button>}
                    {help}
                </>
            ) : (
                // who is going to use the software?
                <>
                    <div><h1>Quem vai usar o programa?</h1><p className="mudo">Toque no seu nome e escreva a palavra-passe.</p></div>
                    <div className="entrar-utilizadores">
                        {users.map((u) => (
                            <button type="button" key={u.username} onClick={() => choose(u)}>
                                <Avatar name={u.name} photo={u.photo} size={56} />
                                <b>{u.name}</b>
                                <small>{roleName(u.role)}</small>
                            </button>
                        ))}
                    </div>
                    <button type="button" className="bt fantasma" onClick={() => { setByCode(true); choose(null); }}>Entrar com o código de utilizador</button>
                </>
            )}
        </form>
    );
}

function CreateForm({ back }: { back: () => void }) {
    const { set } = useSession();
    // the business is always "Retail" — start straight at the store details
    const [step, setStep] = useState(1);
    const [error, setError] = useState('');
    const [created, setCreated] = useState<(SessionData & { credentials: { username: string } }) | null>(null);
    const f = useForm({
        type: 'retail' as Type | '', name: '', tax_id: '', phone: '', email_company: '', address: '',
        admin_name: '', email: '', password: '', confirm: '',
    });

    const chooseType = (t: Type) => {
        f.change('type', t);
        applyTheme(PALETTES[t === 'pharmacy' ? 0 : t === 'hardware' ? 1 : t === 'restaurant' ? 5 : 6].colors);   // preview the business colour
    };

    const rulesStep: Record<string, Rule[]>[] = [
        { type: [R.required('Escolha o tipo de negócio.')] },
        { name: [R.minimum(2, 'Escreva o nome da empresa.')], tax_id: [R.tax_id()], phone: [R.phone(true)], email_company: [R.email()] },
        { admin_name: [R.personName()], email: [R.email()], password: [R.password()], confirm: [R.equal('password', 'As palavras-passe não coincidem.')] },
    ];

    const next = () => {
        const e = validate(f.v, rulesStep[step]);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        if (step < 2) { setStep(step + 1); return; }
        setError('');
        f.submeter(async () => {
            const d = await api.post<SessionData & { credentials: { username: string } }>('/auth/register', {
                company: { name: f.v.name, type: f.v.type, tax_id: f.v.tax_id, phone: f.v.phone, email: f.v.email_company, address: f.v.address },
                admin: { name: f.v.admin_name, email: f.v.email, password: f.v.password, confirm: f.v.confirm },
                device: await deviceData(),
            });
            setCreated(d);   // shows the generated code before signing in
        }, (x: any) => {
            setError(x.message);
            // API field names → fields of this form
            const map: Record<string, [string, number]> = {
                'company.name': ['name', 1], 'company.tax_id': ['tax_id', 1], tax_id: ['tax_id', 1], 'company.phone': ['phone', 1],
                'company.email': ['email_company', 1], 'company.address': ['address', 1], 'admin.name': ['admin_name', 2],
                'admin.email': ['email', 2], email: ['email', 2], 'admin.password': ['password', 2], 'admin.confirm': ['confirm', 2],
            };
            const errors: Record<string, string> = {};
            let p = 2;
            for (const [k, m] of Object.entries<string>(x.fields || {})) {
                const target = map[k];
                if (target) { errors[target[0]] = m; p = Math.min(p, target[1]); }
            }
            f.setErrors(errors);
            setStep(p);
        });
    };

    const type = TYPES.find((t) => t.type === f.v.type);

    if (created) return <AccountCreated data={created} signIn={() => set(created)} />;

    return (
        <form className="pilha" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
            <div className="passos">{[0, 1, 2].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>
            <div>
                <h1>{['Que negócio tem?', 'Dados da empresa', f.v.type === 'restaurant' ? 'Dono do restaurante' : 'Administrador'][step]}</h1>
                <p className="mudo">{[
                    'O menu, os produtos e o painel adaptam-se ao tipo de negócio.',
                    `Os dados aparecem nos recibos da ${type?.name.toLowerCase() || 'company'}.`,
                    'Esta pessoa gere a empresa, os utilizadores e as configurações.',
                ][step]}</p>
            </div>
            {error && <Alert>{error}</Alert>}

            {step === 0 && (
                <>
                    <div className="escolha-tipo">
                        {TYPES.map((t) => (
                            <button type="button" key={t.type} className={f.v.type === t.type ? 'on' : ''} style={{ ['--cor-tipo' as any]: t.color }} onClick={() => chooseType(t.type)}>
                                <span className="ic"><t.Icon size={22} /></span>
                                <b>{t.name}</b>
                                <small>{t.text}</small>
                            </button>
                        ))}
                    </div>
                    {f.errors.type && <small className="msg-erro" style={{ color: 'var(--erro)' }}>{f.errors.type}</small>}
                </>
            )}

            {step === 1 && (
                <>
                    <Field label={`Nome da ${type?.name.toLowerCase()}`} required error={f.errors.name}>
                        <Entry autoFocus value={f.v.name} onChange={(e) => f.change('name', e.target.value)} placeholder={f.v.type === 'pharmacy' ? 'Ex.: Farmácia Esperança' : f.v.type === 'hardware' ? 'Ex.: Ferragem Progresso' : f.v.type === 'restaurant' ? 'Ex.: Restaurante Sabor da Terra' : 'Ex.: Loja Bom Preço'} />
                    </Field>
                    <div className="grade g2">
                        <Field label="Telefone" required error={f.errors.phone}>
                            <Entry inputMode="tel" value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} placeholder="84 123 4567" />
                        </Field>
                        <Field label="NUIT" error={f.errors.tax_id} help="9 dígitos">
                            <Entry inputMode="numeric" maxLength={11} value={f.v.tax_id} onChange={(e) => f.change('tax_id', e.target.value)} />
                        </Field>
                    </div>
                    <Field label="Email da empresa" error={f.errors.email_company}>
                        <Entry type="email" value={f.v.email_company} onChange={(e) => f.change('email_company', e.target.value)} />
                    </Field>
                    <Field label="Endereço" error={f.errors.address}>
                        <Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} placeholder="Av., bairro, cidade" />
                    </Field>
                </>
            )}

            {step === 2 && (
                <>
                    <Field label="Nome completo" required error={f.errors.admin_name}>
                        <Entry autoFocus autoComplete="name" value={f.v.admin_name} onChange={(e) => f.change('admin_name', e.target.value)} />
                    </Field>
                    <Alert type="info">Vamos gerar o seu <b>utilizador</b> automaticamente (ex.: {PREFIX[type?.type || 'retail']}-XOPR-ZFTW). Assim nunca há dois iguais.</Alert>
                    <Field label="Email (opcional, para contacto)" error={f.errors.email}>
                        <Entry type="email" autoComplete="username" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                    </Field>
                    <div className="grade g2">
                        <Field label="Palavra-passe" required error={f.errors.password} help="8+ caracteres, letras e números">
                            <Entry type="password" autoComplete="new-password" value={f.v.password} onChange={(e) => f.change('password', e.target.value)} />
                        </Field>
                        <Field label="Confirmar" required error={f.errors.confirm}>
                            <Entry type="password" autoComplete="new-password" value={f.v.confirm} onChange={(e) => f.change('confirm', e.target.value)} />
                        </Field>
                    </div>
                </>
            )}

            <div className="linha entre" style={{ marginTop: 6 }}>
                <button type="button" className="bt fantasma" onClick={() => (step > 1 ? setStep(step - 1) : back())}>
                    <ArrowLeft size={16} />{step > 1 ? 'Voltar' : 'Já tenho conta'}
                </button>
                <button className="bt pri g" disabled={f.saving}>
                    {step < 2 ? <>Continuar <ArrowRight size={16} /></> : f.saving ? 'A criar…' : `Criar ${type?.type === 'retail' ? 'store' : type?.name.toLowerCase()}`}
                </button>
            </div>
        </form>
    );
}

/** After creating the company: shows the generated user (copy / print) and only then signs in. */
export function AccountCreated({ data, signIn }: { data: SessionData & { credentials: { username: string } }; signIn: () => void }) {
    const code = data.credentials.username;
    const [copied, setCopied] = useState(false);
    const copy = () => { navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => undefined); };
    const print = () => printHtml(credentialsSheet(data.company.name, data.user.name, code, data.support?.phone));
    return (
        <div className="pilha">
            <div><h1>Conta criada!</h1><p className="mudo">{data.company.name} · {data.license.days} dias grátis</p></div>
            <p>Este é o seu <b>utilizador</b> para entrar. Guarde-o bem — vai precisar dele sempre que entrar:</p>
            <div className="codigo-grande">{code}</div>
            <div className="linha">
                <button type="button" className="bt cresce" onClick={copy}><Copy size={16} />{copied ? 'Copiado!' : 'Copiar'}</button>
                <button type="button" className="bt cresce" onClick={print}><Printer size={16} />Imprimir</button>
            </div>
            <Alert type="aviso">A palavra-passe é a que acabou de escolher. Ninguém da nossa equipa lha vai pedir.</Alert>
            <button className="bt pri g" onClick={signIn}>Já guardei — entrar no sistema</button>
        </div>
    );
}

export function credentialsSheet(company: string, name: string, code: string, support?: string) {
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Acesso</title><style>
        body{font:14px 'Segoe UI',Arial,sans-serif;margin:30px} .c{border:2px dashed #333;border-radius:10px;padding:20px;max-width:420px}
        .cod{font:800 26px ui-monospace,Consolas,monospace;letter-spacing:.08em;margin:10px 0}</style></head><body><div class="c">
        <b>${esc(company)}</b><div>Acesso de ${esc(name)}</div><div class="cod">${esc(code)}</div>
        <div>Palavra-passe: a que escolheu (não escreva aqui).</div>${support ? `<p>Ajuda: ${esc(support)}</p>` : ''}</div></body></html>`;
}
