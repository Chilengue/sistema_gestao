// shared/contexts/SessaoContext.tsx — quem está ligado, a empresa (tipo, cores, definições) e os termos próprios de cada negócio.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import axios from 'axios';
import { Api, api } from '@/shared/services/api';
import { sendPending, startQueue, withoutConnection } from '@/shared/services/offline';
import { WifiOff } from 'lucide-react';
import { applyTheme, setThemeUser, type Colors } from '@/shared/themes/theme';
import { setLanguageUser } from '@/shared/i18n';
import { syncClock, setCurrency } from '@/shared/utils/formatting';
import { sendLocation } from '@/shared/utils/device';
import { aba, warningLogin, textInactivity, watchInactivity } from '@/shared/utils/inactivity';

export type Type = 'farmacia' | 'ferragem' | 'comercio' | 'restaurante' | 'lanchonete';
export type Role = 'admin' | 'gerente' | 'operador';

export interface Company {
    id: number;
    name: string;
    type: Type;
    nuit: string;
    phone: string;
    email: string;
    address: string;
    currency: string;
    colors: Colors;
    config: ConfigCompany;
    plan: string;
    license_until: string | null;
    slug: string;
}
export interface ConfigReceipt {
    paper: '80' | '58' | 'a4' | 'a5';
    layout: 'padrao' | 'vd';
    header: string;
    rodape: string;
    copies: number;
    auto_print: boolean;
    /** IVA: ligado por omissão em cada documento, taxa, e se os preços já o incluem ou se soma ao total */
    show_vat: boolean;
    iva: number;
    vat_mode: 'incluido' | 'acrescido';
    /** logótipo (emoji ou "img:<id>"), forma jurídica, actividade, dois telemóveis, localidade e títulos dos documentos */
    icon: string;
    designation: string;
    activity: string;
    mobiles: string;
    telemovel2: string;
    telemovel3: string;
    telemovel4: string;
    locality: string;
    sale_title: string;
    quote_title: string;
    show_icons: boolean;
    /** logótipo grande e claro por trás do cabeçalho, como papel timbrado */
    logo_background: boolean;
    logo_background_position: 'antes' | 'topo' | 'centro' | 'rodape';
    logo_background_align: 'esquerda' | 'centro' | 'direita';
    logo_background_intensity: number;
    logo_background_invert: boolean;
    /** tamanho do logótipo (50 a 300 %), no cabeçalho e como papel timbrado */
    logo_size: number;
}
export interface ConfigCompany {
    quote_validity: number;
    reservation_validity: number;
    credit_term: number;
    max_operator_discount: number;
    expiry_alert_days: number;
    require_cash_register: boolean;
    online_orders: boolean;
    deliveries: boolean;
    receipt: ConfigReceipt;
}
export type StatusLicense = 'teste' | 'ativa' | 'a_end' | 'at_overdue' | 'blocked';
export interface License {
    status: StatusLicense;
    plan: string;
    license_until: string | null;
    days: number | null;
    grace_days: number;
    block_at: string | null;
}
export interface Support {
    phone: string;
    whatsapp: string;
    email: string;
    hours: string;
    mpesa: string;
    emola: string;
    account_bank: string;
    holder: string;
}
export interface DataSession {
    user: { id: number; user: string; name: string; email: string; role: Role; photo: string };
    company: Company;
    units: { base: string[]; packs: string[] };
    license: License;
    support: Support;
    precos: Record<'basico' | 'profissional' | 'empresarial', number>;
    armazenamento: Storage;
    /** hora certa do servidor e fuso do país */
    clock?: { now: string; timezone: string };
}
export interface Storage {
    used: number;
    limit: number;
    limit_mb: number;
    do_plan: boolean;
    percentage: number;
    exceeded: boolean;
    calculated_at: string | null;
}

/** Palavras que mudam conforme o tipo de negócio. */
export const TERMS = {
    farmacia: {
        business: 'Farmácia',
        product: 'Medicamento',
        products: 'Medicamentos',
        customer: 'Cliente / utente',
        sell: 'Vender',
        quote: 'Proforma',
        quotes: 'Proformas',
    },
    ferragem: {
        business: 'Ferragem',
        product: 'Produto',
        products: 'Produtos',
        customer: 'Cliente',
        sell: 'Vender',
        quote: 'Cotação',
        quotes: 'Cotações',
    },
    comercio: {
        business: 'Comércio',
        product: 'Artigo',
        products: 'Produtos',
        customer: 'Cliente',
        sell: 'Vender',
        quote: 'Cotação',
        quotes: 'Cotações',
    },
    restaurante: {
        business: 'Restaurante',
        product: 'Prato / bebida',
        products: 'Cardápio',
        customer: 'Cliente',
        sell: 'Venda rápida',
        quote: 'Cotação',
        quotes: 'Cotações',
    },
    lanchonete: {
        business: 'Lanchonete',
        product: 'Lanche / bebida',
        products: 'Menu',
        customer: 'Cliente',
        sell: 'Vender',
        quote: 'Cotação',
        quotes: 'Cotações',
    },
};

interface Ctx {
    session: DataSession | null;
    loading: boolean;
    set: (d: DataSession | null) => void;
    /** termina a sessão; com `motivo`, a mensagem aparece no ecrã de entrada */
    sign_out: (reason?: string) => Promise<void>;
    reload: () => Promise<void>;
}
const Context = createContext<Ctx>(null as unknown as Ctx);

export function ProviderSession({ children }: { children: ReactNode }) {
    const [session, setSession] = useState<DataSession | null>(null);
    const [loading, setLoading] = useState(true);
    const [offline, setOffline] = useState(false);

    const set = useCallback((d: DataSession | null) => {
        setSession(d);
        // modo claro/escuro e idioma são de cada pessoa, não do computador
        const key = d ? `${d.company.id}:${d.user.id}` : null;
        setThemeUser(key);
        setLanguageUser(key);
        if (d) {
            aba.mark('empresa'); // este separador tem sessão (o sessionStorage desaparece ao fechar)
            applyTheme(d.company.colors);
            setCurrency(d.company.currency);
            syncClock(d.clock?.now, d.clock?.timezone);
            document.title = `${d.company.name} — ${TERMS[d.company.type].business}`;
            sendLocation(d.user.id); // registo de acessos (só se a pessoa autorizar no navegador)
            // guardada neste separador: sem rede, ao recarregar a página continua-se a vender (vendas offline)
            try {
                sessionStorage.setItem('sessao-dados', JSON.stringify(d));
            } catch {
                /* */
            }
        } else {
            try {
                sessionStorage.removeItem('sessao-dados');
            } catch {
                /* */
            }
        }
        startQueue(d ? d.company.id : null, d ? d.user.id : null); // vendas guardadas offline deste utilizador
    }, []);

    useEffect(() => {
        // o painel da plataforma e a página dos clientes do restaurante não usam a sessão das empresas
        if (/^\/(platform|r\/)/.test(window.location.pathname)) setLoading(false);
        // separador/aplicação reaberto: o login é obrigatório, mesmo que o cookie ainda exista
        else if (!aba.has('empresa')) setLoading(false);
        else
            api.get<DataSession>('/auth/me')
                .then(set)
                .catch((e) => {
                    // sem rede: continua com a sessão guardada neste separador (as vendas ficam na fila offline)
                    const saved = (() => {
                        try {
                            return JSON.parse(sessionStorage.getItem('sessao-dados') || 'null');
                        } catch {
                            return null;
                        }
                    })();
                    if (withoutConnection(e) && saved) {
                        set(saved);
                        setOffline(true);
                        return;
                    }
                    aba.clear('empresa');
                    setSession(null);
                })
                .finally(() => setLoading(false));
        const did_expire = () => {
            aba.clear('empresa');
            warningLogin.save('A sessão expirou. Entre novamente.');
            setSession(null);
        };
        // uma função bloqueada pela licença (402) → actualizar o estado da licença (faixa no topo)
        const license = () => {
            api.get<DataSession>('/auth/me')
                .then(set)
                .catch(() => undefined);
        };
        window.addEventListener('sessao-expirada', did_expire);
        window.addEventListener('licenca-bloqueio', license);
        return () => {
            window.removeEventListener('sessao-expirada', did_expire);
            window.removeEventListener('licenca-bloqueio', license);
        };
    }, [set]);

    const reload = useCallback(async () => {
        set(await api.get<DataSession>('/auth/me'));
    }, [set]);

    const sign_out = useCallback(async (reason?: string) => {
        aba.clear('empresa');
        if (reason) warningLogin.save(reason);
        await api.post('/auth/logout').catch(() => undefined);
        setSession(null);
        // recarrega a página: nada do que estava no ecrã (listas, pesquisas) passa para a próxima empresa que entrar
        window.location.replace('/');
    }, []);

    // servidor desligado: mostra uma faixa (pode continuar a vender: as vendas ficam guardadas) e tenta de 3 em 3 s; quando voltar, confirma a sessão
    // (o servidor reiniciado recusa o token antigo → ecrã de login)
    useEffect(() => {
        const dropped = () => {
            if (!window.location.pathname.startsWith('/r/')) setOffline(true);
        };
        window.addEventListener('servidor-offline', dropped);
        return () => window.removeEventListener('servidor-offline', dropped);
    }, []);
    useEffect(() => {
        if (!offline) return;
        const t = window.setInterval(async () => {
            // axios "cru" (sem os interceptores): enquanto o servidor não responde não volta a disparar avisos
            const ok = await axios.get('/health', { baseURL: Api.defaults.baseURL }).then(
                () => true,
                () => false,
            );
            if (!ok) return;
            window.clearInterval(t);
            if (window.location.pathname.startsWith('/platform')) {
                await api.get('/platform/me').catch(() => undefined); // 401 → PlataformaApp volta ao login
            } else if (aba.has('empresa')) {
                try {
                    set(await api.get<DataSession>('/auth/me'));
                } catch {
                    aba.clear('empresa');
                    warningLogin.save('O servidor foi reiniciado. Entre novamente.');
                    setSession(null);
                }
            }
            setOffline(false);
            void sendPending(); // envia as vendas feitas sem rede
        }, 3000);
        return () => window.clearInterval(t);
    }, [offline, set]);

    // 30 minutos (SESSION_INACTIVITY_MIN no servidor) sem mexer no sistema → volta ao login
    const on = !!session;
    useEffect(() => {
        if (!on) return;
        let stop = () => {};
        let cancelled = false;
        api.get<{ inactivity_min?: number }>('/auth/options')
            .catch(() => ({}) as { inactivity_min?: number })
            .then((o) => {
                if (cancelled) return;
                const min = o.inactivity_min || 30;
                stop = watchInactivity(min, () => {
                    void sign_out(textInactivity(min));
                });
            });
        return () => {
            cancelled = true;
            stop();
        };
    }, [on, sign_out]);

    return (
        <Context.Provider value={{ session, loading, set, sign_out, reload }}>
            {children}
            {offline && (
                // não tapa o ecrã: com sessão aberta pode continuar a vender (as vendas ficam guardadas neste aparelho)
                <div className={session ? 'faixa-offline' : 'sem-ligacao'} role="alert">
                    <WifiOff size={session ? 18 : 40} />
                    {session ? (
                        <span>
                            <b>Sem ligação ao servidor.</b> Pode continuar a vender: as vendas ficam guardadas neste aparelho e são enviadas
                            quando a ligação voltar.
                        </span>
                    ) : (
                        <>
                            <h1>Sem ligação ao servidor</h1>
                            <p>O servidor está desligado ou a rede caiu. A tentar ligar novamente…</p>
                        </>
                    )}
                </div>
            )}
        </Context.Provider>
    );
}

export function useSession() {
    const c = useContext(Context);
    const s = c.session!;
    return {
        ...c,
        s,
        company: s?.company,
        type: s?.company.type as Type,
        terms: TERMS[(s?.company.type || 'ferragem') as Type],
        manager: s?.user.role === 'admin' || s?.user.role === 'gerente',
        admin: s?.user.role === 'admin',
    };
}
