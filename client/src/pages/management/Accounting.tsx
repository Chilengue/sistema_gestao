// pages/management/Accounting.tsx — contabilidade: resultado do período, situação da empresa e os mapas para o contabilista.
// As contas são feitas no servidor (modules/reports/accounting.service.ts); aqui só se mostram e se baixam.
import { useState } from 'react';
import { FileSpreadsheet, Printer } from 'lucide-react';
import { api, qs } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { useError } from '@/shared/contexts/WarningsContext';
import BlockedFeature from '@/shared/components/BlockedFeature';
import Download from '@/shared/components/Download';
import { Alert, Empty, Entry, Header, Loading } from '@/shared/components/ui';
import { useData } from '@/shared/hooks';
import { downloadExcel, fileName } from '@/shared/utils/download';
import { formattingCell, printReport, type Rel } from '@/shared/utils/print';
import { money, todayIso } from '@/shared/utils/formatting';
import type { Product } from '@/shared/utils/prices';

interface Info {
    id: string;
    group: string;
    title: string;
    description: string;
    period?: boolean;
}
/** Relatórios de outros grupos que o contabilista também precisa. */
const EXTRA = ['stock-value', 'receivables', 'payables'];
const KPIS = ['Vendas líquidas', 'Lucro bruto', 'Resultado líquido'];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function periods(): [string, string, string][] {
    const today = todayIso();
    const [y, m] = today.split('-').map(Number);
    return [
        ['Este mês', `${today.slice(0, 7)}-01`, today],
        ['Mês passado', iso(new Date(y, m - 2, 1)), iso(new Date(y, m - 1, 0))],
        ['Este ano', `${y}-01-01`, today],
        ['Ano passado', `${y - 1}-01-01`, `${y - 1}-12-31`],
    ];
}

export default function Accounting() {
    const { company, s: session } = useSession();
    const blocked = session.license.status === 'at_overdue';
    const showError = useError();
    const PERIODS = periods();
    const [from, setFrom] = useState(PERIODS[0][1]);
    const [until, setUntil] = useState(PERIODS[0][2]);
    const [busy, setBusy] = useState(false);
    const valid = !!from && !!until && from <= until;
    const get = (id: string) => api.get<Rel>(`/reports/${id}` + qs({ from, until }));

    const { data: list } = useData<Info[]>(() => (blocked ? Promise.resolve([]) : api.get('/reports')), [blocked]);
    const { data: result, erro: error } = useData<Rel | null>(
        () => (blocked || !valid ? Promise.resolve(null) : get('income-statement')),
        [from, until, blocked],
    );
    const { data: position } = useData<Rel | null>(() => (blocked ? Promise.resolve(null) : get('financial-position')), [blocked]);
    const { data: products } = useData<Product[]>(() => (blocked ? Promise.resolve([]) : api.get('/products')), [blocked]);
    if (blocked) return <BlockedFeature name="Contabilidade" />;

    const maps = [...(list || []).filter((r) => r.group === 'Contabilidade'), ...(list || []).filter((r) => EXTRA.includes(r.id))];
    const noCost = (products || []).filter((p) => p.track_stock && !(p.cost_price > 0)).length;
    const everything = async () => {
        setBusy(true);
        try {
            const all = await Promise.all(maps.map((r) => get(r.id)));
            await downloadExcel(all, company, fileName('contabilidade', { from, until }));
        } catch (e) {
            showError(e);
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <Header title="Contabilidade" sub="Resultado da empresa, IVA e os mapas para entregar ao contabilista.">
                <button className="bt pri" disabled={!valid || !maps.length || busy} onClick={everything}>
                    <FileSpreadsheet size={16} />
                    <span>{busy ? 'A preparar…' : 'Baixar tudo (Excel)'}</span>
                </button>
            </Header>
            <div className="linha quebra" style={{ marginBottom: 14, gap: 8 }}>
                <Entry type="date" aria-label="De" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 155 }} />
                <Entry type="date" aria-label="Até" value={until} onChange={(e) => setUntil(e.target.value)} style={{ width: 155 }} />
                {PERIODS.map(([name, a, b]) => (
                    <button
                        key={name}
                        className={`bt p ${from === a && until === b ? 'pri' : ''}`}
                        onClick={() => {
                            setFrom(a);
                            setUntil(b);
                        }}
                    >
                        {name}
                    </button>
                ))}
            </div>
            <div className="pilha">
                {!valid && <Alert>A data inicial tem de ser antes da final.</Alert>}
                {error && <Alert>{error}</Alert>}
                {noCost > 0 && (
                    <Alert type="aviso">
                        {`${noCost} ${noCost === 1 ? 'produto está' : 'produtos estão'} sem preço de custo. Enquanto o custo for zero, o lucro aparece maior do que é. Preencha o custo em Produtos ou na entrada de mercadoria.`}
                    </Alert>
                )}
                {valid && result && (
                    <div className="mini-kpis">
                        {result.lines
                            .filter((l) => KPIS.includes(l.label))
                            .map((l) => (
                                <div key={l.label}>
                                    <span>{l.label}</span>
                                    <b className="num" style={{ color: l.value < 0 ? 'var(--erro)' : undefined }}>
                                        {money(l.value)}
                                    </b>
                                </div>
                            ))}
                    </div>
                )}
                <div className="contab-grade">
                    {valid && <Statement rel={result} />}
                    <Statement rel={position} />
                </div>
                <div className="cartao">
                    <h2>Mapas e relatórios</h2>
                    <p className="mudo">Cada mapa usa o período escolhido em cima.</p>
                    {!list ? (
                        <Loading />
                    ) : (
                        maps.map((r) => (
                            <div className="contab-mapa" key={r.id}>
                                <div>
                                    <b>{r.title}</b>
                                    <div className="fraco">{r.description}</div>
                                </div>
                                <div className="linha quebra" style={{ gap: 6 }}>
                                    <Download load={() => get(r.id)} disabled={!valid} />
                                    <button
                                        className="bt p"
                                        title="Imprimir"
                                        aria-label={`Imprimir: ${r.title}`}
                                        disabled={!valid}
                                        onClick={() =>
                                            get(r.id)
                                                .then((x) => printReport(x, company))
                                                .catch(showError)
                                        }
                                    >
                                        <Printer size={15} />
                                    </button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </>
    );
}

/** Contas em linhas, com os subtotais a negrito. */
function Statement({ rel }: { rel: Rel | null }) {
    if (!rel) return <Loading />;
    return (
        <div className="cartao">
            <h2>{rel.title}</h2>
            <p className="fraco" style={{ margin: '4px 0 10px' }}>
                {rel.description}
            </p>
            {!rel.lines.length ? (
                <Empty text="Sem dados para este período." />
            ) : (
                <div className="contas">
                    {rel.lines.map((l) => (
                        <div key={l.label} className={l.bold ? 'forte' : ''}>
                            <span>{l.label}</span>
                            <span className="num">{formattingCell(l.value, 'money')}</span>
                            {'share' in l && <span className="num fraco">{formattingCell(l.share, 'pct')}</span>}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
