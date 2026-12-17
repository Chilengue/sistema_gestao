// pages/armazem/Fornecedores.tsx — fornecedores (armazéns de medicamentos / distribuidores de materiais).
import { useState } from 'react';
import { Edit3, Plus } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Toggle, Modal, Empty } from '@/shared/components/ui';
import { useWarning } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { R, validate } from '@/shared/utils/validation';
import { phonePretty } from '@/shared/utils/formatting';

export default function Suppliers() {
    const { type } = useSession();
    const [edit, setEdit] = useState<any | 'novo' | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/suppliers'), []);
    return (
        <>
            <Header title={type === 'farmacia' ? 'Fornecedores e armazéns' : 'Fornecedores'}>
                <button className="bt pri" onClick={() => setEdit('novo')}>
                    <Plus size={16} />
                    Novo fornecedor
                </button>
            </Header>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Ainda não há fornecedores." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Nome</th>
                                <th>NUIT</th>
                                <th>Telefone</th>
                                <th>Email</th>
                                <th className="direita">Produtos</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((f) => (
                                <tr key={f.id} className={f.active ? '' : 'inativo'}>
                                    <td>
                                        <b>{f.name}</b>
                                        <div className="fraco">{f.address}</div>
                                    </td>
                                    <td>{f.nuit || '—'}</td>
                                    <td>{phonePretty(f.phone) || '—'}</td>
                                    <td>{f.email || '—'}</td>
                                    <td className="direita">{f.products}</td>
                                    <td className="direita">
                                        <button className="bt p fantasma" onClick={() => setEdit(f)}>
                                            <Edit3 size={15} />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {edit && (
                <FormSupplier
                    f0={edit === 'novo' ? null : edit}
                    close={() => setEdit(null)}
                    saved={() => {
                        setEdit(null);
                        reload();
                    }}
                />
            )}
        </>
    );
}

function FormSupplier({ f0, close, saved }: { f0: any; close: () => void; saved: () => void }) {
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const f = useForm({
        name: f0?.name || '',
        nuit: f0?.nuit || '',
        phone: f0?.phone || '',
        email: f0?.email || '',
        address: f0?.address || '',
        active: f0?.active ?? true,
    });
    const save = () => {
        const e = validate(f.v, { name: [R.minimum(2, 'Escreva o nome.')], nuit: [R.nuit()], phone: [R.phone()], email: [R.email()] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(
            async () => {
                if (f0) await api.put(`/suppliers/${f0.id}`, f.v);
                else await api.post('/suppliers', f.v);
                alert_listeners('Fornecedor guardado.');
                saved();
            },
            (x: any) => setError(x.message),
        );
    };
    return (
        <Modal
            title={f0 ? 'Editar fornecedor' : 'Novo fornecedor'}
            close={close}
            onSubmit={save}
            rodape={
                <>
                    <button type="button" className="bt" onClick={close}>
                        Cancelar
                    </button>
                    <button className="bt pri" disabled={f.aSave}>
                        Guardar
                    </button>
                </>
            }
        >
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                <Field label="Nome" required erro={f.errors.name}>
                    <Entry autoFocus value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
                </Field>
                <div className="grade g2">
                    <Field label="NUIT" erro={f.errors.nuit}>
                        <Entry value={f.v.nuit} onChange={(e) => f.change('nuit', e.target.value)} />
                    </Field>
                    <Field label="Telefone" erro={f.errors.phone}>
                        <Entry value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} />
                    </Field>
                </div>
                <Field label="Email" erro={f.errors.email}>
                    <Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                </Field>
                <Field label="Endereço">
                    <Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} />
                </Field>
                <Toggle checked={f.v.active} change={(x) => f.change('active', x)} label="Activo" />
            </div>
        </Modal>
    );
}
