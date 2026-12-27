// pages/gestao/Configuracoes.tsx — empresa e licença, cores, recibo e impressão, regras de venda, utilizadores e categorias.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
    Building2,
    Copy,
    Edit3,
    ExternalLink,
    Globe,
    Palette,
    Plus,
    Printer,
    Receipt,
    RotateCcw,
    ShieldCheck,
    SlidersHorizontal,
    Tags,
    Trash2,
    Users,
} from 'lucide-react';
import { Avatar, ChooseIcon, isPhoto, iconSuggested, LOGOS, PACKS_CATEGORIES, urlPhoto } from '@/shared/components/Icons';
import AbaAccessLogs from './AccessLogs';
import { BarDisk } from '@/shared/components/Disk';
import { htmlQuote, htmlReceipt, printHtml, quoteTitle, saleTitle } from '@/shared/utils/print';
import { calculateIva } from '@/shared/utils/prices';
import { sheetCredentials } from '@/pages/auth/SignIn';
import { api } from '@/shared/services/api';
import { useSession, type DataSession } from '@/shared/contexts/SessionContext';
import { applyTheme, PALETTES, variables, type Colors } from '@/shared/themes/theme';
import { Alert, Header, Field, Loading, Entry, Choice, Toggle, Modal, Segments, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { R, validate } from '@/shared/utils/validation';
import { isFood, dateHour, nameRole, ROLES, phonePretty, todayMoreIso, now } from '@/shared/utils/formatting';

type Aba = 'empresa' | 'colors' | 'receipt' | 'rules' | 'users' | 'access_logs' | 'categories' | 'online';

export default function Settings() {
    const { type } = useSession();
    const [aba, setAba] = useState<Aba>('empresa');
    const rest = isFood(type);
    const TABS: [Aba, string, typeof Palette][] = [
        ['empresa', 'Empresa', Building2],
        ['colors', 'Cores', Palette],
        ['receipt', 'Recibo e impressão', Receipt],
        ['rules', 'Vendas e regras', SlidersHorizontal],
        ['users', rest ? 'Contas de acesso' : 'Utilizadores', Users],
        ['access_logs', 'Acessos e auditoria', ShieldCheck],
        ['categories', rest ? 'Categorias do cardápio' : 'Categorias', Tags],
        ...(rest ? [['online', 'Pedidos online', Globe] as [Aba, string, typeof Palette]] : []),
    ];
    return (
        <>
            <Header title="Configurações" />
            <div className="abas">
                {TABS.map(([k, n, I]) => (
                    <button key={k} className={aba === k ? 'on' : ''} onClick={() => setAba(k)}>
                        <I size={16} />
                        {n}
                    </button>
                ))}
            </div>
            {aba === 'colors' && <AbaColors />}
            {aba === 'empresa' && <AbaCompany />}
            {aba === 'receipt' && <AbaReceipt />}
            {aba === 'rules' && <AbaRules />}
            {aba === 'users' && <AbaUsers />}
            {aba === 'access_logs' && <AbaAccessLogs />}
            {aba === 'categories' && <AbaCategories />}
            {aba === 'online' && <AbaOnline />}
        </>
    );
}

// ---------------------------------------------------------------- cores
function AbaColors() {
    const { company, set, type } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const [c, setC] = useState<Colors>(company.colors);
    const [aSave, setASave] = useState(false);
    const change = (k: keyof Colors, v: string) => setC((a) => ({ ...a, [k]: v }));
    const vars = variables(c);
    const changed = JSON.stringify(c) !== JSON.stringify(company.colors);

    const save = async () => {
        setASave(true);
        try {
            set(await api.put<DataSession>('/company/colors', c));
            alert_listeners('Cores guardadas para toda a empresa.');
        } catch (e) {
            showError(e);
        } finally {
            setASave(false);
        }
    };
    const restore = async () => {
        try {
            const d = await api.post<DataSession>('/company/colors/reset');
            set(d);
            setC(d.company.colors);
            alert_listeners('Cores de origem repostas.');
        } catch (e) {
            showError(e);
        }
    };

    const FIELDS: [keyof Colors, string, string][] = [
        ['primary', 'Cor principal', 'Botões, menu activo, gráficos'],
        ['menu', 'Menu lateral', 'Fundo do menu'],
        ['highlight', 'Destaque', 'Ganho nos gráficos, pagamentos'],
        ['background', 'Fundo', 'Fundo das páginas'],
    ];

    return (
        <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)' }}>
            <div className="cartao pilha">
                <h2>Paletas prontas</h2>
                <div className="paleta">
                    {PALETTES.map((p) => (
                        <button
                            key={p.name}
                            onClick={() => setC(p.colors)}
                            style={JSON.stringify(p.colors) === JSON.stringify(c) ? { borderColor: 'var(--pri)' } : undefined}
                        >
                            <div className="amostra">
                                <i style={{ background: p.colors.menu }} />
                                <i style={{ background: p.colors.primary }} />
                                <i style={{ background: p.colors.highlight }} />
                                <i style={{ background: p.colors.background }} />
                            </div>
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
                                <Entry
                                    value={c[k]}
                                    maxLength={7}
                                    onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && change(k, e.target.value)}
                                />
                            </div>
                        </Field>
                    ))}
                </div>
                <div className="linha entre">
                    <button className="bt" onClick={restore}>
                        <RotateCcw size={15} />
                        Cores de origem (
                        {type === 'farmacia'
                            ? 'verde'
                            : type === 'ferragem'
                              ? 'laranja'
                              : type === 'lanchonete'
                                ? 'laranja quente'
                                : type === 'restaurante'
                                  ? 'vinho'
                                  : 'azul'}
                        )
                    </button>
                    <div className="linha">
                        {changed && (
                            <button
                                className="bt fantasma"
                                onClick={() => {
                                    setC(company.colors);
                                    applyTheme(company.colors);
                                }}
                            >
                                Desfazer
                            </button>
                        )}
                        <button
                            className="bt pri"
                            disabled={!changed || aSave || Object.values(c).some((x) => !/^#[0-9a-fA-F]{6}$/.test(x))}
                            onClick={save}
                        >
                            Guardar cores
                        </button>
                    </div>
                </div>
            </div>
            <div className="cartao pilha">
                <h2>Pré-visualização</h2>
                <div className="previa" style={{ background: c.background }}>
                    <div className="pm" style={{ background: c.menu, color: vars['--menu-texto'] }}>
                        <b style={{ color: vars['--menu-ativo'], padding: '4px 8px 8px' }}>{company.name}</b>
                        <span style={{ background: c.primary, color: vars['--pri-texto'] }}>Painel</span>
                        <span>Vender</span>
                        <span>Clientes</span>
                        <span>Configurações</span>
                    </div>
                    <div className="pc">
                        <div className="cartao" style={{ padding: 12 }}>
                            <div className="fraco">Este mês</div>
                            <b style={{ fontSize: 20 }}>125 430,00 MZN</b>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: 46, marginTop: 8 }}>
                                {[30, 55, 40, 70, 62, 88, 75].map((h, i) => (
                                    <div key={i} style={{ display: 'flex', gap: 2, alignItems: 'flex-end', flex: 1 }}>
                                        <i style={{ flex: 1, height: h * 0.5, background: c.primary, borderRadius: 2 }} />
                                        <i style={{ flex: 1, height: h * 0.2, background: c.highlight, borderRadius: 2 }} />
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="linha">
                            <span className="bt" style={{ background: c.primary, color: vars['--pri-texto'], borderColor: c.primary }}>
                                Botão principal
                            </span>
                            <span className="tag" style={{ background: vars['--pri-suave'], color: c.primary, borderColor: 'transparent' }}>
                                Etiqueta
                            </span>
                        </div>
                    </div>
                </div>
                <p className="fraco">As cores aplicam-se a todos os utilizadores desta empresa.</p>
            </div>
        </div>
    );
}

// ---------------------------------------------------------------- empresa
function AbaCompany() {
    const { company, set, s } = useSession();
    const disk = s.armazenamento;
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const rc = company.config.receipt;
    const f = useForm({
        name: company.name,
        nuit: company.nuit,
        phone: phonePretty(company.phone),
        email: company.email,
        address: company.address,
        tel2: rc.telemovel2 || '',
        tel3: rc.telemovel3 || '',
        tel4: rc.telemovel4 || '',
    });
    const save = () => {
        const e = validate(f.v, { name: [R.minimum(2, 'Escreva o nome.')], nuit: [R.nuit()], phone: [R.phone(true)], email: [R.email()] });
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(
            async () => {
                const { tel2, tel3, tel4, ...data } = f.v;
                set(await api.put<DataSession>('/company', { ...data, phones_extra: [tel2, tel3, tel4].map((t) => t.trim()) }));
                alert_listeners('Dados da empresa guardados.');
            },
            (x: any) => setError(x.message),
        );
    };
    return (
        <form
            className="cartao pilha"
            style={{ maxWidth: 640 }}
            onSubmit={(e) => {
                e.preventDefault();
                save();
            }}
            noValidate
        >
            {error && <Alert>{error}</Alert>}
            <Alert type="info">
                Tipo de negócio:{' '}
                <b>
                    {
                        (
                            {
                                farmacia: 'Farmácia',
                                ferragem: 'Ferragem',
                                comercio: 'Comércio',
                                restaurante: 'Restaurante',
                                lanchonete: 'Lanchonete',
                            } as const
                        )[company.type]
                    }
                </b>{' '}
                · Plano: <b>{company.plan}</b> · Licença:{' '}
                <b>
                    {company.license_until
                        ? `até ${new Date(company.license_until + 'T00:00:00').toLocaleDateString('pt-PT')}`
                        : 'sem prazo'}
                </b>
                . Para outro tipo de negócio, crie uma empresa nova no ecrã de entrada.
            </Alert>
            {disk && (
                <div>
                    <div className="linha entre" style={{ marginBottom: 6 }}>
                        <b>Espaço em disco</b>
                        <span className="fraco">{disk.do_plan ? `Plano ${company.plan}` : 'Limite combinado com o suporte'}</span>
                    </div>
                    <BarDisk used={disk.used} limitMb={disk.limit_mb} />
                    {disk.exceeded ? (
                        <Alert type="erro">
                            O disco está cheio. Pode continuar a vender, mas não pode carregar fotos nem criar novos produtos, clientes ou
                            fornecedores. Mude de plano em "Ajuda e suporte".
                        </Alert>
                    ) : (
                        disk.percentage >= 80 && (
                            <Alert type="aviso">
                                O disco está quase cheio ({disk.percentage.toLocaleString('pt-PT')}%). Pense em mudar de plano.
                            </Alert>
                        )
                    )}
                </div>
            )}
            <Field label="Nome" required erro={f.errors.name} help="Outra empresa pode ter o mesmo nome">
                <Entry value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
            </Field>
            <div className="grade g2">
                <Field label="Telefone" required erro={f.errors.phone} help="Único: identifica a empresa · sai no recibo como 1.º número">
                    <Entry value={f.v.phone} onChange={(e) => f.change('phone', e.target.value)} />
                </Field>
                <Field label="NUIT" erro={f.errors.nuit} help="Único: identifica a empresa">
                    <Entry value={f.v.nuit} onChange={(e) => f.change('nuit', e.target.value)} />
                </Field>
            </div>
            <div className="grade g3">
                {(['tel2', 'tel3', 'tel4'] as const).map((k, i) => (
                    <Field key={k} label={`Telefone ${i + 2}`} help="Opcional · sai no recibo">
                        <Entry inputMode="tel" maxLength={40} value={f.v[k]} onChange={(e) => f.change(k, e.target.value)} />
                    </Field>
                ))}
            </div>
            <Field label="Email" erro={f.errors.email} help="Único: identifica a empresa">
                <Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
            </Field>
            <Field label="Endereço">
                <Entry value={f.v.address} onChange={(e) => f.change('address', e.target.value)} />
            </Field>
            <div>
                <button className="bt pri" disabled={f.aSave}>
                    Guardar
                </button>
            </div>
        </form>
    );
}

// ---------------------------------------------------------------- regras
function AbaRules() {
    const { company, set, type } = useSession();
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const c = company.config;
    const f = useForm({
        max_operator_discount: String(c.max_operator_discount),
        quote_validity: String(c.quote_validity),
        reservation_validity: String(c.reservation_validity),
        credit_term: String(c.credit_term),
        expiry_alert_days: String(c.expiry_alert_days),
        require_cash_register: c.require_cash_register,
        online_orders: c.online_orders ?? true,
        deliveries: c.deliveries ?? true,
    });
    const save = () =>
        f.submit(
            async () => {
                set(await api.put<DataSession>('/company/config', f.v));
                alert_listeners('Regras guardadas.');
            },
            (x: any) => setError(x.message),
        );
    return (
        <form
            className="cartao pilha"
            style={{ maxWidth: 680 }}
            onSubmit={(e) => {
                e.preventDefault();
                save();
            }}
            noValidate
        >
            {error && <Alert>{error}</Alert>}
            <Toggle
                checked={f.v.require_cash_register}
                change={(x) => f.change('require_cash_register', x)}
                label="Só vender com o caixa aberto"
                help="Cada operador abre o seu caixa com o fundo e fecha no fim do dia com a contagem"
            />
            <div className="grade g2">
                <Field
                    label="Desconto máximo do operador (%)"
                    erro={f.errors.max_operator_discount}
                    help="Acima disto só gerente ou administrador"
                >
                    <Entry
                        inputMode="decimal"
                        value={f.v.max_operator_discount}
                        onChange={(e) => f.change('max_operator_discount', e.target.value)}
                    />
                </Field>
                <Field label="Prazo do crédito (dias)" erro={f.errors.credit_term} help="Data de pagamento proposta nas vendas a crédito">
                    <Entry inputMode="numeric" value={f.v.credit_term} onChange={(e) => f.change('credit_term', e.target.value)} />
                </Field>
                <Field
                    label={type === 'farmacia' ? 'Validade das proformas (dias)' : 'Validade dos orçamentos (dias)'}
                    erro={f.errors.quote_validity}
                    help="O preço fica garantido durante este tempo"
                >
                    <Entry inputMode="numeric" value={f.v.quote_validity} onChange={(e) => f.change('quote_validity', e.target.value)} />
                </Field>
                <Field
                    label="Prazo das reservas (dias)"
                    erro={f.errors.reservation_validity}
                    help="Depois disto a reserva expira e volta ao stock"
                >
                    <Entry
                        inputMode="numeric"
                        value={f.v.reservation_validity}
                        onChange={(e) => f.change('reservation_validity', e.target.value)}
                    />
                </Field>
                {type === 'farmacia' && (
                    <Field label="Avisar validade com antecedência de (dias)" erro={f.errors.expiry_alert_days}>
                        <Entry
                            inputMode="numeric"
                            value={f.v.expiry_alert_days}
                            onChange={(e) => f.change('expiry_alert_days', e.target.value)}
                        />
                    </Field>
                )}
            </div>
            <div>
                <button className="bt pri" disabled={f.aSave}>
                    Guardar
                </button>
            </div>
        </form>
    );
}

// ---------------------------------------------------------------- recibo
/** A foto tem fundo escuro? (média da luminosidade das bordas da imagem) */
async function photoDark(url: string): Promise<boolean> {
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
        let sum = 0,
            account = 0;
        for (let y = 0; y < n; y++)
            for (let x = 0; x < n; x++) {
                if (x > 3 && x < n - 4 && y > 3 && y < n - 4) continue; // só a moldura de 4 px
                const i = (y * n + x) * 4;
                if (d[i + 3] < 128) continue; // transparente: não conta
                sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                account++;
            }
        return account > 0 && sum / account < 90;
    } catch {
        return false;
    }
}

const SALE_EXAMPLE = (type: string) => ({
    number: 123,
    created_at: now().toISOString(),
    seller: 'Operador',
    customer: 'João Mabunda',
    customer_nuit: '123456789',
    status: 'concluida',
    prescription_number: type === 'farmacia' ? 'R-2026-001' : '',
    prescription_doctor: '',
    change_due: 30,
    discount: 0,
    credit_due_date: null,
    purchase_type: 'individual',
    items:
        type === 'farmacia'
            ? [
                  {
                      icon: '💊',
                      name: 'Paracetamol 500mg',
                      mode: 'embalagem',
                      sale_qty: 1,
                      quantity: 20,
                      sale_unit: 'caixa',
                      unit_price: 85,
                      total: 85,
                      batches: [{ number: 'L123', expiry: '2028-05-31' }],
                  },
                  {
                      icon: '💊',
                      name: 'Paracetamol 500mg',
                      mode: 'unidade',
                      sale_qty: 6,
                      quantity: 6,
                      sale_unit: 'comprimido',
                      unit_price: 5,
                      total: 30,
                      batches: [],
                  },
              ]
            : type === 'ferragem'
              ? [
                    {
                        icon: '🧱',
                        name: 'Cimento Portland 42.5',
                        mode: 'embalagem',
                        sale_qty: 2,
                        quantity: 100,
                        sale_unit: 'saco',
                        unit_price: 560,
                        total: 1120,
                    },
                    {
                        icon: '🔩',
                        name: 'Pregos 3"',
                        mode: 'unidade',
                        sale_qty: 2.5,
                        quantity: 2.5,
                        sale_unit: 'kg',
                        unit_price: 150,
                        total: 375,
                    },
                ]
              : [
                    {
                        icon: '🛢️',
                        name: 'Óleo de motor 15W40 1L',
                        mode: 'embalagem',
                        sale_qty: 1,
                        quantity: 12,
                        sale_unit: 'caixa',
                        unit_price: 1650,
                        total: 1650,
                    },
                    {
                        icon: '🛑',
                        name: 'Pastilhas de travão Toyota Hilux',
                        mode: 'unidade',
                        sale_qty: 1,
                        quantity: 1,
                        sale_unit: 'un',
                        unit_price: 1450,
                        total: 1450,
                    },
                ],
    payments: [{ method: 'numerario', value: 0 }],
    subtotal: 0,
    total: 0,
});

function AbaReceipt() {
    const { company, set, terms, type } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const [r, setR] = useState(company.config.receipt);
    const [preview, setPreview] = useState<'venda' | 'quote'>('venda');
    const example: any = SALE_EXAMPLE(company.type);
    example.subtotal = example.items.reduce((t: number, i: any) => t + i.total, 0);
    Object.assign(example, calculateIva(example.subtotal, r.show_vat, r));
    example.payments[0].value = example.total + 30;
    const co = { ...company, config: { ...company.config, receipt: r } };
    const quote = {
        number: 45,
        created_at: example.created_at,
        expiry: todayMoreIso(company.config.quote_validity),
        customer_name: 'Construções Matola, Lda',
        customer_nuit: '400123456',
        purchase_type: 'empresa',
        items: example.items,
        subtotal: example.subtotal,
        discount: 0,
        total: example.total,
        vat_rate: example.vat_rate,
        vat_amount: example.vat_amount,
        vat_added: example.vat_added,
    };
    const html = preview === 'venda' ? htmlReceipt(example, co) : htmlQuote(quote, co);
    const sheet = r.paper === 'a4' || r.paper === 'a5';
    const change = <K extends keyof typeof r>(k: K, v: (typeof r)[K]) => setR({ ...r, [k]: v });
    const save = async () => {
        try {
            set(await api.put<DataSession>('/company/receipt', r));
            alert_listeners('Definições do recibo guardadas.');
        } catch (e) {
            showError(e);
        }
    };
    /** Ligar o fundo: se o logótipo for uma foto com fundo escuro, liga logo a inversão de cores. */
    const turnOnBackground = async (v: boolean) => {
        if (!v) {
            change('logo_background', false);
            return;
        }
        const dark = isPhoto(r.icon) ? await photoDark(urlPhoto(r.icon)) : false;
        setR((a) => ({ ...a, logo_background: true, logo_background_invert: dark }));
    };
    return (
        <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', alignItems: 'start' }}>
            <div className="pilha">
                <div className="cartao pilha">
                    <h2>Papel e modelo</h2>
                    <Field label="Tamanho do papel">
                        <div className="segmentos">
                            {(
                                [
                                    ['80', 'Talão 80 mm'],
                                    ['58', 'Talão 58 mm'],
                                    ['a5', 'Meia folha A5'],
                                    ['a4', 'Folha A4'],
                                ] as const
                            ).map(([k, n]) => (
                                <button type="button" key={k} className={r.paper === k ? 'on' : ''} onClick={() => change('paper', k)}>
                                    {n}
                                </button>
                            ))}
                        </div>
                    </Field>
                    {sheet && (
                        <Field
                            label="Modelo da folha"
                            help="«Livro de VD» imprime igual ao talão de Venda a Dinheiro em papel: quadro com Quant., Designação, P.Unit e P.Total"
                        >
                            <div className="segmentos">
                                {(
                                    [
                                        ['vd', 'Livro de VD'],
                                        ['padrao', 'Factura moderna'],
                                    ] as const
                                ).map(([k, n]) => (
                                    <button
                                        type="button"
                                        key={k}
                                        className={r.layout === k ? 'on' : ''}
                                        onClick={() => change('layout', k)}
                                    >
                                        {n}
                                    </button>
                                ))}
                            </div>
                        </Field>
                    )}
                    <div className="grade g2">
                        <Field label="Título da venda" help={`Vazio = «${saleTitle(co)}»`}>
                            <Entry
                                placeholder="VENDA A DINHEIRO"
                                value={r.sale_title}
                                onChange={(e) => change('sale_title', e.target.value)}
                            />
                        </Field>
                        <Field label={`Título da ${terms.quote.toLowerCase()}`} help={`Vazio = «${quoteTitle(co)}»`}>
                            <Entry placeholder="COTAÇÃO" value={r.quote_title} onChange={(e) => change('quote_title', e.target.value)} />
                        </Field>
                    </div>
                </div>

                <div className="cartao pilha">
                    <h2>Dados impressos no cabeçalho</h2>
                    <p className="fraco" style={{ marginTop: -6 }}>
                        O nome, o endereço e o NUIT vêm do separador <b>Empresa</b>. Aqui junta o resto do cabeçalho, como no livro de VD.
                    </p>
                    <div className="linha" style={{ alignItems: 'flex-end' }}>
                        <Field label="Logótipo">
                            <ChooseIcon
                                value={r.icon}
                                change={(v) => change('icon', v)}
                                size={56}
                                groups={LOGOS}
                                title="Logótipo do recibo"
                            />
                        </Field>
                        <div className="cresce fraco" style={{ paddingBottom: 8 }}>
                            Escolha um ícone do ramo (peças de viaturas, ferragem, farmácia…) ou carregue a foto do seu logótipo.
                        </div>
                    </div>
                    {r.icon && (
                        <Field label={`Tamanho do logótipo: ${r.logo_size ?? 100}%`} help="No cabeçalho e também como papel timbrado">
                            <input
                                type="range"
                                min={50}
                                max={300}
                                step={5}
                                value={r.logo_size ?? 100}
                                style={{ width: '100%', accentColor: 'var(--pri)' }}
                                onChange={(e) => change('logo_size', Number(e.target.value))}
                            />
                        </Field>
                    )}
                    {r.icon && (
                        <Toggle
                            checked={r.logo_background}
                            change={turnOnBackground}
                            label="Logótipo como fundo (papel timbrado)"
                            help="O logótipo fica grande e claro, sempre na mesma posição em cada folha ou talão: antes dos dados da empresa, por trás do cabeçalho, ao centro ou no fim"
                        />
                    )}
                    {r.icon && r.logo_background && (
                        <div
                            className="pilha"
                            style={{
                                gap: 10,
                                padding: '10px 12px',
                                border: '1px solid var(--borda)',
                                borderRadius: 8,
                                background: 'var(--sup2)',
                            }}
                        >
                            <Field
                                label="Posição"
                                help={
                                    r.logo_background_position === 'antes'
                                        ? 'O logótipo fica no topo e os dados da empresa vêm por baixo dele (o texto não fica por cima)'
                                        : undefined
                                }
                            >
                                <Segments
                                    value={r.logo_background_position}
                                    change={(v) => change('logo_background_position', v)}
                                    options={[
                                        ['antes', 'No topo, antes do texto'],
                                        ['topo', 'Por trás do cabeçalho'],
                                        ['centro', 'Ao centro (marca de água)'],
                                        ['rodape', 'No fim da folha'],
                                    ]}
                                />
                            </Field>
                            <div className="linha entre quebra" style={{ gap: 10 }}>
                                <Field label="Alinhamento">
                                    <Segments
                                        value={r.logo_background_align ?? 'centro'}
                                        change={(v) => change('logo_background_align', v)}
                                        options={[
                                            ['esquerda', 'Esquerda'],
                                            ['centro', 'Centro'],
                                            ['direita', 'Direita'],
                                        ]}
                                    />
                                </Field>
                                <Field label={`Intensidade: ${r.logo_background_intensity}%`} className="cresce">
                                    <input
                                        type="range"
                                        min={5}
                                        max={100}
                                        step={1}
                                        value={r.logo_background_intensity}
                                        style={{ width: '100%', accentColor: 'var(--pri)' }}
                                        onChange={(e) => change('logo_background_intensity', Number(e.target.value))}
                                    />
                                </Field>
                            </div>
                            <Toggle
                                checked={r.logo_background_invert}
                                change={(v) => change('logo_background_invert', v)}
                                label="O logótipo tem fundo escuro"
                                help="Inverte as cores: o fundo preto desaparece no papel e o desenho fica visível (ligado sozinho quando o logótipo é escuro)"
                            />
                        </div>
                    )}
                    <Field label="Forma jurídica" help="Ex.: Sociedade Unipessoal, Lda">
                        <Entry value={r.designation} onChange={(e) => change('designation', e.target.value)} />
                    </Field>
                    <Field label="Actividade" help="Ex.: Venda de todo tipo de peças de viaturas">
                        <Entry value={r.activity} onChange={(e) => change('activity', e.target.value)} />
                    </Field>
                    <div className="grade g2">
                        <Field label="Telemóvel 1 (Cell)" help={`Vazio = telefone da empresa (${phonePretty(company.phone)})`}>
                            <Entry
                                inputMode="tel"
                                placeholder={phonePretty(company.phone)}
                                value={r.mobiles}
                                onChange={(e) => change('mobiles', e.target.value)}
                            />
                        </Field>
                        {(['telemovel2', 'telemovel3', 'telemovel4'] as const).map((k, i) => (
                            <Field key={k} label={`Telemóvel ${i + 2}`} help="Opcional">
                                <Entry
                                    inputMode="tel"
                                    value={r[k] || ''}
                                    placeholder={i === 0 ? '86 735 0762' : ''}
                                    onChange={(e) => change(k, e.target.value)}
                                />
                            </Field>
                        ))}
                    </div>
                    <Field label="Cidade / país" help="Ex.: Maputo - Moçambique">
                        <Entry value={r.locality} onChange={(e) => change('locality', e.target.value)} />
                    </Field>
                    <Field label="Linha extra" help="Horário, número M-Pesa, slogan…">
                        <Entry value={r.header} onChange={(e) => change('header', e.target.value)} />
                    </Field>
                    <Field label="Mensagem do fim">
                        <Entry value={r.rodape} onChange={(e) => change('rodape', e.target.value)} />
                    </Field>
                </div>

                <div className="cartao pilha">
                    <h2>IVA</h2>
                    <Field label="Como a empresa trabalha com o IVA">
                        <div className="segmentos">
                            {(
                                [
                                    ['incluido', 'Os preços já incluem o IVA'],
                                    ['acrescido', 'Acrescentar o IVA ao total'],
                                ] as const
                            ).map(([k, n]) => (
                                <button
                                    type="button"
                                    key={k}
                                    className={r.vat_mode === k ? 'on' : ''}
                                    onClick={() => change('vat_mode', k)}
                                >
                                    {n}
                                </button>
                            ))}
                        </div>
                    </Field>
                    <div className="grade g2">
                        <Field label="Taxa de IVA (%)">
                            <Entry
                                inputMode="decimal"
                                value={String(r.iva)}
                                onChange={(e) => change('iva', Number(e.target.value.replace(',', '.')) || 0)}
                            />
                        </Field>
                        <div style={{ paddingTop: 22 }}>
                            <Toggle checked={r.show_vat} change={(v) => change('show_vat', v)} label="IVA ligado por omissão" />
                        </div>
                    </div>
                    <p className="fraco" style={{ margin: 0 }}>
                        {r.vat_mode === 'acrescido'
                            ? `Com IVA, o recibo mostra o valor sem IVA, o IVA (${r.iva}%) e o total a pagar com IVA. O cliente paga o IVA.`
                            : `O total não muda: o recibo mostra quanto do total é IVA (${r.iva}%).`}{' '}
                        Em cada venda e {terms.quote.toLowerCase()} pode ligar ou desligar o IVA.
                    </p>
                </div>

                <div className="cartao pilha">
                    <h2>Impressão</h2>
                    <Field label="Cópias" help={sheet ? 'Original + duplicado' : undefined} className="cresce">
                        <Choice value={r.copies} onChange={(e) => change('copies', Number(e.target.value))} style={{ maxWidth: 160 }}>
                            {[1, 2, 3].map((n) => (
                                <option key={n} value={n}>
                                    {n}
                                </option>
                            ))}
                        </Choice>
                    </Field>
                    <Toggle
                        checked={r.show_icons}
                        change={(v) => change('show_icons', v)}
                        label="Mostrar o ícone de cada produto"
                        help="Usa o ícone do produto ou, se não tiver, o da categoria"
                    />
                    {(type === 'restaurante' || type === 'lanchonete') && (
                        <Toggle
                            checked={r.auto_print}
                            change={(v) => change('auto_print', v)}
                            label="Imprimir o talão da cozinha logo que o pedido é enviado"
                            help="O recibo do cliente só é impresso quando carregar em «Imprimir recibo»"
                        />
                    )}
                    <div className="linha entre">
                        <button className="bt" onClick={() => printHtml(html)}>
                            <Printer size={16} />
                            Imprimir teste
                        </button>
                        <button className="bt pri" onClick={save}>
                            Guardar
                        </button>
                    </div>
                </div>
            </div>
            <div className="cartao" style={{ position: 'sticky', top: 12 }}>
                <div className="linha entre" style={{ marginBottom: 8 }}>
                    <h2>Pré-visualização</h2>
                    <div className="segmentos">
                        <button type="button" className={preview === 'venda' ? 'on' : ''} onClick={() => setPreview('venda')}>
                            Venda
                        </button>
                        <button type="button" className={preview === 'quote' ? 'on' : ''} onClick={() => setPreview('quote')}>
                            {terms.quote}
                        </button>
                    </div>
                </div>
                <iframe
                    title="Pré-visualização do recibo"
                    srcDoc={html}
                    style={{
                        width: '100%',
                        height: sheet ? 760 : 620,
                        border: '1px dashed var(--borda2)',
                        borderRadius: 8,
                        background: '#fff',
                    }}
                />
            </div>
        </div>
    );
}

// ---------------------------------------------------------------- utilizadores
function AbaUsers() {
    const { type } = useSession();
    const [edit, setEdit] = useState<any | 'novo' | null>(null);
    const [created, setCreated] = useState<any>(null);
    const { data, loading, reload } = useData<any[]>(() => api.get('/users'), []);
    return (
        <>
            <div className="linha entre" style={{ marginBottom: 12 }}>
                {isFood(type) ? (
                    <p className="mudo">
                        Cada pessoa entra com o seu <b>código</b>. <b>Trabalhador(a)</b>: pedidos, cozinha, cobrar e marcar esgotado.{' '}
                        <b>Gestor</b>: também cardápio, preços, menu do dia, stock e compras. <b>Dono</b>: tudo, incluindo configurações. Os{' '}
                        <b>clientes</b> criam a conta deles na página de pedidos online.
                    </p>
                ) : (
                    <p className="mudo">
                        Cada pessoa entra com o seu <b>código</b> (gerado automaticamente, nunca repetido). Operador: vende e regista
                        clientes. Gerente: tudo menos configurações. Administrador: tudo.
                    </p>
                )}
                <button className="bt pri" onClick={() => setEdit('novo')}>
                    <Plus size={16} />
                    {isFood(type) ? 'Nova conta' : 'Novo utilizador'}
                </button>
            </div>
            <div className="cartao sem-padding">
                {loading && !data ? (
                    <Loading />
                ) : !data?.length ? (
                    <Empty text="Sem utilizadores." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Utilizador (para entrar)</th>
                                <th>Nome</th>
                                <th>Email</th>
                                <th>Perfil</th>
                                <th>Último acesso</th>
                                <th />
                            </tr>
                        </thead>
                        <tbody>
                            {data.map((u) => (
                                <tr key={u.id} className={u.active ? '' : 'inativo'}>
                                    <td>
                                        <span className="codigo">{u.user}</span>
                                    </td>
                                    <td>
                                        <div className="utilizador-celula">
                                            <Avatar name={u.name} photo={u.photo} size={30} zoom />
                                            <b>{u.name}</b>
                                            {!u.active && <span className="tag">desactivado</span>}
                                        </div>
                                    </td>
                                    <td>{u.email || '—'}</td>
                                    <td>
                                        <span className="tag pri">{nameRole(u.role, type)}</span>
                                    </td>
                                    <td>{dateHour(u.last_login)}</td>
                                    <td className="direita">
                                        <button className="bt p fantasma" onClick={() => setEdit(u)}>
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
                <FormUser
                    u={edit === 'novo' ? null : edit}
                    close={() => setEdit(null)}
                    saved={(new_one) => {
                        setEdit(null);
                        reload();
                        if (new_one) setCreated(new_one);
                    }}
                />
            )}
            {created && <CodeCreated u={created} close={() => setCreated(null)} />}
        </>
    );
}

function CodeCreated({ u, close }: { u: any; close: () => void }) {
    const { company, s } = useSession();
    return (
        <Modal
            title="Utilizador criado"
            size="estreito"
            close={close}
            rodape={
                <>
                    <button className="bt" onClick={() => printHtml(sheetCredentials(company.name, u.name, u.user, s.support?.phone))}>
                        <Printer size={16} />
                        Imprimir
                    </button>
                    <button className="bt pri" onClick={close}>
                        Fechar
                    </button>
                </>
            }
        >
            <div className="pilha">
                <p>
                    Dê este código a <b>{u.name}</b>, junto com a palavra-passe que escolheu:
                </p>
                <div className="codigo-grande">{u.user}</div>
            </div>
        </Modal>
    );
}

function FormUser({ u, close, saved }: { u: any; close: () => void; saved: (new_one?: any) => void }) {
    const { type, s, reload } = useSession();
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const f = useForm({
        name: u?.name || '',
        email: u?.email || '',
        role: u?.role || 'operador',
        password: '',
        active: u?.active ?? true,
        photo: u?.photo || '',
    });
    const save = () => {
        const rules: Record<string, any[]> = { name: [R.namePerson()], email: [R.email()] };
        if (!u || f.v.password) rules.password = [R.password()];
        const e = validate(f.v, rules);
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(
            async () => {
                if (u) {
                    await api.put(`/users/${u.id}`, f.v);
                    if (u.id === s.user.id) await reload(); // a minha foto / nome: actualiza logo a barra de topo
                    alert_listeners('Utilizador guardado.');
                    saved();
                } else saved(await api.post('/users', f.v));
            },
            (x: any) => setError(x.message),
        );
    };
    return (
        <Modal
            title={u ? 'Editar utilizador' : 'Novo utilizador'}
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
                <div className="linha" style={{ alignItems: 'flex-end', gap: 12 }}>
                    <div className="campo">
                        <span>Foto</span>
                        <ChooseIcon value={f.v.photo} change={(x) => f.change('photo', x)} size={58} title="Foto do utilizador" />
                    </div>
                    <Field label="Nome completo" required erro={f.errors.name} className="cresce">
                        <Entry autoFocus value={f.v.name} onChange={(e) => f.change('name', e.target.value)} />
                    </Field>
                </div>
                {u && (
                    <Field label="Utilizador (para entrar)">
                        <div className="codigo" style={{ padding: '8px 0' }}>
                            {u.user}
                        </div>
                    </Field>
                )}
                {!u && <Alert type="info">O código de entrada é gerado automaticamente ao guardar.</Alert>}
                <Field label="Email (opcional)" erro={f.errors.email}>
                    <Entry type="email" value={f.v.email} onChange={(e) => f.change('email', e.target.value)} />
                </Field>
                <div className="grade g2">
                    <Field label="Perfil">
                        <Choice value={f.v.role} onChange={(e) => f.change('role', e.target.value)}>
                            {Object.keys(ROLES).map((k) => (
                                <option key={k} value={k}>
                                    {nameRole(k, type)}
                                </option>
                            ))}
                        </Choice>
                    </Field>
                    <Field
                        label={u ? 'Nova palavra-passe' : 'Palavra-passe'}
                        required={!u}
                        erro={f.errors.password}
                        help={u ? 'Vazio = não mudar' : '8+ caracteres, letras e números'}
                    >
                        <Entry
                            type="password"
                            autoComplete="new-password"
                            value={f.v.password}
                            onChange={(e) => f.change('password', e.target.value)}
                        />
                    </Field>
                </div>
                {u && (
                    <Toggle
                        checked={f.v.active}
                        change={(x) => f.change('active', x)}
                        label="Activo"
                        help="Desactivado não consegue entrar"
                    />
                )}
            </div>
        </Modal>
    );
}

// ---------------------------------------------------------------- categorias
function AbaCategories() {
    const alert_listeners = useWarning();
    const showError = useError();
    const { data, loading, reload } = useData<any[]>(() => api.get('/categories'), []);
    const [new_one, setNewOne] = useState({ name: '', color: '#64748b', icon: '' });
    const add = async () => {
        if (new_one.name.trim().length < 2) return;
        try {
            await api.post('/categories', { ...new_one, sort_order: data?.length || 0 });
            setNewOne({ name: '', color: new_one.color, icon: '' });
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const change = async (c: any, data: Partial<{ name: string; color: string; icon: string; sort_order: number }>) => {
        try {
            await api.put(`/categories/${c.id}`, {
                name: c.name,
                color: c.color,
                icon: c.icon || '',
                sort_order: c.sort_order || 0,
                ...data,
            });
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const remove = async (c: any) => {
        if (!confirm(`Apagar a categoria "${c.name}"? Os produtos ficam sem categoria.`)) return;
        try {
            await api.del(`/categories/${c.id}`);
            alert_listeners('Categoria apagada.');
            reload();
        } catch (e) {
            showError(e);
        }
    };
    const [aAdd, setAAdd] = useState(false);
    /** Junta um pacote de categorias com ícones (as que já existem com o mesmo nome são ignoradas). */
    const addPack = async (name: string) => {
        const pack = PACKS_CATEGORIES.find(([n]) => n === name)?.[1] || [];
        const existing = new Set((data || []).map((c) => c.name.toLowerCase()));
        const new_ones = pack.filter(([n]) => !existing.has(n.toLowerCase()));
        if (!new_ones.length) {
            alert_listeners('Essas categorias já existem.', 'info');
            return;
        }
        setAAdd(true);
        try {
            let sort_order = data?.length || 0;
            for (const [n, color, icon] of new_ones) await api.post('/categories', { name: n, color, icon, sort_order: sort_order++ });
            alert_listeners(`${new_ones.length} categorias de ${name.toLowerCase()} juntadas.`);
        } catch (e) {
            showError(e);
        } finally {
            setAAdd(false);
            reload();
        }
    };
    /** Dá um ícone às categorias que ainda não têm, pelo nome (Travões → 🛑, Tintas → 🎨…). */
    const iconsAutomatic = async () => {
        const without = (data || [])
            .filter((c) => !c.icon)
            .map((c) => [c, iconSuggested(c.name)] as const)
            .filter(([, i]) => i);
        if (!without.length) {
            alert_listeners('Não há categorias sem ícone que se consigam adivinhar pelo nome.', 'info');
            return;
        }
        setAAdd(true);
        try {
            for (const [c, i] of without)
                await api.put(`/categories/${c.id}`, { name: c.name, color: c.color, icon: i, sort_order: c.sort_order || 0 });
            alert_listeners(`${without.length} categorias ficaram com ícone.`);
        } catch (e) {
            showError(e);
        } finally {
            setAAdd(false);
            reload();
        }
    };
    return (
        <div className="cartao pilha" style={{ maxWidth: 640 }}>
            <div className="pilha" style={{ gap: 6 }}>
                <b>Categorias prontas, com ícones</b>
                <div className="linha quebra" style={{ gap: 6 }}>
                    {PACKS_CATEGORIES.map(([n, list]) => (
                        <button key={n} type="button" className="bt p" disabled={aAdd} onClick={() => addPack(n)}>
                            {list[0][2]} {list[1][2]} {n}
                        </button>
                    ))}
                    <button type="button" className="bt p fantasma" disabled={aAdd} onClick={iconsAutomatic}>
                        ✨ Ícones automáticos para as que não têm
                    </button>
                </div>
            </div>
            <form
                className="linha"
                onSubmit={(e) => {
                    e.preventDefault();
                    add();
                }}
            >
                <ChooseIcon value={new_one.icon} change={(x) => setNewOne({ ...new_one, icon: x })} size={37} />
                <input
                    type="color"
                    value={new_one.color}
                    onChange={(e) => setNewOne({ ...new_one, color: e.target.value })}
                    style={{ width: 42, height: 37, border: '1px solid var(--borda2)', borderRadius: 7 }}
                />
                <Entry
                    placeholder="Nova categoria"
                    value={new_one.name}
                    onChange={(e) => setNewOne({ ...new_one, name: e.target.value })}
                />
                <button className="bt pri">
                    <Plus size={16} />
                    Juntar
                </button>
            </form>
            {loading && !data ? (
                <Loading />
            ) : (
                <ul className="lista-simples">
                    {data?.map((c) => (
                        <li key={c.id}>
                            <span className="linha">
                                <ChooseIcon value={c.icon || ''} change={(x) => change(c, { icon: x })} size={30} />
                                <input
                                    type="color"
                                    defaultValue={c.color}
                                    onBlur={(e) => e.target.value !== c.color && change(c, { color: e.target.value })}
                                    style={{ width: 28, height: 28, border: 0, background: 'none' }}
                                />
                                {c.name} <span className="fraco">{c.products} produtos</span>
                            </span>
                            <button className="bt p fantasma" onClick={() => remove(c)}>
                                <Trash2 size={15} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

// ---------------------------------------------------------------- pedidos online (restaurante)
function AbaOnline() {
    const { company, set } = useSession();
    const alert_listeners = useWarning();
    const showError = useError();
    const link = `${location.origin}/r/${company.slug}`;
    const c = company.config;
    const change = async (k: 'online_orders' | 'deliveries', v: boolean) => {
        try {
            set(
                await api.put<DataSession>('/company/config', {
                    max_operator_discount: c.max_operator_discount,
                    quote_validity: c.quote_validity,
                    reservation_validity: c.reservation_validity,
                    credit_term: c.credit_term,
                    expiry_alert_days: c.expiry_alert_days,
                    require_cash_register: c.require_cash_register,
                    online_orders: c.online_orders ?? true,
                    deliveries: c.deliveries ?? true,
                    [k]: v,
                }),
            );
            alert_listeners('Guardado.');
        } catch (e) {
            showError(e);
        }
    };
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(link);
            alert_listeners('Link copiado.');
        } catch {
            prompt('Copie o link:', link);
        }
    };
    // o código QR é gerado aqui no navegador (sem serviços externos)
    const [qr, setQr] = useState('');
    useEffect(() => {
        QRCode.toDataURL(link, { width: 520, margin: 1 })
            .then(setQr)
            .catch(() => setQr(''));
    }, [link]);
    const printPoster = () =>
        printHtml(`<div style="font-family:system-ui;text-align:center;padding:40px">
        <h1 style="margin:0 0 6px">${company.name.replace(/</g, '&lt;')}</h1><p style="font-size:20px;margin:0 0 24px">Faça o seu pedido pelo telemóvel</p>
        <img src="${qr}" width="260" height="260" alt="QR" /><p style="font-size:18px;margin-top:20px"><b>${link}</b></p>
        <p>1. Abra o link ou leia o código  ·  2. Crie a sua conta  ·  3. Escolha e peça</p></div>`);
    return (
        <div className="grade g2" style={{ alignItems: 'start' }}>
            <div className="cartao pilha">
                <h2>Página do restaurante</h2>
                <p className="mudo">
                    Os clientes abrem este endereço no telemóvel, vêem o menu do dia e o cardápio, criam a conta (uma vez) e fazem o pedido:
                    na mesa, para levantar ou para entrega. O pedido aparece logo em <b>Pedidos</b> e na <b>Cozinha</b>.
                </p>
                <div className="link-copiar">
                    <code>{link}</code>
                </div>
                <div className="linha quebra">
                    <button className="bt pri" onClick={copy}>
                        <Copy size={15} />
                        Copiar link
                    </button>
                    <a className="bt" href={link} target="_blank" rel="noreferrer">
                        <ExternalLink size={15} />
                        Abrir página
                    </a>
                    <button className="bt" disabled={!qr} onClick={printPoster}>
                        <Printer size={15} />
                        Imprimir cartaz para as mesas
                    </button>
                </div>
                <Toggle
                    checked={c.online_orders ?? true}
                    change={(v) => change('online_orders', v)}
                    label="Aceitar pedidos online"
                    help="Desligado: os clientes só vêem o cardápio"
                />
                <Toggle
                    checked={c.deliveries ?? true}
                    change={(v) => change('deliveries', v)}
                    label="Fazemos entregas"
                    help="Desligado: só na mesa ou para levantar"
                />
            </div>
            <div className="cartao pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                <h2>Código QR</h2>
                {qr && <img src={qr} width={200} height={200} alt="Código QR da página" style={{ borderRadius: 8 }} />}
                <p className="fraco">Cole nas mesas ou na montra: o cliente aponta a câmara e abre a página.</p>
            </div>
        </div>
    );
}
