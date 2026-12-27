// pages/auth/Entrar.tsx — entrar, ou criar uma empresa nova (farmácia, ferragem, comércio, restaurante ou lanchonete) em 3 passos.
import { useState } from 'react';
import { useEffect } from 'react';
import { ArrowLeft, ArrowRight, Hamburger, Hammer, Palette, Pill, ShieldCheck, Store, UtensilsCrossed } from 'lucide-react';
import { dataDevice } from '@/shared/utils/device';
import { api } from '@/shared/services/api';
import { useSession, type DataSession, type Type } from '@/shared/contexts/SessionContext';
import { applyTheme, PALETTES } from '@/shared/themes/theme';
import { Alert, Field, Entry } from '@/shared/components/ui';
import { useForm } from '@/shared/hooks';
import { R, validate, type Rule } from '@/shared/utils/validation';
import { syncClock, phonePretty } from '@/shared/utils/formatting';
import { Copy, Printer } from 'lucide-react';
import { printHtml } from '@/shared/utils/print';
import { aba, warningLogin } from '@/shared/utils/inactivity';

const TYPES: { type: Type; name: string; text: string; color: string; Icon: typeof Pill }[] = [
    {
        type: 'farmacia',
        name: 'Farmácia',
        text: 'Medicamentos por caixa ou comprimido, lotes e validades, receitas médicas.',
        color: '#059669',
        Icon: Pill,
    },
    {
        type: 'ferragem',
        name: 'Ferragem',
        text: 'Materiais ao kg, metro, saco ou unidade, preço de grosso e orçamentos.',
        color: '#c2410c',
        Icon: Hammer,
    },
    {
        type: 'comercio',
        name: 'Comércio',
        text: 'Loja, mercearia ou armazém: à unidade, caixa ou fardo, preço de grosso.',
        color: '#2563eb',
        Icon: Store,
    },
    {
        type: 'restaurante',
        name: 'Restaurante',
        text: 'Cardápio com ícones, menu do dia, pedidos e cozinha, contas do dono, gestor, trabalhadores e clientes.',
        color: '#be123c',
        Icon: UtensilsCrossed,
    },
    {
        type: 'lanchonete',
        name: 'Lanchonete',
        text: 'Takeaway e lanches: hambúrgueres, sandes, pizzas e sumos. Pedidos ao balcão, cozinha e venda rápida.',
        color: '#ea580c',
        Icon: Hamburger,
    },
];
const PREFIX: Record<string, string> = { farmacia: 'FAR', ferragem: 'FER', comercio: 'COM', restaurante: 'RES', lanchonete: 'LAN' };

export default function SignIn() {
    const [mode, setMode] = useState<'sign_in' | 'create'>('sign_in');
    return (
        <div className="entrar">
            <aside className="entrar-lado">
                <div>
                    <div className="linha" style={{ marginBottom: 40 }}>
                        <ShieldCheck size={22} />
                        <b>Gestão Comercial</b>
                    </div>
                    <h1>Uma plataforma, cinco negócios.</h1>
                    <p>Cada empresa tem os seus dados, o seu menu e as suas cores. Os clientes registam-se uma vez em cada negócio.</p>
                </div>
                <div className="entrar-tipos">
                    {TYPES.map((t) => (
                        <div key={t.type}>
                            <t.Icon size={22} color={t.color} />
                            <span>
                                <b style={{ color: '#fff' }}>{t.name}</b>
                                <br />
                                <small>{t.text}</small>
                            </span>
                        </div>
                    ))}
                    <div>
                        <Palette size={22} color="#f59e0b" />
                        <span>
                            <b style={{ color: '#fff' }}>Painel de ganhos</b>
                            <br />
                            <small>Diário, mensal, trimestral e anual, com lucro e margem.</small>
                        </span>
                    </div>
                </div>
            </aside>
            <section className="entrar-form">
                <div className="entrar-caixa">
                    {mode === 'sign_in' ? <FormSignIn create={() => setMode('create')} /> : <FormCreate back={() => setMode('sign_in')} />}
                </div>
            </section>
        </div>
    );
}

function FormSignIn({ create }: { create: () => void }) {
    const { set } = useSession();
    const [options, setOptions] = useState<any>({ public_signup: true });
    useEffect(() => {
        api.get<any>('/auth/options')
            .then((o) => {
                syncClock(o.clock?.now, o.clock?.timezone);
                setOptions(o);
            })
            .catch(() => undefined);
    }, []);
    const request_log = options.public_signup;
    const f = useForm({ user: '', password: '' });
    const [error, setError] = useState('');
    // ex.: "A sessão terminou após 30 minutos sem actividade" (lido uma vez e apagado)
    const [warning] = useState(() => warningLogin.read());
    useEffect(() => {
        warningLogin.clear();
    }, []);

    // com "@" é o email do administrador da plataforma (super admin); sem "@" é o código da empresa
    const ehEmail = f.v.user.includes('@');

    const sign_in = () => {
        const e = validate(f.v, { user: [ehEmail ? R.email(true) : R.code()], password: [R.required('Escreva a palavra-passe.')] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        setError('');
        f.submit(
            async () => {
                if (ehEmail) {
                    await api.post('/platform/login', { email: f.v.user.trim(), password: f.v.password });
                    aba.mark('platform');
                    window.location.href = '/platform';
                } else {
                    set(await api.post<DataSession>('/auth/login', { ...f.v, device: await dataDevice() }));
                }
            },
            (x: any) => setError(x.message),
        );
    };

    return (
        <form
            className="pilha"
            onSubmit={(e) => {
                e.preventDefault();
                sign_in();
            }}
            noValidate
        >
            <div>
                <h1>Entrar</h1>
                <p className="mudo">
                    Use o seu utilizador (ex.: FER-XOPR-ZFTW) e a palavra-passe. O administrador da plataforma entra com o email.
                </p>
            </div>
            {warning && !error && <Alert type="aviso">{warning}</Alert>}
            {error && <Alert>{error}</Alert>}
            <Field label={ehEmail ? 'Email do administrador da plataforma' : 'Utilizador'} erro={f.errors.user}>
                <Entry
                    autoComplete="username"
                    autoFocus
                    autoCapitalize="none"
                    spellCheck={false}
                    className={ehEmail ? '' : 'codigo'}
                    placeholder="FAR-XXXX-XXXX ou email"
                    value={f.v.user}
                    onChange={(e) => {
                        const v = e.target.value;
                        f.change('user', v.includes('@') ? v : v.toUpperCase());
                    }}
                />
            </Field>
            <Field label="Palavra-passe" erro={f.errors.password}>
                <Entry
                    type="password"
                    autoComplete="current-password"
                    value={f.v.password}
                    onChange={(e) => f.change('password', e.target.value)}
                />
            </Field>
            <button className="bt pri g bloco" disabled={f.aSave}>
                {f.aSave ? 'A entrar…' : 'Entrar'}
            </button>
            {request_log && (
                <div className="linha" style={{ justifyContent: 'center', marginTop: 8 }}>
                    <span className="mudo">Ainda não tem conta?</span>
                    <button type="button" className="bt fantasma" onClick={create} style={{ color: 'var(--pri)' }}>
                        Criar acesso de empresa{options.trial_days ? ` (${Math.round(options.trial_days / 30)} meses grátis)` : ''}
                    </button>
                </div>
            )}
            {options.support?.phone && (
                <p className="fraco" style={{ textAlign: 'center' }}>
                    Precisa de ajuda? Ligue {phonePretty(options.support.phone)}
                </p>
            )}
        </form>
    );
}

function FormCreate({ back }: { back: () => void }) {
    const { set } = useSession();
    const [step, setStep] = useState(0);
    const [error, setError] = useState('');
    const [created, setCreated] = useState<(DataSession & { credentials: { user: string } }) | null>(null);
    const f = useForm({
        type: '' as Type | '',
        name: '',
        nuit: '',
        phone: '',
        email_company: '',
        address: '',
        admin_name: '',
        email: '',
        password: '',
        confirm: '',
    });

    const chooseType = (t: Type) => {
        f.change('type', t);
        applyTheme(PALETTES[t === 'farmacia' ? 0 : t === 'ferragem' ? 1 : t === 'restaurante' ? 5 : t === 'lanchonete' ? 9 : 6].colors); // pré-visualizar a cor do negócio
    };

    const rulesStep: Record<string, Rule[]>[] = [
        { type: [R.required('Escolha o tipo de negócio.')] },
        { name: [R.minimum(2, 'Escreva o nome da empresa.')], nuit: [R.nuit()], phone: [R.phone(true)], email_company: [R.email()] },
        {
            admin_name: [R.namePerson()],
            email: [R.email()],
            password: [R.password()],
            confirm: [R.equal('password', 'As palavras-passe não coincidem.')],
        },
    ];

    const next_one = () => {
        const e = validate(f.v, rulesStep[step]);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        if (step < 2) {
            setStep(step + 1);
            return;
        }
        setError('');
        f.submit(
            async () => {
                const d = await api.post<DataSession & { credentials: { user: string } }>('/auth/register', {
                    company: {
                        name: f.v.name,
                        type: f.v.type,
                        nuit: f.v.nuit,
                        phone: f.v.phone,
                        email: f.v.email_company,
                        address: f.v.address,
                    },
                    admin: { name: f.v.admin_name, email: f.v.email, password: f.v.password, confirm: f.v.confirm },
                    device: await dataDevice(),
                });
                setCreated(d); // mostra o código gerado antes de entrar
            },
            (x: any) => {
                setError(x.message);
                // nomes dos campos da API → campos deste formulário
                const mapa: Record<string, [string, number]> = {
                    'company.name': ['name', 1],
                    'company.nuit': ['nuit', 1],
                    nuit: ['nuit', 1],
                    'company.phone': ['phone', 1],
                    'company.email': ['email_company', 1],
                    'company.address': ['address', 1],
                    'admin.name': ['admin_name', 2],
                    'admin.email': ['email', 2],
                    email: ['email', 2],
                    'admin.password': ['password', 2],
                    'admin.confirm': ['confirm', 2],
                };
                const errors: Record<string, string> = {};
                let p = 2;
                for (const [k, m] of Object.entries<string>(x.fields || {})) {
                    const target = mapa[k];
                    if (target) {
                        errors[target[0]] = m;
                        p = Math.min(p, target[1]);
                    }
                }
                f.setErrors(errors);
                setStep(p);
            },
        );
    };

    const type = TYPES.find((t) => t.type === f.v.type);

    if (created) return <AccountCreated data={created} sign_in={() => set(created)} />;

    return (
        <form
            className="pilha"
            onSubmit={(e) => {
                e.preventDefault();
                next_one();
            }}
            noValidate
        >
            <div className="passos">
                {[0, 1, 2].map((i) => (
                    <i key={i} className={i <= step ? 'on' : ''} />
                ))}
            </div>
            <div>
                <h1>
                    {['Que negócio tem?', 'Dados da empresa', f.v.type === 'restaurante' ? 'Dono do restaurante' : f.v.type === 'lanchonete' ? 'Dono da lanchonete' : 'Administrador'][step]}
                </h1>
                <p className="mudo">
                    {
                        [
                            'O menu, os produtos e o painel adaptam-se ao tipo de negócio.',
                            `Os dados aparecem nos recibos da ${type?.name.toLowerCase() || 'empresa'}.`,
                            'Esta pessoa gere a empresa, os utilizadores e as configurações.',
                        ][step]
                    }
                </p>
            </div>
            {error && <Alert>{error}</Alert>}

            {step === 0 && (
                <>
                    <div className="escolha-tipo">
                        {TYPES.map((t) => (
                            <button
                                type="button"
                                key={t.type}
                                className={f.v.type === t.type ? 'on' : ''}
                                style={{ ['--cor-tipo' as any]: t.color }}
                                onClick={() => chooseType(t.type)}
                            >
                                <span className="ic">
                                    <t.Icon size={22} />
                                </span>
                                <b>{t.name}</b>
                                <small>{t.text}</small>
                            </button>
                        ))}
                    </div>
                    {f.errors.type && (
                        <small className="msg-erro" style={{ color: 'var(--erro)' }}>
                            {f.errors.type}
                        </small>
                    )}
                </>
            )}

            {step === 1 && (
                <>
                    <Field label={`Nome da ${type?.name.toLowerCase()}`} required erro={f.errors.name}>
                        <Entry
                            autoFocus
                            value={f.v.name}
                            onChange={(e) => f.change('name', e.target.value)}
                            placeholder={
                                f.v.type === 'farmacia'
                                    ? 'Ex.: Farmácia Esperança'
                                    : f.v.type === 'ferragem'
                                      ? 'Ex.: Ferragem Progresso'
                                      : f.v.type === 'restaurante'
                                        ? 'Ex.: Restaurante Sabor da Terra'
                                        : f.v.type === 'lanchonete'
                                          ? 'Ex.: Lanchonete Bom Petisco'
                                        : 'Ex.: Loja Bom Preço'
                            }
                        />
                    </Field>
                    <div className="grade g2">
                        <Field label="Telefone" required erro={f.errors.phone}>
                            <Entry
                                inputMode="tel"
                                value={f.v.phone}
                                onChange={(e) => f.change('phone', e.target.value)}
                                placeholder="84 123 4567"
                            />
                        </Field>
                        <Field label="NUIT" erro={f.errors.nuit} help="9 dígitos">
                            <Entry inputMode="numeric" maxLength={11} value={f.v.nuit} onChange={(e) => f.change('nuit', e.target.value)} />
                        </Field>
                    </div>
                    <Field label="Email da empresa" erro={f.errors.email_company}>
                        <Entry type="email" value={f.v.email_company} onChange={(e) => f.change('email_company', e.target.value)} />
                    </Field>
                    <Field label="Endereço" erro={f.errors.address}>
                        <Entry
                            value={f.v.address}
                            onChange={(e) => f.change('address', e.target.value)}
                            placeholder="Av., bairro, cidade"
                        />
                    </Field>
                </>
            )}

            {step === 2 && (
                <>
                    <Field label="Nome completo" required erro={f.errors.admin_name}>
                        <Entry
                            autoFocus
                            autoComplete="name"
                            value={f.v.admin_name}
                            onChange={(e) => f.change('admin_name', e.target.value)}
                        />
                    </Field>
                    <Alert type="info">
                        Vamos gerar o seu <b>utilizador</b> automaticamente (ex.: {PREFIX[type?.type || 'comercio']}-XOPR-ZFTW). Assim nunca
                        há dois iguais.
                    </Alert>
                    <Field label="Email (opcional, para contacto)" erro={f.errors.email}>
                        <Entry type="email" autoComplete="username" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                    </Field>
                    <div className="grade g2">
                        <Field label="Palavra-passe" required erro={f.errors.password} help="8+ caracteres, letras e números">
                            <Entry
                                type="password"
                                autoComplete="new-password"
                                value={f.v.password}
                                onChange={(e) => f.change('password', e.target.value)}
                            />
                        </Field>
                        <Field label="Confirmar" required erro={f.errors.confirm}>
                            <Entry
                                type="password"
                                autoComplete="new-password"
                                value={f.v.confirm}
                                onChange={(e) => f.change('confirm', e.target.value)}
                            />
                        </Field>
                    </div>
                </>
            )}

            <div className="linha entre" style={{ marginTop: 6 }}>
                <button type="button" className="bt fantasma" onClick={() => (step ? setStep(step - 1) : back())}>
                    <ArrowLeft size={16} />
                    {step ? 'Voltar' : 'Já tenho conta'}
                </button>
                <button className="bt pri g" disabled={f.aSave}>
                    {step < 2 ? (
                        <>
                            Continuar <ArrowRight size={16} />
                        </>
                    ) : f.aSave ? (
                        'A criar…'
                    ) : (
                        `Criar ${type?.type === 'comercio' ? 'loja' : type?.name.toLowerCase()}`
                    )}
                </button>
            </div>
        </form>
    );
}

/** Depois de criar a empresa: mostra o utilizador gerado (copiar / imprimir) e só depois entra. */
export function AccountCreated({ data, sign_in }: { data: DataSession & { credentials: { user: string } }; sign_in: () => void }) {
    const code = data.credentials.user;
    const [copied, setCopied] = useState(false);
    const copy = () => {
        navigator.clipboard
            ?.writeText(code)
            .then(() => setCopied(true))
            .catch(() => undefined);
    };
    const print = () => printHtml(sheetCredentials(data.company.name, data.user.name, code, data.support?.phone));
    return (
        <div className="pilha">
            <div>
                <h1>Conta criada!</h1>
                <p className="mudo">
                    {data.company.name} · {data.license.days} dias grátis
                </p>
            </div>
            <p>
                Este é o seu <b>utilizador</b> para entrar. Guarde-o bem — vai precisar dele sempre que entrar:
            </p>
            <div className="codigo-grande">{code}</div>
            <div className="linha">
                <button type="button" className="bt cresce" onClick={copy}>
                    <Copy size={16} />
                    {copied ? 'Copiado!' : 'Copiar'}
                </button>
                <button type="button" className="bt cresce" onClick={print}>
                    <Printer size={16} />
                    Imprimir
                </button>
            </div>
            <Alert type="aviso">A palavra-passe é a que acabou de escolher. Ninguém da nossa equipa lha vai pedir.</Alert>
            <button className="bt pri g" onClick={sign_in}>
                Já guardei — entrar no sistema
            </button>
        </div>
    );
}

export function sheetCredentials(company: string, name: string, code: string, support?: string) {
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Acesso</title><style>
        body{font:14px 'Segoe UI',Arial,sans-serif;margin:30px} .c{border:2px dashed #333;border-radius:10px;padding:20px;max-width:420px}
        .cod{font:800 26px ui-monospace,Consolas,monospace;letter-spacing:.08em;margin:10px 0}</style></head><body><div class="c">
        <b>${esc(company)}</b><div>Acesso de ${esc(name)}</div><div class="cod">${esc(code)}</div>
        <div>Palavra-passe: a que escolheu (não escreva aqui).</div>${support ? `<p>Ajuda: ${esc(support)}</p>` : ''}</div></body></html>`;
}
