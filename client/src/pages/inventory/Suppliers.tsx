// pages/inventory/Suppliers.tsx — suppliers (medicine warehouses / material distributors).
import { useState } from 'react';
import { Edit3, Plus } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { Alert, Header, Field, Loading, Entry, Switch, Modal, Empty } from '@/shared/components/ui';
import { useNotice } from '@/shared/contexts/ToastContext';
import { useData, useForm } from '@/shared/hooks';
import { R, validate } from '@/shared/utils/validation';
import { prettyPhone } from '@/shared/utils/format';

export default function Suppliers() {
    const { type } = useSession();
    const [edit, setEdit] = useState<any | 'novo' | null>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/suppliers'), []);
    return (
        <>
            <Header title={type === 'pharmacy' ? 'Fornecedores e armazéns' : 'Fornecedores'}>
                <button className="bt pri" onClick={() => setEdit('novo')}><Plus size={16} />Novo fornecedor</button>
            </Header>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Ainda não há fornecedores." /> : (
                    <table className="tabela">
                        <thead><tr><th>Nome</th><th>NUIT</th><th>Telefone</th><th>Email</th><th className="direita">Produtos</th><th /></tr></thead>
                        <tbody>
                            {data.map((f) => (
                                <tr key={f.id} className={f.active ? '' : 'inativo'}>
                                    <td><b>{f.name}</b><div className="fraco">{f.address}</div></td><td>{f.tax_id || '—'}</td>
                                    <td>{prettyPhone(f.phone) || '—'}</td><td>{f.email || '—'}</td><td className="direita">{f.products}</td>
                                    <td className="direita"><button className="bt p fantasma" onClick={() => setEdit(f)}><Edit3 size={15} /></button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {edit && <SupplierForm f0={edit === 'novo' ? null : edit} close={() => setEdit(null)} saved={() => { setEdit(null); reload(); }} />}
        </>
    );
}

function SupplierForm({ f0, close, saved }: { f0: any; close: () => void; saved: () => void }) {
    const notify = useNotice();
    const [error, setError] = useState('');
    const f = useForm({ name: f0?.name || '', tax_id: f0?.tax_id || '', phone: f0?.phone || '', email: f0?.email || '', address: f0?.address || '', active: f0?.active ?? true });
    const save = () => {
        const e = validate(f.v, { name: [R.minimum(2, 'Escreva o nome.')], tax_id: [R.tax_id()], phone: [R.phone()], email: [R.email()] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submeter(async () => {
            if (f0) await api.put(`/suppliers/${f0.id}`, f.v); else await api.post('/suppliers', f.v);
            notify('Fornecedor guardado.'); saved();
        }, (x: any) => setError(x.message));
    };
    return (
        <Modal title={f0 ? 'Editar fornecedor' : 'Novo fornecedor'} close={close} onSubmit={save}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={f.saving}>Guardar</button></>}>
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                <Field label="Nome" required error={f.errors.name}><Entry autoFocus value={f.v.name} onChange={(e) => f.change('name', e.target.value)} /></Field>
                <div className="grade g2">
                    <Field label="NUIT" error={f.errors.tax_id}><Entry value={f.v.tax_id} onChange={(e) => f.change('tax_id', e.target.value)} /></Field>
                    <Field label="Telefone" error={f.errors.phone}><Entry value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} /></Field>
                </div>
                <Field label="Email" error={f.errors.email}><Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} /></Field>
                <Field label="Endereço"><Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} /></Field>
                <Switch checked={f.v.active} onChange={(x) => f.change('active', x)} label="Activo" />
            </div>
        </Modal>
    );
}
