// shared/components/Notifications.tsx — the bell: reservations about to expire, credit to collect, low stock, expiry dates, payables.
// Stock: when a product runs OUT OF STOCK or drops to the MINIMUM it beeps (three high beeps when it ran out)
// and a system notification appears (if allowed). Only new products in the list trigger it: it does not repeat on every reload;
// if the product gets stock again and later drops again, it warns again.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, MessageCircle, Volume2, VolumeX } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { useNotice } from '@/shared/contexts/ToastContext';
import { useLanguage } from '@/shared/i18n';
import { bip, setSound, allowedNotifications, supportedNotifications, notify, askNotifications, soundOn } from '@/shared/services/pwa';

interface LowStockProduct { id: number; name: string; stock: number; minimum: number; unit: string }
interface Notice { type: string; level: 'erro' | 'aviso' | 'info'; title: string; text: string; link: string; phone?: string; products?: LowStockProduct[] }

/** Opens WhatsApp with the number (country code 258 for Mozambican numbers). */
export const linkWhatsApp = (tel: string, text = '') => {
    const d = tel.replace(/\D/g, '');
    return `https://wa.me/${/^8\d{8}$/.test(d) ? '258' + d : d}${text ? '?text=' + encodeURIComponent(text) : ''}`;
};

const read = (k: string): string[] => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch { return []; } };
const save = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };

export default function Notifications() {
    const { s } = useSession();
    const { t } = useLanguage();
    const show = useNotice();
    const [notices, setNotices] = useState<Notice[]>([]);
    const [open, setOpen] = useState(false);
    const [sound, setSound] = useState(soundOn());
    const [notif, setNotif] = useState(allowedNotifications());
    const navigate = useNavigate();
    const ref = useRef<HTMLDivElement>(null);
    const stockKey = `stock-avisado-${s?.company.id}-${s?.user.id}`;

    /** Compares low stock with what was already notified; new products in the list → beep + notification. */
    const checkStock = (list: Notice[]) => {
        const stock = list.find((a) => a.type === 'stock');
        const products = stock?.products || [];
        const key = (p: LowStockProduct) => `${p.id}:${p.stock <= 0 ? 'zero' : 'minimum'}`;
        const notified = new Set(read(stockKey));
        const ordered = products.filter((p) => !notified.has(key(p)));
        save(stockKey, products.map(key));   // products that recovered their stock leave the list and will be notified again later
        if (!ordered.length) return;
        const outOfStock = ordered.filter((p) => p.stock <= 0);
        bip(outOfStock.length ? 'urgente' : 'aviso');
        const title = outOfStock.length ? `Sem stock: ${outOfStock.map((p) => p.name).slice(0, 3).join(', ')}` : `Stock no mínimo: ${ordered.map((p) => p.name).slice(0, 3).join(', ')}`;
        const text = ordered.slice(0, 5).map((p) => `${p.name}: ${Number(p.stock).toLocaleString('pt-PT')} ${p.unit} (mínimo ${Number(p.minimum).toLocaleString('pt-PT')})`).join('\n');
        show(title + (ordered.length > 3 ? '…' : ''), outOfStock.length ? 'erro' : 'info');
        notify(title, text, stock?.link || '/', 'stock');
    };

    useEffect(() => {
        const load = () => api.get<Notice[]>('/notifications').then((l) => { setNotices(l); checkStock(l); }).catch(() => undefined);
        load();
        const t = setInterval(load, 60_000);
        window.addEventListener('dados-mudaram', load);   // right after a sale
        return () => { clearInterval(t); window.removeEventListener('dados-mudaram', load); };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const outside = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, []);

    const toggleSound = () => { setSound(!sound); setSound(!sound); if (!sound) bip('aviso', true); };
    const enableNotifications = async () => {
        const ok = await askNotifications();
        setNotif(ok);
        if (ok) notify(t('Notificações ligadas'), t('Vai ser avisado quando um produto acabar ou chegar ao stock mínimo.'), '/', 'teste');
        else show(t('O navegador não autorizou as notificações. Pode mudar isto no cadeado da barra de endereço.'), 'erro');
    };

    const urgent = notices.some((a) => a.level === 'erro');
    return (
        <div className="sino" ref={ref}>
            <button className={`sino-bt ${notices.length ? 'tem' : ''} ${urgent ? 'urgente' : ''}`} onClick={() => setOpen(!open)} title={t('Avisos')}>
                <Bell size={18} />
                {notices.length > 0 && <span className="sino-n">{notices.length}</span>}
            </button>
            {open && (
                <div className="sino-painel">
                    <div className="sino-cab"><b>{t('Avisos')}</b><span className="fraco">{notices.length || t('nada a tratar')}</span></div>
                    {!notices.length ? <div className="vazio fraco">{t('Está tudo em dia.')}</div> : notices.map((a, i) => (
                        <div key={i} className={`sino-item ${a.level}`} onClick={() => { setOpen(false); navigate(a.link); }}>
                            <span className="ponto" />
                            <div className="cresce"><b>{a.title}</b><div className="fraco">{a.text}</div></div>
                            {a.phone && (
                                <a className="bt p" title={t('Lembrar por WhatsApp')} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                                   href={linkWhatsApp(a.phone, a.type === 'reservation' ? 'Olá! A sua reserva está pronta para levantar. Obrigado.' : 'Olá! Lembramos que tem um pagamento pendente connosco. Obrigado.')}>
                                    <MessageCircle size={14} />
                                </a>
                            )}
                        </div>
                    ))}
                    <div className="sino-opcoes">
                        <button className="bt p fantasma" onClick={toggleSound} title={t('Bip quando um produto acaba ou chega ao mínimo')}>
                            {sound ? <Volume2 size={15} /> : <VolumeX size={15} />}{sound ? t('Som ligado') : t('Som desligado')}
                        </button>
                        <button className="bt p fantasma" onClick={() => bip('urgente', true)}>{t('Testar bip')}</button>
                        {supportedNotifications() && !notif && <button className="bt p fantasma" onClick={enableNotifications}><BellRing size={15} />{t('Notificações do sistema')}</button>}
                    </div>
                </div>
            )}
        </div>
    );
}
