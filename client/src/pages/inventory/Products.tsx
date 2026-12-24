// pages/inventory/Products.tsx — medicines (pharmacy) or materials (hardware). The form only shows the fields of the business.
import { useState } from 'react';
import { Ban, Check, Edit3, FileSpreadsheet, PackagePlus, Plus, Power, X } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Choice, Switch, Modal, SearchBox, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData, useForm } from '@/shared/hooks';
import { packPrice, hasPack, type Product } from '@/shared/utils/prices';
import { date, money, qty } from '@/shared/utils/format';
import { R, validate } from '@/shared/utils/validation';
import { StockEntry } from './Stock';
import { ImportProducts } from './ImportProducts';
import Download from '@/shared/components/Download';
import { productsReport } from '@/shared/utils/products-report';
import { ChooseIcon, Icon, ZoomableIcon } from '@/shared/components/Icons';

/** Lines drawn at once (the search looks in every product). */
const MAX_LINES = 300;

export default function Products() {
    const { type, terms } = useSession();
    const [q, setQ] = useState('');
    const [cat, setCat] = useState('');
    const [low, setLow] = useState(false);
    const [inactive, setInactive] = useState(false);
    const [edit, setEdit] = useState<Product | 'novo' | null>(null);
    const [entry, setEntry] = useState<Product | null>(null);
    const showError = useError();
    const notify = useNotice();
    const [excel, setExcel] = useState(false);
    const { data: categories, reload: reloadCategories } = useData<any[]>(() => api.get('/categories'), []);
    const { data, loading, reload } = useData<Product[]>(
        () => api.get('/products' + qs({ q, category: cat, low: low ? 1 : '', inactive: inactive ? 1 : '' })), [q, cat, low, inactive]);

    const toggle = async (p: Product) => {
        try { await api.patch(`/products/${p.id}/active`, { active: !p.active }); notify(p.active ? 'Desactivado.' : 'Reactivado.'); reload(); }
        catch (e) { showError(e); }
    };

    const outOfStock = async (p: Product) => {
        try { await api.patch(`/products/${p.id}/available`, { available: !p.available }); notify(p.available ? `${p.name}: esgotado hoje.` : `${p.name}: disponível.`); reload(); }
        catch (e) { showError(e); }
    };
    const rest = type === 'restaurant';

    return (
        <>
            <Header title={terms.products}
                sub={rest ? 'Pratos e bebidas com ícone, descrição e preço. Clique no preço para o mudar; marque "esgotado" quando acabar.' : type === 'pharmacy' ? 'Venda por caixa ou por comprimido, lotes com validade e medicamentos sujeitos a receita.' : type === 'hardware' ? 'Venda ao kg, metro, saco ou unidade, com preço de grosso.' : 'Venda à unidade, caixa ou fardo, com preço de grosso.'}>
                {/* downloads what the list shows: everything, or only what the search and filters leave */}
                <Download disabled={!data?.length} load={() => productsReport(data || [], type, terms.products)} />
                <button className="bt" onClick={() => setExcel(true)}><FileSpreadsheet size={16} />Carregar por Excel</button>
                <button className="bt pri" onClick={() => setEdit('novo')}><Plus size={16} />{rest ? 'Novo prato / bebida' : `Novo ${terms.product.toLowerCase()}`}</button>
            </Header>
            <div className="linha quebra" style={{ marginBottom: 12 }}>
                <SearchBox value={q} onChange={setQ} placeholder={type === 'pharmacy' ? 'Nome, princípio activo, código…' : 'Nome, marca, código…'} />
                <Choice value={cat} onChange={(e) => setCat(e.target.value)} style={{ width: 220 }}>
                    <option value="">Todas as categorias</option>
                    {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Choice>
                <Switch checked={low} onChange={setLow} label="Só stock baixo" />
                <Switch checked={inactive} onChange={setInactive} label="Desactivados" />
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Nenhum produto." /> : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead><tr>
                                <th>{terms.product}</th><th>Categoria</th><th className="direita">Preço</th>
                                <th className="direita">Stock</th>{type === 'pharmacy' && <th>Próx. validade</th>}{type !== 'pharmacy' && type !== 'restaurant' && <th>Local</th>}
                                <th className="direita">Custo médio</th><th />
                            </tr></thead>
                            <tbody>
                                {data.slice(0, MAX_LINES).map((p) => {
                                    const lowStock = p.tracks_stock && p.stock <= p.min_stock;
                                    return (
                                        <tr key={p.id} className={p.active ? '' : 'inativo'}>
                                            <td>
                                                <div className="linha" style={{ gap: 10, alignItems: 'flex-start' }}>
                                                {p.icon && <ZoomableIcon value={p.icon} title={p.name} className="icone-prato" />}
                                                <div>
                                                <b>{p.name}</b>
                                                {!p.available && <span className="tag erro" style={{ marginLeft: 6 }}>Esgotado</span>}
                                                {p.description && <div className="fraco" style={{ maxWidth: 380 }}>{p.description}</div>}
                                                <div className="fraco">
                                                    {[p.code, type === 'pharmacy' ? [p.active_ingredient, p.dosage].filter(Boolean).join(' ') : p.brand].filter(Boolean).join(' · ')}
                                                    {p.requires_prescription && <span className="tag info" style={{ marginLeft: 6 }}>Receita</span>}
                                                </div>
                                                </div>
                                                </div>
                                            </td>
                                            <td>{p.category ? <span className="linha" style={{ gap: 6 }}><span className="ponto" style={{ background: p.category_color! }} />{p.category}</span> : '—'}</td>
                                            <td className="direita num">
                                                <QuickPrice product={p} changed={reload} />
                                                {hasPack(p) && <div className="fraco">{money(packPrice(p))} /{p.pack} ({qty(p.units_per_pack)})</div>}
                                                {p.wholesale_price > 0 && <div className="fraco">grosso {money(p.wholesale_price)} ≥ {qty(p.wholesale_min_qty)}</div>}
                                            </td>
                                            <td className="direita num">
                                                {p.tracks_stock ? <span className={`tag ${p.stock <= 0 ? 'erro' : lowStock ? 'aviso' : 'ok'}`}>{qty(p.stock)} {p.unit}</span> : <span className="fraco">—</span>}
                                                {hasPack(p) && p.tracks_stock && <div className="fraco">≈ {qty(Math.floor(p.stock / p.units_per_pack))} {p.pack}s</div>}
                                                {p.tracks_batches && p.valid_stock !== null && Number(p.valid_stock) < p.stock && <div className="fraco" style={{ color: 'var(--erro)' }}>válido: {qty(p.valid_stock)}</div>}
                                            </td>
                                            {type === 'pharmacy' && <td>{p.tracks_batches ? (p.next_expiry ? date(p.next_expiry) : <span className="tag erro">sem lote válido</span>) : '—'}</td>}
                                            {type !== 'pharmacy' && type !== 'restaurant' && <td>{p.location || '—'}</td>}
                                            <td className="direita num">{money(p.cost_price)}</td>
                                            <td className="direita">
                                                <div className="linha" style={{ gap: 4, justifyContent: 'flex-end' }}>
                                                    {rest && p.active && <button className={`bt p ${p.available ? '' : 'ok'}`} title={p.available ? 'Marcar como esgotado hoje' : 'Voltou a haver'} onClick={() => outOfStock(p)}>
                                                        {p.available ? <><Ban size={14} />Esgotado</> : <><Check size={14} />Há</>}</button>}
                                                    {p.tracks_stock && p.active && <button className="bt p" title="Entrada de stock" onClick={() => setEntry(p)}><PackagePlus size={15} />Stock</button>}
                                                    <button className="bt p fantasma" title="Editar" onClick={() => setEdit(p)}><Edit3 size={15} /></button>
                                                    <button className="bt p fantasma" title={p.active ? 'Desactivar' : 'Reactivar'} onClick={() => toggle(p)}><Power size={15} /></button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        {data.length > MAX_LINES && <div className="fraco" style={{ padding: 12, textAlign: 'center' }}>
                            {`A mostrar ${MAX_LINES} de ${data.length}. Procure pelo nome ou código para ver os outros.`}</div>}
                    </div>
                )}
            </div>
            {excel && <ImportProducts categories={categories || []} close={() => setExcel(false)} saved={() => { setExcel(false); reload(); reloadCategories(); }} />}
            {edit && <ProductForm product={edit === 'novo' ? null : edit} categories={categories || []} close={() => setEdit(null)} saved={() => { setEdit(null); reload(); }} />}
            {entry && <StockEntry product={entry} close={() => setEntry(null)} done={() => { setEntry(null); reload(); }} />}
        </>
    );
}

/** Price editable in the table itself: click, type, Enter. */
function QuickPrice({ product: p, changed }: { product: Product; changed: () => void }) {
    const [edit, setEdit] = useState(false);
    const [amount, setAmount] = useState('');
    const notify = useNotice();
    const showError = useError();
    const open = () => { setAmount(String(p.sale_price).replace('.', ',')); setEdit(true); };
    const save = async () => {
        const n = Number(amount.replace(',', '.'));
        if (!(n > 0)) { showError(new Error('O preço deve ser maior que zero.')); return; }
        try { await api.patch(`/products/${p.id}/price`, { sale_price: n }); notify(`Novo preço de ${p.name}: ${money(n)}`); setEdit(false); changed(); }
        catch (e) { showError(e); }
    };
    if (edit) return (
        <form className="linha" style={{ gap: 4, justifyContent: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); save(); }}>
            <Entry autoFocus inputMode="decimal" className="num" style={{ width: 100, textAlign: 'right' }} value={amount}
                onFocus={(e) => e.target.select()} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setEdit(false); }} />
            <button className="bt p ok" title="Guardar"><Check size={14} /></button>
            <button type="button" className="bt p fantasma" title="Cancelar" onClick={() => setEdit(false)}><X size={14} /></button>
        </form>
    );
    return (
        <button type="button" className="preco-editavel" title="Clique para mudar o preço" onClick={open}>
            {money(p.sale_price)}<span className="fraco"> /{p.unit}</span> <Edit3 size={12} className="fraco" />
        </button>
    );
}

function ProductForm({ product, categories, close, saved }: { product: Product | null; categories: any[]; close: () => void; saved: () => void }) {
    const { type, terms, s } = useSession();
    const notify = useNotice();
    const [generalError, setGeneralError] = useState('');
    const { data: suppliers } = useData<any[]>(() => api.get('/suppliers'), []);
    const n = (v: number | undefined) => (v ? String(v) : '');
    const f = useForm({
        name: product?.name || '', code: product?.code || '', barcode: product?.barcode || '',
        category_id: product?.category_id ? String(product.category_id) : '', supplier_id: product?.supplier_id ? String(product.supplier_id) : '',
        unit: product?.unit || (type === 'pharmacy' ? 'comprimido' : type === 'restaurant' ? 'prato' : 'un'), allows_fraction: product?.allows_fraction ?? false,
        icon: product?.icon || '', description: product?.description || '', available: product?.available ?? true,
        pack: product?.pack || '', units_per_pack: n(product?.units_per_pack), pack_price: n(product?.pack_price),
        sale_price: n(product?.sale_price), cost_price: n(product?.cost_price), wholesale_price: n(product?.wholesale_price), wholesale_min_qty: n(product?.wholesale_min_qty),
        min_stock: n(product?.min_stock), tracks_stock: product?.tracks_stock ?? type !== 'restaurant',
        active_ingredient: product?.active_ingredient || '', dosage: product?.dosage || '', dosage_form: product?.dosage_form || '',
        requires_prescription: product?.requires_prescription ?? false, tracks_batches: product?.tracks_batches ?? type === 'pharmacy',
        brand: product?.brand || '', location: product?.location || '',
        initial_stock: '', initial_batch: '', initial_expiry: '',
    });
    const v = f.v;
    const num = (x: string) => Number(String(x).replace(',', '.')) || 0;

    const save = () => {
        const rules: Record<string, any[]> = {
            name: [R.minimum(2, 'Escreva o nome.')], unit: [R.required('Indique a unidade.')],
            sale_price: [R.positive('O preço de venda deve ser maior que zero.')],
        };
        if (v.pack) rules.units_per_pack = [R.positive(`Quantos ${v.unit} tem cada ${v.pack}?`)];
        if (!product && v.tracks_batches && num(v.initial_stock) > 0) {
            rules.initial_batch = [R.required('Indique o lote.')];
            rules.initial_expiry = [R.required('Indique a validade.')];
        }
        const e = validate(v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        const body = {
            ...v,
            category_id: v.category_id || null, supplier_id: v.supplier_id || null,
            units_per_pack: num(v.units_per_pack), pack_price: num(v.pack_price), sale_price: num(v.sale_price),
            cost_price: num(v.cost_price), wholesale_price: num(v.wholesale_price), wholesale_min_qty: num(v.wholesale_min_qty),
            min_stock: num(v.min_stock), initial_stock: product ? 0 : num(v.initial_stock),
        };
        setGeneralError('');
        f.submeter(async () => {
            if (product) await api.put(`/products/${product.id}`, body); else await api.post('/products', body);
            notify(product ? 'Guardado.' : `${terms.product} registado.`);
            saved();
        }, (x: any) => setGeneralError(x.message));
    };

    const margin = num(v.cost_price) > 0 && num(v.sale_price) > 0 ? ((num(v.sale_price) - num(v.cost_price)) / num(v.sale_price)) * 100 : null;
    const packSuggestion = num(v.sale_price) * num(v.units_per_pack);

    return (
        <Modal title={product ? `Editar ${terms.product.toLowerCase()}` : `Novo ${terms.product.toLowerCase()}`} size="largo" close={close} onSubmit={save}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={f.saving}>{f.saving ? 'A guardar…' : 'Guardar'}</button></>}>
            <div className="pilha">
                {generalError && <Alert>{generalError}</Alert>}
                <div className="linha" style={{ gap: 14, alignItems: 'flex-start' }}>
                    <div className="campo"><span>Ícone</span><ChooseIcon value={v.icon} onChange={(x) => f.change('icon', x)} size={58} /></div>
                    <Field label={type === 'restaurant' ? 'Descrição (aparece no cardápio do cliente)' : 'Descrição (opcional)'} className="cresce" error={f.errors.description}>
                        <textarea className="entrada" rows={2} maxLength={300} value={v.description} onChange={(e) => f.change('description', e.target.value)}
                            placeholder={type === 'restaurant' ? 'Ex.: Meio frango grelhado com batata frita e salada' : ''} />
                    </Field>
                    {type === 'restaurant' && <div style={{ paddingTop: 22 }}><Switch checked={!v.available} onChange={(x) => f.change('available', !x)} label="Esgotado hoje" /></div>}
                </div>
                <div className="grade g3">
                    <Field label="Nome" required error={f.errors.name} className="" >
                        <Entry autoFocus value={v.name} onChange={(e) => f.change('name', e.target.value)} placeholder={type === 'pharmacy' ? 'Ex.: Paracetamol 500mg' : type === 'hardware' ? 'Ex.: Cimento Portland 42.5' : type === 'restaurant' ? 'Ex.: Frango grelhado' : 'Ex.: Óleo alimentar 1L'} />
                    </Field>
                    <Field label="Categoria" error={f.errors.category_id}>
                        <Choice value={v.category_id} onChange={(e) => f.change('category_id', e.target.value)}>
                            <option value="">— sem categoria —</option>
                            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Choice>
                    </Field>
                    <Field label="Fornecedor habitual">
                        <Choice value={v.supplier_id} onChange={(e) => f.change('supplier_id', e.target.value)}>
                            <option value="">—</option>
                            {suppliers?.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </Choice>
                    </Field>
                    <Field label="Código interno" error={f.errors.code}><Entry value={v.code} onChange={(e) => f.change('code', e.target.value)} /></Field>
                    <Field label="Código de barras" error={f.errors.barcode}><Entry value={v.barcode} onChange={(e) => f.change('barcode', e.target.value)} /></Field>
                    {type !== 'pharmacy' ? (
                        <Field label="Marca"><Entry value={v.brand} onChange={(e) => f.change('brand', e.target.value)} /></Field>
                    ) : (
                        <Field label="Princípio activo"><Entry value={v.active_ingredient} onChange={(e) => f.change('active_ingredient', e.target.value)} placeholder="Ex.: Paracetamol" /></Field>
                    )}
                    {type === 'pharmacy' && <>
                        <Field label="Dosagem"><Entry value={v.dosage} onChange={(e) => f.change('dosage', e.target.value)} placeholder="500mg, 250mg/5ml" /></Field>
                        <Field label="Forma farmacêutica">
                            <Entry list="dosage-forms" value={v.dosage_form} onChange={(e) => f.change('dosage_form', e.target.value)} placeholder="Comprimido, xarope…" />
                            <datalist id="formas">{['Comprimido', 'Cápsula', 'Xarope', 'Suspensão', 'Pomada', 'Creme', 'Gotas', 'Injectável', 'Saqueta'].map((x) => <option key={x} value={x} />)}</datalist>
                        </Field>
                    </>}
                    {type !== 'pharmacy' && <Field label="Localização" help="Corredor / prateleira"><Entry value={v.location} onChange={(e) => f.change('location', e.target.value)} /></Field>}
                </div>

                <div className="secao">Como se vende</div>
                <div className="grade g4">
                    <Field label="Unidade base" required error={f.errors.unit} help="O stock conta-se nesta unidade">
                        <Entry list="units" value={v.unit} onChange={(e) => f.change('unit', e.target.value)} />
                        <datalist id="unidades">{s.units.base.map((u) => <option key={u} value={u} />)}</datalist>
                    </Field>
                    <Field label={`Preço por ${v.unit || 'unit'}`} required error={f.errors.sale_price}>
                        <Entry inputMode="decimal" value={v.sale_price} onChange={(e) => f.change('sale_price', e.target.value)} />
                    </Field>
                    <Field label={`Custo por ${v.unit || 'unit'}`} error={f.errors.cost_price} help={margin !== null ? `Margem ${margin.toFixed(1)}%` : 'Para calcular o lucro'}>
                        <Entry inputMode="decimal" value={v.cost_price} onChange={(e) => f.change('cost_price', e.target.value)} />
                    </Field>
                    <div style={{ paddingTop: 22 }}>
                        <Switch checked={v.allows_fraction} onChange={(x) => f.change('allows_fraction', x)} label="Aceita casas decimais" help="Ex.: 2,5 kg, 1,75 m" />
                    </div>
                </div>
                <div className="grade g4">
                    <Field label="Embalagem (opcional)" error={f.errors.pack} help={type === 'pharmacy' ? 'Ex.: caixa' : type === 'hardware' ? 'Ex.: saco, rolo' : 'Ex.: caixa, fardo'}>
                        <Entry list="packs" value={v.pack} onChange={(e) => f.change('pack', e.target.value)} />
                        <datalist id="embalagens">{s.units.packs.map((u) => <option key={u} value={u} />)}</datalist>
                    </Field>
                    <Field label={`${v.unit || 'Unidades'} por ${v.pack || 'pack'}`} error={f.errors.units_per_pack}>
                        <Entry inputMode="decimal" disabled={!v.pack} value={v.units_per_pack} onChange={(e) => f.change('units_per_pack', e.target.value)} placeholder={type === 'pharmacy' ? '20' : type === 'hardware' ? '50' : '12'} />
                    </Field>
                    <Field label={`Preço por ${v.pack || 'pack'}`} error={f.errors.pack_price} help={packSuggestion > 0 ? `Vazio = ${money(packSuggestion)}` : undefined}>
                        <Entry inputMode="decimal" disabled={!v.pack} value={v.pack_price} onChange={(e) => f.change('pack_price', e.target.value)} />
                    </Field>
                    <span />
                    {type !== 'pharmacy' && type !== 'restaurant' && <>
                        <Field label="Preço de grosso" error={f.errors.wholesale_price} help={`Por ${v.unit}`}>
                            <Entry inputMode="decimal" value={v.wholesale_price} onChange={(e) => f.change('wholesale_price', e.target.value)} />
                        </Field>
                        <Field label="A partir de" error={f.errors.wholesale_min_qty} help={v.unit}>
                            <Entry inputMode="decimal" value={v.wholesale_min_qty} onChange={(e) => f.change('wholesale_min_qty', e.target.value)} />
                        </Field>
                    </>}
                </div>

                <div className="secao">Stock</div>
                <div className="grade g4">
                    <div><Switch checked={v.tracks_stock} onChange={(x) => f.change('tracks_stock', x)} label="Controlar stock"
                        help={type === 'restaurant' ? 'Bebidas e produtos comprados: sim. Pratos feitos na cozinha: não.' : undefined} /></div>
                    {type === 'pharmacy' && <>
                        <div><Switch checked={v.tracks_batches} onChange={(x) => f.change('tracks_batches', x)} label="Lotes e validade" help="Vende primeiro o que expira primeiro" /></div>
                        <div><Switch checked={v.requires_prescription} onChange={(x) => f.change('requires_prescription', x)} label="Exige receita médica" /></div>
                    </>}
                    {v.tracks_stock && (
                        <Field label={`Stock mínimo (${v.unit})`} help="Avisa quando chegar aqui">
                            <Entry inputMode="decimal" value={v.min_stock} onChange={(e) => f.change('min_stock', e.target.value)} />
                        </Field>
                    )}
                </div>
                {!product && v.tracks_stock && (
                    <div className="grade g3">
                        <Field label={`Stock inicial (${v.unit})`} error={f.errors.initial_stock}>
                            <Entry inputMode="decimal" value={v.initial_stock} onChange={(e) => f.change('initial_stock', e.target.value)} placeholder="0" />
                        </Field>
                        {type === 'pharmacy' && v.tracks_batches && <>
                            <Field label="Lote" error={f.errors.initial_batch}><Entry value={v.initial_batch} onChange={(e) => f.change('initial_batch', e.target.value.toUpperCase())} /></Field>
                            <Field label="Validade" error={f.errors.initial_expiry}><Entry type="date" value={v.initial_expiry} onChange={(e) => f.change('initial_expiry', e.target.value)} /></Field>
                        </>}
                    </div>
                )}
            </div>
        </Modal>
    );
}
