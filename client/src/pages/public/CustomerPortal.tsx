// pages/publico/PortalCliente.tsx — a página do restaurante para os CLIENTES (/r/<endereço>), pensada para o telemóvel.
// Ver o menu do dia e o cardápio, criar conta (telefone + palavra-passe, uma vez por restaurante),
// fazer o pedido (na mesa, para levantar ou entrega) e acompanhar o estado até ficar pronto.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ArrowLeft,
    Bike,
    Check,
    ChefHat,
    Clock,
    HandPlatter,
    LogOut,
    MapPin,
    Minus,
    Phone,
    Plus,
    ShoppingBag,
    Star,
    User,
    Utensils,
    X,
} from 'lucide-react';
import { api, ErrorApi } from '@/shared/services/api';
import { variables, type Colors } from '@/shared/themes/theme';
import { money, STATUSES_ORDER, qty, phonePretty, TYPES_ORDER } from '@/shared/utils/formatting';
import { Alert, Field, Entry, Segments } from '@/shared/components/ui';
import { R, validate } from '@/shared/utils/validation';
import { Icon, setPublicPhotosSlug } from '@/shared/components/Icons';

interface Dish {
    id: number;
    name: string;
    icon: string;
    description: string;
    price: number;
    unidade: string;
    available: boolean;
}
interface ItemDailyMenu {
    product_id: number;
    name: string;
    icon: string;
    description: string;
    price: number;
    sale_price: number;
    highlight: boolean;
    available: boolean;
}
interface Page {
    company: { name: string; phone: string; address: string; colors: Colors; online_orders: boolean; deliveries: boolean };
    date: string;
    daily_menu: ItemDailyMenu[];
    categories: { id: number; name: string; icon: string; products: Dish[] }[];
    customer: Customer | null;
}
interface Customer {
    id: number;
    name: string;
    phone: string;
    email: string;
    address: string;
}
interface OrderCustomer {
    id: number;
    number: number;
    type: string;
    mesa: string;
    status: string;
    total: number;
    created_at: string;
    pago: boolean;
    address: string;
    items: { id: number; name: string; icon: string; qty: number; total: number; obs: string }[];
}
interface Line {
    id: number;
    name: string;
    icon: string;
    price: number;
    qty: number;
    obs: string;
}

const STEPS = ['novo', 'preparacao', 'pronto', 'entregue'];
const ICON_STEP = [Clock, ChefHat, HandPlatter, Check];

function readCart(slug: string): Line[] {
    try {
        return JSON.parse(localStorage.getItem('carrinho:' + slug) || '[]');
    } catch {
        return [];
    }
}

export default function CustomerPortal({ slug }: { slug: string }) {
    setPublicPhotosSlug(slug); // as fotos dos pratos vêm da página pública deste restaurante
    const [pay, setPay] = useState<Page | null>(null);
    const [error, setError] = useState('');
    const [customer, setCustomer] = useState<Customer | null>(null);
    const [cart, setCart] = useState<Line[]>(() => readCart(slug));
    const [screen, setScreen] = useState<'menu' | 'cart' | 'account' | 'orders'>('menu');
    const [afterFromSignIn, setAfterFromSignIn] = useState<'cart' | 'orders' | null>(null);
    const [orders, setOrders] = useState<OrderCustomer[]>([]);
    const [cat, setCat] = useState<number | null>(null);

    const load = useCallback(
        () =>
            api
                .get<Page>(`/public/${encodeURIComponent(slug)}`)
                .then((p) => {
                    setPay(p);
                    setCustomer(p.customer);
                    document.title = `${p.company.name} — pedidos`;
                })
                .catch((e) => setError(e.message)),
        [slug],
    );
    const loadOrders = useCallback(
        () =>
            api
                .get<OrderCustomer[]>(`/public/${encodeURIComponent(slug)}/orders`)
                .then(setOrders)
                .catch(() => undefined),
        [slug],
    );

    useEffect(() => {
        load();
    }, [load]);
    useEffect(() => {
        if (customer) loadOrders();
    }, [customer, loadOrders]);
    useEffect(() => {
        try {
            localStorage.setItem('carrinho:' + slug, JSON.stringify(cart));
        } catch {
            /* */
        }
    }, [cart, slug]);
    // acompanhar os pedidos em curso
    const atProgress = orders.filter((p) => ['novo', 'preparacao', 'pronto'].includes(p.status));
    useEffect(() => {
        if (!atProgress.length) return;
        const t = setInterval(loadOrders, 10000);
        return () => clearInterval(t);
    }, [atProgress.length, loadOrders]);

    const add = (p: { id: number; name: string; icon: string; price: number; available: boolean }) => {
        if (!p.available) return;
        setCart((c) => {
            const i = c.findIndex((l) => l.id === p.id);
            return i >= 0
                ? c.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l))
                : [...c, { id: p.id, name: p.name, icon: p.icon, price: p.price, qty: 1, obs: '' }];
        });
    };
    const qtyNoCart = (id: number) => cart.find((l) => l.id === id)?.qty || 0;
    const total = cart.reduce((t, l) => t + l.qty * l.price, 0);
    const nItems = cart.reduce((t, l) => t + l.qty, 0);

    // preço do menu do dia (especial) tem prioridade
    const priceDay = useMemo(() => new Map((pay?.daily_menu || []).map((m) => [m.product_id, m.price])), [pay]);

    if (error)
        return (
            <div className="portal">
                <div className="portal-erro">
                    <Utensils size={40} />
                    <h2>{error}</h2>
                    <p>Confirme o endereço com o restaurante.</p>
                </div>
            </div>
        );
    if (!pay)
        return (
            <div className="portal">
                <div className="carregar">A abrir o cardápio…</div>
            </div>
        );

    const e = pay.company;
    const sign_out = async () => {
        await api.post(`/public/${encodeURIComponent(slug)}/logout`).catch(() => undefined);
        setCustomer(null);
        setOrders([]);
        setScreen('menu');
    };
    const irTo = (target: 'cart' | 'orders') => {
        if (!customer) {
            setAfterFromSignIn(target);
            setScreen('account');
        } else setScreen(target);
    };

    return (
        <div className="portal" style={variables(e.colors) as React.CSSProperties}>
            <header className="portal-cab">
                {screen !== 'menu' ? (
                    <button className="portal-voltar" onClick={() => setScreen('menu')}>
                        <ArrowLeft size={20} />
                    </button>
                ) : (
                    <span className="portal-logo">
                        <Utensils size={20} />
                    </span>
                )}
                <div className="cresce" style={{ minWidth: 0 }}>
                    <h1>{e.name}</h1>
                    <div className="portal-sub">
                        {e.address && (
                            <span>
                                <MapPin size={12} />
                                {e.address}
                            </span>
                        )}
                        {e.phone && (
                            <a href={`tel:${e.phone}`}>
                                <Phone size={12} />
                                {phonePretty(e.phone)}
                            </a>
                        )}
                    </div>
                </div>
                {customer ? (
                    <button className="portal-conta" onClick={() => setScreen('orders')} title="Os meus pedidos">
                        <User size={18} />
                        {atProgress.length > 0 && <span className="bolinha">{atProgress.length}</span>}
                    </button>
                ) : (
                    <button className="portal-conta texto" onClick={() => setScreen('account')}>
                        Entrar
                    </button>
                )}
            </header>

            {!e.online_orders && (
                <div className="portal-aviso">
                    Os pedidos online estão desligados de momento. Ligue para {phonePretty(e.phone)} para pedir.
                </div>
            )}

            {screen === 'menu' && (
                <main className="portal-corpo">
                    {pay.daily_menu.length > 0 && (
                        <section>
                            <h2 className="portal-titulo">
                                <Star size={18} /> Menu do dia
                            </h2>
                            <div className="portal-dia">
                                {pay.daily_menu.map((m) => (
                                    <button
                                        key={m.product_id}
                                        className={`portal-dia-item ${m.available ? '' : 'esgotado'}`}
                                        onClick={() =>
                                            add({
                                                id: m.product_id,
                                                name: m.name,
                                                icon: m.icon,
                                                price: m.price,
                                                available: m.available && e.online_orders,
                                            })
                                        }
                                    >
                                        <Icon className="emoji" value={m.icon} padrao="🍽️" />
                                        <b>{m.name}</b>
                                        {m.description && <small>{m.description}</small>}
                                        <span className="precos">
                                            {m.price < m.sale_price && <s>{money(m.sale_price)}</s>}
                                            <b>{m.available ? money(m.price) : 'Esgotado'}</b>
                                        </span>
                                        {qtyNoCart(m.product_id) > 0 && <span className="no-carrinho">{qtyNoCart(m.product_id)}</span>}
                                    </button>
                                ))}
                            </div>
                        </section>
                    )}
                    <nav className="portal-cats">
                        <button className={cat === null ? 'on' : ''} onClick={() => setCat(null)}>
                            Tudo
                        </button>
                        {pay.categories.map((c) => (
                            <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
                                <Icon className="icone-mini" value={c.icon} /> {c.name}
                            </button>
                        ))}
                    </nav>
                    {pay.categories
                        .filter((c) => cat === null || c.id === cat)
                        .map((c) => (
                            <section key={c.id}>
                                <h2 className="portal-titulo">
                                    <Icon className="icone-mini" value={c.icon} /> {c.name}
                                </h2>
                                <div className="portal-lista">
                                    {c.products.map((p) => {
                                        const price = priceDay.get(p.id) ?? p.price;
                                        const n = qtyNoCart(p.id);
                                        return (
                                            <div key={p.id} className={`portal-prato ${p.available ? '' : 'esgotado'}`}>
                                                <Icon className="emoji" value={p.icon} padrao="🍽️" />
                                                <div className="cresce" style={{ minWidth: 0 }}>
                                                    <b>{p.name}</b>
                                                    {p.description && <small>{p.description}</small>}
                                                    <span className="preco">{p.available ? money(price) : 'Esgotado hoje'}</span>
                                                </div>
                                                {p.available &&
                                                    e.online_orders &&
                                                    (n > 0 ? (
                                                        <div className="portal-qtd">
                                                            <button
                                                                onClick={() =>
                                                                    setCart(
                                                                        cart
                                                                            .map((l) => (l.id === p.id ? { ...l, qty: l.qty - 1 } : l))
                                                                            .filter((l) => l.qty > 0),
                                                                    )
                                                                }
                                                            >
                                                                <Minus size={14} />
                                                            </button>
                                                            <b>{n}</b>
                                                            <button onClick={() => add({ ...p, price })}>
                                                                <Plus size={14} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button className="portal-juntar" onClick={() => add({ ...p, price })}>
                                                            <Plus size={18} />
                                                        </button>
                                                    ))}
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        ))}
                    {nItems > 0 && <div style={{ height: 80 }} />}
                </main>
            )}

            {screen === 'cart' && customer && (
                <Finish
                    slug={slug}
                    company={e}
                    customer={customer}
                    cart={cart}
                    setCart={setCart}
                    done={() => {
                        setCart([]);
                        loadOrders();
                        setScreen('orders');
                        load();
                    }}
                />
            )}
            {screen === 'account' && (
                <Account
                    slug={slug}
                    entered={(c) => {
                        setCustomer(c);
                        setScreen(afterFromSignIn || 'menu');
                        setAfterFromSignIn(null);
                    }}
                />
            )}
            {screen === 'orders' && customer && (
                <MyOrders slug={slug} customer={customer} orders={orders} reload={loadOrders} sign_out={sign_out} />
            )}

            {screen === 'menu' && nItems > 0 && e.online_orders && (
                <button className="portal-barra" onClick={() => irTo('cart')}>
                    <span className="portal-n">{nItems}</span>
                    <span className="cresce">Ver pedido</span>
                    <b>{money(total)}</b>
                </button>
            )}
        </div>
    );
}

// ---------------------------------------------------------------- finalizar o pedido
function Finish({
    slug,
    company,
    customer,
    cart,
    setCart,
    done,
}: {
    slug: string;
    company: Page['company'];
    customer: Customer;
    cart: Line[];
    setCart: (c: Line[]) => void;
    done: () => void;
}) {
    const [d, setD] = useState({
        type: 'levar' as 'mesa' | 'levar' | 'entrega',
        mesa: '',
        address: customer.address || '',
        phone: customer.phone,
        obs: '',
    });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [error, setError] = useState('');
    const [aSend, setASend] = useState(false);
    const total = cart.reduce((t, l) => t + l.qty * l.price, 0);
    const options: ['mesa' | 'levar' | 'entrega', string][] = [
        ['mesa', 'Estou na mesa'],
        ['levar', 'Vou levantar'],
        ...(company.deliveries ? [['entrega', 'Entrega'] as ['entrega', string]] : []),
    ];

    const send = async () => {
        const e: Record<string, string> = {};
        if (d.type === 'mesa' && !d.mesa.trim()) e.mesa = 'Qual é o número da mesa?';
        if (d.type === 'entrega' && d.address.trim().length < 5) e.address = 'Escreva o endereço completo (bairro, rua, referência).';
        setErrors(e);
        if (Object.keys(e).length || !cart.length) return;
        setASend(true);
        setError('');
        try {
            await api.post(`/public/${encodeURIComponent(slug)}/orders`, {
                ...d,
                items: cart.map((l) => ({ product_id: l.id, qty: l.qty, obs: l.obs })),
            });
            done();
        } catch (x) {
            if (x instanceof ErrorApi) setErrors(x.fields);
            setError((x as Error).message);
        } finally {
            setASend(false);
        }
    };

    return (
        <main className="portal-corpo pilha">
            <h2 className="portal-titulo">O seu pedido</h2>
            {!cart.length && <p className="mudo">O pedido está vazio.</p>}
            <div className="portal-lista">
                {cart.map((l, i) => (
                    <div key={l.id} className="portal-prato" style={{ flexWrap: 'wrap' }}>
                        <Icon className="emoji" value={l.icon} padrao="🍽️" />
                        <div className="cresce" style={{ minWidth: 0 }}>
                            <b>{l.name}</b>
                            <span className="preco">{money(l.qty * l.price)}</span>
                        </div>
                        <div className="portal-qtd">
                            <button
                                onClick={() =>
                                    setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty - 1 } : x)).filter((x) => x.qty > 0))
                                }
                            >
                                {l.qty === 1 ? <X size={14} /> : <Minus size={14} />}
                            </button>
                            <b>{l.qty}</b>
                            <button onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}>
                                <Plus size={14} />
                            </button>
                        </div>
                        <input
                            className="entrada"
                            style={{ flexBasis: '100%', marginTop: 6 }}
                            placeholder="Nota para a cozinha (ex.: sem picante)"
                            maxLength={120}
                            value={l.obs}
                            onChange={(e) => setCart(cart.map((x, j) => (j === i ? { ...x, obs: e.target.value } : x)))}
                        />
                    </div>
                ))}
            </div>
            <div className="cartao pilha">
                <Segments value={d.type} change={(t) => setD({ ...d, type: t })} options={options} />
                {d.type === 'mesa' && (
                    <Field label="Número da mesa" required erro={errors.mesa}>
                        <Entry inputMode="numeric" value={d.mesa} maxLength={10} onChange={(e) => setD({ ...d, mesa: e.target.value })} />
                    </Field>
                )}
                {d.type === 'entrega' && (
                    <Field label="Endereço de entrega" required erro={errors.address}>
                        <Entry
                            value={d.address}
                            maxLength={250}
                            onChange={(e) => setD({ ...d, address: e.target.value })}
                            placeholder="Bairro, rua, nº, ponto de referência"
                        />
                    </Field>
                )}
                {d.type !== 'mesa' && (
                    <Field label="Telefone para contacto" erro={errors.phone}>
                        <Entry inputMode="tel" value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />
                    </Field>
                )}
                <Field label="Observações">
                    <Entry value={d.obs} maxLength={300} onChange={(e) => setD({ ...d, obs: e.target.value })} placeholder="Opcional" />
                </Field>
                <p className="fraco" style={{ margin: 0 }}>
                    Paga no restaurante (numerário, M-Pesa, e-Mola ou cartão){d.type === 'entrega' ? ' ou na entrega' : ''}.
                </p>
            </div>
            {error && <Alert>{error}</Alert>}
            <button className="portal-barra estatica" disabled={aSend || !cart.length} onClick={send}>
                <span className="cresce">{aSend ? 'A enviar…' : 'Confirmar pedido'}</span>
                <b>{money(total)}</b>
            </button>
        </main>
    );
}

// ---------------------------------------------------------------- entrar / criar conta
function Account({ slug, entered }: { slug: string; entered: (c: Customer) => void }) {
    const [mode, setMode] = useState<'sign_in' | 'create'>('sign_in');
    const [v, setV] = useState({ name: '', phone: '', password: '', confirm: '', email: '', address: '' });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [error, setError] = useState('');
    const [aSend, setASend] = useState(false);
    const m = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => {
        setV({ ...v, [k]: e.target.value });
        setErrors({ ...errors, [k]: '' });
    };

    const ir = async () => {
        const rules: Record<string, any[]> = { phone: [R.phone(true)], password: [R.required('Escreva a palavra-passe.')] };
        if (mode === 'create')
            Object.assign(rules, {
                name: [R.namePerson()],
                password: [R.password()],
                email: [R.email()],
                confirm: [(x: string) => (x !== v.password ? 'As palavras-passe não coincidem.' : undefined)],
            });
        const e = validate(v, rules);
        setErrors(e);
        if (Object.keys(e).length) return;
        setASend(true);
        setError('');
        try {
            const r = await api.post<{ customer: Customer }>(
                `/public/${encodeURIComponent(slug)}/${mode === 'sign_in' ? 'login' : 'register'}`,
                mode === 'sign_in'
                    ? { phone: v.phone, password: v.password }
                    : { name: v.name, phone: v.phone, password: v.password, email: v.email, address: v.address },
            );
            entered(r.customer);
        } catch (x) {
            if (x instanceof ErrorApi) setErrors(x.fields);
            setError((x as Error).message);
            if (x instanceof ErrorApi && x.status === 409 && mode === 'create' && x.fields.phone) setMode('sign_in');
        } finally {
            setASend(false);
        }
    };

    return (
        <main className="portal-corpo">
            <form
                className="cartao pilha portal-form"
                onSubmit={(e) => {
                    e.preventDefault();
                    ir();
                }}
                noValidate
            >
                <Segments
                    value={mode}
                    change={(x) => {
                        setMode(x);
                        setError('');
                    }}
                    options={[
                        ['sign_in', 'Já tenho conta'],
                        ['create', 'Criar conta'],
                    ]}
                />
                <p className="mudo" style={{ margin: 0 }}>
                    {mode === 'sign_in'
                        ? 'Entre com o seu telefone e palavra-passe.'
                        : 'Só precisa de criar a conta uma vez. Depois é só pedir.'}
                </p>
                {error && <Alert>{error}</Alert>}
                {mode === 'create' && (
                    <Field label="Nome" required erro={errors.name}>
                        <Entry autoComplete="name" value={v.name} onChange={m('name')} />
                    </Field>
                )}
                <Field label="Telefone" required erro={errors.phone}>
                    <Entry inputMode="tel" autoComplete="tel" value={v.phone} onChange={m('phone')} placeholder="84 123 4567" />
                </Field>
                <Field
                    label="Palavra-passe"
                    required
                    erro={errors.password}
                    help={mode === 'create' ? '8+ caracteres, com letras e números' : undefined}
                >
                    <Entry
                        type="password"
                        autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                        value={v.password}
                        onChange={m('password')}
                    />
                </Field>
                {mode === 'create' && (
                    <>
                        <Field label="Confirmar palavra-passe" required erro={errors.confirm}>
                            <Entry type="password" autoComplete="new-password" value={v.confirm} onChange={m('confirm')} />
                        </Field>
                        <Field label="Endereço (para entregas)" erro={errors.address}>
                            <Entry autoComplete="street-address" value={v.address} onChange={m('address')} placeholder="Opcional" />
                        </Field>
                        <Field label="Email" erro={errors.email}>
                            <Entry type="email" autoComplete="email" value={v.email} onChange={m('email')} placeholder="Opcional" />
                        </Field>
                    </>
                )}
                <button className="bt pri g" disabled={aSend}>
                    {aSend ? 'Aguarde…' : mode === 'sign_in' ? 'Entrar' : 'Criar conta'}
                </button>
            </form>
        </main>
    );
}

// ---------------------------------------------------------------- acompanhar
function MyOrders({
    slug,
    customer,
    orders,
    reload,
    sign_out,
}: {
    slug: string;
    customer: Customer;
    orders: OrderCustomer[];
    reload: () => void;
    sign_out: () => void;
}) {
    const [error, setError] = useState('');
    const cancel = async (p: OrderCustomer) => {
        if (!confirm(`Cancelar o pedido nº ${p.number}?`)) return;
        try {
            await api.post(`/public/${encodeURIComponent(slug)}/orders/${p.id}/cancel`);
            reload();
        } catch (e) {
            setError((e as Error).message);
        }
    };
    const I = { mesa: Utensils, levar: ShoppingBag, entrega: Bike } as Record<string, typeof Utensils>;
    return (
        <main className="portal-corpo pilha">
            <div className="linha entre">
                <div>
                    <b>Olá, {customer.name.split(' ')[0]}!</b>
                    <div className="fraco">{phonePretty(customer.phone)}</div>
                </div>
                <button className="bt p" onClick={sign_out}>
                    <LogOut size={14} />
                    Sair
                </button>
            </div>
            {error && <Alert>{error}</Alert>}
            {!orders.length && <p className="mudo">Ainda não fez pedidos.</p>}
            {orders.map((p) => {
                const step = STEPS.indexOf(p.status);
                const Ico = I[p.type] || Utensils;
                return (
                    <div key={p.id} className={`cartao portal-pedido ${p.status}`}>
                        <div className="linha entre">
                            <b>Pedido nº {p.number}</b>
                            <span className="tag" style={{ color: STATUSES_ORDER[p.status].color }}>
                                {STATUSES_ORDER[p.status].name}
                                {p.pago ? ' · pago' : ''}
                            </span>
                        </div>
                        <div className="fraco">
                            <Ico size={13} /> {TYPES_ORDER[p.type]}
                            {p.mesa && ` · mesa ${p.mesa}`} ·{' '}
                            {new Date(p.created_at).toLocaleString('pt-PT', {
                                day: '2-digit',
                                month: '2-digit',
                                hour: '2-digit',
                                minute: '2-digit',
                            })}
                        </div>
                        {p.status !== 'cancelado' && (
                            <div className="portal-passos">
                                {STEPS.map((s, i) => {
                                    const P = ICON_STEP[i];
                                    return (
                                        <div key={s} className={i <= step ? 'feito' : ''}>
                                            <P size={16} />
                                            <span>{STATUSES_ORDER[s].name}</span>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                        {p.status === 'pronto' && (
                            <Alert type="ok">
                                {p.type === 'entrega'
                                    ? 'O seu pedido está pronto e vai sair para entrega.'
                                    : p.type === 'mesa'
                                      ? 'Está pronto! Vamos levar à mesa.'
                                      : 'Está pronto! Pode vir levantar.'}
                            </Alert>
                        )}
                        <ul className="itens-pedido">
                            {p.items.map((i) => (
                                <li key={i.id}>
                                    <span className="q">{qty(i.qty)}×</span>
                                    <span className="cresce">
                                        <Icon className="icone-mini" value={i.icon} /> {i.name}
                                        {i.obs && <em> — {i.obs}</em>}
                                    </span>
                                    <span className="num">{money(i.total)}</span>
                                </li>
                            ))}
                        </ul>
                        <div className="linha entre">
                            <span>Total</span>
                            <b>{money(p.total)}</b>
                        </div>
                        {p.status === 'novo' && (
                            <button className="bt p" onClick={() => cancel(p)}>
                                <X size={14} />
                                Cancelar pedido
                            </button>
                        )}
                    </div>
                );
            })}
        </main>
    );
}
