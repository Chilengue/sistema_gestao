// pages/pos/PointOfSale.tsx — point of sale: products, cart (by unit or pack), customer, payment and receipt.
//   Pharmacy: tablet or box, prescription, only sells within the expiry date.
//   Hardware: kg/metre with decimals, bag or unit, wholesale price, save as a quote.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Banknote, CalendarCheck, CreditCard, Eye, FileText, HandCoins, Minus, Plus, Printer, Smartphone, Stethoscope, Trash2, UserPlus, X, Landmark, CheckCircle2, Unlock, Undo2, Wallet, ListChecks, Ticket, ChefHat } from 'lucide-react';
import { api, ApiError } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Field, Entry, Modal, SearchBox, Segments } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData } from '@/shared/hooks';
import { computeVat, available, line, packPrice, hasPack, type Mode, type Product } from '@/shared/utils/prices';
import { printQuote, printReceipt, printReceiptAndKitchen, printKitchen, printSimulation, BUYER_TYPES } from '@/shared/utils/print';
import { money, METHODS, qty, qtyUnit, date, prettyPhone, todayIso } from '@/shared/utils/format';
import { CustomerForm, type Customer } from '@/pages/management/Customers';
import { isPhoto, Icon, ZoomableIcon } from '@/shared/components/Icons';
import { CashPanel, findVoucher, OrdersPanel, ReturnDialog, TodaySales, useOpenOrders, type Voucher } from './Counter';
import { addPending, changeCached, isOffline, pending, uuid } from '@/shared/services/offline';
import { drawerMode, openDrawerForSale } from '@/shared/utils/drawer';

type BuyerType = 'individual' | 'company';

interface Line { key: string; product: Product; mode: Mode; qty: number }
export interface Payment { method: string; amount: string; voucher?: number }

const ICONS: Record<string, typeof Banknote> = { cash: Banknote, mpesa: Smartphone, emola: Smartphone, card: CreditCard, transfer: Landmark, credit: HandCoins, exchange: Ticket };

/** Product initials (up to 2 letters) for the card of a product without an icon: "rotula corola" → "RC". */
const initials = (name: string) => {
    const words = name.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
    const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
    return letters.toUpperCase();
};

export default function PointOfSale() {
    const { type, company, terms, manager, s: session } = useSession();
    const notify = useNotice();
    const showError = useError();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();

    const { data: products, reload } = useData<Product[]>(() => api.get('/products'), []);
    const { data: categories } = useData<any[]>(() => api.get('/categories'), []);
    const [q, setQ] = useState('');
    const [cat, setCat] = useState<number | null>(null);
    const [cart, setCart] = useState<Line[]>([]);
    const [customer, setCustomer] = useState<Customer | null>(null);
    const [discount, setDiscount] = useState('');
    const [prescription, setPrescription] = useState({ number: '', doctor: '' });
    const [quoteId, setQuoteId] = useState<number | null>(null);
    const [choose, setChoose] = useState<Product | null>(null);
    const [pay, setPay] = useState(false);
    const [completed, setCompleted] = useState<any>(null);
    const [openCashRegister, setOpenCashRegister] = useState<null | (() => void)>(null);
    const [reserve, setReserve] = useState(false);
    const [quoteSaved, setQuoteSaved] = useState<any>(null);
    const [showSaveQuote, setShowSaveQuote] = useState(false);
    const receipt = company.config.receipt;
    const [withVat, setWithVat] = useState(receipt.show_vat);
    const [buyerType, setBuyerType] = useState<BuyerType>('individual');
    const searchRef = useRef<HTMLDivElement>(null);
    // 4 em 1: return, cash register and today's sales without leaving the sale
    const [panel, setPanel] = useState<null | 'return' | 'cash' | 'today' | 'orders'>(null);
    // snack bar / takeaway: each sale is an order ("5 em 1": + Pedidos)
    const snackbar = type === 'snackbar';
    const [orderType, setOrderType] = useState<'takeaway' | 'eat_in'>('takeaway');
    const [orderName, setOrderName] = useState('');
    const openOrders = useOpenOrders(snackbar);
    const [voucher, setVoucher] = useState<Voucher | null>(null);
    const [waiting, setWaiting] = useState(() => pending().filter((p) => p.userId === session.user.id).length);
    useEffect(() => {
        const r = () => setWaiting(pending().filter((p) => p.userId === session.user.id).length);
        window.addEventListener('offline-mudou', r);
        return () => window.removeEventListener('offline-mudou', r);
    }, [session.user.id]);

    // the buyer type follows the type of the chosen customer (can be changed by hand)
    const chooseCustomer = (c: Customer | null) => { setCustomer(c); setBuyerType(c?.type === 'company' ? 'company' : 'individual'); };

    // open a quote in the cart: /sell?quote=12
    useEffect(() => {
        const id = Number(params.get('quote'));
        if (!id || !products) return;
        api.get(`/quotes/${id}`).then((o) => {
            const lines: Line[] = [];
            for (const i of o.items) {
                const p = products.find((x) => x.id === i.product_id);
                if (p) lines.push({ key: `${p.id}:${i.mode}`, product: p, mode: i.mode, qty: i.sale_qty });
            }
            setCart(lines);
            setQuoteId(o.id);
            setDiscount(o.discount ? String(o.discount) : '');
            // the sale keeps the quote's VAT and buyer type
            setWithVat(o.vat_rate === null || o.vat_rate === undefined ? receipt.show_vat : o.vat_rate > 0);
            if (o.customer_id) api.get<Customer>(`/customers/${o.customer_id}`).then(setCustomer).catch(() => undefined);
            setBuyerType(o.buyer_type === 'company' ? 'company' : 'individual');
            if (!o.is_valid) notify('Este orçamento passou da validade: aplicam-se os preços actuais.', 'info');
            setParams({}, { replace: true });
        }).catch(showError);
    }, [params, products]); // eslint-disable-line react-hooks/exhaustive-deps

    const visible = useMemo(() => {
        const t = q.trim().toLowerCase();
        return (products || []).filter((p) => (!cat || p.category_id === cat) && (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase() === t
            || p.barcode === q.trim() || p.active_ingredient.toLowerCase().includes(t) || p.brand.toLowerCase().includes(t)));
    }, [products, q, cat]);

    const merge = (p: Product, mode: Mode, n: number) => {
        const key = `${p.id}:${mode}`;
        setCart((c) => {
            const exists = c.find((l) => l.key === key);
            if (exists) return c.map((l) => (l.key === key ? { ...l, qty: +(l.qty + n).toFixed(3) } : l));
            return [...c, { key, product: p, mode, qty: n }];
        });
    };

    const clickProduct = (p: Product) => {
        if (hasPack(p) || p.allows_fraction) setChoose(p);
        else merge(p, 'unit', 1);
    };

    // Enter in the search with an exact barcode adds it straight away
    const enterSearch = () => {
        const exact = (products || []).find((p) => p.barcode && p.barcode === q.trim());
        const target = exact || (visible.length === 1 ? visible[0] : null);
        if (target) { clickProduct(target); setQ(''); }
    };

    const lines = cart.map((l) => ({ ...l, ...line(l.product, l.mode, l.qty) }));
    const subtotal = lines.reduce((t, l) => t + l.total, 0);
    const desc = Math.min(Number(discount.replace(',', '.')) || 0, subtotal);
    const vat = computeVat(subtotal - desc, withVat, receipt);
    const total = vat.total;
    const needsPrescription = type === 'pharmacy' && cart.some((l) => l.product.requires_prescription);

    // stock: sum of the base quantity of every line of the same product
    const usedBase = (pid: number) => lines.filter((l) => l.product.id === pid).reduce((t, l) => t + l.base, 0);
    const withoutStock = lines.filter((l) => usedBase(l.product.id) > available(l.product) + 1e-9).map((l) => l.product.name);

    /** If the cash register is closed, opens the dialog to open it and then repeats the operation. */
    const handleError = (e: unknown, repeat: () => void) => {
        if (e instanceof ApiError && e.fields.cash_register === 'closed') setOpenCashRegister(() => repeat);
        else showError(e);
    };

    const clear = () => {
        setCart([]); chooseCustomer(null); setDiscount(''); setPrescription({ number: '', doctor: '' }); setQuoteId(null); setWithVat(receipt.show_vat); setVoucher(null);
        setOrderName(''); setOrderType('takeaway');
    };
    /** The receipt (and, in the snack bar, the kitchen slip) after the sale. */
    const printAfterSale = (v: any) => {
        const kitchen = snackbar && company.config.kitchen_ticket;
        if (company.config.receipt.auto_print) (kitchen ? printReceiptAndKitchen : printReceipt)(v, company);
        else if (kitchen) printKitchen(v, company);
    };

    /** Without connection: the sale waits in this computer (provisional number) and is sent when the server answers. */
    const saveOffline = (body: any, payments: { method: string; amount: number }[]) => {
        const id = uuid();
        const at = new Date().toISOString();
        const paid = payments.reduce((t, p) => t + p.amount, 0);
        const preview = {
            number: 'OFF-' + id.slice(0, 4).toUpperCase(), created_at: at, seller: session.user.name, customer: customer?.name || null,
            customer_tax_id: customer?.tax_id || '', buyer_type: buyerType, subtotal, discount: desc, ...vat, total, status: 'completed', offline: true,
            items: lines.map((l) => ({ name: l.product.name, mode: l.mode, sale_qty: l.qty, quantity: l.base, sale_unit: l.unit, unit_price: l.price, total: l.total,
                icon: l.product.icon || categoryIcon(l.product.category_id) })),
            payments, change_due: Math.max(0, Math.round((paid - total) * 100) / 100), prescription_number: prescription.number,
            ...(snackbar ? { order_type: body.order_type, order_name: body.order_name } : {}),
        };
        addPending({ id, userId: session.user.id, companyId: company.id, at, body, preview });
        // the stock on this screen goes down straight away
        const used = new Map<number, number>();
        for (const l of lines) if (l.product.tracks_stock) used.set(l.product.id, (used.get(l.product.id) || 0) + l.base);
        changeCached<Product[]>('/products', (list) => list.map((p) => (used.has(p.id) ? { ...p, stock: +(p.stock - used.get(p.id)!).toFixed(3) } : p)));
        return preview;
    };

    const saveQuote = async (name: string, validUntil: string) => {
        try {
            const { id } = await api.post<{ id: number }>('/quotes', { customer_id: customer?.id ?? null, customer_name: name, discount: desc, valid_until: validUntil,
                buyer_type: buyerType, with_vat: withVat, items: cart.map((l) => ({ product_id: l.product.id, mode: l.mode, qty: l.qty })) });
            setShowSaveQuote(false);
            setQuoteSaved(await api.get(`/quotes/${id}`));
            clear();
        } catch (e) { showError(e); }
    };

    /** Simulate the quote: prints the cart as it is, without saving anything or touching stock. You can then sell normally. */
    const categoryIcon = (id: number | null) => categories?.find((c) => c.id === id)?.icon || '';
    const simulateQuote = () => {
        const name = customer?.name || window.prompt('Nome do cliente (opcional):')?.trim() || '';
        printSimulation({
            customer_name: name, customer_tax_id: customer?.tax_id || '', subtotal, discount: desc, ...vat, buyer_type: buyerType,
            items: lines.map((l) => ({ name: l.product.name, sale_qty: l.qty, sale_unit: l.unit, unit_price: l.price, total: l.total,
                icon: l.product.icon || categoryIcon(l.product.category_id) })),
        }, company);
    };

    return (
        <div className="vender">
            <section className="vender-produtos">
                <div className="linha" ref={searchRef}>
                    <div className="cresce" onKeyDown={(e) => { if (e.key === 'Enter') enterSearch(); }}>
                        <SearchBox value={q} onChange={setQ} autoFocus
                            placeholder={type === 'pharmacy' ? 'Nome, princípio activo ou código de barras' : 'Nome, marca, código ou código de barras'} />
                    </div>
                    <div className="balcao-acoes">
                        {snackbar && <button className="bt" onClick={() => setPanel('orders')} title="Pedidos a preparar e prontos para chamar"><ChefHat size={16} />Pedidos{openOrders.length > 0 && <span className="contador">{openOrders.length}</span>}</button>}
                        <button className="bt" onClick={() => setPanel('return')} title="O cliente devolve produtos: troca ou leva o dinheiro"><Undo2 size={16} />Devolução</button>
                        <button className="bt" onClick={() => setPanel('cash')} title="Abrir, sangria, suprimento, fechar e gaveta"><Wallet size={16} />Caixa</button>
                        <button className="bt" onClick={() => setPanel('today')} title="As minhas vendas de hoje (reimprimir)"><ListChecks size={16} />Hoje{waiting > 0 && <span className="contador">{waiting}</span>}</button>
                    </div>
                </div>
                {voucher && (
                    <div className="alerta info linha entre">
                        <span><Ticket size={15} style={{ verticalAlign: -3 }} /> Troca: vale nº <b>{voucher.number}</b> de <b className="num">{money(voucher.credit_left)}</b>. Junte os produtos que o cliente leva e carregue em Pagar.</span>
                        <button className="bt p fantasma" onClick={() => setVoucher(null)}><X size={14} /></button>
                    </div>
                )}
                <div className="cats">
                    <button className={!cat ? 'on' : ''} onClick={() => setCat(null)}>Todos</button>
                    {categories?.filter((c) => c.products > 0).map((c) => (
                        <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
                            {c.icon ? <Icon className="icone-mini" value={c.icon} style={{ marginRight: 6 }} /> : <span className="ponto" style={{ background: c.color, marginRight: 6 }} />}{c.name}
                        </button>
                    ))}
                </div>
                <div className="grelha-produtos">
                    {!products ? <div className="fraco">A carregar…</div> : !visible.length ? (
                        <div className="vazio" style={{ gridColumn: '1/-1' }}>
                            {products.length ? 'Nenhum produto encontrado.' : `Ainda não há ${terms.products.toLowerCase()}.`}
                            {!products.length && manager && <div style={{ marginTop: 10 }}><button className="bt pri" onClick={() => navigate('/products')}>Registar {terms.products.toLowerCase()}</button></div>}
                        </div>
                    ) : visible.map((p) => {
                        const avail = available(p);
                        const icon = p.icon || categoryIcon(p.category_id);
                        const color = p.category_color || '#64748b';
                        return (
                            <button key={p.id} className="cp" disabled={avail <= 0} onClick={() => clickProduct(p)}>
                                {/* the photo / icon fills the top of the card: the seller recognises the product by its image;
                                    without an icon, the initials in the category colour */}
                                <span className={`cp-icone${icon && isPhoto(icon) ? ' foto' : ''}`} style={icon && isPhoto(icon) ? undefined : { background: `${color}1f` }}>
                                    {icon
                                        ? <ZoomableIcon className="icone-cp" title={p.name} value={icon} />
                                        : <span className="cp-iniciais" translate="no" style={{ color: color }}>{initials(p.name)}</span>}
                                </span>
                                <span className="cp-corpo">
                                <span className="cat" style={{ color: p.category_color || 'var(--texto3)' }}>{p.category || 'Sem categoria'}</span>
                                <span className="nome">{p.name}</span>
                                {type === 'pharmacy' && (p.active_ingredient || p.dosage) && <span className="fraco">{[p.active_ingredient, p.dosage, p.dosage_form].filter(Boolean).join(' · ')}</span>}
                                {type !== 'pharmacy' && p.brand && <span className="fraco">{p.brand}</span>}
                                <span className="preco num">
                                    {money(p.sale_price)} <small>/ {p.unit}</small>
                                    {hasPack(p) && <><br /><small>{money(packPrice(p))} / {p.pack} ({qty(p.units_per_pack)} {p.unit})</small></>}
                                </span>
                                <span className="info">
                                    <span>{p.tracks_stock ? (avail > 0 ? `Stock: ${qty(avail)} ${p.unit}` : 'Sem stock') : 'Sem controlo de stock'}</span>
                                    {p.requires_prescription && <span className="tag info" style={{ padding: '0 6px' }}>Receita</span>}
                                </span>
                                {p.next_expiry && <span className="fraco">Validade: {date(p.next_expiry)}</span>}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </section>

            <aside className="carrinho">
                <div className="carrinho-cab pilha" style={{ gap: 8 }}>
                    <div className="linha entre">
                        <h2>Carrinho {quoteId && <span className="tag pri">{terms.quote.toLowerCase()}</span>}</h2>
                        {cart.length > 0 && <button className="bt p fantasma" onClick={clear}><X size={14} />Limpar</button>}
                    </div>
                    <ChooseCustomer customer={customer} change={chooseCustomer} />
                </div>
                <div className="carrinho-linhas">
                    {!lines.length ? (
                        <div className="vazio fraco">
                            Toque num produto para o juntar.<br />
                            {type === 'pharmacy' ? 'Pode vender a caixa inteira ou só alguns comprimidos.' : type === 'hardware' ? 'Pode vender ao kg / metro (com casas decimais) ou ao saco.' : 'Pode vender à unidade ou à caixa / fardo.'}
                        </div>
                    ) : lines.map((l) => (
                        <div className="cl" key={l.key}>
                            <div>
                                <div className="nome">
                                    {(l.product.icon || categoryIcon(l.product.category_id)) && <><ZoomableIcon className="icone-mini" title={l.product.name} value={l.product.icon || categoryIcon(l.product.category_id)} />{' '}</>}
                                    {l.product.name}
                                </div>
                                <div className="det num">
                                    {money(l.price)} / {l.unit}{l.wholesale && <span className="tag ok" style={{ marginLeft: 6 }}>grosso</span>}
                                    {l.mode === 'pack' && <> · {qty(l.base)} {l.product.unit}</>}
                                </div>
                            </div>
                            <div className="total num">{money(l.total)}</div>
                            <div className="controlos">
                                <button className="bt p" onClick={() => setCart((c) => c.map((x) => x.key === l.key ? { ...x, qty: Math.max(l.product.allows_fraction && l.mode === 'unit' ? 0.001 : 1, +(x.qty - 1).toFixed(3)) } : x))}><Minus size={13} /></button>
                                <input className="entrada qtd num" inputMode="decimal" value={String(l.qty).replace('.', ',')}
                                    onChange={(e) => {
                                        const n = Number(e.target.value.replace(',', '.'));
                                        if (!isNaN(n) && n >= 0) setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: n } : x)));
                                    }} />
                                <button className="bt p" onClick={() => merge(l.product, l.mode, 1)}><Plus size={13} /></button>
                                <span className="fraco">{l.unit}</span>
                                <span className="cresce" />
                                <button className="bt p fantasma" title="Remover" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}><Trash2 size={14} /></button>
                            </div>
                        </div>
                    ))}
                </div>
                <div className="carrinho-total">
                    {withoutStock.length > 0 && <Alert type="aviso">Stock insuficiente: {[...new Set(withoutStock)].join(', ')}</Alert>}
                    {needsPrescription && (
                        <div className="pilha" style={{ gap: 6 }}>
                            <div className="linha fraco"><Stethoscope size={14} /> Há medicamentos sujeitos a receita médica</div>
                            <div className="grade g2" style={{ gap: 6 }}>
                                <Entry placeholder="Nº da receita *" value={prescription.number} onChange={(e) => setPrescription({ ...prescription, number: e.target.value })} />
                                <Entry placeholder="Médico" value={prescription.doctor} onChange={(e) => setPrescription({ ...prescription, doctor: e.target.value })} />
                            </div>
                        </div>
                    )}
                    <div className="linha entre">
                        <span className="mudo">Subtotal</span><span className="num">{money(subtotal)}</span>
                    </div>
                    <div className="linha entre">
                        <span className="mudo">Desconto</span>
                        <Entry className="num" style={{ width: 120, textAlign: 'right' }} inputMode="decimal" placeholder="0,00" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                    </div>
                    {snackbar ? <>
                        <div className="carrinho-opcoes">
                            <Segments value={orderType} onChange={setOrderType} options={[['takeaway', 'Para levar'], ['eat_in', 'Comer aqui']]} />
                        </div>
                        <Entry placeholder="Nome para chamar (opcional)" maxLength={60} value={orderName} onChange={(e) => setOrderName(e.target.value)} />
                    </> : (
                        <div className="carrinho-opcoes">
                            <span className="mudo">Tipo de compra</span>
                            <Segments value={buyerType} onChange={setBuyerType} options={[['individual', BUYER_TYPES.individual], ['company', BUYER_TYPES.company]]} />
                        </div>
                    )}
                    {receipt.vat > 0 && (
                        <div className="carrinho-opcoes">
                            <label className="interruptor" style={{ alignItems: 'center' }}>
                                <input type="checkbox" checked={withVat} onChange={(e) => setWithVat(e.target.checked)} />
                                <span>{receipt.vat_mode === 'added' ? `Cobrar IVA (${receipt.vat}%)` : `IVA incluído (${receipt.vat}%)`}</span>
                            </label>
                            <span className="num mudo">{withVat ? (vat.vat_added ? '+ ' : '') + money(vat.vat_amount) : 'sem IVA'}</span>
                        </div>
                    )}
                    <div className="grande"><span>Total{vat.vat_added ? ' com IVA' : ''}</span><b className="num">{money(total)}</b></div>
                    {!snackbar && <div className="linha" style={{ gap: 6 }}>
                        <button className="bt p cresce" disabled={!cart.length} onClick={simulateQuote} title="Imprime o carrinho para o cliente ver os preços, sem gravar nada">
                            <Eye size={15} />Simular {terms.quote.toLowerCase()}</button>
                        {manager && <button className="bt p cresce" disabled={!cart.length} onClick={() => setShowSaveQuote(true)} title={`Guarda a ${terms.quote.toLowerCase()} (preço garantido pela validade) e imprime`}>
                            <FileText size={15} />Guardar {terms.quote.toLowerCase()}</button>}
                        {manager && <button className="bt p" disabled={!cart.length || withoutStock.length > 0} onClick={() => setReserve(true)} title="Reservar (o cliente paga um sinal)"><CalendarCheck size={15} /></button>}
                    </div>}
                    <div className="linha carrinho-pagar">
                        <button className="bt pri g cresce" disabled={!cart.length || withoutStock.length > 0 || (needsPrescription && !prescription.number.trim()) || cart.some((l) => !(l.qty > 0))}
                            onClick={() => setPay(true)}>Pagar {money(total)}</button>
                    </div>
                </div>
            </aside>

            {choose && <ChooseQuantity product={choose} close={() => setChoose(null)} merge={(m, n) => { merge(choose, m, n); setChoose(null); }} />}
            {pay && (
                <PaySale total={total} customer={customer} credit={company.config.credit_term_days} voucher={voucher} close={() => setPay(false)} confirm={async function send(payments, dueDate) {
                    const pays = payments.map((p) => ({ method: p.method, amount: Number(p.amount.replace(',', '.')), ...(p.voucher ? { voucher: p.voucher } : {}) }));
                    const body = {
                        customer_id: customer?.id ?? null, discount: desc, quote_id: quoteId, buyer_type: buyerType, with_vat: withVat,
                        prescription_number: prescription.number, prescription_doctor: prescription.doctor,
                        items: cart.map((l) => ({ product_id: l.product.id, mode: l.mode, qty: l.qty })),
                        payments: pays, due_date: dueDate,
                        ...(snackbar ? { order_type: orderType, order_name: orderName.trim() } : {}),
                    };
                    try {
                        let v: any;
                        try { v = await api.post('/sales', { ...body, open_drawer: drawerMode() === 'server' }); }
                        catch (e) {
                            // no connection: credit, vouchers and quotes need the server; the rest is kept to send later
                            const needsServer = quoteId || pays.some((p) => p.method === 'credit' || p.method === 'exchange');
                            if (!(e instanceof ApiError) || e.status !== 0 || needsServer) throw e;
                            v = saveOffline({ ...body, quote_id: null }, pays);
                        }
                        void openDrawerForSale();   // the drawer opens because a sale was made
                        setPay(false);
                        setCompleted(v);
                        printAfterSale(v);
                        clear();
                        reload();
                        window.dispatchEvent(new Event('dados-mudaram'));
                    } catch (e) { handleError(e, () => send(payments, dueDate)); }
                }} />
            )}
            {showSaveQuote && (
                <SaveQuote customer={customer} total={total} buyerType={buyerType} withVat={withVat && vat.vat_rate > 0} close={() => setShowSaveQuote(false)} save={saveQuote} />
            )}
            {openCashRegister && <QuickOpenCashRegister close={() => setOpenCashRegister(null)} open={() => { const f = openCashRegister; setOpenCashRegister(null); f(); }} />}
            {reserve && (
                <ReserveCart customer={customer} total={total} close={() => setReserve(false)} items={cart.map((l) => ({ product_id: l.product.id, mode: l.mode, qty: l.qty }))}
                    done={() => { setReserve(false); clear(); reload(); notify('Reserva guardada. Os produtos ficaram separados.'); if (manager) navigate('/reservations'); }} handleError={handleError} />
            )}
            {panel === 'return' && <ReturnDialog close={() => { setPanel(null); reload(); }} useVoucher={(v) => setVoucher(v)} />}
            {panel === 'cash' && <CashPanel close={() => setPanel(null)} />}
            {panel === 'today' && <TodaySales close={() => setPanel(null)} />}
            {panel === 'orders' && <OrdersPanel close={() => setPanel(null)} />}
            {quoteSaved && (
                <Modal title={`${terms.quote} nº ${quoteSaved.number} guardada`} size="estreito" close={() => setQuoteSaved(null)}
                    footer={<><button className="bt" onClick={() => { setQuoteSaved(null); navigate('/quotes'); }}>Ver {terms.quotes.toLowerCase()}</button>
                        <button className="bt pri" autoFocus onClick={() => printQuote(quoteSaved, company)}><Printer size={16} />Imprimir</button></>}>
                    <div className="pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                        <CheckCircle2 size={44} color="var(--ok)" />
                        <div><b>{quoteSaved.customer_name}</b> · {money(quoteSaved.total)}</div>
                        <div className="fraco">Preço garantido até {date(quoteSaved.valid_until)}. Quando o cliente decidir, abra-a em {terms.quotes} e carregue em «Vender».</div>
                    </div>
                </Modal>
            )}
            {completed && (
                <Modal title={snackbar ? 'Pedido registado' : 'Venda concluída'} size="estreito" close={() => setCompleted(null)}
                    footer={<><button className="bt" onClick={() => printReceipt(completed, company)}><Printer size={16} />Imprimir recibo</button>
                        {snackbar && <button className="bt" onClick={() => printKitchen(completed, company)}><ChefHat size={16} />Cozinha</button>}
                        <button className="bt pri" autoFocus onClick={() => setCompleted(null)}>Nova venda</button></>}>
                    <div className="pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                        <CheckCircle2 size={44} color="var(--ok)" />
                        {snackbar && <div><div className="fraco">Pedido</div><div className="pedido-grande num">{completed.order_number || '—'}</div>
                            <b>{completed.order_type === 'eat_in' ? 'Comer aqui' : 'Para levar'}</b>{completed.order_name && <> · {completed.order_name}</>}</div>}
                        <div><b>Venda nº {completed.number}</b> · {money(completed.total)}</div>
                        {completed.offline && <div className="alerta aviso" style={{ width: '100%' }}>Sem ligação: a venda ficou guardada neste computador e é enviada quando a ligação voltar.</div>}
                        {completed.change_due > 0 && <div className="troco" style={{ width: '100%' }}>Dê de troco ao cliente<b className="num">{money(completed.change_due)}</b></div>}
                        {completed.credit_due_date && <div className="alerta aviso" style={{ width: '100%' }}>Crédito a pagar até {date(completed.credit_due_date)}</div>}
                    </div>
                </Modal>
            )}
        </div>
    );
}

/** Save the quote / pro forma: customer (or project) name and how long it is valid (the price is guaranteed until that date). */
function SaveQuote({ customer, total, buyerType, withVat, close, save }: {
    customer: Customer | null; total: number; buyerType: BuyerType; withVat: boolean; close: () => void; save: (name: string, validUntil: string) => Promise<void>;
}) {
    const { company, terms } = useSession();
    const today = todayIso();
    const [name, setName] = useState(customer?.name || '');
    const [validUntil, setExpiry] = useState(new Date(Date.now() + company.config.quote_validity_days * 864e5).toISOString().slice(0, 10));
    const [saving, setSaving] = useState(false);
    const days = Math.round((new Date(validUntil + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 864e5);
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(validUntil) && validUntil >= today;
    const go = async () => {
        if (!name.trim() || !valid) return;
        setSaving(true);
        await save(name.trim(), validUntil);
        setSaving(false);
    };
    const t = terms.quote.toLowerCase();
    return (
        <Modal title={`Guardar ${t} · ${money(total)}`} size="estreito" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button>
                <button className="bt pri" disabled={!name.trim() || !valid || saving}><FileText size={16} />{saving ? 'A guardar…' : `Guardar ${t}`}</button></>}>
            <div className="pilha">
                <Field label="Cliente ou obra" required>
                    <Entry autoFocus={!customer} disabled={!!customer} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do cliente ou da obra" />
                </Field>
                <Field label="Válida até" required error={!valid ? 'A data não pode ser antes de hoje.' : undefined}
                    help={valid ? (days === 0 ? 'Válida só hoje' : `${days} dia(s) · o preço fica garantido até esta data`) : undefined}>
                    <Entry type="date" autoFocus={!!customer} min={today} value={validUntil} onChange={(e) => setExpiry(e.target.value)} />
                </Field>
                <div className="linha quebra" style={{ gap: 6 }}>
                    {[7, 15, 30, 60].map((d) => (
                        <button type="button" key={d} className="bt p" onClick={() => setExpiry(new Date(Date.now() + d * 864e5).toISOString().slice(0, 10))}>{d} dias</button>
                    ))}
                </div>
                <div className="fraco">Tipo de compra: <b>{BUYER_TYPES[buyerType]}</b> · {withVat ? <b>com IVA</b> : 'sem IVA'} (pode mudar no carrinho)</div>
            </div>
        </Modal>
    );
}

/** Choose how to sell: by unit (kg, tablet…) or pack (bag, box…), and how many. */
function ChooseQuantity({ product: p, close, merge }: { product: Product; close: () => void; merge: (m: Mode, n: number) => void }) {
    const { type } = useSession();
    const [mode, setMode] = useState<Mode>(hasPack(p) && type === 'pharmacy' ? 'pack' : 'unit');
    const [amount, setAmount] = useState('1');
    const n = Number(amount.replace(',', '.'));
    const decimais = mode === 'unit' && p.allows_fraction;
    const isValid = n > 0 && (decimais || Number.isInteger(n));
    const l = isValid ? line(p, mode, n) : null;
    const quick = mode === 'pack' ? [1, 2, 3, 5, 10] : decimais ? [0.5, 1, 2.5, 5, 10, 25] : [1, 2, 5, 10, 20, 30];
    const avail = available(p);
    const exceeds = l && l.base > avail + 1e-9;

    return (
        <Modal title={p.name} size="estreito" close={close} onSubmit={() => isValid && !exceeds && merge(mode, n)}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={!isValid || !!exceeds}>Juntar {l ? money(l.total) : ''}</button></>}>
            <div className="pilha">
                {p.icon && isPhoto(p.icon) && (
                    <div style={{ display: 'flex', justifyContent: 'center' }}><ZoomableIcon value={p.icon} title={p.name} className="icone-grande" /></div>
                )}
                {hasPack(p) && (
                    <Segments value={mode} onChange={(m) => { setMode(m); setAmount('1'); }}
                        options={[['unit', `Por ${p.unit} · ${money(p.sale_price)}`], ['pack', `Por ${p.pack} · ${money(packPrice(p))}`]]} />
                )}
                <Field label={`Quantidade (${mode === 'pack' ? p.pack : p.unit})`}
                    error={!isValid && amount ? (decimais ? 'Quantidade inválida.' : 'Só números inteiros.') : exceeds ? `Só há ${qty(avail)} ${p.unit} disponíveis.` : undefined}
                    help={mode === 'pack' ? `Cada ${p.pack} tem ${qty(p.units_per_pack)} ${p.unit}` : decimais ? 'Pode usar casas decimais (ex.: 2,5)' : undefined}>
                    <Entry autoFocus inputMode="decimal" className="num" style={{ fontSize: 20, textAlign: 'center' }} value={amount}
                        onChange={(e) => setAmount(e.target.value)} onFocus={(e) => e.target.select()} />
                </Field>
                <div className="linha quebra" style={{ gap: 6 }}>
                    {quick.map((r) => <button type="button" key={r} className="bt p" onClick={() => setAmount(String(r).replace('.', ','))}>{qty(r)}</button>)}
                </div>
                {l && (
                    <div className="alerta info num">
                        {qtyUnit(n, l.unit)} × {money(l.price)} = <b>&nbsp;{money(l.total)}</b>
                        {l.wholesale && <span className="tag ok" style={{ marginLeft: 6 }}>preço de grosso</span>}
                    </div>
                )}
                {p.wholesale_price > 0 && mode === 'unit' && !l?.wholesale && (
                    <div className="fraco">A partir de {qty(p.wholesale_min_qty)} {p.unit}: {money(p.wholesale_price)} / {p.unit}</div>
                )}
            </div>
        </Modal>
    );
}

function ChooseCustomer({ customer, change }: { customer: Customer | null; change: (c: Customer | null) => void }) {
    const [q, setQ] = useState('');
    const [list, setList] = useState<Customer[]>([]);
    const [createdId, setCreating] = useState(false);
    useEffect(() => {
        if (q.trim().length < 2) { setList([]); return; }
        const t = setTimeout(() => api.get<Customer[]>('/customers?q=' + encodeURIComponent(q)).then((l) => setList(l.slice(0, 6))).catch(() => undefined), 250);
        return () => clearTimeout(t);
    }, [q]);

    if (customer) return (
        <div className="linha entre alerta info" style={{ padding: '7px 10px' }}>
            <span><b>{customer.name}</b> <span className="fraco">· {prettyPhone(customer.phone)}</span></span>
            <button className="bt p fantasma" onClick={() => change(null)}><X size={14} /></button>
        </div>
    );
    return (
        <div style={{ position: 'relative' }}>
            <div className="linha" style={{ gap: 6 }}>
                <SearchBox value={q} onChange={setQ} placeholder="Cliente (opcional): nome ou telefone" />
                <button className="bt" title="Novo cliente" onClick={() => setCreating(true)}><UserPlus size={16} /></button>
            </div>
            {list.length > 0 && (
                <div className="cartao" style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, top: 42, padding: 4 }}>
                    {list.map((c) => (
                        <button key={c.id} className="bt fantasma bloco" style={{ justifyContent: 'space-between' }} onClick={() => { change(c); setQ(''); }}>
                            <span>{c.name}</span><span className="fraco">{prettyPhone(c.phone)}</span>
                        </button>
                    ))}
                </div>
            )}
            {createdId && <CustomerForm customer={null} initialName={/\d/.test(q) ? '' : q} close={() => setCreating(false)} saved={(c) => { change(c); setCreating(false); setQ(''); }} />}
        </div>
    );
}

export function PaySale({ total, close, confirm, customer, credit, voucher: initialVoucher = null }: {
    total: number; close: () => void; confirm: (p: Payment[], dueDate: string) => Promise<void>; customer: Customer | null; credit: number; voucher?: Voucher | null;
}) {
    const showError = useError();
    const offline = isOffline();
    const [dueDate, setDueDate] = useState(new Date(Date.now() + credit * 864e5).toISOString().slice(0, 10));
    const [voucher, setVoucher] = useState<Voucher | null>(initialVoucher);
    const [voucherNumber, setVoucherNumber] = useState('');
    const methods: Record<string, string> = { ...METHODS, ...(customer && !offline ? { credit: 'Crédito' } : {}), ...(voucher ? { exchange: `Vale nº ${voucher.number}` } : {}) };
    const fmt = (n: number) => n.toFixed(2).replace('.', ',');
    /** With a voucher: the voucher pays what it can, the rest in cash. */
    const startWith = (v: Voucher | null): Payment[] => {
        if (!v) return [{ method: 'cash', amount: fmt(total) }];
        const fromVoucher = Math.min(v.credit_left, total);
        const rest = Math.round((total - fromVoucher) * 100) / 100;
        return [{ method: 'exchange', amount: fmt(fromVoucher), voucher: v.number }, ...(rest > 0 ? [{ method: 'cash', amount: fmt(rest) }] : [])];
    };
    const [pags, setPags] = useState<Payment[]>(() => startWith(initialVoucher));
    const addVoucher = async () => {
        try { const v = await findVoucher(Number(voucherNumber)); setVoucher(v); setPags(startWith(v)); setVoucherNumber(''); } catch (e) { showError(e); }
    };
    const [sending, setSending] = useState(false);
    const amounts = pags.map((p) => Number(p.amount.replace(',', '.')) || 0);
    const paid = amounts.reduce((a, b) => a + b, 0);
    const outstanding = Math.max(0, Math.round((total - paid) * 100) / 100);
    const changeDue = Math.max(0, Math.round((paid - total) * 100) / 100);
    const cash = pags.reduce((t, p, i) => t + (p.method === 'cash' ? amounts[i] : 0), 0);
    const invalidChange = changeDue > cash + 1e-9;
    const notes = [50, 100, 200, 500, 1000].filter((n) => n >= total).slice(0, 4);

    const go = async () => {
        if (outstanding > 0 || invalidChange) return;
        setSending(true);
        await confirm(pags.filter((_, i) => amounts[i] > 0), pags.some((p) => p.method === 'credit') ? dueDate : '');
        setSending(false);
    };

    return (
        <Modal title={`Pagamento · ${money(total)}`} close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Voltar</button>
                <button className="bt ok g" disabled={outstanding > 0 || invalidChange || sending}>{sending ? 'A registar…' : 'Confirmar pagamento'}</button></>}>
            <div className="pilha">
                {pags.map((p, i) => (
                    <div key={i} className="pilha" style={{ gap: 8, paddingBottom: 10, borderBottom: pags.length > 1 ? '1px dashed var(--borda)' : 0 }}>
                        <div className="formas">
                            {Object.entries(methods).map(([k, n]) => {
                                const I = ICONS[k];
                                return <button type="button" key={k} className={p.method === k ? 'on' : ''} onClick={() => setPags(pags.map((x, j) => (j === i ? { ...x, method: k, voucher: k === 'exchange' ? voucher?.number : undefined } : x)))}><I size={18} />{n}</button>;
                            })}
                        </div>
                        <div className="linha">
                            <Field label={p.method === 'cash' ? 'Valor entregue pelo cliente' : 'Valor'} className="cresce">
                                <Entry autoFocus={i === pags.length - 1} inputMode="decimal" className="num" style={{ fontSize: 18 }} value={p.amount}
                                    onFocus={(e) => e.target.select()} onChange={(e) => setPags(pags.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                            </Field>
                            {pags.length > 1 && <button type="button" className="bt fantasma" style={{ marginTop: 20 }} onClick={() => setPags(pags.filter((_, j) => j !== i))}><Trash2 size={16} /></button>}
                        </div>
                        {p.method === 'cash' && pags.length === 1 && (
                            <div className="linha quebra" style={{ gap: 6 }}>
                                <button type="button" className="bt p" onClick={() => setPags([{ ...p, amount: total.toFixed(2).replace('.', ',') }])}>Valor certo</button>
                                {notes.map((n) => <button type="button" key={n} className="bt p" onClick={() => setPags([{ ...p, amount: String(n) }])}>{money(n)}</button>)}
                            </div>
                        )}
                    </div>
                ))}
                {outstanding > 0 && (
                    <div className="linha entre">
                        <span style={{ color: 'var(--erro)' }}>Falta pagar <b className="num">{money(outstanding)}</b></span>
                        <button type="button" className="bt p" onClick={() => setPags([...pags, { method: 'mpesa', amount: outstanding.toFixed(2).replace('.', ',') }])}><Plus size={14} />Pagar o resto noutra forma</button>
                    </div>
                )}
                {pags.some((p) => p.method === 'credit') && (
                    <Field label={`Data em que ${customer?.name} paga o crédito`}><Entry type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
                )}
                {offline ? <Alert type="aviso">Sem ligação: a venda fica guardada neste computador e é enviada quando a ligação voltar (sem crédito nem vales).</Alert>
                    : !customer && <div className="fraco">Para vender a crédito, escolha primeiro o cliente.</div>}
                {!offline && !voucher && (
                    <div className="linha" style={{ gap: 6 }}>
                        <Entry inputMode="numeric" placeholder="Nº do vale de troca" value={voucherNumber} style={{ width: 180 }}
                            onChange={(e) => setVoucherNumber(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addVoucher(); } }} />
                        <button type="button" className="bt p" disabled={!voucherNumber} onClick={addVoucher}><Ticket size={14} />Usar vale</button>
                    </div>
                )}
                {voucher && pags.some((p) => p.method === 'exchange' && (Number(p.amount.replace(',', '.')) || 0) > voucher.credit_left + 1e-9) && <Alert>O vale nº {voucher.number} só tem {money(voucher.credit_left)}.</Alert>}
                {invalidChange && <Alert>Só se dá troco de numerário. Ajuste os valores.</Alert>}
                {changeDue > 0 && !invalidChange && <div className="troco">Troco<b className="num">{money(changeDue)}</b></div>}
            </div>
        </Modal>
    );
}

/** Open the cash register without leaving the sale screen. */
export function QuickOpenCashRegister({ close, open }: { close: () => void; open: () => void }) {
    const showError = useError();
    const [background, setBackground] = useState('');
    const go = async () => {
        try { await api.post('/cash-register/open', { opening_float: Number(background.replace(',', '.')) || 0 }); open(); } catch (e) { showError(e); }
    };
    return (
        <Modal title="O caixa está fechado" size="estreito" close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri"><Unlock size={16} />Abrir caixa e continuar</button></>}>
            <Field label="Fundo de caixa (numerário para trocos)" help="Pode ser 0">
                <Entry autoFocus inputMode="decimal" className="num" value={background} onChange={(e) => setBackground(e.target.value)} placeholder="0,00" />
            </Field>
        </Modal>
    );
}

/** Reserve what is in the cart: the customer pays a down payment and the products are set aside until the deadline. */
function ReserveCart({ customer, total, items, close, done, handleError }: {
    customer: Customer | null; total: number; items: any[]; close: () => void; done: () => void; handleError: (e: unknown, repeat: () => void) => void;
}) {
    const { company } = useSession();
    const [d, setD] = useState({
        customer_name: customer?.name || '', phone: customer?.phone || '', down_payment: '', down_payment_method: 'cash', notes: '',
        valid_until: new Date(Date.now() + company.config.reservation_validity_days * 864e5).toISOString().slice(0, 10),
    });
    const downPayment = Number(d.down_payment.replace(',', '.')) || 0;
    const go = async () => {
        try {
            await api.post('/reservations', { ...d, down_payment: downPayment, customer_id: customer?.id ?? null, items });
            done();
        } catch (e) { handleError(e, go); }
    };
    return (
        <Modal title={`Reservar · ${money(total)}`} close={close} onSubmit={go}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={!d.customer_name.trim() || downPayment > total}>Guardar reserva</button></>}>
            <div className="pilha">
                <div className="grade g2">
                    <Field label="Cliente" required><Entry autoFocus={!customer} disabled={!!customer} value={d.customer_name} onChange={(e) => setD({ ...d, customer_name: e.target.value })} /></Field>
                    <Field label="Telefone (para avisar)"><Entry disabled={!!customer} value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} /></Field>
                    <Field label="Levantar até"><Entry type="date" value={d.valid_until} onChange={(e) => setD({ ...d, valid_until: e.target.value })} /></Field>
                    <Field label="Sinal pago agora" help={downPayment > 0 ? `Falta pagar ${money(total - downPayment)} no levantamento` : 'Pode ser 0'}>
                        <Entry autoFocus={!!customer} inputMode="decimal" value={d.down_payment} onChange={(e) => setD({ ...d, down_payment: e.target.value })} />
                    </Field>
                </div>
                {downPayment > 0 && <div className="formas">{Object.entries(METHODS).map(([k, n]) => <button type="button" key={k} className={d.down_payment_method === k ? 'on' : ''} onClick={() => setD({ ...d, down_payment_method: k })}>{n}</button>)}</div>}
                <Field label="Observações"><Entry value={d.notes} onChange={(e) => setD({ ...d, notes: e.target.value })} /></Field>
            </div>
        </Modal>
    );
}
