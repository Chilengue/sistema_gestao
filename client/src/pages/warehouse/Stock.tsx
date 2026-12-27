// pages/armazem/Stock.tsx — entradas de mercadoria, contagens (ajustes) e histórico de movimentos.
import { useState } from 'react';
import { ClipboardCheck, PackagePlus } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Choice, Toggle, Modal, Segments, Empty } from '@/shared/components/ui';
import { useWarning } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { hasPack, type Product } from '@/shared/utils/prices';
import { date, dateHour, money, qty } from '@/shared/utils/formatting';
import { R, validate } from '@/shared/utils/validation';
import Download from '@/shared/components/Download';
import type { Rel } from '@/shared/utils/print';

const TYPES: Record<string, [string, string]> = {
    entrada: ['Entrada', 'ok'],
    venda: ['Venda', 'info'],
    ajuste: ['Ajuste', 'aviso'],
    cancelamento: ['Cancelamento', ''],
    perda: ['Perda', 'erro'],
};

export default function Stock() {
    const { terms } = useSession();
    const [productId, setProductId] = useState('');
    const [action, setAction] = useState<'entrada' | 'ajuste' | null>(null);
    const { data: products, reload: reloadProducts } = useData<Product[]>(() => api.get('/products'), []);
    const { data: movs, loading, reload } = useData<any[]>(() => api.get('/stock/movements' + qs({ product_id: productId })), [productId]);
    const product = products?.find((p) => String(p.id) === productId) || null;
    const done = () => {
        setAction(null);
        reload();
        reloadProducts();
    };

    return (
        <>
            <Header title="Stock" sub="Entradas de mercadoria (actualizam o custo médio), contagens e histórico.">
                <Download label="Relatório de stock" load={() => api.get<Rel>('/reports/stock-value')} />
                <button className="bt" disabled={!product} onClick={() => setAction('ajuste')}>
                    <ClipboardCheck size={16} />
                    Contagem / ajuste
                </button>
                <button className="bt pri" disabled={!product} onClick={() => setAction('entrada')}>
                    <PackagePlus size={16} />
                    Entrada de mercadoria
                </button>
            </Header>
            <div className="linha" style={{ marginBottom: 12 }}>
                <Choice value={productId} onChange={(e) => setProductId(e.target.value)} style={{ maxWidth: 460 }}>
                    <option value="">— Escolha um {terms.product.toLowerCase()} (ou veja todos os movimentos) —</option>
                    {products
                        ?.filter((p) => p.track_stock)
                        .map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.name} · {qty(p.stock)} {p.unidade}
                            </option>
                        ))}
                </Choice>
                {product && (
                    <span className="tag pri">
                        Stock actual: {qty(product.stock)} {product.unidade}
                    </span>
                )}
            </div>
            <div className="cartao sem-padding">
                {loading && !movs ? (
                    <Loading />
                ) : !movs?.length ? (
                    <Empty text="Sem movimentos." />
                ) : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead>
                                <tr>
                                    <th>Data</th>
                                    <th>{terms.product}</th>
                                    <th>Tipo</th>
                                    <th className="direita">Quantidade</th>
                                    <th className="direita">Saldo</th>
                                    <th>Lote</th>
                                    <th>Documento / motivo</th>
                                    <th>Por</th>
                                </tr>
                            </thead>
                            <tbody>
                                {movs.map((m) => (
                                    <tr key={m.id}>
                                        <td>{dateHour(m.created_at)}</td>
                                        <td>{m.product}</td>
                                        <td>
                                            <span className={`tag ${TYPES[m.type]?.[1]}`}>{TYPES[m.type]?.[0] || m.type}</span>
                                        </td>
                                        <td className="direita num" style={{ color: m.quantity < 0 ? 'var(--erro)' : 'var(--ok)' }}>
                                            {m.quantity > 0 ? '+' : ''}
                                            {qty(m.quantity)} {m.unidade}
                                        </td>
                                        <td className="direita num">{qty(m.balance_after)}</td>
                                        <td>{m.batch || '—'}</td>
                                        <td>{[m.document, m.reason].filter(Boolean).join(' · ') || '—'}</td>
                                        <td>{m.user || '—'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {action === 'entrada' && product && <EntryStock product={product} close={() => setAction(null)} done={done} />}
            {action === 'ajuste' && product && <AdjustmentStock product={product} close={() => setAction(null)} done={done} />}
        </>
    );
}

export function EntryStock({ product: p, close, done }: { product: Product; close: () => void; done: () => void }) {
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const f = useForm({
        mode: (hasPack(p) ? 'embalagem' : 'unidade') as 'unidade' | 'embalagem',
        quantity: '',
        unit_cost: '',
        batch: '',
        expiry: '',
        document: '',
    });
    const n = (x: string) => Number(x.replace(',', '.')) || 0;
    const base = f.v.mode === 'embalagem' ? n(f.v.quantity) * p.pack_units : n(f.v.quantity);
    const un = f.v.mode === 'embalagem' ? p.embalagem : p.unidade;

    const save = () => {
        const rules: Record<string, any[]> = { quantity: [R.positive('Indique a quantidade.')] };
        if (p.track_batches) {
            rules.batch = [R.required('Indique o lote.')];
            rules.expiry = [R.required('Indique a validade.')];
        }
        const e = validate(f.v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        setError('');
        f.submit(
            async () => {
                await api.post('/stock/entries', { ...f.v, product_id: p.id, quantity: n(f.v.quantity), unit_cost: n(f.v.unit_cost) });
                alert_listeners(`Entrada registada: +${qty(base)} ${p.unidade}.`);
                done();
            },
            (x: any) => setError(x.message),
        );
    };

    return (
        <Modal
            title={`Entrada · ${p.name}`}
            close={close}
            onSubmit={save}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={f.aSave}>
                        Registar entrada
                    </button>
                </>
            }
        >
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                {hasPack(p) && (
                    <Segments
                        value={f.v.mode}
                        change={(m) => f.change('mode', m)}
                        options={[
                            ['embalagem', `Em ${p.embalagem}s`],
                            ['unidade', `Em ${p.unidade}`],
                        ]}
                    />
                )}
                <div className="grade g2">
                    <Field
                        label={`Quantidade (${un})`}
                        required
                        erro={f.errors.quantity}
                        help={f.v.mode === 'embalagem' && base > 0 ? `= ${qty(base)} ${p.unidade}` : undefined}
                    >
                        <Entry autoFocus inputMode="decimal" value={f.v.quantity} onChange={(e) => f.change('quantity', e.target.value)} />
                    </Field>
                    <Field label={`Custo por ${un}`} help={`Custo médio actual: ${money(p.cost_price)} / ${p.unidade}`}>
                        <Entry inputMode="decimal" value={f.v.unit_cost} onChange={(e) => f.change('unit_cost', e.target.value)} />
                    </Field>
                    {p.track_batches && (
                        <>
                            <Field label="Lote" required erro={f.errors.batch}>
                                <Entry value={f.v.batch} onChange={(e) => f.change('batch', e.target.value.toUpperCase())} />
                            </Field>
                            <Field label="Validade" required erro={f.errors.expiry}>
                                <Entry type="date" value={f.v.expiry} onChange={(e) => f.change('expiry', e.target.value)} />
                            </Field>
                        </>
                    )}
                    <Field label="Documento" help="Nº da factura / guia">
                        <Entry value={f.v.document} onChange={(e) => f.change('document', e.target.value)} />
                    </Field>
                </div>
            </div>
        </Modal>
    );
}

function AdjustmentStock({ product: p, close, done }: { product: Product; close: () => void; done: () => void }) {
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const { data: batches } = useData<any[]>(() => (p.track_batches ? api.get(`/stock/batches/${p.id}`) : Promise.resolve([])), [p.id]);
    const f = useForm({ batch_id: '', quantity: '', reason: '', perda: false });
    const batch = batches?.find((l) => String(l.id) === f.v.batch_id);
    const current = p.track_batches ? batch?.quantity : p.stock;
    const new_one = Number(f.v.quantity.replace(',', '.'));
    const save = () => {
        const rules: Record<string, any[]> = {
            quantity: [R.required('Indique a quantidade contada.')],
            reason: [R.minimum(3, 'Indique o motivo.')],
        };
        if (p.track_batches) rules.batch_id = [R.required('Escolha o lote.')];
        const e = validate(f.v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(
            async () => {
                const r = await api.post('/stock/adjustments', {
                    product_id: p.id,
                    batch_id: f.v.batch_id ? Number(f.v.batch_id) : null,
                    quantity: new_one,
                    reason: f.v.reason,
                    perda: f.v.perda,
                });
                alert_listeners(r.delta ? `Ajustado: ${r.delta > 0 ? '+' : ''}${qty(r.delta)} ${p.unidade}.` : 'Sem diferença.');
                done();
            },
            (x: any) => setError(x.message),
        );
    };
    return (
        <Modal
            title={`Contagem · ${p.name}`}
            close={close}
            onSubmit={save}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={f.aSave}>
                        Guardar contagem
                    </button>
                </>
            }
        >
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                {p.track_batches && (
                    <Field label="Lote" required erro={f.errors.batch_id}>
                        <Choice value={f.v.batch_id} onChange={(e) => f.change('batch_id', e.target.value)}>
                            <option value="">— escolha —</option>
                            {batches?.map((l) => (
                                <option key={l.id} value={l.id}>
                                    {l.number} · val. {date(l.expiry)} · {qty(l.quantity)} {p.unidade}
                                    {l.expired ? ' (expirado)' : ''}
                                </option>
                            ))}
                        </Choice>
                    </Field>
                )}
                <div className="grade g2">
                    <Field
                        label={`Quantidade contada (${p.unidade})`}
                        required
                        erro={f.errors.quantity}
                        help={
                            current !== undefined
                                ? `No sistema: ${qty(current)}${!isNaN(new_one) && f.v.quantity ? ` · diferença ${qty(new_one - current)}` : ''}`
                                : undefined
                        }
                    >
                        <Entry autoFocus inputMode="decimal" value={f.v.quantity} onChange={(e) => f.change('quantity', e.target.value)} />
                    </Field>
                    <Field label="Motivo" required erro={f.errors.reason}>
                        <Entry
                            value={f.v.reason}
                            onChange={(e) => f.change('reason', e.target.value)}
                            placeholder="Inventário, partido, extraviado…"
                        />
                    </Field>
                </div>
                <Toggle
                    checked={f.v.perda}
                    change={(x) => f.change('perda', x)}
                    label="Registar como perda"
                    help="Partido, estragado, expirado ou roubado"
                />
            </div>
        </Modal>
    );
}
