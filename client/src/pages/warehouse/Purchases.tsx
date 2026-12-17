// pages/armazem/Compras.tsx — encomendas a fornecedores ("Encomendar o que falta") e recepção da mercadoria.
import { useState } from 'react';
import { PackageCheck, Plus, Printer, Trash2, Wand2, XCircle } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import BlockedFeature from '@/shared/components/BlockedFeature';
import { Alert, Header, Field, Loading, Entry, Choice, Modal, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData } from '@/shared/hooks';
import { printPurchase } from '@/shared/utils/print';
import type { Product } from '@/shared/utils/prices';
import { date, dateHour, money, METHODS, qty, todayMoreIso } from '@/shared/utils/formatting';

const STATUSES: Record<string, [string, string]> = {
    encomendada: ['Por receber', 'info'],
    recebida: ['Recebida', 'ok'],
    cancelada: ['Cancelada', ''],
};
const num = (s: string | number) => Number(String(s).replace(',', '.')) || 0;

export default function Purchases() {
    const { s: session } = useSession();
    if (session.license.status === 'at_overdue') return <BlockedFeature name="Compras" />;
    return <PurchasesPage />;
}

function PurchasesPage() {
    const [new_one, setNewOne] = useState(false);
    const [ver, setVer] = useState<number | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/purchases'), []);
    return (
        <>
            <Header
                title="Compras"
                sub="Encomende aos fornecedores. Ao receber, o stock e o custo médio actualizam-se e, se for a prazo, fica a conta a pagar."
            >
                <button className="bt pri" onClick={() => setNewOne(true)}>
                    <Plus size={16} />
                    Nova encomenda
                </button>
            </Header>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Ainda não há compras." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Nº</th>
                                <th>Fornecedor</th>
                                <th>Data</th>
                                <th>Estado</th>
                                <th>Documento</th>
                                <th className="direita">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((c) => (
                                <tr key={c.id} className="clicavel" onClick={() => setVer(c.id)}>
                                    <td className="num">{c.number}</td>
                                    <td>
                                        <b>{c.supplier}</b> <span className="fraco">· {c.lines} produtos</span>
                                    </td>
                                    <td>{dateHour(c.created_at)}</td>
                                    <td>
                                        <span className={`tag ${STATUSES[c.status][1]}`}>{STATUSES[c.status][0]}</span>
                                        {c.pagamento === 'prazo' && (
                                            <span className="tag aviso" style={{ marginLeft: 4 }}>
                                                a prazo
                                            </span>
                                        )}
                                    </td>
                                    <td>{c.document || '—'}</td>
                                    <td className="direita num">{money(c.total)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {new_one && (
                <NewOnePurchase
                    close={() => setNewOne(false)}
                    made={(id) => {
                        setNewOne(false);
                        reload();
                        setVer(id);
                    }}
                />
            )}
            {ver && <DetailPurchase id={ver} close={() => setVer(null)} changed={reload} />}
        </>
    );
}

function NewOnePurchase({ close, made }: { close: () => void; made: (id: number) => void }) {
    const showError = useError();
    const { data: suppliers } = useData<any[]>(() => api.get('/suppliers'), []);
    const { data: products } = useData<Product[]>(() => api.get('/products'), []);
    const [supplier, setSupplier] = useState('');
    const [lines, setLines] = useState<{ product: Product; quantity: string; cost: string; mode: 'unidade' | 'embalagem' }[]>([]);
    const [choose, setChoose] = useState('');

    const add = (p: Product, quantity = 1) => {
        if (lines.some((l) => l.product.id === p.id)) return;
        setLines((l) => [...l, { product: p, quantity: String(quantity), cost: String(p.cost_price || ''), mode: 'unidade' }]);
    };
    const oThatMissing = async () => {
        const s = await api.get<any[]>('/purchases/suggestion');
        const filtered = s.filter((x) => !supplier || String(x.supplier_id) === supplier);
        if (!filtered.length) return showError(new Error('Nenhum produto em falta' + (supplier ? ' deste fornecedor.' : '.')));
        for (const x of filtered) {
            const p = products?.find((y) => y.id === x.product_id);
            if (p) add(p, Math.ceil(x.suggested));
        }
        if (!supplier && filtered[0].supplier_id) setSupplier(String(filtered[0].supplier_id));
    };
    const total = lines.reduce((t, l) => t + num(l.quantity) * num(l.cost), 0);
    const save = async () => {
        try {
            const r = await api.post('/purchases', {
                supplier_id: Number(supplier),
                items: lines.map((l) => ({ product_id: l.product.id, quantity: num(l.quantity), unit_cost: num(l.cost), mode: l.mode })),
            });
            made(r.id);
        } catch (e) {
            showError(e);
        }
    };

    return (
        <Modal
            title="Nova encomenda"
            size="largo"
            close={close}
            rodape={
                <>
                    <button className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button
                        className="bt pri"
                        disabled={!supplier || !lines.length || lines.some((l) => !(num(l.quantity) > 0))}
                        onClick={save}
                    >
                        Guardar encomenda ({money(total)})
                    </button>
                </>
            }
        >
            <div className="pilha">
                <div className="grade g2">
                    <Field label="Fornecedor" required>
                        <Choice value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                            <option value="">— escolha —</option>
                            {suppliers
                                ?.filter((f) => f.active)
                                .map((f) => (
                                    <option key={f.id} value={f.id}>
                                        {f.name}
                                    </option>
                                ))}
                        </Choice>
                    </Field>
                    <Field label="Juntar produto">
                        <div className="linha">
                            <Choice
                                value={choose}
                                onChange={(e) => {
                                    const p = products?.find((x) => String(x.id) === e.target.value);
                                    if (p) add(p);
                                    setChoose('');
                                }}
                            >
                                <option value="">— escolha um produto —</option>
                                {products
                                    ?.filter((p) => p.track_stock)
                                    .map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name} (stock {qty(p.stock)} {p.unidade})
                                        </option>
                                    ))}
                            </Choice>
                            <button type="button" className="bt" onClick={oThatMissing} title="Juntar os produtos no stock mínimo">
                                <Wand2 size={16} />O que falta
                            </button>
                        </div>
                    </Field>
                </div>
                {!lines.length ? (
                    <Empty text="Junte produtos ou carregue em «O que falta»." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Produto</th>
                                <th>Em</th>
                                <th className="direita">Quantidade</th>
                                <th className="direita">Custo unit.</th>
                                <th className="direita">Total</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {lines.map((l, i) => {
                                const pack = l.product.embalagem && l.product.pack_units > 0;
                                const mud = (k: 'quantity' | 'cost' | 'mode', v: string) =>
                                    setLines(lines.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
                                return (
                                    <tr key={l.product.id}>
                                        <td>
                                            {l.product.name}
                                            <div className="fraco">
                                                stock {qty(l.product.stock)} / mín. {qty(l.product.min_stock)} {l.product.unidade}
                                            </div>
                                        </td>
                                        <td>
                                            {pack ? (
                                                <Segments
                                                    value={l.mode}
                                                    change={(m) => mud('mode', m)}
                                                    options={[
                                                        ['unidade', l.product.unidade],
                                                        ['embalagem', l.product.embalagem],
                                                    ]}
                                                />
                                            ) : (
                                                l.product.unidade
                                            )}
                                        </td>
                                        <td className="direita">
                                            <Entry
                                                inputMode="decimal"
                                                className="num"
                                                style={{ width: 100, textAlign: 'right' }}
                                                value={l.quantity}
                                                onChange={(e) => mud('quantity', e.target.value)}
                                            />
                                        </td>
                                        <td className="direita">
                                            <Entry
                                                inputMode="decimal"
                                                className="num"
                                                style={{ width: 110, textAlign: 'right' }}
                                                value={l.cost}
                                                onChange={(e) => mud('cost', e.target.value)}
                                            />
                                        </td>
                                        <td className="direita num">{money(num(l.quantity) * num(l.cost))}</td>
                                        <td>
                                            <button className="bt p fantasma" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                                                <Trash2 size={14} />
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
            </div>
        </Modal>
    );
}

function DetailPurchase({ id, close, changed }: { id: number; close: () => void; changed: () => void }) {
    const { company } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const { data: c, reload } = useData<any>(() => api.get(`/purchases/${id}`), [id]);
    const [receive, setReceive] = useState(false);
    const cancel = async () => {
        if (!confirm('Cancelar esta encomenda?')) return;
        try {
            await api.post(`/purchases/${id}/cancel`);
            alert_listeners('Encomenda cancelada.');
            reload();
            changed();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title={c ? `Compra nº ${c.number} · ${c.supplier}` : 'Compra'}
            size="largo"
            close={close}
            rodape={
                c && (
                    <>
                        <button className="bt" onClick={() => printPurchase(c, company)}>
                            <Printer size={16} />
                            Nota de encomenda
                        </button>
                        {c.status === 'encomendada' && (
                            <>
                                <button className="bt perigo" onClick={cancel}>
                                    <XCircle size={16} />
                                    Cancelar
                                </button>
                                <button className="bt pri" onClick={() => setReceive(true)}>
                                    <PackageCheck size={16} />
                                    Receber mercadoria
                                </button>
                            </>
                        )}
                    </>
                )
            }
        >
            {!c ? (
                <Loading />
            ) : (
                <div className="pilha">
                    <div className="mudo">
                        Encomendada {dateHour(c.created_at)}
                        {c.received_at && <> · recebida {dateHour(c.received_at)}</>}
                        {c.document && <> · {c.document}</>}
                    </div>
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Produto</th>
                                <th className="direita">Quantidade</th>
                                <th className="direita">Custo</th>
                                <th className="direita">Total</th>
                                <th>Lote</th>
                            </tr>
                        </thead>
                        <tbody>
                            {c.items.map((i: any) => (
                                <tr key={i.id}>
                                    <td>{i.name}</td>
                                    <td className="direita num">
                                        {qty(i.quantity)} {i.unidade}
                                    </td>
                                    <td className="direita num">{money(i.unit_cost)}</td>
                                    <td className="direita num">{money(i.quantity * i.unit_cost)}</td>
                                    <td>{i.batch ? `${i.batch} · ${date(i.expiry)}` : '—'}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <h2 className="direita num">Total {money(c.total)}</h2>
                </div>
            )}
            {receive && c && (
                <Receive
                    compra={c}
                    close={() => setReceive(false)}
                    done={() => {
                        setReceive(false);
                        reload();
                        changed();
                        alert_listeners('Mercadoria recebida e stock actualizado.');
                    }}
                />
            )}
        </Modal>
    );
}

function Receive({ compra: purchase, close, done }: { compra: any; close: () => void; done: () => void }) {
    const showError = useError();
    const [items, setItems] = useState(
        purchase.items.map((i: any) => ({
            id: i.id,
            name: i.name,
            unidade: i.unidade,
            batch_req: i.track_batches,
            quantity: String(i.quantity),
            unit_cost: String(i.unit_cost),
            batch: '',
            expiry: '',
        })),
    );
    const [document, setDocument] = useState('');
    const [payment, setPayment] = useState<'pago' | 'prazo'>('prazo');
    const [method, setMethod] = useState('transferencia');
    const [due_date, setDueDate] = useState(todayMoreIso(30));
    const missingBatch = items.some((i: any) => i.batch_req && num(i.quantity) > 0 && (!i.batch || !i.expiry));
    const total = items.reduce((t: number, i: any) => t + num(i.quantity) * num(i.unit_cost), 0);
    const ir = async () => {
        try {
            await api.post(`/purchases/${purchase.id}/receive`, {
                document,
                pagamento: payment,
                method,
                due_date,
                items: items.map((i: any) => ({
                    id: i.id,
                    quantity: num(i.quantity),
                    unit_cost: num(i.unit_cost),
                    batch: i.batch,
                    expiry: i.expiry,
                })),
            });
            done();
        } catch (e) {
            showError(e);
        }
    };
    return (
        <Modal
            title="Receber mercadoria"
            size="largo"
            close={close}
            rodape={
                <>
                    <button className="bt" onClick={close}>
                        Voltar
                    </button>
                    <button className="bt pri" disabled={missingBatch} onClick={ir}>
                        Dar entrada ({money(total)})
                    </button>
                </>
            }
        >
            <div className="pilha">
                <p className="mudo">Corrija o que realmente chegou (0 = não veio).</p>
                <table className="tabela">
                    <thead>
                        <tr>
                            <th>Produto</th>
                            <th className="direita">Chegou</th>
                            <th className="direita">Custo</th>
                            <th>Lote</th>
                            <th>Validade</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((i: any, k: number) => {
                            const mud = (c: string, v: string) =>
                                setItems(items.map((x: any, j: number) => (j === k ? { ...x, [c]: v } : x)));
                            return (
                                <tr key={i.id}>
                                    <td>
                                        {i.name}
                                        <div className="fraco">{i.unidade}</div>
                                    </td>
                                    <td className="direita">
                                        <Entry
                                            inputMode="decimal"
                                            className="num"
                                            style={{ width: 90, textAlign: 'right' }}
                                            value={i.quantity}
                                            onChange={(e) => mud('quantity', e.target.value)}
                                        />
                                    </td>
                                    <td className="direita">
                                        <Entry
                                            inputMode="decimal"
                                            className="num"
                                            style={{ width: 100, textAlign: 'right' }}
                                            value={i.unit_cost}
                                            onChange={(e) => mud('unit_cost', e.target.value)}
                                        />
                                    </td>
                                    <td>
                                        {i.batch_req ? (
                                            <Entry
                                                style={{ width: 110 }}
                                                value={i.batch}
                                                onChange={(e) => mud('batch', e.target.value.toUpperCase())}
                                                placeholder="obrigatório"
                                            />
                                        ) : (
                                            '—'
                                        )}
                                    </td>
                                    <td>
                                        {i.batch_req ? (
                                            <Entry
                                                type="date"
                                                style={{ width: 150 }}
                                                value={i.expiry}
                                                onChange={(e) => mud('expiry', e.target.value)}
                                            />
                                        ) : (
                                            '—'
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {missingBatch && <Alert type="aviso">Os medicamentos com lote precisam do número do lote e da validade.</Alert>}
                <div className="grade g3">
                    <Field label="Factura / guia do fornecedor">
                        <Entry value={document} onChange={(e) => setDocument(e.target.value)} />
                    </Field>
                    <Field label="Pagamento">
                        <Segments
                            value={payment}
                            change={setPayment}
                            options={[
                                ['prazo', 'A prazo'],
                                ['pago', 'Já pago'],
                            ]}
                        />
                    </Field>
                    {payment === 'prazo' ? (
                        <Field label="Pagar até">
                            <Entry type="date" value={due_date} onChange={(e) => setDueDate(e.target.value)} />
                        </Field>
                    ) : (
                        <Field label="Forma">
                            <Choice value={method} onChange={(e) => setMethod(e.target.value)}>
                                {Object.entries(METHODS).map(([k, n]) => (
                                    <option key={k} value={k}>
                                        {n}
                                    </option>
                                ))}
                            </Choice>
                        </Field>
                    )}
                </div>
            </div>
        </Modal>
    );
}
