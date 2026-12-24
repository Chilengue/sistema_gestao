// pages/inventory/Stock.tsx — goods entries, counts (adjustments) and movement history.
import { useState } from 'react';
import { ClipboardCheck, PackagePlus } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Choice, Switch, Modal, Segments, Empty } from '@/shared/components/ui';
import { useNotice } from '@/shared/contexts/ToastContext';
import { useData, useForm } from '@/shared/hooks';
import { hasPack, type Product } from '@/shared/utils/prices';
import { date, dateTime, money, qty } from '@/shared/utils/format';
import { R, validate } from '@/shared/utils/validation';
import Download from '@/shared/components/Download';
import type { Rel } from '@/shared/utils/print';

const TYPES: Record<string, [string, string]> = {
    entry: ['Entrada', 'ok'], sale: ['Venda', 'info'], adjustment: ['Ajuste', 'aviso'], cancellation: ['Cancelamento', ''], loss: ['Perda', 'erro'],
};

export default function Stock() {
    const { terms } = useSession();
    const [productId, setProductId] = useState('');
    const [action, setAction] = useState<'entry' | 'adjustment' | null>(null);
    const { data: products, reload: reloadProducts } = useData<Product[]>(() => api.get('/products'), []);
    const { data: movs, loading, reload } = useData<any[]>(() => api.get('/stock/movements' + qs({ product_id: productId })), [productId]);
    const product = products?.find((p) => String(p.id) === productId) || null;
    const done = () => { setAction(null); reload(); reloadProducts(); };

    return (
        <>
            <Header title="Stock" sub="Entradas de mercadoria (actualizam o custo médio), contagens e histórico.">
                <Download label="Relatório de stock" load={() => api.get<Rel>('/reports/stock-value')} />
                <button className="bt" disabled={!product} onClick={() => setAction('adjustment')}><ClipboardCheck size={16} />Contagem / ajuste</button>
                <button className="bt pri" disabled={!product} onClick={() => setAction('entry')}><PackagePlus size={16} />Entrada de mercadoria</button>
            </Header>
            <div className="linha" style={{ marginBottom: 12 }}>
                <Choice value={productId} onChange={(e) => setProductId(e.target.value)} style={{ maxWidth: 460 }}>
                    <option value="">— Escolha um {terms.product.toLowerCase()} (ou veja todos os movimentos) —</option>
                    {products?.filter((p) => p.tracks_stock).map((p) => <option key={p.id} value={p.id}>{p.name} · {qty(p.stock)} {p.unit}</option>)}
                </Choice>
                {product && <span className="tag pri">Stock actual: {qty(product.stock)} {product.unit}</span>}
            </div>
            <div className="cartao sem-padding">
                {loading && !movs ? <Loading /> : !movs?.length ? <Empty text="Sem movimentos." /> : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead><tr><th>Data</th><th>{terms.product}</th><th>Tipo</th><th className="direita">Quantidade</th><th className="direita">Saldo</th><th>Lote</th><th>Documento / motivo</th><th>Por</th></tr></thead>
                            <tbody>
                                {movs.map((m) => (
                                    <tr key={m.id}>
                                        <td>{dateTime(m.created_at)}</td><td>{m.product}</td>
                                        <td><span className={`tag ${TYPES[m.type]?.[1]}`}>{TYPES[m.type]?.[0] || m.type}</span></td>
                                        <td className="direita num" style={{ color: m.quantity < 0 ? 'var(--erro)' : 'var(--ok)' }}>{m.quantity > 0 ? '+' : ''}{qty(m.quantity)} {m.unit}</td>
                                        <td className="direita num">{qty(m.balance_after)}</td>
                                        <td>{m.batch || '—'}</td>
                                        <td>{[m.document, m.reason].filter(Boolean).join(' · ') || '—'}</td>
                                        <td>{m.user_name || '—'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {action === 'entry' && product && <StockEntry product={product} close={() => setAction(null)} done={done} />}
            {action === 'adjustment' && product && <StockAdjustment product={product} close={() => setAction(null)} done={done} />}
        </>
    );
}

export function StockEntry({ product: p, close, done }: { product: Product; close: () => void; done: () => void }) {
    const notify = useNotice();
    const [error, setError] = useState('');
    const f = useForm({ mode: (hasPack(p) ? 'pack' : 'unit') as 'unit' | 'pack', quantity: '', unit_cost: '', batch: '', valid_until: '', document: '' });
    const n = (x: string) => Number(x.replace(',', '.')) || 0;
    const base = f.v.mode === 'pack' ? n(f.v.quantity) * p.units_per_pack : n(f.v.quantity);
    const un = f.v.mode === 'pack' ? p.pack : p.unit;

    const save = () => {
        const rules: Record<string, any[]> = { quantity: [R.positive('Indique a quantidade.')] };
        if (p.tracks_batches) { rules.batch = [R.required('Indique o lote.')]; rules.valid_until = [R.required('Indique a validade.')]; }
        const e = validate(f.v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        setError('');
        f.submeter(async () => {
            await api.post('/stock/entries', { ...f.v, product_id: p.id, quantity: n(f.v.quantity), unit_cost: n(f.v.unit_cost) });
            notify(`Entrada registada: +${qty(base)} ${p.unit}.`);
            done();
        }, (x: any) => setError(x.message));
    };

    return (
        <Modal title={`Entrada · ${p.name}`} close={close} onSubmit={save}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={f.saving}>Registar entrada</button></>}>
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                {hasPack(p) && <Segments value={f.v.mode} onChange={(m) => f.change('mode', m)} options={[['pack', `Em ${p.pack}s`], ['unit', `Em ${p.unit}`]]} />}
                <div className="grade g2">
                    <Field label={`Quantidade (${un})`} required error={f.errors.quantity}
                        help={f.v.mode === 'pack' && base > 0 ? `= ${qty(base)} ${p.unit}` : undefined}>
                        <Entry autoFocus inputMode="decimal" value={f.v.quantity} onChange={(e) => f.change('quantity', e.target.value)} />
                    </Field>
                    <Field label={`Custo por ${un}`} help={`Custo médio actual: ${money(p.cost_price)} / ${p.unit}`}>
                        <Entry inputMode="decimal" value={f.v.unit_cost} onChange={(e) => f.change('unit_cost', e.target.value)} />
                    </Field>
                    {p.tracks_batches && <>
                        <Field label="Lote" required error={f.errors.batch}><Entry value={f.v.batch} onChange={(e) => f.change('batch', e.target.value.toUpperCase())} /></Field>
                        <Field label="Validade" required error={f.errors.valid_until}><Entry type="date" value={f.v.valid_until} onChange={(e) => f.change('valid_until', e.target.value)} /></Field>
                    </>}
                    <Field label="Documento" help="Nº da factura / guia"><Entry value={f.v.document} onChange={(e) => f.change('document', e.target.value)} /></Field>
                </div>
            </div>
        </Modal>
    );
}

function StockAdjustment({ product: p, close, done }: { product: Product; close: () => void; done: () => void }) {
    const notify = useNotice();
    const [error, setError] = useState('');
    const { data: batches } = useData<any[]>(() => (p.tracks_batches ? api.get(`/stock/batches/${p.id}`) : Promise.resolve([])), [p.id]);
    const f = useForm({ batch_id: '', quantity: '', reason: '', loss: false });
    const batch = batches?.find((l) => String(l.id) === f.v.batch_id);
    const current = p.tracks_batches ? batch?.quantity : p.stock;
    const isNew = Number(f.v.quantity.replace(',', '.'));
    const save = () => {
        const rules: Record<string, any[]> = { quantity: [R.required('Indique a quantidade contada.')], reason: [R.minimum(3, 'Indique o motivo.')] };
        if (p.tracks_batches) rules.batch_id = [R.required('Escolha o lote.')];
        const e = validate(f.v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submeter(async () => {
            const r = await api.post('/stock/adjustments', { product_id: p.id, batch_id: f.v.batch_id ? Number(f.v.batch_id) : null, quantity: isNew, reason: f.v.reason, loss: f.v.loss });
            notify(r.delta ? `Ajustado: ${r.delta > 0 ? '+' : ''}${qty(r.delta)} ${p.unit}.` : 'Sem diferença.');
            done();
        }, (x: any) => setError(x.message));
    };
    return (
        <Modal title={`Contagem · ${p.name}`} close={close} onSubmit={save}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={f.saving}>Guardar contagem</button></>}>
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                {p.tracks_batches && (
                    <Field label="Lote" required error={f.errors.batch_id}>
                        <Choice value={f.v.batch_id} onChange={(e) => f.change('batch_id', e.target.value)}>
                            <option value="">— escolha —</option>
                            {batches?.map((l) => <option key={l.id} value={l.id}>{l.number} · val. {date(l.valid_until)} · {qty(l.quantity)} {p.unit}{l.is_expired ? ' (expirado)' : ''}</option>)}
                        </Choice>
                    </Field>
                )}
                <div className="grade g2">
                    <Field label={`Quantidade contada (${p.unit})`} required error={f.errors.quantity}
                        help={current !== undefined ? `No sistema: ${qty(current)}${!isNaN(isNew) && f.v.quantity ? ` · diferença ${qty(isNew - current)}` : ''}` : undefined}>
                        <Entry autoFocus inputMode="decimal" value={f.v.quantity} onChange={(e) => f.change('quantity', e.target.value)} />
                    </Field>
                    <Field label="Motivo" required error={f.errors.reason}><Entry value={f.v.reason} onChange={(e) => f.change('reason', e.target.value)} placeholder="Inventário, partido, extraviado…" /></Field>
                </div>
                <Switch checked={f.v.loss} onChange={(x) => f.change('loss', x)} label="Registar como perda" help="Partido, estragado, expirado ou roubado" />
            </div>
        </Modal>
    );
}
