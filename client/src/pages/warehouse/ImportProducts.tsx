// pages/warehouse/ImportProducts.tsx — registar muitos produtos por Excel: baixar o exemplar, carregar, conferir e guardar.
import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { useWarning } from '@/shared/contexts/WarningsContext';
import { Alert, Modal } from '@/shared/components/ui';
import { columnsFor, downloadTemplate, readFile, type ProductRow, type RowError } from '@/shared/utils/products-excel';

interface Summary {
    ready: number;
    existing: RowError[];
    errors: RowError[];
    new_categories: string[];
    new_suppliers: string[];
    saved: number;
}
const NOTHING: Summary = { ready: 0, existing: [], errors: [], new_categories: [], new_suppliers: [], saved: 0 };
const MAX_ERRORS = 200;

const shortList = (l: string[]) => l.slice(0, 12).join(', ') + (l.length > 12 ? ` e mais ${l.length - 12}` : '');
const products = (n: number) => `${n} ${n === 1 ? 'produto' : 'produtos'}`;

export function ImportProducts({ categories, close, saved }: { categories: any[]; close: () => void; saved: () => void }) {
    const { type, s } = useSession();
    const warn = useWarning();
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState<'' | 'template' | 'read' | 'save'>('');
    const [error, setError] = useState('');
    const [fileName, setFileName] = useState('');
    const [rows, setRows] = useState<ProductRow[]>([]);
    const [result, setResult] = useState<Summary | null>(null);
    const titles = new Map(columnsFor(type).map((c) => [c.field, c.title]));

    const run = async (what: typeof busy, fn: () => Promise<void>) => {
        setBusy(what);
        setError('');
        try {
            await fn();
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setBusy('');
        }
    };

    const template = () =>
        run('template', async () => {
            const suppliers = await api.get<any[]>('/suppliers');
            await downloadTemplate({
                type,
                categories: categories.map((c) => c.name),
                suppliers: suppliers.filter((x) => x.active).map((x) => x.name),
                units: s.units.base,
                packs: s.units.packs,
            });
        });

    const choose = (file: File | undefined) => {
        if (!file) return;
        setResult(null);
        setFileName(file.name);
        run('read', async () => {
            const read = await readFile(file, type);
            const checked = read.rows.length ? await api.post<Summary>('/products/import', { rows: read.rows }) : NOTHING;
            setRows(read.rows);
            setResult({ ...checked, errors: [...read.errors, ...checked.errors].sort((a, b) => a.line - b.line) });
        });
    };

    const save = () =>
        run('save', async () => {
            const r = await api.post<Summary>('/products/import', { rows, confirm: true });
            warn(`${products(r.saved)} por Excel: guardado.`);
            saved();
        });

    const canSave = !!result && !result.errors.length && result.ready > 0;
    return (
        <Modal
            title="Produtos por Excel"
            size="largo"
            close={busy === 'save' ? () => undefined : close}
            rodape={
                <>
                    <button type="button" className="bt" disabled={busy === 'save'} onClick={close}>
                        Cancelar
                    </button>
                    <button type="button" className="bt pri" disabled={!canSave || !!busy} onClick={save}>
                        {busy === 'save' ? 'A guardar…' : canSave ? `Guardar ${products(result.ready)}` : 'Guardar'}
                    </button>
                </>
            }
        >
            <div className="pilha">
                <div className="grade g2">
                    <div className="pilha" style={{ gap: 8 }}>
                        <b>1. Descarregue o exemplar</b>
                        <span className="fraco">Traz todas as colunas do registo de produto, um exemplo e as instruções.</span>
                        <div>
                            <button type="button" className="bt" disabled={!!busy} onClick={template}>
                                <Download size={16} />
                                <span>Baixar exemplar</span>
                            </button>
                        </div>
                    </div>
                    <div className="pilha" style={{ gap: 8 }}>
                        <b>2. Carregue o ficheiro preenchido</b>
                        <span className="fraco">O sistema confere tudo e mostra o resultado. Só guarda quando confirmar.</span>
                        <div className="linha quebra">
                            <button type="button" className="bt" disabled={!!busy} onClick={() => input.current?.click()}>
                                <Upload size={16} />
                                <span>Escolher ficheiro Excel</span>
                            </button>
                            {fileName && <span className="fraco">{fileName}</span>}
                        </div>
                        <input
                            ref={input}
                            type="file"
                            accept=".xlsx"
                            hidden
                            onChange={(e) => {
                                choose(e.target.files?.[0]);
                                e.target.value = ''; // permite carregar outra vez o mesmo ficheiro depois de corrigido
                            }}
                        />
                    </div>
                </div>

                {busy === 'read' && <div className="fraco">A ler o ficheiro…</div>}
                {error && <Alert>{error}</Alert>}

                {result && (
                    <>
                        {result.errors.length > 0 ? (
                            <Alert>
                                <b>
                                    {result.errors.length} {result.errors.length === 1 ? 'problema' : 'problemas'} no ficheiro.
                                </b>{' '}
                                <span>Corrija no Excel, guarde e carregue o ficheiro outra vez. Nada foi guardado.</span>
                            </Alert>
                        ) : result.ready > 0 ? (
                            <Alert type="ok">{`Tudo certo: ${products(result.ready)} para guardar.`}</Alert>
                        ) : (
                            <Alert type="info">Todos os produtos do ficheiro já existem. Não há nada para guardar.</Alert>
                        )}
                        {result.existing.length > 0 && result.ready + result.errors.length > 0 && (
                            <Alert type="info">
                                {`Já existem e não são alterados (${result.existing.length}): ${shortList(result.existing.map((x) => x.name || ''))}`}
                            </Alert>
                        )}
                        {result.new_categories.length > 0 && (
                            <Alert type="info">{`Categorias novas a criar: ${shortList(result.new_categories)}`}</Alert>
                        )}
                        {result.new_suppliers.length > 0 && (
                            <Alert type="info">{`Fornecedores novos a criar: ${shortList(result.new_suppliers)}`}</Alert>
                        )}
                        {result.errors.length > 0 && (
                            <div className="tabela-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
                                <table className="tabela">
                                    <thead>
                                        <tr>
                                            <th>Linha</th>
                                            <th>Produto</th>
                                            <th>Coluna</th>
                                            <th>Problema</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {result.errors.slice(0, MAX_ERRORS).map((e, i) => (
                                            <tr key={i}>
                                                <td className="num">{e.line}</td>
                                                <td>{e.name || '—'}</td>
                                                <td>{titles.get(e.field || '') || '—'}</td>
                                                <td>{e.message}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {result.errors.length > MAX_ERRORS && (
                                    <div className="fraco">{`E mais ${result.errors.length - MAX_ERRORS} problemas.`}</div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
        </Modal>
    );
}
