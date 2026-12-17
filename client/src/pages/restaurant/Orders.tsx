// pages/restaurante/Pedidos.tsx — quadro de pedidos do restaurante: Novo → Em preparação → Pronto → Entregue → Cobrar.
// Os pedidos feitos pelos clientes na página online aparecem aqui sozinhos (actualiza a cada 8 segundos, com som).
import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Bike,
    CheckCircle2,
    ChefHat,
    Clock,
    Globe,
    HandPlatter,
    Minus,
    Plus,
    Printer,
    ShoppingBag,
    Trash2,
    Utensils,
    Wallet,
    X,
} from 'lucide-react';
import { api, ErrorApi } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Entry, Modal, SearchBox, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { printHtml, printReceipt } from '@/shared/utils/print';
import { money, STATUSES_ORDER, todayIso, qty, phonePretty, TYPES_ORDER } from '@/shared/utils/formatting';
import { OpenCashRegisterQuick, PaySale, type Payment } from '@/pages/counter/Sell';
import type { Product } from '@/shared/utils/prices';
import { Icon } from '@/shared/components/Icons';

export interface ItemOrder {
    id: number;
    product_id: number;
    name: string;
    icon: string;
    qty: number;
    unit_price: number;
    total: number;
    obs: string;
}
export interface Order {
    id: number;
    number: number;
    origin: 'balcao' | 'online';
    type: 'mesa' | 'levar' | 'entrega';
    mesa: string;
    customer_id: number | null;
    customer_name: string;
    phone: string;
    address: string;
    status: string;
    obs: string;
    total: number;
    sale_id: number | null;
    pago: boolean;
    attendant: string | null;
    minutes: number;
    created_at: string;
    cancel_reason: string;
    items: ItemOrder[];
}

const COLUMNS: { status: string; title: string; Icon: typeof Clock }[] = [
    { status: 'novo', title: 'Novos', Icon: Clock },
    { status: 'preparacao', title: 'Em preparação', Icon: ChefHat },
    { status: 'pronto', title: 'Prontos', Icon: HandPlatter },
    { status: 'entregue', title: 'Entregues · por cobrar', Icon: Wallet },
];
const NEXT_ONE: Record<string, [string, string] | undefined> = {
    novo: ['preparacao', 'Mandar para a cozinha'],
    preparacao: ['pronto', 'Está pronto'],
    pronto: ['entregue', 'Entregue ao cliente'],
};
export const ICON_TYPE = { mesa: Utensils, levar: ShoppingBag, entrega: Bike };

/** Bip curto quando chega um pedido online (sem ficheiros de som). */
export function beep() {
    try {
        const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        [0, 0.18].forEach((t) => {
            const o = ctx.createOscillator(),
                g = ctx.createGain();
            o.frequency.value = 880;
            o.connect(g);
            g.connect(ctx.destination);
            g.gain.setValueAtTime(0.15, ctx.currentTime + t);
            g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.15);
            o.start(ctx.currentTime + t);
            o.stop(ctx.currentTime + t + 0.16);
        });
    } catch {
        /* sem som */
    }
}

/** Pedidos activos, actualizados periodicamente; avisa (som) quando aparece um pedido novo. */
export function useOrdersActiveOnes(interval = 8000) {
    const { data, reload, setData } = useData<Order[]>(() => api.get('/restaurant/orders?active_ones=1'), []);
    const seen = useRef<Set<number> | null>(null);
    useEffect(() => {
        const t = setInterval(() => {
            api.get<Order[]>('/restaurant/orders?active_ones=1')
                .then(setData)
                .catch(() => undefined);
        }, interval);
        return () => clearInterval(t);
    }, [interval, setData]);
    useEffect(() => {
        if (!data) return;
        const ids = new Set(data.map((p) => p.id));
        if (seen.current && data.some((p) => !seen.current!.has(p.id) && p.status === 'novo')) beep();
        seen.current = ids;
    }, [data]);
    return { orders: data, reload };
}

export function slipKitchen(p: Order, company: string) {
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
    return `<div style="font-family:monospace;width:72mm;font-size:13px">
        <div style="text-align:center"><b>${esc(company)}</b><br/>PEDIDO Nº ${p.number}</div><hr/>
        <b style="font-size:16px">${TYPES_ORDER[p.type]}${p.mesa ? ' · MESA ' + esc(p.mesa) : ''}</b><br/>
        ${p.customer_name ? esc(p.customer_name) + '<br/>' : ''}${p.type === 'entrega' ? esc(p.address) + '<br/>' + esc(p.phone) + '<br/>' : ''}
        ${new Date(p.created_at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}<hr/>
        ${p.items.map((i) => `<div style="font-size:15px"><b>${qty(i.qty)} x</b> ${esc(i.name)}${i.obs ? `<br/>&nbsp;&nbsp;» ${esc(i.obs)}` : ''}</div>`).join('')}
        ${p.obs ? `<hr/><b>OBS:</b> ${esc(p.obs)}` : ''}<hr/><div style="text-align:right">Total ${money(p.total)}</div></div>`;
}

export default function Orders() {
    const { company } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const { orders, reload } = useOrdersActiveOnes();
    const [new_one, setNewOne] = useState(false);
    const [charge, setCharge] = useState<Order | null>(null);
    const [cancel, setCancel] = useState<Order | null>(null);
    const [ver, setVer] = useState<'quadro' | 'history_list'>('quadro');

    const advance = async (p: Order, status: string) => {
        try {
            await api.patch(`/restaurant/orders/${p.id}/status`, { status });
            reload();
        } catch (e) {
            showError(e);
        }
    };

    const count = (status: string) => orders?.filter((p) => p.status === status).length || 0;

    return (
        <>
            <Header title="Pedidos" sub="Pedidos do balcão e da página online. Actualiza sozinho e toca quando chega um pedido novo.">
                <Segments
                    value={ver}
                    change={setVer}
                    options={[
                        ['quadro', 'Em curso'],
                        ['history_list', 'Histórico do dia'],
                    ]}
                />
                <button className="bt pri g" onClick={() => setNewOne(true)}>
                    <Plus size={17} />
                    Novo pedido
                </button>
            </Header>
            {ver === 'history_list' ? (
                <HistoryList />
            ) : (
                <div className="quadro-pedidos">
                    {COLUMNS.map((c) => {
                        const list = orders?.filter((p) => p.status === c.status) || [];
                        return (
                            <section key={c.status} className="coluna-pedidos">
                                <h3 style={{ borderColor: STATUSES_ORDER[c.status].color }}>
                                    <c.Icon size={16} />
                                    {c.title}
                                    <span className="contador">{count(c.status)}</span>
                                </h3>
                                {!list.length && (
                                    <div className="fraco" style={{ padding: 14, textAlign: 'center' }}>
                                        —
                                    </div>
                                )}
                                {list.map((p) => (
                                    <CardOrder key={p.id} p={p}>
                                        <div className="linha quebra" style={{ gap: 6 }}>
                                            {NEXT_ONE[p.status] && (
                                                <button className="bt p pri cresce" onClick={() => advance(p, NEXT_ONE[p.status]![0])}>
                                                    {NEXT_ONE[p.status]![1]}
                                                </button>
                                            )}
                                            {!p.pago && (
                                                <button
                                                    className={`bt p ${p.status === 'entregue' ? 'ok cresce' : ''}`}
                                                    onClick={() => setCharge(p)}
                                                >
                                                    <Wallet size={14} />
                                                    Cobrar
                                                </button>
                                            )}
                                            {p.pago && (
                                                <span className="tag ok">
                                                    <CheckCircle2 size={12} /> Pago
                                                </span>
                                            )}
                                            <button
                                                className="bt p fantasma"
                                                title="Imprimir talão da cozinha"
                                                onClick={() => printHtml(slipKitchen(p, company.name))}
                                            >
                                                <Printer size={14} />
                                            </button>
                                            {!p.pago && (
                                                <button className="bt p fantasma" title="Cancelar pedido" onClick={() => setCancel(p)}>
                                                    <X size={14} />
                                                </button>
                                            )}
                                        </div>
                                    </CardOrder>
                                ))}
                            </section>
                        );
                    })}
                </div>
            )}
            {new_one && (
                <NewOneOrder
                    close={() => setNewOne(false)}
                    created={(p) => {
                        setNewOne(false);
                        reload();
                        alert_listeners(`Pedido nº ${p.number} criado.`);
                    }}
                />
            )}
            {charge && (
                <ChargeOrder
                    order={charge}
                    close={() => setCharge(null)}
                    done={() => {
                        setCharge(null);
                        reload();
                    }}
                />
            )}
            {cancel && (
                <CancelOrder
                    order={cancel}
                    close={() => setCancel(null)}
                    done={() => {
                        setCancel(null);
                        reload();
                        alert_listeners('Pedido cancelado.');
                    }}
                />
            )}
        </>
    );
}

export function CardOrder({ p, children, large }: { p: Order; children?: React.ReactNode; large?: boolean }) {
    const I = ICON_TYPE[p.type];
    const late = p.minutes >= 25 && (p.status === 'novo' || p.status === 'preparacao');
    return (
        <div className={`cartao-pedido ${large ? 'grande' : ''} ${late ? 'atrasado' : ''}`}>
            <div className="linha entre">
                <b className="num-pedido">#{p.number}</b>
                <span className="linha" style={{ gap: 6 }}>
                    {p.origin === 'online' && (
                        <span className="tag info">
                            <Globe size={11} /> online
                        </span>
                    )}
                    <span className={`tag ${late ? 'erro' : ''}`}>
                        <Clock size={11} /> {p.minutes} min
                    </span>
                </span>
            </div>
            <div className="tipo-pedido">
                <I size={15} />
                {TYPES_ORDER[p.type]}
                {p.mesa && <b> · Mesa {p.mesa}</b>}
            </div>
            {(p.customer_name || p.phone) && (
                <div className="fraco">
                    {p.customer_name}
                    {p.phone && ` · ${phonePretty(p.phone)}`}
                </div>
            )}
            {p.type === 'entrega' && p.address && <div className="fraco">📍 {p.address}</div>}
            <ul className="itens-pedido">
                {p.items.map((i) => (
                    <li key={i.id}>
                        <span className="q">{qty(i.qty)}×</span>
                        <span className="cresce">
                            <Icon className="icone-mini" value={i.icon} /> {i.name}
                            {i.obs && <em> — {i.obs}</em>}
                        </span>
                        {!large && <span className="num fraco">{money(i.total)}</span>}
                    </li>
                ))}
            </ul>
            {p.obs && <div className="obs-pedido">📝 {p.obs}</div>}
            {!large && (
                <div className="linha entre" style={{ margin: '6px 0' }}>
                    <span className="fraco">{p.attendant || (p.origin === 'online' ? 'Cliente (online)' : '')}</span>
                    <b className="num">{money(p.total)}</b>
                </div>
            )}
            {children}
        </div>
    );
}

function HistoryList() {
    const [day, setDay] = useState(todayIso());
    const { data } = useData<Order[]>(() => api.get(`/restaurant/orders?date=${day}`), [day]);
    const valid_ones = data?.filter((p) => p.status !== 'cancelado') || [];
    return (
        <div className="pilha">
            <div className="linha quebra">
                <Entry type="date" value={day} onChange={(e) => setDay(e.target.value)} style={{ width: 170 }} />
                <span className="mudo">
                    {valid_ones.length} pedidos · {money(valid_ones.reduce((t, p) => t + p.total, 0))} ·{' '}
                    {data?.filter((p) => p.origin === 'online').length || 0} online
                </span>
            </div>
            <div className="cartao sem-padding">
                {!data?.length ? (
                    <Empty text="Sem pedidos neste dia." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Nº</th>
                                <th>Hora</th>
                                <th>Tipo</th>
                                <th>Cliente</th>
                                <th>Itens</th>
                                <th>Estado</th>
                                <th className="direita">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((p) => (
                                <tr key={p.id} className={p.status === 'cancelado' ? 'inativo' : ''}>
                                    <td>
                                        <b>#{p.number}</b>
                                        {p.origin === 'online' && (
                                            <span className="tag info" style={{ marginLeft: 6 }}>
                                                online
                                            </span>
                                        )}
                                    </td>
                                    <td>{new Date(p.created_at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}</td>
                                    <td>
                                        {TYPES_ORDER[p.type]}
                                        {p.mesa && ` · ${p.mesa}`}
                                    </td>
                                    <td>{p.customer_name || '—'}</td>
                                    <td className="fraco">{p.items.map((i) => `${qty(i.qty)}× ${i.name}`).join(', ')}</td>
                                    <td>
                                        <span className="tag" style={{ color: STATUSES_ORDER[p.status].color }}>
                                            {STATUSES_ORDER[p.status].name}
                                        </span>
                                        {p.pago && (
                                            <span className="tag ok" style={{ marginLeft: 4 }}>
                                                pago
                                            </span>
                                        )}
                                        {p.cancel_reason && <div className="fraco">{p.cancel_reason}</div>}
                                    </td>
                                    <td className="direita num">{money(p.total)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}

// ---------------------------------------------------------------- novo pedido (balcão / garçom)
interface LineCart {
    product: { id: number; name: string; icon: string; price: number };
    qty: number;
    obs: string;
}

function NewOneOrder({ close, created }: { close: () => void; created: (p: Order) => void }) {
    const { company } = useSession();
    const { data: products } = useData<Product[]>(() => api.get('/products'), []);
    const { data: categories } = useData<any[]>(() => api.get('/categories'), []);
    const { data: menu } = useData<any[]>(() => api.get('/restaurant/daily-menu'), []);
    const [cat, setCat] = useState<number | 'menu' | 0>('menu');
    const [q, setQ] = useState('');
    const [cart, setCart] = useState<LineCart[]>([]);
    const [d, setD] = useState({ type: 'mesa' as Order['type'], mesa: '', customer_name: '', phone: '', address: '', obs: '' });
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [error, setError] = useState('');
    const [aSend, setASend] = useState(false);

    const priceMenu = useMemo(() => new Map((menu || []).map((m) => [m.product_id, m.price])), [menu]);
    const list = useMemo(() => {
        const active_ones = (products || []).filter((p) => p.active);
        const base = q
            ? active_ones.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
            : cat === 'menu'
              ? active_ones.filter((p) => priceMenu.has(p.id))
              : cat
                ? active_ones.filter((p) => p.category_id === cat)
                : active_ones;
        return base.map((p) => ({ ...p, price: priceMenu.get(p.id) ?? p.sale_price }));
    }, [products, q, cat, priceMenu]);

    const add = (p: { id: number; name: string; icon: string; price: number; available: boolean }) => {
        if (!p.available) return;
        setCart((c) => {
            const i = c.findIndex((l) => l.product.id === p.id && !l.obs);
            if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
            return [...c, { product: { id: p.id, name: p.name, icon: p.icon, price: p.price }, qty: 1, obs: '' }];
        });
    };
    const total = cart.reduce((t, l) => t + l.qty * l.product.price, 0);

    const send = async () => {
        const e: Record<string, string> = {};
        if (d.type === 'mesa' && !d.mesa.trim()) e.mesa = 'Indique a mesa.';
        if (d.type === 'entrega' && !d.address.trim()) e.address = 'Indique o endereço.';
        if (d.type === 'entrega' && !d.phone.trim()) e.phone = 'Indique o telefone.';
        if (!cart.length) e.items = 'Escolha pelo menos um prato.';
        setErrors(e);
        if (Object.keys(e).length) return;
        setASend(true);
        setError('');
        try {
            const p = await api.post<Order>('/restaurant/orders', {
                ...d,
                items: cart.map((l) => ({ product_id: l.product.id, qty: l.qty, obs: l.obs })),
            });
            if (company.config.receipt.auto_print) printHtml(slipKitchen(p, company.name));
            created(p);
        } catch (x) {
            if (x instanceof ErrorApi) setErrors(x.fields);
            setError((x as Error).message);
        } finally {
            setASend(false);
        }
    };

    return (
        <Modal
            title="Novo pedido"
            size="largo"
            close={close}
            rodape={
                <>
                    <button className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri g" disabled={aSend || !cart.length} onClick={send}>
                        {aSend ? 'A enviar…' : `Enviar pedido · ${money(total)}`}
                    </button>
                </>
            }
        >
            <div className="novo-pedido">
                <div className="pilha" style={{ minWidth: 0 }}>
                    <div className="linha quebra">
                        <SearchBox value={q} change={setQ} placeholder="Procurar prato ou bebida…" autoFocus />
                    </div>
                    <div className="fichas">
                        <button
                            className={cat === 'menu' && !q ? 'on' : ''}
                            onClick={() => {
                                setCat('menu');
                                setQ('');
                            }}
                        >
                            ⭐ Menu do dia
                        </button>
                        <button
                            className={cat === 0 && !q ? 'on' : ''}
                            onClick={() => {
                                setCat(0);
                                setQ('');
                            }}
                        >
                            Tudo
                        </button>
                        {categories
                            ?.filter((c) => c.products > 0)
                            .map((c) => (
                                <button
                                    key={c.id}
                                    className={cat === c.id && !q ? 'on' : ''}
                                    onClick={() => {
                                        setCat(c.id);
                                        setQ('');
                                    }}
                                >
                                    <Icon className="icone-mini" value={c.icon} /> {c.name}
                                </button>
                            ))}
                    </div>
                    {!list.length ? (
                        <Empty text={cat === 'menu' ? 'Ainda não há menu do dia. Escolha "Tudo" ou uma categoria.' : 'Nada encontrado.'} />
                    ) : (
                        <div className="grelha-pratos">
                            {list.map((p) => (
                                <button
                                    key={p.id}
                                    className={`prato ${p.available ? '' : 'esgotado'}`}
                                    onClick={() => add(p)}
                                    disabled={!p.available}
                                >
                                    <Icon className="emoji" value={p.icon} padrao="🍽️" />
                                    <span className="nome">{p.name}</span>
                                    <span className="preco">{p.available ? money(p.price) : 'Esgotado'}</span>
                                    {priceMenu.has(p.id) && <span className="estrela">⭐</span>}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                <aside className="pilha carrinho-pedido">
                    <Segments
                        value={d.type}
                        change={(t) => setD({ ...d, type: t })}
                        options={[
                            ['mesa', 'Mesa'],
                            ['levar', 'Levar'],
                            ['entrega', 'Entrega'],
                        ]}
                    />
                    {error && <Alert>{error}</Alert>}
                    <div className="grade g2">
                        {d.type === 'mesa' && (
                            <Field label="Mesa" required erro={errors.mesa}>
                                <Entry
                                    value={d.mesa}
                                    onChange={(e) => setD({ ...d, mesa: e.target.value })}
                                    placeholder="Ex.: 5"
                                    maxLength={10}
                                />
                            </Field>
                        )}
                        <Field label="Cliente" erro={errors.customer_name}>
                            <Entry
                                value={d.customer_name}
                                onChange={(e) => setD({ ...d, customer_name: e.target.value })}
                                placeholder="Nome (opcional)"
                            />
                        </Field>
                        {d.type !== 'mesa' && (
                            <Field label="Telefone" required={d.type === 'entrega'} erro={errors.phone}>
                                <Entry value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} inputMode="tel" />
                            </Field>
                        )}
                    </div>
                    {d.type === 'entrega' && (
                        <Field label="Endereço de entrega" required erro={errors.address}>
                            <Entry value={d.address} onChange={(e) => setD({ ...d, address: e.target.value })} />
                        </Field>
                    )}
                    <div className="secao" style={{ margin: 0 }}>
                        Pedido
                    </div>
                    {errors.items && <small className="msg-erro">{errors.items}</small>}
                    {!cart.length && <div className="fraco">Toque nos pratos para juntar.</div>}
                    {cart.map((l, i) => (
                        <div key={i} className="linha-carrinho-pedido">
                            <div className="linha entre">
                                <span>
                                    <b>
                                        <Icon className="icone-mini" value={l.product.icon} /> {l.product.name}
                                    </b>
                                </span>
                                <button className="bt p fantasma" onClick={() => setCart(cart.filter((_, j) => j !== i))}>
                                    <Trash2 size={14} />
                                </button>
                            </div>
                            <div className="linha entre">
                                <div className="linha" style={{ gap: 4 }}>
                                    <button
                                        className="bt p"
                                        onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: Math.max(1, x.qty - 1) } : x)))}
                                    >
                                        <Minus size={13} />
                                    </button>
                                    <b style={{ minWidth: 24, textAlign: 'center' }}>{l.qty}</b>
                                    <button
                                        className="bt p"
                                        onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}
                                    >
                                        <Plus size={13} />
                                    </button>
                                </div>
                                <span className="num">{money(l.qty * l.product.price)}</span>
                            </div>
                            <Entry
                                className="p"
                                placeholder="Nota (ex.: sem cebola, bem passado)"
                                value={l.obs}
                                maxLength={120}
                                onChange={(e) => setCart(cart.map((x, j) => (j === i ? { ...x, obs: e.target.value } : x)))}
                            />
                        </div>
                    ))}
                    <Field label="Observações do pedido">
                        <Entry value={d.obs} onChange={(e) => setD({ ...d, obs: e.target.value })} maxLength={300} />
                    </Field>
                    <div className="grande linha entre">
                        <span>Total</span>
                        <b className="num">{money(total)}</b>
                    </div>
                </aside>
            </div>
        </Modal>
    );
}

// ---------------------------------------------------------------- cobrar (vira venda)
export function ChargeOrder({ order, close, done }: { order: Order; close: () => void; done: () => void }) {
    const { company } = useSession();
    const showError = useError();
    const [cash_register, setCashRegister] = useState<null | (() => void)>(null);
    const [sale, setSale] = useState<any>(null);
    const customer = order.customer_id ? ({ id: order.customer_id, name: order.customer_name } as any) : null;

    const confirm = async (payments: Payment[]) => {
        try {
            const v = await api.post(`/restaurant/orders/${order.id}/charge`, {
                payments: payments.map((p) => ({ method: p.method, value: Number(p.value.replace(',', '.')) })),
            });
            setSale(v);
            if (company.config.receipt.auto_print) printReceipt(v, company);
            window.dispatchEvent(new Event('dados-mudaram'));
        } catch (e) {
            if (e instanceof ErrorApi && e.fields.cash_register === 'fechado') setCashRegister(() => () => confirm(payments));
            else showError(e);
        }
    };

    if (sale)
        return (
            <Modal
                title={`Pedido nº ${order.number} cobrado`}
                size="estreito"
                close={done}
                rodape={
                    <>
                        <button className="bt" onClick={() => printReceipt(sale, company)}>
                            <Printer size={16} />
                            Imprimir recibo
                        </button>
                        <button className="bt pri" autoFocus onClick={done}>
                            Fechar
                        </button>
                    </>
                }
            >
                <div className="pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                    <CheckCircle2 size={44} color="var(--ok)" />
                    <div>
                        Venda nº <b>{sale.number}</b> · {money(sale.total)}
                    </div>
                    {sale.change_due > 0 && (
                        <div className="troco" style={{ width: '100%' }}>
                            Dê de troco<b className="num">{money(sale.change_due)}</b>
                        </div>
                    )}
                </div>
            </Modal>
        );
    return (
        <>
            {!cash_register && (
                <PaySale
                    total={order.total}
                    customer={customer}
                    prazo={company.config.credit_term}
                    close={close}
                    confirm={(p) => confirm(p)}
                />
            )}
            {cash_register && (
                <OpenCashRegisterQuick
                    close={() => setCashRegister(null)}
                    aberto={() => {
                        const f = cash_register;
                        setCashRegister(null);
                        f();
                    }}
                />
            )}
        </>
    );
}

function CancelOrder({ order, close, done }: { order: Order; close: () => void; done: () => void }) {
    const showError = useError();
    const [reason, setReason] = useState('');
    const ir = async () => {
        try {
            await api.post(`/restaurant/orders/${order.id}/cancel`, { reason });
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={`Cancelar pedido nº ${order.number}`}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Voltar
                    </button>
                    <button className="bt perigo" disabled={reason.trim().length < 3}>
                        Cancelar pedido
                    </button>
                </>
            }
        >
            <div className="fichas" style={{ marginBottom: 10 }}>
                {['Cliente desistiu', 'Demorou muito', 'Erro no pedido', 'Prato acabou'].map((m) => (
                    <button type="button" key={m} onClick={() => setReason(m)}>
                        {m}
                    </button>
                ))}
            </div>
            <Field label="Motivo" required>
                <Entry autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
        </Modal>
    );
}
