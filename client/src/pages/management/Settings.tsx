// pages/management/Settings.tsx — company, colours, receipt and printing, sales rules, users and categories.
import { useEffect, useState } from 'react';
import { Building2, Copy, Edit3, ExternalLink, Globe, Palette, Plus, Printer, Receipt, RotateCcw, ShieldCheck, SlidersHorizontal, Tags, Trash2, Users } from 'lucide-react';
import { Avatar, ChooseIcon, isPhoto, suggestedIcon, LOGOS, BUNDLES_CATEGORIES, photoUrl } from '@/shared/components/Icons';
import AccessTab from './Access';
import { quoteHtml, receiptHtml, printHtml, quoteTitle, saleTitle } from '@/shared/utils/print';
import { computeVat } from '@/shared/utils/prices';
import { credentialsSheet } from '@/pages/auth/SignIn';
import { api } from '@/shared/services/api';
import { useSession, type SessionData } from '@/shared/contexts/SessionContext';
import { applyTheme, PALETTES, variables, type Colors } from '@/shared/themes/theme';
import { Alert, Header, Field, Loading, Entry, Choice, Switch, Modal, Segments, Empty } from '@/shared/components/ui';
import { useNotice, useError } from '@/shared/contexts/ToastContext';
import { useData, useForm } from '@/shared/hooks';
import { R, validate } from '@/shared/utils/validation';
import { dateTime, roleName, ROLES, prettyPhone } from '@/shared/utils/format';

type Tab = 'company' | 'colors' | 'receipt' | 'regras' | 'users' | 'access' | 'categories';

export default function Settings() {
    const { type } = useSession();
    const [tab, setTab] = useState<Tab>('company');
    const rest = type === 'restaurant';
    const TABS: [Tab, string, typeof Palette][] = [
        ['company', 'Empresa', Building2], ['colors', 'Cores', Palette], ['receipt', 'Recibo e impressão', Receipt], ['regras', 'Vendas e regras', SlidersHorizontal],
        ['users', rest ? 'Contas de acesso' : 'Utilizadores', Users], ['access', 'Acessos e auditoria', ShieldCheck],
        ['categories', rest ? 'Categorias do cardápio' : 'Categorias', Tags],
    ];
    return (
        <>
            <Header title="Configurações" />
            <div className="abas">{TABS.map(([k, n, I]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={16} />{n}</button>)}</div>
            {tab === 'colors' && <ColorsTab />}
            {tab === 'company' && <CompanyTab />}
            {tab === 'receipt' && <ReceiptTab />}
            {tab === 'regras' && <RulesTab />}
            {tab === 'users' && <UsersTab />}
            {tab === 'access' && <AccessTab />}
            {tab === 'categories' && <CategoriesTab />}
        </>
    );
}

// ---------------------------------------------------------------- colours
function ColorsTab() {
    const { company, set, type } = useSession();
    const notify = useNotice();
    const showError = useError();
    const [c, setC] = useState<Colors>(company.colors);
    const [saving, setSaving] = useState(false);
    const change = (k: keyof Colors, v: string) => setC((a) => ({ ...a, [k]: v }));
    const vars = variables(c);
    const alterado = JSON.stringify(c) !== JSON.stringify(company.colors);

    const save = async () => {
        setSaving(true);
        try { set(await api.put<SessionData>('/company/colors', c)); notify('Cores guardadas para toda a empresa.'); }
        catch (e) { showError(e); } finally { setSaving(false); }
    };
    const restore = async () => {
        try { const d = await api.post<SessionData>('/company/colors/reset'); set(d); setC(d.company.colors); notify('Cores de origem repostas.'); }
        catch (e) { showError(e); }
    };

    const FIELDS: [keyof Colors, string, string][] = [
        ['primary', 'Cor principal', 'Botões, menu activo, gráficos'],
        ['menu', 'Menu lateral', 'Fundo do menu'],
        ['accent', 'Destaque', 'Ganho nos gráficos, pagamentos'],
        ['background', 'Fundo', 'Fundo das páginas'],
    ];

    return (
        <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
            <div className="cartao pilha">
                <h2>Paletas prontas</h2>
                <div className="paleta">
                    {PALETTES.map((p) => (
                        <button key={p.name} onClick={() => setC(p.colors)} style={JSON.stringify(p.colors) === JSON.stringify(c) ? { borderColor: 'var(--pri)' } : undefined}>
                            <div className="amostra"><i style={{ background: p.colors.menu }} /><i style={{ background: p.colors.primary }} /><i style={{ background: p.colors.accent }} /><i style={{ background: p.colors.background }} /></div>
                            {p.name}
                        </button>
                    ))}
                </div>
                <h2 style={{ marginTop: 8 }}>Personalizar</h2>
                <div className="grade g2">
                    {FIELDS.map(([k, n, a]) => (
                        <Field key={k} label={n} help={a}>
                            <div className="seletor-cor">
                                <input type="color" value={c[k]} onChange={(e) => change(k, e.target.value)} />
                                <Entry value={c[k]} maxLength={7} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && change(k, e.target.value)} />
                            </div>
                        </Field>
                    ))}
                </div>
                <div className="linha entre">
                    <button className="bt" onClick={restore}><RotateCcw size={15} />Cores de origem ({type === 'pharmacy' ? 'verde' : type === 'hardware' ? 'laranja' : type === 'restaurant' ? 'vinho' : 'azul'})</button>
                    <div className="linha">
                        {alterado && <button className="bt fantasma" onClick={() => { setC(company.colors); applyTheme(company.colors); }}>Desfazer</button>}
                        <button className="bt pri" disabled={!alterado || saving || Object.values(c).some((x) => !/^#[0-9a-fA-F]{6}$/.test(x))} onClick={save}>Guardar cores</button>
                    </div>
                </div>
            </div>
            <div className="cartao pilha">
                <h2>Pré-visualização</h2>
                <div className="previa" style={{ background: c.background }}>
                    <div className="pm" style={{ background: c.menu, color: vars['--menu-texto'] }}>
                        <b style={{ color: vars['--menu-ativo'], padding: '4px 8px 8px' }}>{company.name}</b>
                        <span style={{ background: c.primary, color: vars['--pri-texto'] }}>Painel</span>
                        <span>Vender</span><span>Clientes</span><span>Configurações</span>
                    </div>
                    <div className="pc">
                        <div className="cartao" style={{ padding: 12 }}>
                            <div className="fraco">Este mês</div>
                            <b style={{ fontSize: 20 }}>125 430,00 MZN</b>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: 46, marginTop: 8 }}>
                                {[30, 55, 40, 70, 62, 88, 75].map((h, i) => (
                                    <div key={i} style={{ display: 'flex', gap: 2, alignItems: 'flex-end', flex: 1 }}>
                                        <i style={{ flex: 1, height: h * 0.5, background: c.primary, borderRadius: 2 }} />
                                        <i style={{ flex: 1, height: h * 0.2, background: c.accent, borderRadius: 2 }} />
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="linha">
                            <span className="bt" style={{ background: c.primary, color: vars['--pri-texto'], borderColor: c.primary }}>Botão principal</span>
                            <span className="tag" style={{ background: vars['--pri-suave'], color: c.primary, borderColor: 'transparent' }}>Etiqueta</span>
                        </div>
                    </div>
                </div>
                <p className="fraco">As cores aplicam-se a todos os utilizadores desta empresa.</p>
            </div>
        </div>
    );
}

// ---------------------------------------------------------------- company
function CompanyTab() {
    const { company, set } = useSession();
    const notify = useNotice();
    const [error, setError] = useState('');
    const rc = company.config.receipt;
    const f = useForm({ name: company.name, tax_id: company.tax_id, phone: prettyPhone(company.phone), email: company.email, address: company.address,
        tel2: rc.mobile2 || '', tel3: rc.mobile3 || '', tel4: rc.mobile4 || '' });
    const save = () => {
        const e = validate(f.v, { name: [R.minimum(2, 'Escreva o nome.')], tax_id: [R.tax_id()], phone: [R.phone(true)], email: [R.email()] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submeter(async () => {
            const { tel2, tel3, tel4, ...data } = f.v;
            set(await api.put<SessionData>('/company', { ...data, extra_phones: [tel2, tel3, tel4].map((t) => t.trim()) }));
            notify('Dados da empresa guardados.');
        }, (x: any) => setError(x.message));
    };
    return (
        <form className="cartao pilha" style={{ maxWidth: 640 }} onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
            {error && <Alert>{error}</Alert>}
            <Alert type="info">
                Programa instalado neste computador. Os dados ficam guardados aqui, sem internet.
                Faça uma <b>cópia de segurança</b> com regularidade (menu do utilizador → «Cópia de segurança»).
            </Alert>
            <Field label="Nome" required error={f.errors.name} help="Outra empresa pode ter o mesmo nome"><Entry value={f.v.name} onChange={(e) => f.change('name', e.target.value)} /></Field>
            <div className="grade g2">
                <Field label="Telefone" required error={f.errors.phone} help="Único: identifica a empresa · sai no recibo como 1.º número"><Entry value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} /></Field>
                <Field label="NUIT" error={f.errors.tax_id} help="Único: identifica a empresa"><Entry value={f.v.tax_id} onChange={(e) => f.change('tax_id', e.target.value)} /></Field>
            </div>
            <div className="grade g3">
                {(['tel2', 'tel3', 'tel4'] as const).map((k, i) => (
                    <Field key={k} label={`Telefone ${i + 2}`} help="Opcional · sai no recibo">
                        <Entry inputMode="tel" maxLength={40} value={f.v[k]} onChange={(e) => f.change(k, e.target.value)} />
                    </Field>
                ))}
            </div>
            <Field label="Email" error={f.errors.email} help="Único: identifica a empresa"><Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} /></Field>
            <Field label="Endereço"><Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} /></Field>
            <div><button className="bt pri" disabled={f.saving}>Guardar</button></div>
        </form>
    );
}

// ---------------------------------------------------------------- rules
function RulesTab() {
    const { company, set, type } = useSession();
    const notify = useNotice();
    const [error, setError] = useState('');
    const c = company.config;
    const f = useForm({
        operator_max_discount: String(c.operator_max_discount), quote_validity_days: String(c.quote_validity_days),
        reservation_validity_days: String(c.reservation_validity_days), credit_term_days: String(c.credit_term_days),
        expiry_alert_days: String(c.expiry_alert_days), require_cash_register: c.require_cash_register,
        online_orders: c.online_orders ?? true, deliveries: c.deliveries ?? true, kitchen_ticket: c.kitchen_ticket ?? true,
    });
    const changeType = async (t: 'retail' | 'snackbar') => {
        if (t === type) return;
        if (!window.confirm(t === 'snackbar'
            ? 'Passar a lanchonete / takeaway? Cada venda passa a ser um pedido com número, as cotações e reservas saem do menu. Os produtos e as vendas ficam.'
            : 'Passar a comércio? Os pedidos deixam de ter número e voltam as cotações e reservas. Os produtos e as vendas ficam.')) return;
        try { set(await api.put<SessionData>('/company/type', { type: t })); notify('Tipo de negócio mudado.'); } catch (x: any) { setError(x.message); }
    };
    const save = () => f.submeter(async () => { set(await api.put<SessionData>('/company/config', f.v)); notify('Regras guardadas.'); }, (x: any) => setError(x.message));
    return (
        <form className="cartao pilha" style={{ maxWidth: 680 }} onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
            {error && <Alert>{error}</Alert>}
            <Field label="Tipo de negócio" help="Lanchonete / takeaway: pedido com número para chamar, comer aqui ou levar, talão para a cozinha e o ecrã Pedidos.">
                <Segments value={type === 'snackbar' ? 'snackbar' : 'retail'} onChange={changeType} options={[['retail', 'Comércio'], ['snackbar', 'Lanchonete / takeaway']]} />
            </Field>
            {type === 'snackbar' && <Switch checked={f.v.kitchen_ticket} onChange={(x) => f.change('kitchen_ticket', x)} label="Imprimir o talão da cozinha em cada pedido" help="Número do pedido e o que preparar, sem preços" />}
            <Switch checked={f.v.require_cash_register} onChange={(x) => f.change('require_cash_register', x)} label="Só vender com o caixa aberto" help="Cada operador abre o seu caixa com o fundo e fecha no fim do dia com a contagem" />
            <div className="grade g2">
                <Field label="Desconto máximo do operador (%)" error={f.errors.operator_max_discount} help="Acima disto só gerente ou administrador">
                    <Entry inputMode="decimal" value={f.v.operator_max_discount} onChange={(e) => f.change('operator_max_discount', e.target.value)} />
                </Field>
                <Field label="Prazo do crédito (dias)" error={f.errors.credit_term_days} help="Data de pagamento proposta nas vendas a crédito">
                    <Entry inputMode="numeric" value={f.v.credit_term_days} onChange={(e) => f.change('credit_term_days', e.target.value)} />
                </Field>
{type !== 'snackbar' && <>
                <Field label={type === 'pharmacy' ? 'Validade das proformas (dias)' : 'Validade dos orçamentos (dias)'} error={f.errors.quote_validity_days} help="O preço fica garantido durante este tempo">
                    <Entry inputMode="numeric" value={f.v.quote_validity_days} onChange={(e) => f.change('quote_validity_days', e.target.value)} />
                </Field>
                <Field label="Prazo das reservas (dias)" error={f.errors.reservation_validity_days} help="Depois disto a reserva expira e volta ao stock">
                    <Entry inputMode="numeric" value={f.v.reservation_validity_days} onChange={(e) => f.change('reservation_validity_days', e.target.value)} />
                </Field>
                </>}
                {type === 'pharmacy' && (
                    <Field label="Avisar validade com antecedência de (dias)" error={f.errors.expiry_alert_days}>
                        <Entry inputMode="numeric" value={f.v.expiry_alert_days} onChange={(e) => f.change('expiry_alert_days', e.target.value)} />
                    </Field>
                )}
            </div>
            <div><button className="bt pri" disabled={f.saving}>Guardar</button></div>
        </form>
    );
}

// ---------------------------------------------------------------- receipt
/** Does the photo have a dark background? (average brightness of the image borders) */
async function darkPhoto(url: string): Promise<boolean> {
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        const n = 64;
        c.width = c.height = n;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, n, n);
        const d = ctx.getImageData(0, 0, n, n).data;
        let sum = 0, account = 0;
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
            if (x > 3 && x < n - 4 && y > 3 && y < n - 4) continue;   // only the 4 px frame
            const i = (y * n + x) * 4;
            if (d[i + 3] < 128) continue;                              // transparent: does not count
            sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            account++;
        }
        return account > 0 && sum / account < 90;
    } catch { return false; }
}

const SALE_EXAMPLE = (type: string) => ({
    number: 123, created_at: new Date().toISOString(), seller: 'Operador', customer: 'João Mabunda', customer_tax_id: '123456789', status: 'completed',
    prescription_number: type === 'pharmacy' ? 'R-2026-001' : '', prescription_doctor: '', change_due: 30, discount: 0, credit_due_date: null, buyer_type: 'individual',
    items: type === 'pharmacy'
        ? [{ icon: '💊', name: 'Paracetamol 500mg', mode: 'pack', sale_qty: 1, quantity: 20, sale_unit: 'caixa', unit_price: 85, total: 85, batches: [{ number: 'L123', valid_until: '2028-05-31' }] },
           { icon: '💊', name: 'Paracetamol 500mg', mode: 'unit', sale_qty: 6, quantity: 6, sale_unit: 'comprimido', unit_price: 5, total: 30, batches: [] }]
        : type === 'hardware'
            ? [{ icon: '🧱', name: 'Cimento Portland 42.5', mode: 'pack', sale_qty: 2, quantity: 100, sale_unit: 'saco', unit_price: 560, total: 1120 }, { icon: '🔩', name: 'Pregos 3"', mode: 'unit', sale_qty: 2.5, quantity: 2.5, sale_unit: 'kg', unit_price: 150, total: 375 }]
            : [{ icon: '🛢️', name: 'Óleo de motor 15W40 1L', mode: 'pack', sale_qty: 1, quantity: 12, sale_unit: 'caixa', unit_price: 1650, total: 1650 }, { icon: '🛑', name: 'Pastilhas de travão Toyota Hilux', mode: 'unit', sale_qty: 1, quantity: 1, sale_unit: 'un', unit_price: 1450, total: 1450 }],
    payments: [{ method: 'cash', amount: 0 }], subtotal: 0, total: 0,
});

function ReceiptTab() {
    const { company, set, terms } = useSession();
    const notify = useNotice();
    const showError = useError();
    const [r, setR] = useState(company.config.receipt);
    const [preview, setPreview] = useState<'sale' | 'quote'>('sale');
    const example: any = SALE_EXAMPLE(company.type);
    example.subtotal = example.items.reduce((t: number, i: any) => t + i.total, 0);
    Object.assign(example, computeVat(example.subtotal, r.show_vat, r));
    example.payments[0].amount = example.total + 30;
    const emp = { ...company, config: { ...company.config, receipt: r } };
    const quote = { number: 45, created_at: example.created_at, valid_until: new Date(Date.now() + company.config.quote_validity_days * 864e5).toISOString().slice(0, 10),
        customer_name: 'Construções Matola, Lda', customer_tax_id: '400123456', buyer_type: 'company', items: example.items, subtotal: example.subtotal, discount: 0,
        total: example.total, vat_rate: example.vat_rate, vat_amount: example.vat_amount, vat_added: example.vat_added };
    const html = preview === 'sale' ? receiptHtml(example, emp) : quoteHtml(quote, emp);
    const sheet = r.paper === 'a4' || r.paper === 'a5';
    const change = <K extends keyof typeof r>(k: K, v: (typeof r)[K]) => setR({ ...r, [k]: v });
    const save = async () => { try { set(await api.put<SessionData>('/company/receipt', r)); notify('Definições do recibo guardadas.'); } catch (e) { showError(e); } };
    /** Turn the background on: if the logo is a photo on a dark background, also turn colour inversion on. */
    const enableBackground = async (v: boolean) => {
        if (!v) { change('logo_background', false); return; }
        const dark = isPhoto(r.icon) ? await darkPhoto(photoUrl(r.icon)) : false;
        setR((a) => ({ ...a, logo_background: true, logo_background_invert: dark }));
    };
    return (
        <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'start' }}>
            <div className="pilha">
                <div className="cartao pilha">
                    <h2>Papel e modelo</h2>
                    <Field label="Tamanho do papel">
                        <div className="segmentos">{([['80', 'Talão 80 mm'], ['58', 'Talão 58 mm'], ['a5', 'Meia folha A5'], ['a4', 'Folha A4']] as const).map(([k, n]) =>
                            <button type="button" key={k} className={r.paper === k ? 'on' : ''} onClick={() => change('paper', k)}>{n}</button>)}</div>
                    </Field>
                    {sheet && (
                        <Field label="Modelo da folha" help="«Livro de VD» imprime igual ao talão de Venda a Dinheiro em papel: quadro com Quant., Designação, P.Unit e P.Total">
                            <div className="segmentos">{([['vd', 'Livro de VD'], ['standard', 'Factura moderna']] as const).map(([k, n]) =>
                                <button type="button" key={k} className={r.template === k ? 'on' : ''} onClick={() => change('template', k)}>{n}</button>)}</div>
                        </Field>
                    )}
                    <div className="grade g2">
                        <Field label="Título da venda" help={`Vazio = «${saleTitle(emp)}»`}><Entry placeholder="VENDA A DINHEIRO" value={r.sale_title} onChange={(e) => change('sale_title', e.target.value)} /></Field>
                        <Field label={`Título da ${terms.quote.toLowerCase()}`} help={`Vazio = «${quoteTitle(emp)}»`}><Entry placeholder="COTAÇÃO" value={r.quote_title} onChange={(e) => change('quote_title', e.target.value)} /></Field>
                    </div>
                </div>

                <div className="cartao pilha">
                    <h2>Dados impressos no cabeçalho</h2>
                    <p className="fraco" style={{ marginTop: -6 }}>O nome, o endereço e o NUIT vêm do separador <b>Empresa</b>. Aqui junta o resto do cabeçalho, como no livro de VD.</p>
                    <div className="linha" style={{ alignItems: 'flex-end' }}>
                        <Field label="Logótipo">
                            <ChooseIcon value={r.icon} onChange={(v) => change('icon', v)} size={56} groups={LOGOS} title="Logótipo do recibo" />
                        </Field>
                        <div className="cresce fraco" style={{ paddingBottom: 8 }}>Escolha um ícone do ramo (peças de viaturas, ferragem, farmácia…) ou carregue a foto do seu logótipo.</div>
                    </div>
                    {r.icon && (
                        <Field label={`Tamanho do logótipo: ${r.logo_size ?? 100}%`} help="No cabeçalho e também como papel timbrado">
                            <input type="range" min={50} max={300} step={5} value={r.logo_size ?? 100} style={{ width: '100%', accentColor: 'var(--pri)' }}
                                onChange={(e) => change('logo_size', Number(e.target.value))} />
                        </Field>
                    )}
                    {r.icon && <Switch checked={r.logo_background} onChange={enableBackground} label="Logótipo como fundo (papel timbrado)"
                        help="O logótipo fica grande e claro, sempre na mesma posição em cada folha ou talão: antes dos dados da empresa, por trás do cabeçalho, ao centro ou no fim" />}
                    {r.icon && r.logo_background && (
                        <div className="pilha" style={{ gap: 10, padding: '10px 12px', border: '1px solid var(--borda)', borderRadius: 8, background: 'var(--sup2)' }}>
                            <Field label="Posição" help={r.logo_background_position === 'before' ? 'O logótipo fica no topo e os dados da empresa vêm por baixo dele (o texto não fica por cima)' : undefined}>
                                <Segments value={r.logo_background_position} onChange={(v) => change('logo_background_position', v)}
                                    options={[['before', 'No topo, antes do texto'], ['top', 'Por trás do cabeçalho'], ['center', 'Ao centro (marca de água)'], ['footer', 'No fim da folha']]} />
                            </Field>
                            <div className="linha entre quebra" style={{ gap: 10 }}>
                                <Field label="Alinhamento">
                                    <Segments value={r.logo_background_align ?? 'center'} onChange={(v) => change('logo_background_align', v)}
                                        options={[['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita']]} />
                                </Field>
                                <Field label={`Intensidade: ${r.logo_background_opacity}%`} className="cresce">
                                    <input type="range" min={5} max={100} step={1} value={r.logo_background_opacity} style={{ width: '100%', accentColor: 'var(--pri)' }}
                                        onChange={(e) => change('logo_background_opacity', Number(e.target.value))} />
                                </Field>
                            </div>
                            <Switch checked={r.logo_background_invert} onChange={(v) => change('logo_background_invert', v)} label="O logótipo tem fundo escuro"
                                help="Inverte as cores: o fundo preto desaparece no papel e o desenho fica visível (ligado sozinho quando o logótipo é escuro)" />
                        </div>
                    )}
                    <Field label="Forma jurídica" help="Ex.: Sociedade Unipessoal, Lda"><Entry value={r.legal_form} onChange={(e) => change('legal_form', e.target.value)} /></Field>
                    <Field label="Actividade" help="Ex.: Venda de todo tipo de peças de viaturas"><Entry value={r.activity} onChange={(e) => change('activity', e.target.value)} /></Field>
                    <div className="grade g2">
                        <Field label="Telemóvel 1 (Cell)" help={`Vazio = telefone da empresa (${prettyPhone(company.phone)})`}>
                            <Entry inputMode="tel" placeholder={prettyPhone(company.phone)} value={r.mobile} onChange={(e) => change('mobile', e.target.value)} />
                        </Field>
                        {(['mobile2', 'mobile3', 'mobile4'] as const).map((k, i) => (
                            <Field key={k} label={`Telemóvel ${i + 2}`} help="Opcional">
                                <Entry inputMode="tel" value={r[k] || ''} placeholder={i === 0 ? '86 735 0762' : ''} onChange={(e) => change(k, e.target.value)} />
                            </Field>
                        ))}
                    </div>
                    <Field label="Cidade / país" help="Ex.: Maputo - Moçambique"><Entry value={r.city} onChange={(e) => change('city', e.target.value)} /></Field>
                    <Field label="Linha extra" help="Horário, número M-Pesa, slogan…"><Entry value={r.header} onChange={(e) => change('header', e.target.value)} /></Field>
                    <Field label="Mensagem do fim"><Entry value={r.footer} onChange={(e) => change('footer', e.target.value)} /></Field>
                </div>

                <div className="cartao pilha">
                    <h2>IVA</h2>
                    <Field label="Como a empresa trabalha com o IVA">
                        <div className="segmentos">{([['included', 'Os preços já incluem o IVA'], ['added', 'Acrescentar o IVA ao total']] as const).map(([k, n]) =>
                            <button type="button" key={k} className={r.vat_mode === k ? 'on' : ''} onClick={() => change('vat_mode', k)}>{n}</button>)}</div>
                    </Field>
                    <div className="grade g2">
                        <Field label="Taxa de IVA (%)"><Entry inputMode="decimal" value={String(r.vat)} onChange={(e) => change('vat', Number(e.target.value.replace(',', '.')) || 0)} /></Field>
                        <div style={{ paddingTop: 22 }}><Switch checked={r.show_vat} onChange={(v) => change('show_vat', v)} label="IVA ligado por omissão" /></div>
                    </div>
                    <p className="fraco" style={{ margin: 0 }}>
                        {r.vat_mode === 'added'
                            ? `Com IVA, o recibo mostra o valor sem IVA, o IVA (${r.vat}%) e o total a pagar com IVA. O cliente paga o IVA.`
                            : `O total não muda: o recibo mostra quanto do total é IVA (${r.vat}%).`}
                        {' '}Em cada venda e {terms.quote.toLowerCase()} pode ligar ou desligar o IVA.
                    </p>
                </div>

                <div className="cartao pilha">
                    <h2>Impressão</h2>
                    <Field label="Cópias" help={sheet ? 'Original + duplicado' : undefined} className="cresce">
                        <Choice value={r.copies} onChange={(e) => change('copies', Number(e.target.value))} style={{ maxWidth: 160 }}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</Choice>
                    </Field>
                    <Switch checked={r.show_icons} onChange={(v) => change('show_icons', v)} label="Mostrar o ícone de cada produto" help="Usa o ícone do produto ou, se não tiver, o da categoria" />
                    <Switch checked={r.auto_print} onChange={(v) => change('auto_print', v)} label="Imprimir logo que a venda é confirmada" />
                    <div className="linha entre">
                        <button className="bt" onClick={() => printHtml(html)}><Printer size={16} />Imprimir teste</button>
                        <button className="bt pri" onClick={save}>Guardar</button>
                    </div>
                </div>
            </div>
            <div className="cartao" style={{ position: 'sticky', top: 12 }}>
                <div className="linha entre" style={{ marginBottom: 8 }}>
                    <h2>Pré-visualização</h2>
                    <div className="segmentos">
                        <button type="button" className={preview === 'sale' ? 'on' : ''} onClick={() => setPreview('sale')}>Venda</button>
                        <button type="button" className={preview === 'quote' ? 'on' : ''} onClick={() => setPreview('quote')}>{terms.quote}</button>
                    </div>
                </div>
                <iframe title="Pré-visualização do recibo" srcDoc={html} style={{ width: '100%', height: sheet ? 760 : 620, border: '1px dashed var(--borda2)', borderRadius: 8, background: '#fff' }} />
            </div>
        </div>
    );
}

// ---------------------------------------------------------------- users
function UsersTab() {
    const { type } = useSession();
    const [edit, setEdit] = useState<any | 'novo' | null>(null);
    const [created, setCreated] = useState<any>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/users'), []);
    return (
        <>
            <div className="linha entre" style={{ marginBottom: 12 }}>
                {type === 'restaurant'
                    ? <p className="mudo">Cada pessoa entra com o seu <b>código</b>. <b>Trabalhador(a)</b>: pedidos, cozinha, cobrar e marcar esgotado. <b>Gestor</b>: também cardápio, preços, menu do dia, stock e compras. <b>Dono</b>: tudo, incluindo configurações. Os <b>clientes</b> criam a conta deles na página de pedidos online.</p>
                    : <p className="mudo">Cada pessoa entra com o seu <b>código</b> (gerado automaticamente, nunca repetido). Operador: vende e regista clientes. Gerente: tudo menos configurações. Administrador: tudo.</p>}
                <button className="bt pri" onClick={() => setEdit('novo')}><Plus size={16} />{type === 'restaurant' ? 'Nova conta' : 'Novo utilizador'}</button>
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? <Loading /> : !data?.length ? <Empty text="Sem utilizadores." /> : (
                    <table className="tabela">
                        <thead><tr><th>Utilizador (para entrar)</th><th>Nome</th><th>Email</th><th>Perfil</th><th>Último acesso</th><th /></tr></thead>
                        <tbody>
                            {data.map((u) => (
                                <tr key={u.id} className={u.active ? '' : 'inativo'}>
                                    <td><span className="codigo">{u.username}</span></td>
                                    <td><div className="utilizador-celula"><Avatar name={u.name} photo={u.photo} size={30} zoom />
                                        <b>{u.name}</b>{!u.active && <span className="tag">desactivado</span>}</div></td>
                                    <td>{u.email || '—'}</td><td><span className="tag pri">{roleName(u.role, type)}</span></td><td>{dateTime(u.last_login_at)}</td>
                                    <td className="direita"><button className="bt p fantasma" onClick={() => setEdit(u)}><Edit3 size={15} /></button></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {edit && <UserForm u={edit === 'novo' ? null : edit} close={() => setEdit(null)}
                saved={(createdId) => { setEdit(null); reload(); if (createdId) setCreated(createdId); }} />}
            {created && <CodeCreated u={created} close={() => setCreated(null)} />}
        </>
    );
}

function CodeCreated({ u, close }: { u: any; close: () => void }) {
    const { company, s } = useSession();
    return (
        <Modal title="Utilizador criado" size="estreito" close={close}
            footer={<><button className="bt" onClick={() => printHtml(credentialsSheet(company.name, u.name, u.username, s.support?.phone))}><Printer size={16} />Imprimir</button>
                <button className="bt pri" onClick={close}>Fechar</button></>}>
            <div className="pilha">
                <p>Dê este código a <b>{u.name}</b>, junto com a palavra-passe que escolheu:</p>
                <div className="codigo-grande">{u.username}</div>
            </div>
        </Modal>
    );
}

function UserForm({ u, close, saved }: { u: any; close: () => void; saved: (createdId?: any) => void }) {
    const { type, s, reload } = useSession();
    const notify = useNotice();
    const [error, setError] = useState('');
    const f = useForm({ name: u?.name || '', email: u?.email || '', role: u?.role || 'operator', password: '', active: u?.active ?? true, photo: u?.photo || '' });
    const save = () => {
        const rules: Record<string, any[]> = { name: [R.personName()], email: [R.email()] };
        if (!u || f.v.password) rules.password = [R.password()];
        const e = validate(f.v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submeter(async () => {
            if (u) {
                await api.put(`/users/${u.id}`, f.v);
                if (u.id === s.user.id) await reload();   // my photo / name: refresh the top bar right away
                notify('Utilizador guardado.');
                saved();
            }
            else saved(await api.post('/users', f.v));
        }, (x: any) => setError(x.message));
    };
    return (
        <Modal title={u ? 'Editar utilizador' : 'Novo utilizador'} close={close} onSubmit={save}
            footer={<><button type="button" className="bt" onClick={close}>Cancelar</button><button className="bt pri" disabled={f.saving}>Guardar</button></>}>
            <div className="pilha">
                {error && <Alert>{error}</Alert>}
                <div className="linha" style={{ alignItems: 'flex-end', gap: 12 }}>
                    <div className="campo"><span>Foto</span><ChooseIcon value={f.v.photo} onChange={(x) => f.change('photo', x)} size={58} title="Foto do utilizador" /></div>
                    <Field label="Nome completo" required error={f.errors.name} className="cresce"><Entry autoFocus value={f.v.name} onChange={(e) => f.change('name', e.target.value)} /></Field>
                </div>
                {u && <Field label="Utilizador (para entrar)"><div className="codigo" style={{ padding: '8px 0' }}>{u.username}</div></Field>}
                {!u && <Alert type="info">O código de entrada é gerado automaticamente ao guardar.</Alert>}
                <Field label="Email (opcional)" error={f.errors.email}><Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} /></Field>
                <div className="grade g2">
                    <Field label="Perfil">
                        <Choice value={f.v.role} onChange={(e) => f.change('role', e.target.value)}>
                            {Object.keys(ROLES).map((k) => <option key={k} value={k}>{roleName(k, type)}</option>)}
                        </Choice>
                    </Field>
                    <Field label={u ? 'Nova palavra-passe' : 'Palavra-passe'} required={!u} error={f.errors.password} help={u ? 'Vazio = não mudar' : '8+ caracteres, letras e números'}>
                        <Entry type="password" autoComplete="new-password" value={f.v.password} onChange={(e) => f.change('password', e.target.value)} />
                    </Field>
                </div>
                {u && <Switch checked={f.v.active} onChange={(x) => f.change('active', x)} label="Activo" help="Desactivado não consegue entrar" />}
            </div>
        </Modal>
    );
}

// ---------------------------------------------------------------- categories
function CategoriesTab() {
    const notify = useNotice();
    const showError = useError();
    const { data, loading, reload } = useData<any[]>(() => api.get('/categories'), []);
    const [isNew, setCreating] = useState({ name: '', color: '#64748b', icon: '' });
    const merge = async () => {
        if (isNew.name.trim().length < 2) return;
        try { await api.post('/categories', { ...isNew, sort_order: data?.length || 0 }); setCreating({ name: '', color: isNew.color, icon: '' }); reload(); } catch (e) { showError(e); }
    };
    const change = async (c: any, data: Partial<{ name: string; color: string; icon: string; sort_order: number }>) => {
        try { await api.put(`/categories/${c.id}`, { name: c.name, color: c.color, icon: c.icon || '', sort_order: c.sort_order || 0, ...data }); reload(); } catch (e) { showError(e); }
    };
    const remove = async (c: any) => {
        if (!confirm(`Apagar a categoria "${c.name}"? Os produtos ficam sem categoria.`)) return;
        try { await api.del(`/categories/${c.id}`); notify('Categoria apagada.'); reload(); } catch (e) { showError(e); }
    };
    const [merging, setMerging] = useState(false);
    /** Adds a bundle of categories with icons (those that already exist with the same name are skipped). */
    const mergeBundle = async (name: string) => {
        const bundle = BUNDLES_CATEGORIES.find(([n]) => n === name)?.[1] || [];
        const existing = new Set((data || []).map((c) => c.name.toLowerCase()));
        const newItems = bundle.filter(([n]) => !existing.has(n.toLowerCase()));
        if (!newItems.length) { notify('Essas categorias já existem.', 'info'); return; }
        setMerging(true);
        try {
            let sortOrder = data?.length || 0;
            for (const [n, color, icon] of newItems) await api.post('/categories', { name: n, color, icon, sort_order: sortOrder++ });
            notify(`${newItems.length} categorias de ${name.toLowerCase()} juntadas.`);
        } catch (e) { showError(e); } finally { setMerging(false); reload(); }
    };
    /** Gives an icon to the categories that still have none, by name (Travões → 🛑, Tintas → 🎨…). */
    const automaticIcons = async () => {
        const without = (data || []).filter((c) => !c.icon).map((c) => [c, suggestedIcon(c.name)] as const).filter(([, i]) => i);
        if (!without.length) { notify('Não há categorias sem ícone que se consigam adivinhar pelo nome.', 'info'); return; }
        setMerging(true);
        try { for (const [c, i] of without) await api.put(`/categories/${c.id}`, { name: c.name, color: c.color, icon: i, sort_order: c.sort_order || 0 }); notify(`${without.length} categorias ficaram com ícone.`); }
        catch (e) { showError(e); } finally { setMerging(false); reload(); }
    };
    return (
        <div className="cartao pilha" style={{ maxWidth: 640 }}>
            <div className="pilha" style={{ gap: 6 }}>
                <b>Categorias prontas, com ícones</b>
                <div className="linha quebra" style={{ gap: 6 }}>
                    {BUNDLES_CATEGORIES.map(([n, list]) => (
                        <button key={n} type="button" className="bt p" disabled={merging} onClick={() => mergeBundle(n)}>
                            {list[0][2]} {list[1][2]} {n}
                        </button>
                    ))}
                    <button type="button" className="bt p fantasma" disabled={merging} onClick={automaticIcons}>✨ Ícones automáticos para as que não têm</button>
                </div>
            </div>
            <form className="linha" onSubmit={(e) => { e.preventDefault(); merge(); }}>
                <ChooseIcon value={isNew.icon} onChange={(x) => setCreating({ ...isNew, icon: x })} size={37} />
                <input type="color" value={isNew.color} onChange={(e) => setCreating({ ...isNew, color: e.target.value })} style={{ width: 42, height: 37, border: '1px solid var(--borda2)', borderRadius: 7 }} />
                <Entry placeholder="Nova categoria" value={isNew.name} onChange={(e) => setCreating({ ...isNew, name: e.target.value })} />
                <button className="bt pri"><Plus size={16} />Juntar</button>
            </form>
            {loading && !data ? <Loading /> : (
                <ul className="lista-simples">
                    {data?.map((c) => (
                        <li key={c.id}>
                            <span className="linha">
                                <ChooseIcon value={c.icon || ''} onChange={(x) => change(c, { icon: x })} size={30} />
                                <input type="color" defaultValue={c.color} onBlur={(e) => e.target.value !== c.color && change(c, { color: e.target.value })} style={{ width: 28, height: 28, border: 0, background: 'none' }} />
                                {c.name} <span className="fraco">{c.products} produtos</span>
                            </span>
                            <button className="bt p fantasma" onClick={() => remove(c)}><Trash2 size={15} /></button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
