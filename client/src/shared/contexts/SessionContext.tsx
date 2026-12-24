// shared/contexts/SessionContext.tsx — who is signed in, the company (type, colours, settings) and the terms of each business.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/shared/services/api';
import { WifiOff } from 'lucide-react';
import { applyTheme, useUser, type Colors } from '@/shared/themes/theme';
import { useUserLanguage } from '@/shared/i18n';
import { setCurrency } from '@/shared/utils/format';
import { tab, noticeLogin, inactivityText, watchInactivity } from '@/shared/utils/inactivity';
import { pending, refreshLogin, sendPending, setOffline, setUser } from '@/shared/services/offline';

export type Type = 'pharmacy' | 'hardware' | 'retail' | 'restaurant' | 'snackbar';
export type Role = 'admin' | 'manager' | 'operator';

export interface Company {
    id: number; name: string; type: Type; tax_id: string; phone: string; email: string; address: string; currency: string;
    colors: Colors; config: CompanyConfig; plan: string; license_until: string | null; slug: string;
}
export interface ReceiptConfig {
    paper: '80' | '58' | 'a4' | 'a5'; template: 'standard' | 'vd'; header: string; footer: string; copies: number; auto_print: boolean;
    /** VAT: on by default for each document, rate, and whether prices already include it or it is added to the total */
    show_vat: boolean; vat: number; vat_mode: 'included' | 'added';
    /** logo (emoji or "img:<id>"), legal form, activity, two mobiles, city and document titles */
    icon: string; legal_form: string; activity: string; mobile: string; mobile2: string; mobile3: string; mobile4: string; city: string;
    sale_title: string; quote_title: string; show_icons: boolean;
    /** large, light logo behind the header, like letterhead paper */
    logo_background: boolean; logo_background_position: 'before' | 'top' | 'center' | 'footer'; logo_background_align: 'left' | 'center' | 'right';
    logo_background_opacity: number; logo_background_invert: boolean;
    /** logo size (50 to 300 %), in the header and as letterhead */
    logo_size: number;
}
export interface CompanyConfig {
    quote_validity_days: number; reservation_validity_days: number; credit_term_days: number; operator_max_discount: number;
    expiry_alert_days: number; require_cash_register: boolean; online_orders: boolean; deliveries: boolean;
    /** snack bar: kitchen slip (order number and items, no prices) with each order */
    kitchen_ticket: boolean; receipt: ReceiptConfig;
}
export type LicenseStatus = 'teste' | 'active' | 'a_terminar' | 'em_atraso' | 'bloqueada';
export interface License { status: LicenseStatus; plan: string; license_until: string | null; days: number | null; grace_days: number; blocked_at: string | null }
export interface Support { phone: string; whatsapp: string; email: string; hours: string; mpesa: string; emola: string; bank_account: string; account_holder: string }
export interface SessionData {
    user: { id: number; username: string; name: string; email: string; role: Role; photo: string };
    company: Company;
    units: { base: string[]; packs: string[] };
    license: License;
    support: Support;
    prices: Record<'basic' | 'professional' | 'enterprise', number>;
    storage: Storage;
}
export interface Storage { used: number; limit: number; limit_mb: number; from_plan: boolean; percent: number; exceeded: boolean; calculated_at: string | null }

/** Words that change with the business type. */
export const TERMS = {
    pharmacy: { business: 'Farmácia', product: 'Medicamento', products: 'Medicamentos', customer: 'Cliente / utente', sell: 'Vender', quote: 'Proforma', quotes: 'Proformas' },
    hardware: { business: 'Ferragem', product: 'Produto', products: 'Produtos', customer: 'Cliente', sell: 'Vender', quote: 'Cotação', quotes: 'Cotações' },
    retail: { business: 'Comércio', product: 'Artigo', products: 'Produtos', customer: 'Cliente', sell: 'Vender', quote: 'Cotação', quotes: 'Cotações' },
    restaurant: { business: 'Restaurante', product: 'Prato / bebida', products: 'Cardápio', customer: 'Cliente', sell: 'Venda rápida', quote: 'Cotação', quotes: 'Cotações' },
    snackbar: { business: 'Lanchonete', product: 'Item do cardápio', products: 'Cardápio', customer: 'Cliente', sell: 'Pedido', quote: 'Cotação', quotes: 'Cotações' },
};

interface Ctx {
    session: SessionData | null;
    loading: boolean;
    set: (d: SessionData | null) => void;
    /** ends the session; with `reason`, the message shows on the sign-in screen */
    signOut: (reason?: string) => Promise<void>;
    reload: () => Promise<void>;
}
const Context = createContext<Ctx>(null as unknown as Ctx);
const setOfflineService = setOffline;

export function SessionProvider({ children }: { children: ReactNode }) {
    const [session, setSession] = useState<SessionData | null>(null);
    const [loading, setLoading] = useState(true);
    const [offline, setOffline] = useState(false);

    const set = useCallback((d: SessionData | null) => {
        setSession(d);
        setUser(d?.user.id ?? null);
        if (d) refreshLogin(d);
        // light/dark mode and language belong to each person, not to the computer
        const key = d ? `${d.company.id}:${d.user.id}` : null;
        useUser(key);
        useUserLanguage(key);
        if (d) {
            tab.mark('company');   // this tab has a session (sessionStorage disappears when it is closed)
            applyTheme(d.company.colors);
            setCurrency(d.company.currency);
            document.title = `${d.company.name} — Gestão Comercial`;
        }
    }, []);

    useEffect(() => {
        // app reopened: sign-in is required
        if (!tab.has('company')) setLoading(false);
        else api.get<SessionData>('/auth/me').then(set).catch(() => { tab.clear('company'); setSession(null); }).finally(() => setLoading(false));
        const expired = () => { tab.clear('company'); noticeLogin.save('A sessão expirou. Entre novamente.'); setSession(null); };
        // a feature locked by the licence (402) → refresh the licence status (banner at the top)
        const license = () => { api.get<SessionData>('/auth/me').then(set).catch(() => undefined); };
        window.addEventListener('sessao-expirada', expired);
        window.addEventListener('licenca-bloqueio', license);
        return () => { window.removeEventListener('sessao-expirada', expired); window.removeEventListener('licenca-bloqueio', license); };
    }, [set]);

    const reload = useCallback(async () => { set(await api.get<SessionData>('/auth/me')); }, [set]);

    const signOut = useCallback(async (reason?: string) => {
        tab.clear('company');
        if (reason) noticeLogin.save(reason);
        await api.post('/auth/logout').catch(() => undefined);
        setSession(null);
        // reloads the page: nothing on screen (lists, searches) carries over to the next company that signs in
        window.location.replace('/');
    }, []);

    // server down: cover the screen (no data, no errors) and retry every 3 s; when it is back, confirm the session
    // (a restarted server refuses the old token → sign-in screen)
    useEffect(() => {
        const down = () => setOffline(true);
        window.addEventListener('servidor-offline', down);
        return () => window.removeEventListener('servidor-offline', down);
    }, []);
    useEffect(() => {
        if (!offline) return;
        const t = window.setInterval(async () => {
            // ask the server directly (without triggering more notices while it does not answer)
            const ok = await fetch('/api/health', { cache: 'no-store' }).then((r) => r.ok, () => false);
            if (!ok) return;
            window.clearInterval(t);
            setOfflineService(false);
            if (tab.has('company')) {
                try { set(await api.get<SessionData>('/auth/me')); }
                catch {
                    // the server no longer knows this session: sign in again (the sales made offline wait and are sent after that)
                    tab.clear('company');
                    noticeLogin.save(pending().length ? 'A ligação voltou. Entre novamente para enviar as vendas feitas sem ligação.' : 'O servidor foi reiniciado. Entre novamente.');
                    setSession(null);
                }
            }
            setOffline(false);
        }, 3000);
        return () => window.clearInterval(t);
    }, [offline, set]);

    // sales made without connection: sent as soon as the server answers (and every 20 s while some are waiting)
    const userId = session?.user.id;
    const [waiting, setWaiting] = useState(() => pending().length);
    useEffect(() => {
        const count = () => setWaiting(pending().length);
        window.addEventListener('offline-mudou', count);
        window.addEventListener('storage', count);
        return () => { window.removeEventListener('offline-mudou', count); window.removeEventListener('storage', count); };
    }, []);
    useEffect(() => {
        if (!userId || offline) return;
        const go = () => {
            if (!pending().some((p) => p.userId === userId && !p.error)) return;
            void sendPending(userId, (url, body) => api.post(url, body)).then((r) => { if (r.sent) window.dispatchEvent(new Event('dados-mudaram')); });
        };
        go();
        const t = window.setInterval(go, 20_000);
        return () => window.clearInterval(t);
    }, [userId, offline]);

    // 30 minutes (SESSION_IDLE_MINUTES on the server) without using the system → back to sign-in
    const enabled = !!session;
    useEffect(() => {
        if (!enabled) return;
        let stop = () => {};
        let cancelled = false;
        api.get<{ inactivity_min?: number }>('/auth/options').catch(() => ({} as { inactivity_min?: number })).then((o) => {
            if (cancelled) return;
            const min = o.inactivity_min || 30;
            stop = watchInactivity(min, () => { void signOut(inactivityText(min)); });
        });
        return () => { cancelled = true; stop(); };
    }, [enabled, signOut]);

    return (
        <Context.Provider value={{ session, loading, set, signOut, reload }}>
            {children}
            {offline && (
                <div className="barra-offline" role="status">
                    <WifiOff size={16} />
                    <span><b>Sem ligação.</b> Pode continuar a vender: as vendas ficam guardadas neste computador e são enviadas quando a ligação voltar.</span>
                    {waiting > 0 && <b className="num">{waiting} por enviar</b>}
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
        terms: TERMS[(s?.company.type || 'hardware') as Type],
        manager: s?.user.role === 'admin' || s?.user.role === 'manager',
        admin: s?.user.role === 'admin',
    };
}
