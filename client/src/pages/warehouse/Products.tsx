// pages/armazem/Produtos.tsx — medicamentos (farmácia) ou materiais (ferragem). O formulário mostra só os campos do negócio.
import { useEffect, useState } from 'react';
import { Ban, Check, Edit3, FileSpreadsheet, PackagePlus, Plus, Power, X } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Choice, Toggle, Modal, SearchBox, Empty, ShowMore } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { packPrice, hasPack, type Product } from '@/shared/utils/prices';
import { date, isFood, money, qty } from '@/shared/utils/formatting';
import { R, validate } from '@/shared/utils/validation';
import { EntryStock } from './Stock';
import { ImportProducts } from './ImportProducts';
import Download from '@/shared/components/Download';
import { productIcon } from '@/shared/utils/product-icon';
import { productsReport } from '@/shared/utils/products-report';
import { ChooseIcon, IconZoomable } from '@/shared/components/Icons';

/** Linhas desenhadas de cada vez; ao deslizar aparecem as seguintes. */
const PAGE_LINES = 100;

export default function Products() {
    const { type, terms } = useSession();
    const [q, setQ] = useState('');
    const [cat, setCat] = useState('');
    const [low, setLow] = useState(false);
    const [inactive, setInactive] = useState(false);
    const [edit, setEdit] = useState<Product | 'novo' | null>(null);
    const [entry, setEntry] = useState<Product | null>(null);
    const [excel, setExcel] = useState(false);
    const [shown, setShown] = useState(PAGE_LINES);
    useEffect(() => setShown(PAGE_LINES), [q, cat, low, inactive]);
    const showError = useError();
    const alert_listeners = useWarning();
    const { data: categories, reload: reloadCategories } = useData<any[]>(() => api.get('/categories'), []);
    const { data, loading, reload } = useData<Product[]>(
        () => api.get('/products' + qs({ q, category: cat, low: low ? 1 : '', inactive: inactive ? 1 : '' })),
        [q, cat, low, inactive],
    );

    const flip = async (p: Product) => {
        try {
            await api.patch(`/products/${p.id}/active`, { active: !p.active });
            alert_listeners(p.active ? 'Desactivado.' : 'Reactivado.');
            reload();
        } catch (e) {
            showError(e);
        }
    };

    const sold_out = async (p: Product) => {
        try {
            await api.patch(`/products/${p.id}/available`, { available: !p.available });
            alert_listeners(p.available ? `${p.name}: esgotado hoje.` : `${p.name}: disponível.`);
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const rest = isFood(type);

    return (
        <>
            <Header
                title={terms.products}
                sub={
                    rest
                        ? 'Pratos e bebidas com ícone, descrição e preço. Clique no preço para o mudar; marque "esgotado" quando acabar.'
                        : type === 'farmacia'
                          ? 'Venda por caixa ou por comprimido, lotes com validade e medicamentos sujeitos a receita.'
                          : type === 'ferragem'
                            ? 'Venda ao kg, metro, saco ou unidade, com preço de grosso.'
                            : 'Venda à unidade, caixa ou fardo, com preço de grosso.'
                }
            >
                {/* baixa o que está na lista: tudo, ou só o que a pesquisa e os filtros mostram */}
                <Download disabled={!data?.length} load={() => productsReport(data || [], type, terms.products)} />
                <button className="bt" onClick={() => setExcel(true)}>
                    <FileSpreadsheet size={16} />
                    Carregar por Excel
                </button>
                <button className="bt pri" onClick={() => setEdit('novo')}>
                    <Plus size={16} />
                    {rest ? 'Novo prato / bebida' : `Novo ${terms.product.toLowerCase()}`}
                </button>
            </Header>
            <div className="linha quebra" style={{ marginBottom: 12 }}>
                <SearchBox
                    value={q}
                    change={setQ}
                    placeholder={type === 'farmacia' ? 'Nome, princípio activo, código…' : 'Nome, marca, código…'}
                />
                <Choice value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 220 }}>
                    <option value="">Todas as categorias</option>
                    {categories?.map((c) => (
                        <option key={c.id} value={c.id}>
                            {c.name}
                        </option>
                    ))}
                </Choice>
                <Toggle checked={low} change={setLow} label="Só stock baixo" />
                <Toggle checked={inactive} change={setInactive} label="Desactivados" />
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Nenhum produto." />
                ) : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead>
                                <tr>
                                    <th>{terms.product}</th>
                                    <th>Categoria</th>
                                    <th className="direita">Preço</th>
                                    <th className="direita">Stock</th>
                                    {type === 'farmacia' && <th>Próx. validade</th>}
                                    {type !== 'farmacia' && !isFood(type) && <th>Local</th>}
                                    <th className="direita">Custo médio</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {data.slice(0, shown).map((p) => {
                                    const icon = productIcon(p, type, categories?.find((c) => c.id === p.category_id)?.icon);
                                    const lowStock = p.track_stock && p.stock <= p.min_stock;
                                    return (
                                        <tr key={p.id} className={p.active ? '' : 'inativo'}>
                                            <td>
                                                <div className="linha" style={{ gap: 10, alignItems: 'flex-start' }}>
                                                    {icon && <IconZoomable value={icon} title={p.name} className="icone-prato" />}
                                                    <div>
                                                        <b>{p.name}</b>
                                                        {!p.available && (
                                                            <span className="tag erro" style={{ marginLeft: 6 }}>
                                                                Esgotado
                                                            </span>
                                                        )}
                                                        {p.description && (
                                                            <div className="fraco" style={{ maxWidth: 380 }}>
                                                                {p.description}
                                                            </div>
                                                        )}
                                                        <div className="fraco">
                                                            {[
                                                                p.code,
                                                                type === 'farmacia'
                                                                    ? [p.active_ingredient, p.dosage].filter(Boolean).join(' ')
                                                                    : p.brand,
                                                            ]
                                                                .filter(Boolean)
                                                                .join(' · ')}
                                                            {p.requires_prescription && (
                                                                <span className="tag info" style={{ marginLeft: 6 }}>
                                                                    Receita
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                {p.category ? (
                                                    <span className="linha" style={{ gap: 6 }}>
                                                        <span className="ponto" style={{ background: p.category_color! }} />
                                                        {p.category}
                                                    </span>
                                                ) : (
                                                    '—'
                                                )}
                                            </td>
                                            <td className="direita num">
                                                <PriceQuick product={p} changed={reload} />
                                                {hasPack(p) && (
                                                    <div className="fraco">
                                                        {money(packPrice(p))} /{p.embalagem} ({qty(p.pack_units)})
                                                    </div>
                                                )}
                                                {p.wholesale_price > 0 && (
                                                    <div className="fraco">
                                                        grosso {money(p.wholesale_price)} ≥ {qty(p.wholesale_qty)}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="direita num">
                                                {p.track_stock ? (
                                                    <span className={`tag ${p.stock <= 0 ? 'erro' : lowStock ? 'aviso' : 'ok'}`}>
                                                        {qty(p.stock)} {p.unidade}
                                                    </span>
                                                ) : (
                                                    <span className="fraco">—</span>
                                                )}
                                                {hasPack(p) && p.track_stock && (
                                                    <div className="fraco">
                                                        ≈ {qty(Math.floor(p.stock / p.pack_units))} {p.embalagem}s
                                                    </div>
                                                )}
                                                {p.track_batches && p.valid_stock !== null && Number(p.valid_stock) < p.stock && (
                                                    <div className="fraco" style={{ color: 'var(--erro)' }}>
                                                        válido: {qty(p.valid_stock)}
                                                    </div>
                                                )}
                                            </td>
                                            {type === 'farmacia' && (
                                                <td>
                                                    {p.track_batches ? (
                                                        p.next_expiry ? (
                                                            date(p.next_expiry)
                                                        ) : (
                                                            <span className="tag erro">sem lote válido</span>
                                                        )
                                                    ) : (
                                                        '—'
                                                    )}
                                                </td>
                                            )}
                                            {type !== 'farmacia' && !isFood(type) && <td>{p.location || '—'}</td>}
                                            <td className="direita num">{money(p.cost_price)}</td>
                                            <td className="direita">
                                                <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                                    {rest && p.active && (
                                                        <button
                                                            className={`bt p ${p.available ? '' : 'ok'}`}
                                                            title={p.available ? 'Marcar como esgotado hoje' : 'Voltou a haver'}
                                                            onClick={() => sold_out(p)}
                                                        >
                                                            {p.available ? (
                                                                <>
                                                                    <Ban size={14} />
                                                                    Esgotado
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <Check size={14} />
                                                                    Há
                                                                </>
                                                            )}
                                                        </button>
                                                    )}
                                                    {p.track_stock && p.active && (
                                                        <button className="bt p" title="Entrada de stock" onClick={() => setEntry(p)}>
                                                            <PackagePlus size={15} />
                                                            Stock
                                                        </button>
                                                    )}
                                                    <button className="bt p fantasma" title="Editar" onClick={() => setEdit(p)}>
                                                        <Edit3 size={15} />
                                                    </button>
                                                    <button
                                                        className="bt p fantasma"
                                                        title={p.active ? 'Desactivar' : 'Reactivar'}
                                                        onClick={() => flip(p)}
                                                    >
                                                        <Power size={15} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        <ShowMore shown={Math.min(shown, data.length)} total={data.length} more={() => setShown((n) => n + PAGE_LINES)} />
                    </div>
                )}
            </div>
            {edit && (
                <FormProduct
                    product={edit === 'novo' ? null : edit}
                    categories={categories || []}
                    openExcel={() => {
                        setEdit(null);
                        setExcel(true);
                    }}
                    close={() => setEdit(null)}
                    saved={() => {
                        setEdit(null);
                        reload();
                    }}
                />
            )}
            {excel && (
                <ImportProducts
                    categories={categories || []}
                    close={() => setExcel(false)}
                    saved={() => {
                        setExcel(false);
                        reload();
                        reloadCategories();
                    }}
                />
            )}
            {entry && (
                <EntryStock
                    product={entry}
                    close={() => setEntry(null)}
                    done={() => {
                        setEntry(null);
                        reload();
                    }}
                />
            )}
        </>
    );
}

/** Preço editável na própria tabela: clicar, escrever, Enter. */
function PriceQuick({ product: p, changed }: { product: Product; changed: () => void }) {
    const [edit, setEdit] = useState(false);
    const [value, setValue] = useState('');
    const alert_listeners = useWarning();
    const showError = useError();
    const open = () => {
        setValue(String(p.sale_price).replace('.', ','));
        setEdit(true);
    };
    const save = async () => {
        const n = Number(value.replace(',', '.'));
        if (!(n > 0)) {
            showError(new Error('O preço deve ser maior que zero.'));
            return;
        }
        try {
            await api.patch(`/products/${p.id}/price`, { sale_price: n });
            alert_listeners(`Novo preço de ${p.name}: ${money(n)}`);
            setEdit(false);
            changed();
        } catch (e) {
            showError(e);
        }
    };
    if (edit)
        return (
            <form
                className="linha"
                style={{ gap: 4, justifyContent: 'flex-end' }}
                onSubmit={(e) => {
                    e.preventDefault();
                    save();
                }}
            >
                <Entry
                    autoFocus
                    inputMode="decimal"
                    className="num"
                    style={{ width: 100, textAlign: 'right' }}
                    value={value}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => setValue(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') setEdit(false);
                    }}
                />
                <button className="bt p ok" title="Guardar">
                    <Check size={14} />
                </button>
                <button type="button" className="bt p fantasma" title="Cancelar" onClick={() => setEdit(false)}>
                    <X size={14} />
                </button>
            </form>
        );
    return (
        <button type="button" className="preco-editavel" title="Clique para mudar o preço" onClick={open}>
            {money(p.sale_price)}
            <span className="fraco"> /{p.unidade}</span> <Edit3 size={12} className="fraco" />
        </button>
    );
}

function FormProduct({
    product,
    categories,
    openExcel,
    close,
    saved,
}: {
    product: Product | null;
    categories: any[];
    openExcel: () => void;
    close: () => void;
    saved: () => void;
}) {
    const { type, terms, s } = useSession();
    const alert_listeners = useWarning();
    const [errorGeneral, setErrorGeneral] = useState('');
    const { data: suppliers } = useData<any[]>(() => api.get('/suppliers'), []);
    const n = (v: number | undefined) => (v ? String(v) : '');
    const f = useForm({
        name: product?.name || '',
        code: product?.code || '',
        barcode: product?.barcode || '',
        category_id: product?.category_id ? String(product.category_id) : '',
        supplier_id: product?.supplier_id ? String(product.supplier_id) : '',
        unidade: product?.unidade || (type === 'farmacia' ? 'comprimido' : isFood(type) ? 'prato' : 'un'),
        allow_fraction: product?.allow_fraction ?? false,
        icon: product?.icon || '',
        description: product?.description || '',
        available: product?.available ?? true,
        embalagem: product?.embalagem || '',
        pack_units: n(product?.pack_units),
        pack_price: n(product?.pack_price),
        sale_price: n(product?.sale_price),
        cost_price: n(product?.cost_price),
        wholesale_price: n(product?.wholesale_price),
        wholesale_qty: n(product?.wholesale_qty),
        min_stock: n(product?.min_stock),
        track_stock: product?.track_stock ?? !isFood(type),
        active_ingredient: product?.active_ingredient || '',
        dosage: product?.dosage || '',
        method: product?.method || '',
        requires_prescription: product?.requires_prescription ?? false,
        track_batches: product?.track_batches ?? type === 'farmacia',
        brand: product?.brand || '',
        location: product?.location || '',
        initial_stock: '',
        batch_initial: '',
        expiry_initial: '',
    });
    const v = f.v;
    const num = (x: string) => Number(String(x).replace(',', '.')) || 0;

    const save = () => {
        const rules: Record<string, any[]> = {
            name: [R.minimum(2, 'Escreva o nome.')],
            unidade: [R.required('Indique a unidade.')],
            sale_price: [R.positive('O preço de venda deve ser maior que zero.')],
        };
        if (v.embalagem) rules.pack_units = [R.positive(`Quantos ${v.unidade} tem cada ${v.embalagem}?`)];
        if (!product && v.track_batches && num(v.initial_stock) > 0) {
            rules.batch_initial = [R.required('Indique o lote.')];
            rules.expiry_initial = [R.required('Indique a validade.')];
        }
        const e = validate(v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        const body = {
            ...v,
            category_id: v.category_id || null,
            supplier_id: v.supplier_id || null,
            pack_units: num(v.pack_units),
            pack_price: num(v.pack_price),
            sale_price: num(v.sale_price),
            cost_price: num(v.cost_price),
            wholesale_price: num(v.wholesale_price),
            wholesale_qty: num(v.wholesale_qty),
            min_stock: num(v.min_stock),
            initial_stock: product ? 0 : num(v.initial_stock),
        };
        setErrorGeneral('');
        f.submit(
            async () => {
                if (product) await api.put(`/products/${product.id}`, body);
                else await api.post('/products', body);
                alert_listeners(product ? 'Guardado.' : `${terms.product} registado.`);
                saved();
            },
            (x: any) => setErrorGeneral(x.message),
        );
    };

    const margin =
        num(v.cost_price) > 0 && num(v.sale_price) > 0 ? ((num(v.sale_price) - num(v.cost_price)) / num(v.sale_price)) * 100 : null;
    const suggestionPack = num(v.sale_price) * num(v.pack_units);

    return (
        <Modal
            title={product ? `Editar ${terms.product.toLowerCase()}` : `Novo ${terms.product.toLowerCase()}`}
            size="largo"
            close={close}
            onSubmit={save}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={f.aSave}>
                        {f.aSave ? 'A guardar…' : 'Guardar'}
                    </button>
                </>
            }
        >
            <div className="pilha">
                {errorGeneral && <Alert>{errorGeneral}</Alert>}
                {!product && (
                    <div className="linha quebra fraco">
                        <span>Tem muitos produtos para registar?</span>
                        <button type="button" className="bt p" onClick={openExcel}>
                            <FileSpreadsheet size={15} />
                            <span>Carregar por Excel</span>
                        </button>
                    </div>
                )}
                <div className="linha" style={{ gap: 14, alignItems: 'flex-start' }}>
                    <div className="campo">
                        <span>Ícone</span>
                        <ChooseIcon value={v.icon} change={(x) => f.change('icon', x)} size={58} />
                    </div>
                    <Field
                        label={isFood(type) ? 'Descrição (aparece no cardápio do cliente)' : 'Descrição (opcional)'}
                        className="cresce"
                        erro={f.errors.description}
                    >
                        <textarea
                            className="entrada"
                            rows={2}
                            maxLength={300}
                            value={v.description}
                            onChange={(e) => f.change('description', e.target.value)}
                            placeholder={isFood(type) ? 'Ex.: Meio frango grelhado com batata frita e salada' : ''}
                        />
                    </Field>
                    {isFood(type) && (
                        <div style={{ paddingTop: 22 }}>
                            <Toggle checked={!v.available} change={(x) => f.change('available', !x)} label="Esgotado hoje" />
                        </div>
                    )}
                </div>
                <div className="grade g3">
                    <Field label="Nome" required erro={f.errors.name} className="">
                        <Entry
                            autoFocus
                            value={v.name}
                            onChange={(e) => f.change('name', e.target.value)}
                            placeholder={
                                type === 'farmacia'
                                    ? 'Ex.: Paracetamol 500mg'
                                    : type === 'ferragem'
                                      ? 'Ex.: Cimento Portland 42.5'
                                      : isFood(type)
                                        ? 'Ex.: Frango grelhado'
                                        : 'Ex.: Óleo alimentar 1L'
                            }
                        />
                    </Field>
                    <Field label="Categoria" erro={f.errors.category_id}>
                        <Choice value={v.category_id} onChange={(e) => f.change('category_id', e.target.value)}>
                            <option value="">— sem categoria —</option>
                            {categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                    {c.name}
                                </option>
                            ))}
                        </Choice>
                    </Field>
                    <Field label="Fornecedor habitual">
                        <Choice value={v.supplier_id} onChange={(e) => f.change('supplier_id', e.target.value)}>
                            <option value="">—</option>
                            {suppliers
                                ?.filter((x) => x.active)
                                .map((x) => (
                                    <option key={x.id} value={x.id}>
                                        {x.name}
                                    </option>
                                ))}
                        </Choice>
                    </Field>
                    <Field label="Código interno" erro={f.errors.code}>
                        <Entry value={v.code} onChange={(e) => f.change('code', e.target.value)} />
                    </Field>
                    <Field label="Código de barras" erro={f.errors.barcode}>
                        <Entry value={v.barcode} onChange={(e) => f.change('barcode', e.target.value)} />
                    </Field>
                    {type !== 'farmacia' ? (
                        <Field label="Marca">
                            <Entry value={v.brand} onChange={(e) => f.change('brand', e.target.value)} />
                        </Field>
                    ) : (
                        <Field label="Princípio activo">
                            <Entry
                                value={v.active_ingredient}
                                onChange={(e) => f.change('active_ingredient', e.target.value)}
                                placeholder="Ex.: Paracetamol"
                            />
                        </Field>
                    )}
                    {type === 'farmacia' && (
                        <>
                            <Field label="Dosagem">
                                <Entry
                                    value={v.dosage}
                                    onChange={(e) => f.change('dosage', e.target.value)}
                                    placeholder="500mg, 250mg/5ml"
                                />
                            </Field>
                            <Field label="Forma farmacêutica">
                                <Entry
                                    list="methods"
                                    value={v.method}
                                    onChange={(e) => f.change('method', e.target.value)}
                                    placeholder="Comprimido, xarope…"
                                />
                                <datalist id="methods">
                                    {[
                                        'Comprimido',
                                        'Cápsula',
                                        'Xarope',
                                        'Suspensão',
                                        'Pomada',
                                        'Creme',
                                        'Gotas',
                                        'Injectável',
                                        'Saqueta',
                                    ].map((x) => (
                                        <option key={x} value={x} />
                                    ))}
                                </datalist>
                            </Field>
                        </>
                    )}
                    {type !== 'farmacia' && (
                        <Field label="Localização" help="Corredor / prateleira">
                            <Entry value={v.location} onChange={(e) => f.change('location', e.target.value)} />
                        </Field>
                    )}
                </div>

                <div className="secao">Como se vende</div>
                <div className="grade g4">
                    <Field label="Unidade base" required erro={f.errors.unidade} help="O stock conta-se nesta unidade">
                        <Entry list="units" value={v.unidade} onChange={(e) => f.change('unidade', e.target.value)} />
                        <datalist id="units">
                            {s.units.base.map((u) => (
                                <option key={u} value={u} />
                            ))}
                        </datalist>
                    </Field>
                    <Field label={`Preço por ${v.unidade || 'unidade'}`} required erro={f.errors.sale_price}>
                        <Entry inputMode="decimal" value={v.sale_price} onChange={(e) => f.change('sale_price', e.target.value)} />
                    </Field>
                    <Field
                        label={`Custo por ${v.unidade || 'unidade'}`}
                        erro={f.errors.cost_price}
                        help={margin !== null ? `Margem ${margin.toFixed(1)}%` : 'Para calcular o lucro'}
                    >
                        <Entry inputMode="decimal" value={v.cost_price} onChange={(e) => f.change('cost_price', e.target.value)} />
                    </Field>
                    <div style={{ paddingTop: 22 }}>
                        <Toggle
                            checked={v.allow_fraction}
                            change={(x) => f.change('allow_fraction', x)}
                            label="Aceita casas decimais"
                            help="Ex.: 2,5 kg, 1,75 m"
                        />
                    </div>
                </div>
                <div className="grade g4">
                    <Field
                        label="Embalagem (opcional)"
                        erro={f.errors.embalagem}
                        help={type === 'farmacia' ? 'Ex.: caixa' : type === 'ferragem' ? 'Ex.: saco, rolo' : 'Ex.: caixa, fardo'}
                    >
                        <Entry list="packs" value={v.embalagem} onChange={(e) => f.change('embalagem', e.target.value)} />
                        <datalist id="packs">
                            {s.units.packs.map((u) => (
                                <option key={u} value={u} />
                            ))}
                        </datalist>
                    </Field>
                    <Field label={`${v.unidade || 'Unidades'} por ${v.embalagem || 'embalagem'}`} erro={f.errors.pack_units}>
                        <Entry
                            inputMode="decimal"
                            disabled={!v.embalagem}
                            value={v.pack_units}
                            onChange={(e) => f.change('pack_units', e.target.value)}
                            placeholder={type === 'farmacia' ? '20' : type === 'ferragem' ? '50' : '12'}
                        />
                    </Field>
                    <Field
                        label={`Preço por ${v.embalagem || 'embalagem'}`}
                        erro={f.errors.pack_price}
                        help={suggestionPack > 0 ? `Vazio = ${money(suggestionPack)}` : undefined}
                    >
                        <Entry
                            inputMode="decimal"
                            disabled={!v.embalagem}
                            value={v.pack_price}
                            onChange={(e) => f.change('pack_price', e.target.value)}
                        />
                    </Field>
                    <span />
                    {type !== 'farmacia' && !isFood(type) && (
                        <>
                            <Field label="Preço de grosso" erro={f.errors.wholesale_price} help={`Por ${v.unidade}`}>
                                <Entry
                                    inputMode="decimal"
                                    value={v.wholesale_price}
                                    onChange={(e) => f.change('wholesale_price', e.target.value)}
                                />
                            </Field>
                            <Field label="A partir de" erro={f.errors.wholesale_qty} help={v.unidade}>
                                <Entry
                                    inputMode="decimal"
                                    value={v.wholesale_qty}
                                    onChange={(e) => f.change('wholesale_qty', e.target.value)}
                                />
                            </Field>
                        </>
                    )}
                </div>

                <div className="secao">Stock</div>
                <div className="grade g4">
                    <div>
                        <Toggle
                            checked={v.track_stock}
                            change={(x) => f.change('track_stock', x)}
                            label="Controlar stock"
                            help={isFood(type) ? 'Bebidas e produtos comprados: sim. Pratos feitos na cozinha: não.' : undefined}
                        />
                    </div>
                    {type === 'farmacia' && (
                        <>
                            <div>
                                <Toggle
                                    checked={v.track_batches}
                                    change={(x) => f.change('track_batches', x)}
                                    label="Lotes e validade"
                                    help="Vende primeiro o que expira primeiro"
                                />
                            </div>
                            <div>
                                <Toggle
                                    checked={v.requires_prescription}
                                    change={(x) => f.change('requires_prescription', x)}
                                    label="Exige receita médica"
                                />
                            </div>
                        </>
                    )}
                    {v.track_stock && (
                        <Field label={`Stock mínimo (${v.unidade})`} help="Avisa quando chegar aqui">
                            <Entry inputMode="decimal" value={v.min_stock} onChange={(e) => f.change('min_stock', e.target.value)} />
                        </Field>
                    )}
                </div>
                {!product && v.track_stock && (
                    <div className="grade g3">
                        <Field label={`Stock inicial (${v.unidade})`} erro={f.errors.initial_stock}>
                            <Entry
                                inputMode="decimal"
                                value={v.initial_stock}
                                onChange={(e) => f.change('initial_stock', e.target.value)}
                                placeholder="0"
                            />
                        </Field>
                        {type === 'farmacia' && v.track_batches && (
                            <>
                                <Field label="Lote" erro={f.errors.batch_initial}>
                                    <Entry
                                        value={v.batch_initial}
                                        onChange={(e) => f.change('batch_initial', e.target.value.toUpperCase())}
                                    />
                                </Field>
                                <Field label="Validade" erro={f.errors.expiry_initial}>
                                    <Entry
                                        type="date"
                                        value={v.expiry_initial}
                                        onChange={(e) => f.change('expiry_initial', e.target.value)}
                                    />
                                </Field>
                            </>
                        )}
                    </div>
                )}
            </div>
        </Modal>
    );
}
