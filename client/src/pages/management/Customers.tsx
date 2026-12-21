// pages/management/Customers.tsx — the company's customers. Each person is registered once per business:
// the form checks right away (while typing) whether the phone, tax id, email or document already exist.
import { useEffect, useRef, useState } from 'react';
import { Edit3, Plus, UserCheck, UserX } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Switch, Modal, SearchBox, Segments, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData, useForm } from '@/shared/hooks';
import { normalizePhone, R, validate } from '@/shared/utils/validation';
import { date, dateTime, money, prettyPhone } from '@/shared/utils/format';

export type CustomerType = 'individual' | 'company';
export const CUSTOMER_TYPES: Record<CustomerType, string> = { individual: 'Individual', company: 'Empresarial' };

export interface Customer {
    id: number; type: CustomerType; name: string; phone: string; email: string; tax_id: string; document: string; birth_date: string | null;
    address: string; notes: string; active: boolean; credit_limit?: number; debt?: number; purchases?: number; total_spent?: number; last_purchase_at?: string | null; has_account?: boolean;
}

const EMPTY = { type: 'individual' as CustomerType, name: '', phone: '', email: '', tax_id: '', document: '', birth_date: '', address: '', notes: '', credit_limit: '' };

const RULES = {
    name: [(v: unknown, d: Record<string, any>) => (d.type === 'company' ? R.minimum(2, 'Escreva o nome da empresa.')(v, d) : R.personName()(v, d))],
    phone: [R.phone(true)],
    email: [R.email()],
    tax_id: [R.tax_id()],
    document: [R.document()],
    birth_date: [R.pastDate()],
};

export default function Customers() {
    const { manager, type } = useSession();
    const [q, setQ] = useState('');
    const [inactive, setInactive] = useState(false);
    const [filterType, setFilterType] = useState<'' | CustomerType>('');
    const [edit, setEdit] = useState<Customer | null | 'novo'>(null);
    const [version, setView] = useState<number | null>(null);
    const notify = useNotice();
    const showError = useError();
    const { data: all, loading, reload } = useData<Customer[]>(() => api.get('/customers' + qs({ q, inactive: inactive ? 1 : '' })), [q, inactive]);
    const data = all && (filterType ? all.filter((c) => c.type === filterType) : all);

    const toggle = async (c: Customer) => {
        try {
            await api.patch(`/customers/${c.id}/active`, { active: !c.active });
            notify(c.active ? 'Cliente desactivado.' : 'Cliente reactivado.');
            reload();
        } catch (e) { showError(e); }
    };

    return (
        <>
            <Header title={type === 'pharmacy' ? 'Clientes e utentes' : 'Clientes'} sub="Cada pessoa só pode ser registada uma vez nesta empresa (telefone, NUIT, email e documento não se repetem).">
                <button className="bt pri" onClick={() => setEdit('novo')}><Plus size={16} />Novo cliente</button>
            </Header>
            <div className="linha" style={{ marginBottom: 12 }}>
                <SearchBox value={q} onChange={setQ} placeholder="Nome, telefone, NUIT, email ou documento" />
                <Segments value={filterType} onChange={setFilterType} options={[['', 'Todos'], ['individual', 'Individuais'], ['company', 'Empresariais']]} />
                {manager && <Switch checked={inactive} onChange={setInactive} label="Mostrar desactivados" />}
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text={q ? 'Nenhum cliente encontrado.' : 'Ainda não há clientes.'} /> : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead><tr><th>Nome</th><th>Tipo</th><th>Telefone</th><th>NUIT</th><th>Email</th><th className="direita">Compras</th><th className="direita">Total gasto</th><th className="direita">Deve</th><th>Última compra</th><th /></tr></thead>
                            <tbody>
                                {data.map((c) => (
                                    <tr key={c.id} className={`clicavel ${c.active ? '' : 'inativo'}`} onClick={() => setView(c.id)}>
                                        <td><b>{c.name}</b>{!c.active && <span className="tag" style={{ marginLeft: 6 }}>desactivado</span>}
                                            {c.has_account && <span className="tag info" style={{ marginLeft: 6 }} title="Tem conta na página de pedidos online">conta online</span>}</td>
                                        <td><span className={`tag ${c.type === 'company' ? 'pri' : ''}`}>{CUSTOMER_TYPES[c.type] || CUSTOMER_TYPES.individual}</span></td>
                                        <td className="num">{prettyPhone(c.phone)}</td>
                                        <td className="num">{c.tax_id || '—'}</td>
                                        <td>{c.email || '—'}</td>
                                        <td className="direita num">{c.purchases}</td>
                                        <td className="direita num">{money(c.total_spent)}</td>
                                        <td className="direita num">{c.debt ? <span className="tag aviso">{money(c.debt)}</span> : '—'}</td>
                                        <td>{c.last_purchase_at ? date(c.last_purchase_at) : '—'}</td>
                                        <td className="direita" onClick={(e) => e.stopPropagation()}>
                                            <div className="linha" style={{ justifyContent: 'flex-end', gap: 4 }}>
                                                <button className="bt p fantasma" title="Editar" onClick={() => setEdit(c)}><Edit3 size={15} /></button>
                                                {manager && <button className="bt p fantasma" title={c.active ? 'Desactivar' : 'Reactivar'} onClick={() => toggle(c)}>
                                                    {c.active ? <UserX size={15} /> : <UserCheck size={15} />}</button>}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {edit && <CustomerForm customer={edit === 'novo' ? null : edit} close={() => setEdit(null)} saved={() => { setEdit(null); reload(); }} />}
            {version && <CustomerDetail id={version} close={() => setView(null)} />}
        </>
    );
}

/** Customer form (also used on the sale screen). */
export function CustomerForm({ customer, close, saved, initialName = '' }: {
    customer: Customer | null; close: () => void; saved: (c: Customer) => void; initialName?: string;
}) {
    const { manager } = useSession();
    const notify = useNotice();
    const f = useForm(customer ? {
        type: (customer.type || 'individual') as CustomerType, name: customer.name, phone: prettyPhone(customer.phone), email: customer.email, tax_id: customer.tax_id, document: customer.document,
        birth_date: customer.birth_date || '', address: customer.address, notes: customer.notes, credit_limit: customer.credit_limit ? String(customer.credit_limit) : '',
    } : { ...EMPTY, name: initialName });
    const [duplicates, setDuplicates] = useState<Record<string, { id: number; name: string; message: string }>>({});
    const [generalError, setGeneralError] = useState('');
    const timer = useRef<number>();

    // duplicate check while typing (with a short delay)
    useEffect(() => {
        window.clearTimeout(timer.current);
        const tel = normalizePhone(f.v.phone);
        const p = {
            phone: tel || '',
            email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.v.email.trim()) ? f.v.email.trim() : '',
            tax_id: /^\d{9}$/.test(f.v.tax_id.replace(/\s/g, '')) ? f.v.tax_id.replace(/\s/g, '') : '',
            document: f.v.document.replace(/[\s.-]/g, '').length >= 6 ? f.v.document : '',
        };
        if (!p.phone && !p.email && !p.tax_id && !p.document) { setDuplicates({}); return; }
        timer.current = window.setTimeout(() => {
            api.get('/customers/check' + qs({ ...p, ignore_id: customer?.id })).then(setDuplicates).catch(() => undefined);
        }, 350);
        return () => window.clearTimeout(timer.current);
    }, [f.v.phone, f.v.email, f.v.tax_id, f.v.document, customer?.id]);

    const save = () => {
        const e = validate(f.v, RULES);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        setGeneralError('');
        f.submeter(async () => {
            const body = { ...f.v, credit_limit: Number(String(f.v.credit_limit).replace(',', '.')) || 0 };
            const c = customer ? await api.put<Customer>(`/customers/${customer.id}`, body) : await api.post<Customer>('/customers', body);
            notify(customer ? 'Cliente actualizado.' : 'Cliente registado.');
            saved(c);
        }, (x: any) => setGeneralError(x.message));
    };

    const error = (k: keyof typeof EMPTY) => f.errors[k] || duplicates[k]?.message;
    const haDuplicates = Object.keys(duplicates).length > 0;

    return (
        <Modal title={customer ? 'Editar cliente' : 'Novo cliente'} close={close} onSubmit={save}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button>
                <button className="bt pri" disabled={f.saving || haDuplicates}>{f.saving ? 'A guardar…' : 'Guardar'}</button></>}>
            <div className="pilha">
                {generalError && <Alert>{generalError}</Alert>}
                {haDuplicates && <Alert type="aviso">Este cliente já está registado nesta empresa: <b>&nbsp;{Object.values(duplicates)[0].name}</b>. Procure-o na lista em vez de o registar outra vez.</Alert>}
                <Field label="Tipo de cliente">
                    <Segments value={f.v.type} onChange={(t) => f.change('type', t)} options={[['individual', 'Individual (pessoa)'], ['company', 'Empresarial (empresa)']]} />
                </Field>
                <Field label={f.v.type === 'company' ? 'Nome da empresa' : 'Nome completo'} required error={f.errors.name}
                    help={f.v.type === 'company' ? 'Ex.: Construções Matola, Lda' : undefined}>
                    <Entry autoFocus autoComplete="off" value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
                </Field>
                <div className="grade g2">
                    <Field label="Telefone" required error={error('phone')} help="Ex.: 84 123 4567">
                        <Entry inputMode="tel" value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} />
                    </Field>
                    <Field label="Email" error={error('email')}>
                        <Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                    </Field>
                    <Field label="NUIT" error={error('tax_id')} help={f.v.type === 'company' ? '9 dígitos · sai no recibo da empresa' : '9 dígitos'}>
                        <Entry inputMode="numeric" maxLength={11} value={f.v.tax_id} onChange={(e) => f.change('tax_id', e.target.value)} />
                    </Field>
                    {f.v.type === 'individual' && <>
                        <Field label="BI / passaporte" error={error('document')} help="BI: 12 números e 1 letra">
                            <Entry value={f.v.document} onChange={(e) => f.change('document', e.target.value.toUpperCase())} />
                        </Field>
                        <Field label="Data de nascimento" error={f.errors.birth_date}>
                            <Entry type="date" max={new Date().toISOString().slice(0, 10)} value={f.v.birth_date} onChange={(e) => f.change('birth_date', e.target.value)} />
                        </Field>
                    </>}
                    <Field label="Endereço" error={f.errors.address}>
                        <Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} />
                    </Field>
                </div>
                {manager && <Field label="Limite de crédito" error={f.errors.credit_limit} help="0 = não pode comprar a crédito (fiado)">
                    <Entry inputMode="decimal" value={f.v.credit_limit} onChange={(e) => f.change('credit_limit', e.target.value)} placeholder="0,00" />
                </Field>}
                <Field label="Observações" error={f.errors.notes}>
                    <textarea className="entrada" value={f.v.notes} onChange={(e) => f.change('notes', e.target.value)} placeholder="Alergias, preferências, obra…" />
                </Field>
            </div>
        </Modal>
    );
}

function CustomerDetail({ id, close }: { id: number; close: () => void }) {
    const { data: c } = useData<any>(() => api.get(`/customers/${id}`), [id]);
    return (
        <Modal title={c?.name || 'Cliente'} close={close} size="largo">
            {!c ? <Loading /> : (
                <div className="pilha">
                    <div className="grade g3">
                        <div className="cartao kpi"><div><b>{c.summary.purchases}</b><span>Compras</span></div></div>
                        <div className="cartao kpi"><div><b className="num">{money(c.summary.total_spent)}</b><span>Total gasto</span></div></div>
                        <div className="cartao kpi"><div><b className="num">{money(c.summary.average_ticket)}</b><span>Ticket médio</span></div></div>
                    </div>
                    <div className="grade g2 mudo">
                        <span>Tipo: <b>{CUSTOMER_TYPES[c.type as CustomerType] || CUSTOMER_TYPES.individual}</b></span><span />
                        <span>Telefone: <b>{prettyPhone(c.phone)}</b></span><span>Email: <b>{c.email || '—'}</b></span>
                        <span>NUIT: <b>{c.tax_id || '—'}</b></span><span>Documento: <b>{c.document || '—'}</b></span>
                        <span>Nascimento: <b>{date(c.birth_date)}</b></span><span>Registado: <b>{date(c.created_at)}</b></span>
                    </div>
                    {c.notes && <Alert type="info">{c.notes}</Alert>}
                    <h3>Últimas compras</h3>
                    {c.recent_purchases.length ? (
                        <table className="tabela"><tbody>
                            {c.recent_purchases.map((v: any) => (
                                <tr key={v.id} className={v.status === 'cancelled' ? 'inativo' : ''}>
                                    <td>Venda nº {v.number}</td><td>{dateTime(v.created_at)}</td>
                                    <td className="direita num">{money(v.total)}</td><td>{v.status === 'cancelled' && <span className="tag erro">cancelada</span>}</td>
                                </tr>
                            ))}
                        </tbody></table>
                    ) : <Empty text="Ainda não comprou." />}
                </div>
            )}
        </Modal>
    );
}
