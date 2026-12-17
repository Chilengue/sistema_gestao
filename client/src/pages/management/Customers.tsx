// pages/gestao/Clientes.tsx — clientes da empresa. Cada pessoa regista-se uma vez em cada negócio:
// o formulário verifica logo (enquanto se escreve) se o telefone, NUIT, email ou documento já existem.
import { useEffect, useRef, useState } from 'react';
import { Edit3, Plus, UserCheck, UserX } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Toggle, Modal, SearchBox, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { normalizePhone, R, validate } from '@/shared/utils/validation';
import { date, dateHour, money, phonePretty, todayIso } from '@/shared/utils/formatting';

export type TypeCustomer = 'individual' | 'empresa';
export const TYPES_CUSTOMER: Record<TypeCustomer, string> = { individual: 'Individual', empresa: 'Empresarial' };

export interface Customer {
    id: number;
    type: TypeCustomer;
    name: string;
    phone: string;
    email: string;
    nuit: string;
    document: string;
    birth_date: string | null;
    address: string;
    obs: string;
    active: boolean;
    credit_limit?: number;
    debt?: number;
    purchases?: number;
    total_spent?: number;
    last_purchase?: string | null;
    has_account?: boolean;
}

const EMPTY = {
    type: 'individual' as TypeCustomer,
    name: '',
    phone: '',
    email: '',
    nuit: '',
    document: '',
    birth_date: '',
    address: '',
    obs: '',
    credit_limit: '',
};

const RULES = {
    name: [
        (v: unknown, d: Record<string, any>) =>
            d.type === 'empresa' ? R.minimum(2, 'Escreva o nome da empresa.')(v, d) : R.namePerson()(v, d),
    ],
    phone: [R.phone(true)],
    email: [R.email()],
    nuit: [R.nuit()],
    document: [R.document()],
    birth_date: [R.datePast()],
};

export default function Customers() {
    const { manager, type } = useSession();
    const [q, setQ] = useState('');
    const [inactive, setInactive] = useState(false);
    const [typeFilter, setTypeFilter] = useState<'' | TypeCustomer>('');
    const [edit, setEdit] = useState<Customer | null | 'novo'>(null);
    const [ver, setVer] = useState<number | null>(null);
    const alert_listeners = useWarning();
    const showError = useError();
    const {
        data: all,
        loading,
        reload,
    } = useData<Customer[]>(() => api.get('/customers' + qs({ q, inactive: inactive ? 1 : '' })), [q, inactive]);
    const data = all && (typeFilter ? all.filter((c) => c.type === typeFilter) : all);

    const flip = async (c: Customer) => {
        try {
            await api.patch(`/customers/${c.id}/active`, { active: !c.active });
            alert_listeners(c.active ? 'Cliente desactivado.' : 'Cliente reactivado.');
            reload();
        } catch (e) {
            showError(e);
        }
    };

    return (
        <>
            <Header
                title={type === 'farmacia' ? 'Clientes e utentes' : 'Clientes'}
                sub="Cada pessoa só pode ser registada uma vez nesta empresa (telefone, NUIT, email e documento não se repetem)."
            >
                <button className="bt pri" onClick={() => setEdit('novo')}>
                    <Plus size={16} />
                    Novo cliente
                </button>
            </Header>
            <div className="linha" style={{ marginBottom: 12 }}>
                <SearchBox value={q} change={setQ} placeholder="Nome, telefone, NUIT, email ou documento" />
                <Segments
                    value={typeFilter}
                    change={setTypeFilter}
                    options={[
                        ['', 'Todos'],
                        ['individual', 'Individuais'],
                        ['empresa', 'Empresariais'],
                    ]}
                />
                {manager && <Toggle checked={inactive} change={setInactive} label="Mostrar desactivados" />}
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text={q ? 'Nenhum cliente encontrado.' : 'Ainda não há clientes.'} />
                ) : (
                    <div className="tabela-wrap">
                        <table className="tabela">
                            <thead>
                                <tr>
                                    <th>Nome</th>
                                    <th>Tipo</th>
                                    <th>Telefone</th>
                                    <th>NUIT</th>
                                    <th>Email</th>
                                    <th className="direita">Compras</th>
                                    <th className="direita">Total gasto</th>
                                    <th className="direita">Deve</th>
                                    <th>Última compra</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {data.map((c) => (
                                    <tr key={c.id} className={`clicavel ${c.active ? '' : 'inativo'}`} onClick={() => setVer(c.id)}>
                                        <td>
                                            <b>{c.name}</b>
                                            {!c.active && (
                                                <span className="tag" style={{ marginLeft: 6 }}>
                                                    desactivado
                                                </span>
                                            )}
                                            {c.has_account && (
                                                <span
                                                    className="tag info"
                                                    style={{ marginLeft: 6 }}
                                                    title="Tem conta na página de pedidos online"
                                                >
                                                    conta online
                                                </span>
                                            )}
                                        </td>
                                        <td>
                                            <span className={`tag ${c.type === 'empresa' ? 'pri' : ''}`}>
                                                {TYPES_CUSTOMER[c.type] || TYPES_CUSTOMER.individual}
                                            </span>
                                        </td>
                                        <td className="num">{phonePretty(c.phone)}</td>
                                        <td className="num">{c.nuit || '—'}</td>
                                        <td>{c.email || '—'}</td>
                                        <td className="direita num">{c.purchases}</td>
                                        <td className="direita num">{money(c.total_spent)}</td>
                                        <td className="direita num">{c.debt ? <span className="tag aviso">{money(c.debt)}</span> : '—'}</td>
                                        <td>{c.last_purchase ? date(c.last_purchase) : '—'}</td>
                                        <td className="direita" onClick={(e) => e.stopPropagation()}>
                                            <div className="linha" style={{ justifyContent: 'flex-end', gap: 4 }}>
                                                <button className="bt p fantasma" title="Editar" onClick={() => setEdit(c)}>
                                                    <Edit3 size={15} />
                                                </button>
                                                {manager && (
                                                    <button
                                                        className="bt p fantasma"
                                                        title={c.active ? 'Desactivar' : 'Reactivar'}
                                                        onClick={() => flip(c)}
                                                    >
                                                        {c.active ? <UserX size={15} /> : <UserCheck size={15} />}
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
            {edit && (
                <FormCustomer
                    customer={edit === 'novo' ? null : edit}
                    close={() => setEdit(null)}
                    saved={() => {
                        setEdit(null);
                        reload();
                    }}
                />
            )}
            {ver && <DetailCustomer id={ver} close={() => setVer(null)} />}
        </>
    );
}

/** Formulário de cliente (usado também no ecrã de venda). */
export function FormCustomer({
    customer,
    close,
    saved,
    nameInitial = '',
}: {
    customer: Customer | null;
    close: () => void;
    saved: (c: Customer) => void;
    nameInitial?: string;
}) {
    const { manager } = useSession();
    const alert_listeners = useWarning();
    const f = useForm(
        customer
            ? {
                  type: (customer.type || 'individual') as TypeCustomer,
                  name: customer.name,
                  phone: phonePretty(customer.phone),
                  email: customer.email,
                  nuit: customer.nuit,
                  document: customer.document,
                  birth_date: customer.birth_date || '',
                  address: customer.address,
                  obs: customer.obs,
                  credit_limit: customer.credit_limit ? String(customer.credit_limit) : '',
              }
            : { ...EMPTY, name: nameInitial },
    );
    const [duplicates, setDuplicates] = useState<Record<string, { id: number; name: string; message: string }>>({});
    const [errorGeneral, setErrorGeneral] = useState('');
    const timer = useRef<number>();

    // verificação de duplicados enquanto se escreve (com pequena espera)
    useEffect(() => {
        window.clearTimeout(timer.current);
        const tel = normalizePhone(f.v.phone);
        const p = {
            phone: tel || '',
            email: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.v.email.trim()) ? f.v.email.trim() : '',
            nuit: /^\d{9}$/.test(f.v.nuit.replace(/\s/g, '')) ? f.v.nuit.replace(/\s/g, '') : '',
            document: f.v.document.replace(/[\s.-]/g, '').length >= 6 ? f.v.document : '',
        };
        if (!p.phone && !p.email && !p.nuit && !p.document) {
            setDuplicates({});
            return;
        }
        timer.current = window.setTimeout(() => {
            api.get('/customers/check' + qs({ ...p, ignore: customer?.id }))
                .then(setDuplicates)
                .catch(() => undefined);
        }, 350);
        return () => window.clearTimeout(timer.current);
    }, [f.v.phone, f.v.email, f.v.nuit, f.v.document, customer?.id]);

    const save = () => {
        const e = validate(f.v, RULES);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        setErrorGeneral('');
        f.submit(
            async () => {
                const body = { ...f.v, credit_limit: Number(String(f.v.credit_limit).replace(',', '.')) || 0 };
                const c = customer
                    ? await api.put<Customer>(`/customers/${customer.id}`, body)
                    : await api.post<Customer>('/customers', body);
                alert_listeners(customer ? 'Cliente actualizado.' : 'Cliente registado.');
                saved(c);
            },
            (x: any) => setErrorGeneral(x.message),
        );
    };

    const error = (k: keyof typeof EMPTY) => f.errors[k] || duplicates[k]?.message;
    const agoDuplicates = Object.keys(duplicates).length > 0;

    return (
        <Modal
            title={customer ? 'Editar cliente' : 'Novo cliente'}
            close={close}
            onSubmit={save}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={f.aSave || agoDuplicates}>
                        {f.aSave ? 'A guardar…' : 'Guardar'}
                    </button>
                </>
            }
        >
            <div className="pilha">
                {errorGeneral && <Alert>{errorGeneral}</Alert>}
                {agoDuplicates && (
                    <Alert type="aviso">
                        Este cliente já está registado nesta empresa: <b>&nbsp;{Object.values(duplicates)[0].name}</b>. Procure-o na lista
                        em vez de o registar outra vez.
                    </Alert>
                )}
                <Field label="Tipo de cliente">
                    <Segments
                        value={f.v.type}
                        change={(t) => f.change('type', t)}
                        options={[
                            ['individual', 'Individual (pessoa)'],
                            ['empresa', 'Empresarial (empresa)'],
                        ]}
                    />
                </Field>
                <Field
                    label={f.v.type === 'empresa' ? 'Nome da empresa' : 'Nome completo'}
                    required
                    erro={f.errors.name}
                    help={f.v.type === 'empresa' ? 'Ex.: Construções Matola, Lda' : undefined}
                >
                    <Entry autoFocus autoComplete="off" value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
                </Field>
                <div className="grade g2">
                    <Field label="Telefone" required erro={error('phone')} help="Ex.: 84 123 4567">
                        <Entry inputMode="tel" value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} />
                    </Field>
                    <Field label="Email" erro={error('email')}>
                        <Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                    </Field>
                    <Field
                        label="NUIT"
                        erro={error('nuit')}
                        help={f.v.type === 'empresa' ? '9 dígitos · sai no recibo da empresa' : '9 dígitos'}
                    >
                        <Entry inputMode="numeric" maxLength={11} value={f.v.nuit} onChange={(e) => f.change('nuit', e.target.value)} />
                    </Field>
                    {f.v.type === 'individual' && (
                        <>
                            <Field label="BI / passaporte" erro={error('document')} help="BI: 12 números e 1 letra">
                                <Entry value={f.v.document} onChange={(e) => f.change('document', e.target.value.toUpperCase())} />
                            </Field>
                            <Field label="Data de nascimento" erro={f.errors.birth_date}>
                                <Entry
                                    type="date"
                                    max={todayIso()}
                                    value={f.v.birth_date}
                                    onChange={(e) => f.change('birth_date', e.target.value)}
                                />
                            </Field>
                        </>
                    )}
                    <Field label="Endereço" erro={f.errors.address}>
                        <Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} />
                    </Field>
                </div>
                {manager && (
                    <Field label="Limite de crédito" erro={f.errors.credit_limit} help="0 = não pode comprar a crédito (fiado)">
                        <Entry
                            inputMode="decimal"
                            value={f.v.credit_limit}
                            onChange={(e) => f.change('credit_limit', e.target.value)}
                            placeholder="0,00"
                        />
                    </Field>
                )}
                <Field label="Observações" erro={f.errors.obs}>
                    <textarea
                        className="entrada"
                        value={f.v.obs}
                        onChange={(e) => f.change('obs', e.target.value)}
                        placeholder="Alergias, preferências, obra…"
                    />
                </Field>
            </div>
        </Modal>
    );
}

function DetailCustomer({ id, close }: { id: number; close: () => void }) {
    const { data: c } = useData<any>(() => api.get(`/customers/${id}`), [id]);
    return (
        <Modal title={c?.name || 'Cliente'} close={close} size="largo">
            {!c ? (
                <Loading />
            ) : (
                <div className="pilha">
                    <div className="grade g3">
                        <div className="cartao kpi">
                            <div>
                                <b>{c.summary.purchases}</b>
                                <span>Compras</span>
                            </div>
                        </div>
                        <div className="cartao kpi">
                            <div>
                                <b className="num">{money(c.summary.total_spent)}</b>
                                <span>Total gasto</span>
                            </div>
                        </div>
                        <div className="cartao kpi">
                            <div>
                                <b className="num">{money(c.summary.ticket_average)}</b>
                                <span>Ticket médio</span>
                            </div>
                        </div>
                    </div>
                    <div className="grade g2 mudo">
                        <span>
                            Tipo: <b>{TYPES_CUSTOMER[c.type as TypeCustomer] || TYPES_CUSTOMER.individual}</b>
                        </span>
                        <span />
                        <span>
                            Telefone: <b>{phonePretty(c.phone)}</b>
                        </span>
                        <span>
                            Email: <b>{c.email || '—'}</b>
                        </span>
                        <span>
                            NUIT: <b>{c.nuit || '—'}</b>
                        </span>
                        <span>
                            Documento: <b>{c.document || '—'}</b>
                        </span>
                        <span>
                            Nascimento: <b>{date(c.birth_date)}</b>
                        </span>
                        <span>
                            Registado: <b>{date(c.created_at)}</b>
                        </span>
                    </div>
                    {c.obs && <Alert type="info">{c.obs}</Alert>}
                    <h3>Últimas compras</h3>
                    {c.purchases_recent.length ? (
                        <table className="tabela">
                            <tbody>
                                {c.purchases_recent.map((v: any) => (
                                    <tr key={v.id} className={v.status === 'cancelada' ? 'inativo' : ''}>
                                        <td>Venda nº {v.number}</td>
                                        <td>{dateHour(v.created_at)}</td>
                                        <td className="direita num">{money(v.total)}</td>
                                        <td>{v.status === 'cancelada' && <span className="tag erro">cancelada</span>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <Empty text="Ainda não comprou." />
                    )}
                </div>
            )}
        </Modal>
    );
}
