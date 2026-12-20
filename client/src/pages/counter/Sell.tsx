// pages/balcao/Vender.tsx — balcão: produtos, carrinho (por unidade ou embalagem), cliente, pagamento e recibo.
//   Farmácia: comprimido ou caixa, receita médica, só vende dentro da validade.
//   Ferragem: kg/metro com casas decimais, saco ou unidade, preço de grosso, guardar como orçamento.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    Banknote,
    CalendarCheck,
    CreditCard,
    Eye,
    FileText,
    HandCoins,
    Minus,
    Plus,
    Printer,
    Smartphone,
    Stethoscope,
    Trash2,
    UserPlus,
    X,
    Landmark,
    CheckCircle2,
    Unlock,
} from 'lucide-react';
import { api, ErrorApi } from '@/shared/services/api';
import { deductStock, saveProducts, saveSale, newOneUuid, productsSavedItems, withoutConnection } from '@/shared/services/offline';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Field, Entry, Modal, SearchBox, Segments } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { calculateIva, available, line, packPrice, hasPack, type Mode, type Product } from '@/shared/utils/prices';
import { printQuote, printReceipt, printSimulation, TYPES_PURCHASE } from '@/shared/utils/print';
import { money, METHODS, qty, qtyUnit, date, phonePretty, todayIso, todayMoreIso, now } from '@/shared/utils/formatting';
import { FormCustomer, type Customer } from '@/pages/management/Customers';
import { isPhoto, Icon, IconZoomable } from '@/shared/components/Icons';

/** Cartões desenhados de uma vez: com milhares de produtos o ecrã ficava lento (a pesquisa procura em todos). */
const MAX_CARDS = 300;
type PurchaseType = 'individual' | 'empresa';

interface Line {
    key: string;
    product: Product;
    mode: Mode;
    qty: number;
}
export interface Payment {
    method: string;
    value: string;
}

const ICONS: Record<string, typeof Banknote> = {
    numerario: Banknote,
    mpesa: Smartphone,
    emola: Smartphone,
    cartao: CreditCard,
    transferencia: Landmark,
    credito: HandCoins,
};

/** Iniciais do produto (até 2 letras) para o cartão de um produto sem ícone: "rotula corola" → "RC". */
const initials = (name: string) => {
    const words = name
        .trim()
        .split(/\s+/)
        .filter((w) => /[\p{L}\p{N}]/u.test(w));
    const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
    return letters.toUpperCase();
};

export default function Sell() {
    const { type, company, terms, manager, s } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();

    // a lista fica guardada no aparelho: sem rede, vende-se com a última lista (vendas offline)
    const { data: products, reload } = useData<Product[]>(
        () =>
            api
                .get<Product[]>('/products')
                .then((l) => {
                    saveProducts(l);
                    return l;
                })
                .catch((e) => {
                    const g = productsSavedItems<Product>();
                    if (withoutConnection(e) && g) return g;
                    throw e;
                }),
        [],
    );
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
    // troca: crédito de uma devolução (/sell?troca=12) que paga (parte d)a venda
    const [exchange, setExchange] = useState<{ id: number; number: number; credito: number } | null>(null);
    const [openCashRegister, setOpenCashRegister] = useState<null | (() => void)>(null);
    const [reserve, setReserve] = useState(false);
    const [quoteSaved, setQuoteSaved] = useState<any>(null);
    const [savingQuote, setSavingQuote] = useState(false);
    const receipt = company.config.receipt;
    const [withVat, setWithVat] = useState(receipt.show_vat);
    const [purchaseType, setPurchaseType] = useState<PurchaseType>('individual');
    const searchBoxRef = useRef<HTMLDivElement>(null);

    // o tipo de compra segue o tipo do cliente escolhido (pode mudar-se à mão)
    const chooseCustomer = (c: Customer | null) => {
        setCustomer(c);
        setPurchaseType(c?.type === 'empresa' ? 'empresa' : 'individual');
    };

    // troca: /sell?troca=12 → o crédito da devolução 12 entra no carrinho
    useEffect(() => {
        const id = Number(params.get('exchange'));
        if (!id) return;
        api.get(`/returns/${id}`)
            .then((d) => {
                if (d.credit_available > 0) setExchange({ id: d.id, number: d.number, credito: Number(d.credit_available) });
                else alert_listeners('O crédito desta devolução já foi usado.', 'info');
                setParams({}, { replace: true });
            })
            .catch(showError);
    }, [params]);

    // abrir um orçamento no carrinho (ferragem): /vender?orcamento=12
    useEffect(() => {
        const id = Number(params.get('quote'));
        if (!id || !products) return;
        api.get(`/quotes/${id}`)
            .then((o) => {
                const lines: Line[] = [];
                for (const i of o.items) {
                    const p = products.find((x) => x.id === i.product_id);
                    if (p) lines.push({ key: `${p.id}:${i.mode}`, product: p, mode: i.mode, qty: i.sale_qty });
                }
                setCart(lines);
                setQuoteId(o.id);
                setDiscount(o.discount ? String(o.discount) : '');
                // a venda leva o mesmo IVA e o mesmo tipo de compra da cotação
                setWithVat(o.vat_rate === null || o.vat_rate === undefined ? receipt.show_vat : o.vat_rate > 0);
                if (o.customer_id)
                    api.get<Customer>(`/customers/${o.customer_id}`)
                        .then(setCustomer)
                        .catch(() => undefined);
                setPurchaseType(o.purchase_type === 'empresa' ? 'empresa' : 'individual');
                if (!o.valid) alert_listeners('Este orçamento passou da validade: aplicam-se os preços actuais.', 'info');
                setParams({}, { replace: true });
            })
            .catch(showError);
    }, [params, products]);

    const visible = useMemo(() => {
        const t = q.trim().toLowerCase();
        return (products || []).filter(
            (p) =>
                (!cat || p.category_id === cat) &&
                (!t ||
                    p.name.toLowerCase().includes(t) ||
                    p.code.toLowerCase() === t ||
                    p.barcode === q.trim() ||
                    p.active_ingredient.toLowerCase().includes(t) ||
                    p.brand.toLowerCase().includes(t)),
        );
    }, [products, q, cat]);

    const add = (p: Product, mode: Mode, n: number) => {
        const key = `${p.id}:${mode}`;
        setCart((c) => {
            const exists = c.find((l) => l.key === key);
            if (exists) return c.map((l) => (l.key === key ? { ...l, qty: +(l.qty + n).toFixed(3) } : l));
            return [...c, { key, product: p, mode, qty: n }];
        });
    };

    const clickProduct = (p: Product) => {
        if (hasPack(p) || p.allow_fraction) setChoose(p);
        else add(p, 'unidade', 1);
    };

    // Enter na pesquisa com código de barras exacto junta logo
    const enterSearchBox = () => {
        const exact = (products || []).find((p) => p.barcode && p.barcode === q.trim());
        const target = exact || (visible.length === 1 ? visible[0] : null);
        if (target) {
            clickProduct(target);
            setQ('');
        }
    };

    const lines = cart.map((l) => ({ ...l, ...line(l.product, l.mode, l.qty) }));
    const subtotal = lines.reduce((t, l) => t + l.total, 0);
    const desc = Math.min(Number(discount.replace(',', '.')) || 0, subtotal);
    const iva = calculateIva(subtotal - desc, withVat, receipt);
    const total = iva.total;
    // com troca, o cliente paga só a diferença
    const aPay = exchange ? Math.max(0, Math.round((total - exchange.credito) * 100) / 100) : total;
    const needsPrescription = type === 'farmacia' && cart.some((l) => l.product.requires_prescription);

    // stock: soma da quantidade base de todas as linhas do mesmo produto
    const usedBase = (pid: number) => lines.filter((l) => l.product.id === pid).reduce((t, l) => t + l.base, 0);
    const withoutStock = lines.filter((l) => usedBase(l.product.id) > available(l.product) + 1e-9).map((l) => l.product.name);

    /** Se o caixa estiver fechado, abre a janela para o abrir e depois repete a operação. */
    const handleError = (e: unknown, repeat: () => void) => {
        if (e instanceof ErrorApi && e.fields.cash_register === 'fechado') setOpenCashRegister(() => repeat);
        else showError(e);
    };

    const clear = () => {
        setCart([]);
        chooseCustomer(null);
        setDiscount('');
        setPrescription({ number: '', doctor: '' });
        setQuoteId(null);
        setWithVat(receipt.show_vat);
        setExchange(null);
    };

    /**
     * Grava a venda. Sem ligação ao servidor, fica guardada neste aparelho (com um identificador e a hora) e é enviada
     * quando a ligação voltar; o recibo sai na mesma, com um número provisório.
     */
    async function registerSale(payments: Payment[], due_date: string) {
        const body = {
            customer_id: customer?.id ?? null,
            discount: desc,
            quote_id: quoteId,
            purchase_type: purchaseType,
            with_vat: withVat,
            prescription_number: prescription.number,
            prescription_doctor: prescription.doctor,
            sale_return_id: exchange?.id ?? null,
            items: cart.map((l) => ({ product_id: l.product.id, mode: l.mode, qty: l.qty })),
            payments: payments.map((p) => ({ method: p.method, value: Number(p.value.replace(',', '.')) })),
            due_date,
        };
        let v: any;
        try {
            v = await api.post('/sales', body);
        } catch (e) {
            const online = body.payments.some((p) => p.method === 'credito') || exchange || quoteId;
            if (!withoutConnection(e) || online) {
                if (withoutConnection(e))
                    showError(
                        new Error(
                            'Sem ligação: vendas a crédito, trocas e cotações precisam do servidor. Use numerário, M-Pesa ou cartão.',
                        ),
                    );
                else
                    handleError(e, () => {
                        void registerSale(payments, due_date);
                    });
                return;
            }
            // sem rede: guarda no aparelho e imprime com número provisório
            const uuid = newOneUuid();
            const made = now().toISOString();
            const paid = body.payments.reduce((t, p) => t + p.value, 0);
            saveSale({ uuid, made_at: made, body, total, attempts: 0 });
            deductStock(lines.map((l) => ({ product_id: l.product.id, base: l.base })));
            v = {
                number: `OFF-${uuid.slice(0, 6).toUpperCase()}`,
                created_at: made,
                seller: s.user.name,
                customer: customer?.name || '',
                customer_nuit: customer?.nuit || '',
                status: 'concluida',
                purchase_type: purchaseType,
                subtotal,
                discount: desc,
                total,
                vat_rate: iva.vat_rate,
                vat_amount: iva.vat_amount,
                vat_added: iva.vat_added,
                change_due: Math.max(0, paid - total),
                prescription_number: prescription.number,
                prescription_doctor: prescription.doctor,
                payments: body.payments,
                offline: true,
                items: lines.map((l) => ({
                    name: l.product.name,
                    sale_qty: l.qty,
                    sale_unit: l.unidade,
                    unit_price: l.price,
                    total: l.total,
                    quantity: l.base,
                    mode: l.mode,
                    icon: l.product.icon,
                    batches: [],
                })),
            };
            alert_listeners('Sem ligação: a venda ficou guardada neste aparelho e será enviada quando a ligação voltar.', 'info');
        }
        setPay(false);
        setCompleted(v);
        if (company.config.receipt.auto_print) printReceipt(v, company);
        clear();
        if (!v.offline) reload();
        window.dispatchEvent(new Event('dados-mudaram'));
    }

    const saveQuote = async (name: string, expiry: string) => {
        try {
            const { id } = await api.post<{ id: number }>('/quotes', {
                customer_id: customer?.id ?? null,
                customer_name: name,
                discount: desc,
                expiry,
                purchase_type: purchaseType,
                with_vat: withVat,
                items: cart.map((l) => ({ product_id: l.product.id, mode: l.mode, qty: l.qty })),
            });
            setSavingQuote(false);
            setQuoteSaved(await api.get(`/quotes/${id}`));
            clear();
        } catch (e) {
            showError(e);
        }
    };

    /** Simular a cotação: imprime o carrinho tal como está, sem gravar nada e sem mexer no stock. Depois pode vender normalmente. */
    const iconCategory = (id: number | null) => categories?.find((c) => c.id === id)?.icon || '';
    const simulateQuote = () => {
        const name = customer?.name || window.prompt('Nome do cliente (opcional):')?.trim() || '';
        printSimulation(
            {
                customer_name: name,
                customer_nuit: customer?.nuit || '',
                subtotal,
                discount: desc,
                ...iva,
                purchase_type: purchaseType,
                items: lines.map((l) => ({
                    name: l.product.name,
                    sale_qty: l.qty,
                    sale_unit: l.unidade,
                    unit_price: l.price,
                    total: l.total,
                    icon: l.product.icon || iconCategory(l.product.category_id),
                })),
            },
            company,
        );
    };

    return (
        <div className="vender">
            <section className="vender-produtos">
                <div className="linha" ref={searchBoxRef}>
                    <div
                        className="cresce"
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') enterSearchBox();
                        }}
                    >
                        <SearchBox
                            value={q}
                            change={setQ}
                            autoFocus
                            placeholder={
                                type === 'farmacia'
                                    ? 'Nome, princípio activo ou código de barras'
                                    : 'Nome, marca, código ou código de barras'
                            }
                        />
                    </div>
                </div>
                <div className="cats">
                    <button className={!cat ? 'on' : ''} onClick={() => setCat(null)}>
                        Todos
                    </button>
                    {categories
                        ?.filter((c) => c.products > 0)
                        .map((c) => (
                            <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
                                {c.icon ? (
                                    <Icon className="icone-mini" value={c.icon} style={{ marginRight: 6 }} />
                                ) : (
                                    <span className="ponto" style={{ background: c.color, marginRight: 6 }} />
                                )}
                                {c.name}
                            </button>
                        ))}
                </div>
                <div className="grelha-produtos">
                    {!products ? (
                        <div className="fraco">A carregar…</div>
                    ) : !visible.length ? (
                        <div className="vazio" style={{ gridColumn: '1/-1' }}>
                            {products.length ? 'Nenhum produto encontrado.' : `Ainda não há ${terms.products.toLowerCase()}.`}
                            {!products.length && manager && (
                                <div style={{ marginTop: 10 }}>
                                    <button className="bt pri" onClick={() => navigate('/products')}>
                                        Registar {terms.products.toLowerCase()}
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        visible.slice(0, MAX_CARDS).map((p) => {
                            const disp = available(p);
                            const icon = p.icon || iconCategory(p.category_id);
                            const color = p.category_color || '#64748b';
                            return (
                                <button key={p.id} className="cp" disabled={disp <= 0} onClick={() => clickProduct(p)}>
                                    {/* a foto / ícone enche a parte de cima do cartão: o vendedor reconhece o produto pela imagem;
                                    sem ícone, as iniciais na cor da categoria */}
                                    <span
                                        className={`cp-icone${icon && isPhoto(icon) ? ' foto' : ''}`}
                                        style={icon && isPhoto(icon) ? undefined : { background: `${color}1f` }}
                                    >
                                        {icon ? (
                                            <IconZoomable className="icone-cp" title={p.name} value={icon} />
                                        ) : (
                                            <span className="cp-iniciais" translate="no" style={{ color: color }}>
                                                {initials(p.name)}
                                            </span>
                                        )}
                                    </span>
                                    <span className="cp-corpo">
                                        <span className="cat" style={{ color: p.category_color || 'var(--texto3)' }}>
                                            {p.category || 'Sem categoria'}
                                        </span>
                                        <span className="nome">{p.name}</span>
                                        {type === 'farmacia' && (p.active_ingredient || p.dosage) && (
                                            <span className="fraco">
                                                {[p.active_ingredient, p.dosage, p.method].filter(Boolean).join(' · ')}
                                            </span>
                                        )}
                                        {type !== 'farmacia' && p.brand && <span className="fraco">{p.brand}</span>}
                                        <span className="preco num">
                                            {money(p.sale_price)} <small>/ {p.unidade}</small>
                                            {hasPack(p) && (
                                                <>
                                                    <br />
                                                    <small>
                                                        {money(packPrice(p))} / {p.embalagem} ({qty(p.pack_units)} {p.unidade})
                                                    </small>
                                                </>
                                            )}
                                        </span>
                                        <span className="info">
                                            <span>
                                                {p.track_stock
                                                    ? disp > 0
                                                        ? `Stock: ${qty(disp)} ${p.unidade}`
                                                        : 'Sem stock'
                                                    : 'Sem controlo de stock'}
                                            </span>
                                            {p.requires_prescription && (
                                                <span className="tag info" style={{ padding: '0 6px' }}>
                                                    Receita
                                                </span>
                                            )}
                                        </span>
                                        {p.next_expiry && <span className="fraco">Validade: {date(p.next_expiry)}</span>}
                                    </span>
                                </button>
                            );
                        })
                    )}
                    {visible.length > MAX_CARDS && (
                        <div className="fraco" style={{ gridColumn: '1/-1', textAlign: 'center' }}>
                            {`A mostrar ${MAX_CARDS} de ${visible.length}. Procure pelo nome ou código para ver os outros.`}
                        </div>
                    )}
                </div>
            </section>

            <aside className="carrinho">
                <div className="carrinho-cab pilha" style={{ gap: 8 }}>
                    <div className="linha entre">
                        <h2>Carrinho {quoteId && <span className="tag pri">{terms.quote.toLowerCase()}</span>}</h2>
                        {cart.length > 0 && (
                            <button className="bt p fantasma" onClick={clear}>
                                <X size={14} />
                                Limpar
                            </button>
                        )}
                    </div>
                    <ChooseCustomer customer={customer} change={chooseCustomer} />
                    {exchange && (
                        <Alert type="info">
                            <b>Troca</b> (devolução nº {exchange.number}): crédito de <b className="num">{money(exchange.credito)}</b>.
                            {total > 0 &&
                                (total >= exchange.credito ? (
                                    <>
                                        {' '}
                                        O cliente paga a diferença: <b className="num">{money(aPay)}</b>.
                                    </>
                                ) : (
                                    <>
                                        {' '}
                                        Sobram <b className="num">{money(exchange.credito - total)}</b>, que saem do caixa para o cliente.
                                    </>
                                ))}
                        </Alert>
                    )}
                </div>
                <div className="carrinho-linhas">
                    {!lines.length ? (
                        <div className="vazio fraco">
                            Toque num produto para o juntar.
                            <br />
                            {type === 'farmacia'
                                ? 'Pode vender a caixa inteira ou só alguns comprimidos.'
                                : type === 'ferragem'
                                  ? 'Pode vender ao kg / metro (com casas decimais) ou ao saco.'
                                  : 'Pode vender à unidade ou à caixa / fardo.'}
                        </div>
                    ) : (
                        lines.map((l) => (
                            <div className="cl" key={l.key}>
                                <div>
                                    <div className="nome">
                                        {(l.product.icon || iconCategory(l.product.category_id)) && (
                                            <>
                                                <IconZoomable
                                                    className="icone-mini"
                                                    title={l.product.name}
                                                    value={l.product.icon || iconCategory(l.product.category_id)}
                                                />{' '}
                                            </>
                                        )}
                                        {l.product.name}
                                    </div>
                                    <div className="det num">
                                        {money(l.price)} / {l.unidade}
                                        {l.wholesale && (
                                            <span className="tag ok" style={{ marginLeft: 6 }}>
                                                grosso
                                            </span>
                                        )}
                                        {l.mode === 'embalagem' && (
                                            <>
                                                {' '}
                                                · {qty(l.base)} {l.product.unidade}
                                            </>
                                        )}
                                    </div>
                                </div>
                                <div className="total num">{money(l.total)}</div>
                                <div className="controlos">
                                    <button
                                        className="bt p"
                                        onClick={() =>
                                            setCart((c) =>
                                                c.map((x) =>
                                                    x.key === l.key
                                                        ? {
                                                              ...x,
                                                              qty: Math.max(
                                                                  l.product.allow_fraction && l.mode === 'unidade' ? 0.001 : 1,
                                                                  +(x.qty - 1).toFixed(3),
                                                              ),
                                                          }
                                                        : x,
                                                ),
                                            )
                                        }
                                    >
                                        <Minus size={13} />
                                    </button>
                                    <input
                                        className="entrada qtd num"
                                        inputMode="decimal"
                                        value={String(l.qty).replace('.', ',')}
                                        onChange={(e) => {
                                            const n = Number(e.target.value.replace(',', '.'));
                                            if (!isNaN(n) && n >= 0) setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: n } : x)));
                                        }}
                                    />
                                    <button className="bt p" onClick={() => add(l.product, l.mode, 1)}>
                                        <Plus size={13} />
                                    </button>
                                    <span className="fraco">{l.unidade}</span>
                                    <span className="cresce" />
                                    <button
                                        className="bt p fantasma"
                                        title="Remover"
                                        onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}
                                    >
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
                <div className="carrinho-total">
                    {withoutStock.length > 0 && <Alert type="aviso">Stock insuficiente: {[...new Set(withoutStock)].join(', ')}</Alert>}
                    {needsPrescription && (
                        <div className="pilha" style={{ gap: 6 }}>
                            <div className="linha fraco">
                                <Stethoscope size={14} /> Há medicamentos sujeitos a receita médica
                            </div>
                            <div className="grade g2" style={{ gap: 6 }}>
                                <Entry
                                    placeholder="Nº da receita *"
                                    value={prescription.number}
                                    onChange={(e) => setPrescription({ ...prescription, number: e.target.value })}
                                />
                                <Entry
                                    placeholder="Médico"
                                    value={prescription.doctor}
                                    onChange={(e) => setPrescription({ ...prescription, doctor: e.target.value })}
                                />
                            </div>
                        </div>
                    )}
                    <div className="linha entre">
                        <span className="mudo">Subtotal</span>
                        <span className="num">{money(subtotal)}</span>
                    </div>
                    <div className="linha entre">
                        <span className="mudo">Desconto</span>
                        <Entry
                            className="num"
                            style={{ width: 120, textAlign: 'right' }}
                            inputMode="decimal"
                            placeholder="0,00"
                            value={discount}
                            onChange={(e) => setDiscount(e.target.value)}
                        />
                    </div>
                    <div className="carrinho-opcoes">
                        <span className="mudo">Tipo de compra</span>
                        <Segments
                            value={purchaseType}
                            change={setPurchaseType}
                            options={[
                                ['individual', TYPES_PURCHASE.individual],
                                ['empresa', TYPES_PURCHASE.empresa],
                            ]}
                        />
                    </div>
                    {receipt.iva > 0 && (
                        <div className="carrinho-opcoes">
                            <label className="interruptor" style={{ alignItems: 'center' }}>
                                <input type="checkbox" checked={withVat} onChange={(e) => setWithVat(e.target.checked)} />
                                <span>
                                    {receipt.vat_mode === 'acrescido' ? `Cobrar IVA (${receipt.iva}%)` : `IVA incluído (${receipt.iva}%)`}
                                </span>
                            </label>
                            <span className="num mudo">{withVat ? (iva.vat_added ? '+ ' : '') + money(iva.vat_amount) : 'sem IVA'}</span>
                        </div>
                    )}
                    <div className="grande">
                        <span>Total{iva.vat_added ? ' com IVA' : ''}</span>
                        <b className="num">{money(total)}</b>
                    </div>
                    <div className="linha" style={{ gap: 6 }}>
                        <button
                            className="bt p cresce"
                            disabled={!cart.length}
                            onClick={simulateQuote}
                            title="Imprime o carrinho para o cliente ver os preços, sem gravar nada"
                        >
                            <Eye size={15} />
                            Simular {terms.quote.toLowerCase()}
                        </button>
                        <button
                            className="bt p cresce"
                            disabled={!cart.length}
                            onClick={() => setSavingQuote(true)}
                            title={`Guarda a ${terms.quote.toLowerCase()} (preço garantido pela validade) e imprime`}
                        >
                            <FileText size={15} />
                            Guardar {terms.quote.toLowerCase()}
                        </button>
                        <button
                            className="bt p"
                            disabled={!cart.length || withoutStock.length > 0}
                            onClick={() => setReserve(true)}
                            title="Reservar (o cliente paga um sinal)"
                        >
                            <CalendarCheck size={15} />
                        </button>
                    </div>
                    <div className="linha carrinho-pagar">
                        <button
                            className="bt pri g cresce"
                            disabled={
                                !cart.length ||
                                withoutStock.length > 0 ||
                                (needsPrescription && !prescription.number.trim()) ||
                                cart.some((l) => !(l.qty > 0))
                            }
                            onClick={() => (exchange && aPay <= 0 ? void registerSale([], '') : setPay(true))}
                        >
                            {exchange ? (aPay > 0 ? `Pagar a diferença ${money(aPay)}` : 'Concluir a troca') : `Pagar ${money(total)}`}
                        </button>
                    </div>
                </div>
            </aside>

            {choose && (
                <ChooseQuantity
                    product={choose}
                    close={() => setChoose(null)}
                    add={(m, n) => {
                        add(choose, m, n);
                        setChoose(null);
                    }}
                />
            )}
            {pay && (
                <PaySale
                    total={aPay}
                    customer={customer}
                    prazo={company.config.credit_term}
                    close={() => setPay(false)}
                    confirm={registerSale}
                />
            )}
            {savingQuote && (
                <SavingQuote
                    customer={customer}
                    total={total}
                    purchaseType={purchaseType}
                    withVat={withVat && iva.vat_rate > 0}
                    close={() => setSavingQuote(false)}
                    save={saveQuote}
                />
            )}
            {openCashRegister && (
                <OpenCashRegisterQuick
                    close={() => setOpenCashRegister(null)}
                    aberto={() => {
                        const f = openCashRegister;
                        setOpenCashRegister(null);
                        f();
                    }}
                />
            )}
            {reserve && (
                <ReserveCart
                    customer={customer}
                    total={total}
                    close={() => setReserve(false)}
                    items={cart.map((l) => ({ product_id: l.product.id, mode: l.mode, qty: l.qty }))}
                    done={() => {
                        setReserve(false);
                        clear();
                        reload();
                        alert_listeners('Reserva guardada. Os produtos ficaram separados.');
                        navigate('/reservations');
                    }}
                    handleError={handleError}
                />
            )}
            {quoteSaved && (
                <Modal
                    title={`${terms.quote} nº ${quoteSaved.number} guardada`}
                    size="estreito"
                    close={() => setQuoteSaved(null)}
                    rodape={
                        <>
                            <button
                                className="bt"
                                onClick={() => {
                                    setQuoteSaved(null);
                                    navigate('/quotes');
                                }}
                            >
                                Ver {terms.quotes.toLowerCase()}
                            </button>
                            <button className="bt pri" autoFocus onClick={() => printQuote(quoteSaved, company)}>
                                <Printer size={16} />
                                Imprimir
                            </button>
                        </>
                    }
                >
                    <div className="pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                        <CheckCircle2 size={44} color="var(--ok)" />
                        <div>
                            <b>{quoteSaved.customer_name}</b> · {money(quoteSaved.total)}
                        </div>
                        <div className="fraco">
                            Preço garantido até {date(quoteSaved.expiry)}. Quando o cliente decidir, abra-a em {terms.quotes} e carregue em
                            «Vender».
                        </div>
                    </div>
                </Modal>
            )}
            {completed && (
                <Modal
                    title="Venda concluída"
                    size="estreito"
                    close={() => setCompleted(null)}
                    rodape={
                        <>
                            <button className="bt" onClick={() => printReceipt(completed, company)}>
                                <Printer size={16} />
                                Imprimir recibo
                            </button>
                            <button className="bt pri" autoFocus onClick={() => setCompleted(null)}>
                                Nova venda
                            </button>
                        </>
                    }
                >
                    <div className="pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                        <CheckCircle2 size={44} color="var(--ok)" />
                        <div>
                            <b>Venda nº {completed.number}</b> · {money(completed.total)}
                        </div>
                        {completed.change_due > 0 && (
                            <div className="troco" style={{ width: '100%' }}>
                                Dê de troco ao cliente<b className="num">{money(completed.change_due)}</b>
                            </div>
                        )}
                        {completed.credit_due_date && (
                            <div className="alerta aviso" style={{ width: '100%' }}>
                                Crédito a pagar até {date(completed.credit_due_date)}
                            </div>
                        )}
                    </div>
                </Modal>
            )}
        </div>
    );
}

/** Guardar a cotação / proforma: nome do cliente (ou da obra) e até quando é válida (o preço fica garantido até essa data). */
function SavingQuote({
    customer,
    total,
    purchaseType,
    withVat,
    close,
    save,
}: {
    customer: Customer | null;
    total: number;
    purchaseType: PurchaseType;
    withVat: boolean;
    close: () => void;
    save: (name: string, expiry: string) => Promise<void>;
}) {
    const { company, terms } = useSession();
    const today = todayIso();
    const [name, setName] = useState(customer?.name || '');
    const [expiry, setExpiry] = useState(todayMoreIso(company.config.quote_validity));
    const [aSave, setASave] = useState(false);
    const days = Math.round((new Date(expiry + 'T00:00:00').getTime() - new Date(today + 'T00:00:00').getTime()) / 864e5);
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(expiry) && expiry >= today;
    const ir = async () => {
        if (!name.trim() || !valid) return;
        setASave(true);
        await save(name.trim(), expiry);
        setASave(false);
    };
    const t = terms.quote.toLowerCase();
    return (
        <Modal
            title={`Guardar ${t} · ${money(total)}`}
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={!name.trim() || !valid || aSave}>
                        <FileText size={16} />
                        {aSave ? 'A guardar…' : `Guardar ${t}`}
                    </button>
                </>
            }
        >
            <div className="pilha">
                <Field label="Cliente ou obra" required>
                    <Entry
                        autoFocus={!customer}
                        disabled={!!customer}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Nome do cliente ou da obra"
                    />
                </Field>
                <Field
                    label="Válida até"
                    required
                    erro={!valid ? 'A data não pode ser antes de hoje.' : undefined}
                    help={valid ? (days === 0 ? 'Válida só hoje' : `${days} dia(s) · o preço fica garantido até esta data`) : undefined}
                >
                    <Entry type="date" autoFocus={!!customer} min={today} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
                </Field>
                <div className="linha quebra" style={{ gap: 6 }}>
                    {[7, 15, 30, 60].map((d) => (
                        <button type="button" key={d} className="bt p" onClick={() => setExpiry(todayMoreIso(d))}>
                            {d} dias
                        </button>
                    ))}
                </div>
                <div className="fraco">
                    Tipo de compra: <b>{TYPES_PURCHASE[purchaseType]}</b> · {withVat ? <b>com IVA</b> : 'sem IVA'} (pode mudar no carrinho)
                </div>
            </div>
        </Modal>
    );
}

/** Escolher como vender: por unidade (kg, comprimido…) ou embalagem (saco, caixa…), e quanto. */
function ChooseQuantity({ product: p, close, add }: { product: Product; close: () => void; add: (m: Mode, n: number) => void }) {
    const { type } = useSession();
    const [mode, setMode] = useState<Mode>(hasPack(p) && type === 'farmacia' ? 'embalagem' : 'unidade');
    const [value, setValue] = useState('1');
    const n = Number(value.replace(',', '.'));
    const decimals = mode === 'unidade' && p.allow_fraction;
    const valid = n > 0 && (decimals || Number.isInteger(n));
    const l = valid ? line(p, mode, n) : null;
    const quick = mode === 'embalagem' ? [1, 2, 3, 5, 10] : decimals ? [0.5, 1, 2.5, 5, 10, 25] : [1, 2, 5, 10, 20, 30];
    const disp = available(p);
    const exceeds = l && l.base > disp + 1e-9;

    return (
        <Modal
            title={p.name}
            size="estreito"
            close={close}
            onSubmit={() => valid && !exceeds && add(mode, n)}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={!valid || !!exceeds}>
                        Juntar {l ? money(l.total) : ''}
                    </button>
                </>
            }
        >
            <div className="pilha">
                {p.icon && isPhoto(p.icon) && (
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                        <IconZoomable value={p.icon} title={p.name} className="icone-grande" />
                    </div>
                )}
                {hasPack(p) && (
                    <Segments
                        value={mode}
                        change={(m) => {
                            setMode(m);
                            setValue('1');
                        }}
                        options={[
                            ['unidade', `Por ${p.unidade} · ${money(p.sale_price)}`],
                            ['embalagem', `Por ${p.embalagem} · ${money(packPrice(p))}`],
                        ]}
                    />
                )}
                <Field
                    label={`Quantidade (${mode === 'embalagem' ? p.embalagem : p.unidade})`}
                    erro={
                        !valid && value
                            ? decimals
                                ? 'Quantidade inválida.'
                                : 'Só números inteiros.'
                            : exceeds
                              ? `Só há ${qty(disp)} ${p.unidade} disponíveis.`
                              : undefined
                    }
                    help={
                        mode === 'embalagem'
                            ? `Cada ${p.embalagem} tem ${qty(p.pack_units)} ${p.unidade}`
                            : decimals
                              ? 'Pode usar casas decimais (ex.: 2,5)'
                              : undefined
                    }
                >
                    <Entry
                        autoFocus
                        inputMode="decimal"
                        className="num"
                        style={{ fontSize: 20, textAlign: 'center' }}
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        onFocus={(e) => e.target.select()}
                    />
                </Field>
                <div className="linha quebra" style={{ gap: 6 }}>
                    {quick.map((r) => (
                        <button type="button" key={r} className="bt p" onClick={() => setValue(String(r).replace('.', ','))}>
                            {qty(r)}
                        </button>
                    ))}
                </div>
                {l && (
                    <div className="alerta info num">
                        {qtyUnit(n, l.unidade)} × {money(l.price)} = <b>&nbsp;{money(l.total)}</b>
                        {l.wholesale && (
                            <span className="tag ok" style={{ marginLeft: 6 }}>
                                preço de grosso
                            </span>
                        )}
                    </div>
                )}
                {p.wholesale_price > 0 && mode === 'unidade' && !l?.wholesale && (
                    <div className="fraco">
                        A partir de {qty(p.wholesale_qty)} {p.unidade}: {money(p.wholesale_price)} / {p.unidade}
                    </div>
                )}
            </div>
        </Modal>
    );
}

function ChooseCustomer({ customer, change }: { customer: Customer | null; change: (c: Customer | null) => void }) {
    const [q, setQ] = useState('');
    const [list, setList] = useState<Customer[]>([]);
    const [new_one, setNewOne] = useState(false);
    useEffect(() => {
        if (q.trim().length < 2) {
            setList([]);
            return;
        }
        const t = setTimeout(
            () =>
                api
                    .get<Customer[]>('/customers?q=' + encodeURIComponent(q))
                    .then((l) => setList(l.slice(0, 6)))
                    .catch(() => undefined),
            250,
        );
        return () => clearTimeout(t);
    }, [q]);

    if (customer)
        return (
            <div className="linha entre alerta info" style={{ padding: '7px 10px' }}>
                <span>
                    <b>{customer.name}</b> <span className="fraco">· {phonePretty(customer.phone)}</span>
                </span>
                <button className="bt p fantasma" onClick={() => change(null)}>
                    <X size={14} />
                </button>
            </div>
        );
    return (
        <div style={{ position: 'relative' }}>
            <div className="linha" style={{ gap: 6 }}>
                <SearchBox value={q} change={setQ} placeholder="Cliente (opcional): nome ou telefone" />
                <button className="bt" title="Novo cliente" onClick={() => setNewOne(true)}>
                    <UserPlus size={16} />
                </button>
            </div>
            {list.length > 0 && (
                <div className="cartao" style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, top: 42, padding: 4 }}>
                    {list.map((c) => (
                        <button
                            key={c.id}
                            className="bt fantasma bloco"
                            style={{ justifyContent: 'space-between' }}
                            onClick={() => {
                                change(c);
                                setQ('');
                            }}
                        >
                            <span>{c.name}</span>
                            <span className="fraco">{phonePretty(c.phone)}</span>
                        </button>
                    ))}
                </div>
            )}
            {new_one && (
                <FormCustomer
                    customer={null}
                    nameInitial={/\d/.test(q) ? '' : q}
                    close={() => setNewOne(false)}
                    saved={(c) => {
                        change(c);
                        setNewOne(false);
                        setQ('');
                    }}
                />
            )}
        </div>
    );
}

export function PaySale({
    total,
    close,
    confirm,
    customer,
    prazo: term,
}: {
    total: number;
    close: () => void;
    confirm: (p: Payment[], due_date: string) => Promise<void>;
    customer: Customer | null;
    prazo: number;
}) {
    const [due_date, setDueDate] = useState(todayMoreIso(term));
    const methods: Record<string, string> = { ...METHODS, ...(customer ? { credito: 'Crédito' } : {}) };
    const [pays, setPays] = useState<Payment[]>([{ method: 'numerario', value: total.toFixed(2).replace('.', ',') }]);
    const [aSend, setASend] = useState(false);
    const values = pays.map((p) => Number(p.value.replace(',', '.')) || 0);
    const paid = values.reduce((a, b) => a + b, 0);
    const missing = Math.max(0, Math.round((total - paid) * 100) / 100);
    const change_due = Math.max(0, Math.round((paid - total) * 100) / 100);
    const cash = pays.reduce((t, p, i) => t + (p.method === 'numerario' ? values[i] : 0), 0);
    const changeDueInvalid = change_due > cash + 1e-9;
    const notes = [50, 100, 200, 500, 1000].filter((n) => n >= total).slice(0, 4);

    const ir = async () => {
        if (missing > 0 || changeDueInvalid) return;
        setASend(true);
        await confirm(
            pays.filter((_, i) => values[i] > 0),
            pays.some((p) => p.method === 'credito') ? due_date : '',
        );
        setASend(false);
    };

    return (
        <Modal
            title={`Pagamento · ${money(total)}`}
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Voltar
                    </button>
                    <button className="bt ok g" disabled={missing > 0 || changeDueInvalid || aSend}>
                        {aSend ? 'A registar…' : 'Confirmar pagamento'}
                    </button>
                </>
            }
        >
            <div className="pilha">
                {pays.map((p, i) => (
                    <div
                        key={i}
                        className="pilha"
                        style={{ gap: 8, paddingBottom: 10, borderBottom: pays.length > 1 ? '1px dashed var(--borda)' : 0 }}
                    >
                        <div className="formas">
                            {Object.entries(methods).map(([k, n]) => {
                                const I = ICONS[k];
                                return (
                                    <button
                                        type="button"
                                        key={k}
                                        className={p.method === k ? 'on' : ''}
                                        onClick={() => setPays(pays.map((x, j) => (j === i ? { ...x, method: k } : x)))}
                                    >
                                        <I size={18} />
                                        {n}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="linha">
                            <Field label={p.method === 'numerario' ? 'Valor entregue pelo cliente' : 'Valor'} className="cresce">
                                <Entry
                                    autoFocus={i === pays.length - 1}
                                    inputMode="decimal"
                                    className="num"
                                    style={{ fontSize: 18 }}
                                    value={p.value}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => setPays(pays.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                                />
                            </Field>
                            {pays.length > 1 && (
                                <button
                                    type="button"
                                    className="bt fantasma"
                                    style={{ marginTop: 20 }}
                                    onClick={() => setPays(pays.filter((_, j) => j !== i))}
                                >
                                    <Trash2 size={16} />
                                </button>
                            )}
                        </div>
                        {p.method === 'numerario' && pays.length === 1 && (
                            <div className="linha quebra" style={{ gap: 6 }}>
                                <button
                                    type="button"
                                    className="bt p"
                                    onClick={() => setPays([{ ...p, value: total.toFixed(2).replace('.', ',') }])}
                                >
                                    Valor certo
                                </button>
                                {notes.map((n) => (
                                    <button type="button" key={n} className="bt p" onClick={() => setPays([{ ...p, value: String(n) }])}>
                                        {money(n)}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                ))}
                {missing > 0 && (
                    <div className="linha entre">
                        <span style={{ color: 'var(--erro)' }}>
                            Falta pagar <b className="num">{money(missing)}</b>
                        </span>
                        <button
                            type="button"
                            className="bt p"
                            onClick={() => setPays([...pays, { method: 'mpesa', value: missing.toFixed(2).replace('.', ',') }])}
                        >
                            <Plus size={14} />
                            Pagar o resto noutra forma
                        </button>
                    </div>
                )}
                {pays.some((p) => p.method === 'credito') && (
                    <Field label={`Data em que ${customer?.name} paga o crédito`}>
                        <Entry type="date" value={due_date} onChange={(e) => setDueDate(e.target.value)} />
                    </Field>
                )}
                {!customer && <div className="fraco">Para vender a crédito, escolha primeiro o cliente.</div>}
                {changeDueInvalid && <Alert>Só se dá troco de numerário. Ajuste os valores.</Alert>}
                {change_due > 0 && !changeDueInvalid && (
                    <div className="troco">
                        Troco<b className="num">{money(change_due)}</b>
                    </div>
                )}
            </div>
        </Modal>
    );
}

/** Abrir o caixa sem sair do ecrã de venda. */
export function OpenCashRegisterQuick({ close, aberto: is_open }: { close: () => void; aberto: () => void }) {
    const showError = useError();
    const [background, setBackground] = useState('');
    const ir = async () => {
        try {
            await api.post('/cash-register/open', { background: Number(background.replace(',', '.')) || 0 });
            is_open();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title="O caixa está fechado"
            size="estreito"
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri">
                        <Unlock size={16} />
                        Abrir caixa e continuar
                    </button>
                </>
            }
        >
            <Field label="Fundo de caixa (numerário para trocos)" help="Pode ser 0">
                <Entry
                    autoFocus
                    inputMode="decimal"
                    className="num"
                    value={background}
                    onChange={(e) => setBackground(e.target.value)}
                    placeholder="0,00"
                />
            </Field>
        </Modal>
    );
}

/** Reservar o que está no carrinho: o cliente paga um sinal e os produtos ficam separados até à data limite. */
function ReserveCart({
    customer,
    total,
    items,
    close,
    done,
    handleError,
}: {
    customer: Customer | null;
    total: number;
    items: any[];
    close: () => void;
    done: () => void;
    handleError: (e: unknown, repeat: () => void) => void;
}) {
    const { company } = useSession();
    const [d, setD] = useState({
        customer_name: customer?.name || '',
        phone: customer?.phone || '',
        sinal: '',
        deposit_method: 'numerario',
        obs: '',
        expiry: todayMoreIso(company.config.reservation_validity),
    });
    const deposit = Number(d.sinal.replace(',', '.')) || 0;
    const ir = async () => {
        try {
            await api.post('/reservations', { ...d, sinal: deposit, customer_id: customer?.id ?? null, items });
            done();
        } catch (e) {
            handleError(e, ir);
        }
    };
    return (
        <Modal
            title={`Reservar · ${money(total)}`}
            close={close}
            onSubmit={ir}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={!d.customer_name.trim() || deposit > total}>
                        Guardar reserva
                    </button>
                </>
            }
        >
            <div className="pilha">
                <div className="grade g2">
                    <Field label="Cliente" required>
                        <Entry
                            autoFocus={!customer}
                            disabled={!!customer}
                            value={d.customer_name}
                            onChange={(e) => setD({ ...d, customer_name: e.target.value })}
                        />
                    </Field>
                    <Field label="Telefone (para avisar)">
                        <Entry disabled={!!customer} value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} />
                    </Field>
                    <Field label="Levantar até">
                        <Entry type="date" value={d.expiry} onChange={(e) => setD({ ...d, expiry: e.target.value })} />
                    </Field>
                    <Field
                        label="Sinal pago agora"
                        help={deposit > 0 ? `Falta pagar ${money(total - deposit)} no levantamento` : 'Pode ser 0'}
                    >
                        <Entry
                            autoFocus={!!customer}
                            inputMode="decimal"
                            value={d.sinal}
                            onChange={(e) => setD({ ...d, sinal: e.target.value })}
                        />
                    </Field>
                </div>
                {deposit > 0 && (
                    <div className="formas">
                        {Object.entries(METHODS).map(([k, n]) => (
                            <button
                                type="button"
                                key={k}
                                className={d.deposit_method === k ? 'on' : ''}
                                onClick={() => setD({ ...d, deposit_method: k })}
                            >
                                {n}
                            </button>
                        ))}
                    </div>
                )}
                <Field label="Observações">
                    <Entry value={d.obs} onChange={(e) => setD({ ...d, obs: e.target.value })} />
                </Field>
            </div>
        </Modal>
    );
}
