// pages/gestao/Suporte.tsx — Ajuda e suporte: estado da licença, planos e preços, como pagar (M-Pesa para o número
// central), informar o pagamento, histórico, pedidos de ajuda e perguntas frequentes.
// Com a licença bloqueada, esta é a única página que abre.
import { useState } from 'react';
import { Lock, Mail, MessageCircle, Phone, Send } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { linkWhatsApp } from '@/shared/components/Notifications';
import { Alert, Header, Field, Loading, Entry, Choice, Empty } from '@/shared/components/ui';
import { useWarning, useError } from '@/shared/contexts/WarningsContext';
import { useData, useForm } from '@/shared/hooks';
import { date, dateHour, money, phonePretty } from '@/shared/utils/formatting';

const PLANS = {
    basico: { name: 'Básico', text: 'Uma loja, até 3 utilizadores' },
    profissional: { name: 'Profissional', text: 'Utilizadores ilimitados, todos os relatórios' },
    empresarial: { name: 'Empresarial', text: 'Várias lojas, apoio prioritário' },
} as const;
const STATUS_LICENSE: Record<string, [string, string]> = {
    teste: ['Período grátis', 'info'],
    ativa: ['Activa', 'ok'],
    a_end: ['A terminar', 'aviso'],
    at_overdue: ['Em atraso — funções bloqueadas', 'erro'],
    blocked: ['Bloqueada', 'erro'],
};
const STATUS_PAY: Record<string, [string, string]> = {
    pendente: ['À espera de confirmação', 'aviso'],
    confirmado: ['Confirmado', 'ok'],
    rejeitado: ['Rejeitado', 'erro'],
};
const METHODS: Record<string, string> = {
    mpesa: 'M-Pesa',
    emola: 'e-Mola',
    transferencia: 'Transferência bancária',
    numerario: 'Numerário',
};

export default function Support({ blocked = false }: { blocked?: boolean }) {
    const { manager, reload, company } = useSession();
    const { data: d, reload: reloadData } = useData<any>(() => api.get('/subscription'), []);
    if (!d) return <Loading />;
    const c = d.contactos;
    const l = d.license;
    const refresh = () => {
        reloadData();
        reload();
    };

    return (
        <div className="pilha" style={{ gap: 16 }}>
            {blocked ? (
                <div className="cartao" style={{ borderColor: 'var(--erro)', background: 'var(--erro-suave)' }}>
                    <div className="linha">
                        <Lock size={28} color="var(--erro)" />
                        <div>
                            <h1 style={{ color: 'var(--erro)' }}>Sistema bloqueado</h1>
                            <p>
                                A licença da {company.name} terminou em <b>{date(l.license_until)}</b>. Pague e informe o pagamento abaixo.
                                O sistema desbloqueia assim que o pagamento for confirmado.
                            </p>
                        </div>
                    </div>
                </div>
            ) : (
                <Header title="Ajuda e suporte" sub="Licença, pagamentos e contacto com a nossa equipa." />
            )}

            <div className="grade g3">
                <div className="cartao pilha" style={{ gap: 8 }}>
                    <h2>A sua licença</h2>
                    <div>
                        <span className={`tag ${STATUS_LICENSE[l.status][1]}`}>{STATUS_LICENSE[l.status][0]}</span>
                    </div>
                    <div className="mudo">
                        Plano: <b>{l.plan === 'teste' ? 'Período grátis' : PLANS[l.plan as keyof typeof PLANS]?.name || l.plan}</b>
                    </div>
                    <div className="mudo">
                        Válida até: <b>{l.license_until ? date(l.license_until) : 'sem prazo'}</b>
                        {l.days !== null && l.days >= 0 && (
                            <>
                                {' '}
                                · faltam <b>{l.days}</b> dias
                            </>
                        )}
                    </div>
                    {l.status === 'at_overdue' && <Alert type="erro">Bloqueio total em {date(l.block_at)}.</Alert>}
                </div>
                <div className="cartao pilha" style={{ gap: 8 }}>
                    <h2>Central de apoio</h2>
                    <a className="bt g" href={`tel:${c.phone}`} style={{ justifyContent: 'flex-start' }}>
                        <Phone size={18} />
                        {phonePretty(c.phone)}
                    </a>
                    {c.whatsapp && (
                        <a
                            className="bt"
                            target="_blank"
                            rel="noreferrer"
                            href={linkWhatsApp(c.whatsapp, `Olá! Sou da ${company.name} e preciso de ajuda com o sistema.`)}
                            style={{ justifyContent: 'flex-start' }}
                        >
                            <MessageCircle size={16} />
                            WhatsApp {phonePretty(c.whatsapp)}
                        </a>
                    )}
                    {c.email && (
                        <a className="bt" href={`mailto:${c.email}`} style={{ justifyContent: 'flex-start' }}>
                            <Mail size={16} />
                            {c.email}
                        </a>
                    )}
                    {c.hours && <div className="fraco">{c.hours}</div>}
                </div>
                <div className="cartao pilha" style={{ gap: 8 }}>
                    <h2>Como pagar</h2>
                    <ol className="passos-pagar">
                        <li>
                            <span>
                                Envie o valor por <b>M-Pesa</b> para <b className="codigo">{phonePretty(c.mpesa || c.phone)}</b>
                                {c.holder && <> ({c.holder})</>}
                                {c.emola && (
                                    <>
                                        , ou e-Mola para <b>{phonePretty(c.emola)}</b>
                                    </>
                                )}
                                .
                            </span>
                        </li>
                        {c.account_bank && (
                            <li>
                                <span>
                                    Ou por transferência: <b>{c.account_bank}</b>.
                                </span>
                            </li>
                        )}
                        <li>
                            <span>
                                Guarde o <b>código da transacção</b> que vem na mensagem de confirmação.
                            </span>
                        </li>
                        <li>
                            <span>Informe o pagamento aqui em baixo. A licença é prolongada logo que confirmarmos.</span>
                        </li>
                    </ol>
                </div>
            </div>

            <ReportPayment precos={d.precos} canReport={manager} done={refresh} />

            <div className="cartao sem-padding">
                <div style={{ padding: '14px 16px 0' }}>
                    <h2>Pagamentos informados</h2>
                </div>
                {!d.payments.length ? (
                    <Empty text="Ainda não informou nenhum pagamento." />
                ) : (
                    <table className="tabela">
                        <thead>
                            <tr>
                                <th>Data</th>
                                <th>Plano</th>
                                <th>Meses</th>
                                <th>Forma</th>
                                <th>Código</th>
                                <th className="direita">Valor</th>
                                <th>Estado</th>
                            </tr>
                        </thead>
                        <tbody>
                            {d.payments.map((p: any) => (
                                <tr key={p.id}>
                                    <td>{dateHour(p.created_at)}</td>
                                    <td>{PLANS[p.plan as keyof typeof PLANS]?.name}</td>
                                    <td>{p.months}</td>
                                    <td>{METHODS[p.method]}</td>
                                    <td className="codigo">{p.reference}</td>
                                    <td className="direita num">{money(p.value)}</td>
                                    <td>
                                        <span className={`tag ${STATUS_PAY[p.status][1]}`}>{STATUS_PAY[p.status][0]}</span>
                                        {p.note && <div className="fraco">{p.note}</div>}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            <OrdersHelp orders={d.orders} done={refresh} />

            {!blocked && (
                <div className="cartao">
                    <h2>Perguntas frequentes</h2>
                    {[
                        [
                            'Esqueci-me da palavra-passe.',
                            'Peça ao administrador da sua empresa (Configurações → Utilizadores) para lhe dar uma nova. Se for o administrador, ligue para a central de apoio.',
                        ],
                        [
                            'Qual é o meu utilizador?',
                            'É o código que recebeu ao criar a conta (por exemplo FER-XOPR-ZFTW). O administrador vê os códigos de todos em Configurações → Utilizadores.',
                        ],
                        [
                            'O que fica bloqueado quando a licença termina?',
                            `Durante ${l.grace_days} dias pode continuar a vender, abrir/fechar o caixa e registar clientes. Ficam bloqueados os relatórios, as compras e as alterações a produtos, stock, utilizadores e configurações. Depois disso o sistema bloqueia até ao pagamento.`,
                        ],
                        [
                            'Perco os meus dados se não pagar?',
                            'Não. Os dados ficam guardados e voltam a estar disponíveis logo que o pagamento é confirmado.',
                        ],
                        [
                            'O talão não sai na impressora.',
                            'Em Configurações → Recibo e impressão escolha o tamanho do papel (58 mm, 80 mm ou A4) e use "Imprimir teste". Na janela de impressão escolha a impressora térmica e margens "Nenhuma".',
                        ],
                    ].map(([p, r]) => (
                        <details key={p} className="faq">
                            <summary>{p}</summary>
                            <p>{r}</p>
                        </details>
                    ))}
                </div>
            )}
        </div>
    );
}

function ReportPayment({ precos: prices, canReport, done }: { precos: Record<string, number>; canReport: boolean; done: () => void }) {
    const alert_listeners = useWarning();
    const [error, setError] = useState('');
    const f = useForm({ plan: 'basico', months: 1, method: 'mpesa', reference: '', phone: '' });
    const total = (prices[f.v.plan] || 0) * f.v.months;
    const send = () => {
        if (f.v.reference.trim().length < 5) {
            f.setErrors({ reference: 'Escreva o código da transacção.' });
            return;
        }
        setError('');
        f.submit(
            async () => {
                await api.post('/subscription/payments', f.v);
                alert_listeners('Pagamento informado. Vamos confirmar e prolongar a licença.');
                f.setV({ ...f.v, reference: '', phone: '' });
                done();
            },
            (x: any) => setError(x.message),
        );
    };
    return (
        <form
            className="cartao pilha"
            onSubmit={(e) => {
                e.preventDefault();
                send();
            }}
            noValidate
        >
            <h2>Escolher plano e informar pagamento</h2>
            <div className="planos">
                {(Object.keys(PLANS) as (keyof typeof PLANS)[]).map((k) => (
                    <button type="button" key={k} className={f.v.plan === k ? 'on' : ''} onClick={() => f.change('plan', k)}>
                        <span className="fraco">{PLANS[k].name}</span>
                        <b className="num">{money(prices[k])}</b>
                        <span className="fraco">por mês · {PLANS[k].text}</span>
                    </button>
                ))}
            </div>
            {error && <Alert>{error}</Alert>}
            <div className="grade g4">
                <Field label="Meses">
                    <Choice value={f.v.months} onChange={(e) => f.change('months', Number(e.target.value))}>
                        {[1, 3, 6, 12].map((m) => (
                            <option key={m} value={m}>
                                {m} {m === 1 ? 'mês' : 'months'}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Field label="Pagou por">
                    <Choice value={f.v.method} onChange={(e) => f.change('method', e.target.value)}>
                        {['mpesa', 'emola', 'transferencia'].map((m) => (
                            <option key={m} value={m}>
                                {METHODS[m]}
                            </option>
                        ))}
                    </Choice>
                </Field>
                <Field label="Código da transacção" required erro={f.errors.reference} help="Vem no SMS de confirmação">
                    <Entry
                        value={f.v.reference}
                        onChange={(e) => f.change('reference', e.target.value.toUpperCase())}
                        placeholder="Ex.: CFH72KD91X"
                    />
                </Field>
                <Field label="Número que pagou">
                    <Entry
                        inputMode="tel"
                        value={f.v.phone}
                        onChange={(e) => f.change('phone', e.target.value)}
                        placeholder="84 123 4567"
                    />
                </Field>
            </div>
            <div className="linha entre">
                <div>
                    Total a pagar:{' '}
                    <b className="num" style={{ fontSize: 20 }}>
                        {money(total)}
                    </b>
                </div>
                {canReport ? (
                    <button className="bt pri" disabled={f.aSave}>
                        <Send size={16} />
                        Informar pagamento
                    </button>
                ) : (
                    <span className="fraco">Peça ao gerente ou administrador para informar o pagamento.</span>
                )}
            </div>
        </form>
    );
}

function OrdersHelp({ orders, done }: { orders: any[]; done: () => void }) {
    const alert_listeners = useWarning();
    const showError = useError();
    const f = useForm({ subject: '', message: '' });
    const send = () => {
        const e: Record<string, string> = {};
        if (f.v.subject.trim().length < 3) e.subject = 'Escreva o assunto.';
        if (f.v.message.trim().length < 10) e.message = 'Explique o problema (mínimo 10 letras).';
        f.setErrors(e);
        if (Object.keys(e).length) return;
        f.submit(async () => {
            await api.post('/subscription/support', f.v);
            alert_listeners('Pedido enviado. Respondemos aqui e por telefone.');
            f.setV({ subject: '', message: '' });
            done();
        }, showError);
    };
    return (
        <div className="grade" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr)', alignItems: 'start' }}>
            <form
                className="cartao pilha"
                onSubmit={(e) => {
                    e.preventDefault();
                    send();
                }}
                noValidate
            >
                <h2>Pedir ajuda</h2>
                <Field label="Assunto" erro={f.errors.subject}>
                    <Entry
                        value={f.v.subject}
                        onChange={(e) => f.change('subject', e.target.value)}
                        placeholder="Ex.: Impressora, stock, pagamento…"
                    />
                </Field>
                <Field label="Mensagem" erro={f.errors.message}>
                    <textarea className="entrada" rows={4} value={f.v.message} onChange={(e) => f.change('message', e.target.value)} />
                </Field>
                <div>
                    <button className="bt pri" disabled={f.aSave}>
                        <Send size={16} />
                        Enviar pedido
                    </button>
                </div>
            </form>
            <div className="cartao">
                <h2>Os meus pedidos</h2>
                {!orders.length ? (
                    <Empty text="Sem pedidos de ajuda." />
                ) : (
                    orders.map((p) => (
                        <div key={p.id} style={{ borderBottom: '1px solid var(--borda)', padding: '10px 0' }}>
                            <div className="linha entre">
                                <b>{p.subject}</b>
                                <span className={`tag ${p.status === 'aberto' ? 'aviso' : p.status === 'respondido' ? 'info' : ''}`}>
                                    {p.status}
                                </span>
                            </div>
                            <div className="fraco">{dateHour(p.created_at)}</div>
                            <p style={{ marginTop: 4 }}>{p.message}</p>
                            {p.response && (
                                <Alert type="info">
                                    <b>Resposta do suporte:</b>&nbsp;{p.response}
                                </Alert>
                            )}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
