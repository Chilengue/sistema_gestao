// shared/components/Notificacoes.tsx — o sino: reservas a vencer, crédito a receber, stock baixo, validades, contas a pagar.
// Stock: quando um produto fica SEM STOCK ou desce ao MÍNIMO toca um bip (três bips agudos se esgotou)
// e aparece uma notificação do sistema (se autorizada). Só avisa produtos novos na lista: não repete a cada recarga;
// se o produto voltar a ter stock e depois baixar outra vez, avisa de novo.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, MessageCircle, Volume2, VolumeX } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession } from '@/shared/contexts/SessionContext';
import { useWarning } from '@/shared/contexts/WarningsContext';
import { useLanguage } from '@/shared/i18n';
import { beep, setSound, notificationsAuthorized, notificationsSupported, notify, askNotifications, soundOn } from '@/shared/services/pwa';

interface ProductLow {
    id: number;
    name: string;
    stock: number;
    minimum: number;
    unidade: string;
}
interface Warning {
    type: string;
    level: 'erro' | 'aviso' | 'info';
    title: string;
    text: string;
    link: string;
    phone?: string;
    products?: ProductLow[];
}

/** Abre o WhatsApp com o número (indicativo 258 para números de Moçambique). */
export const linkWhatsApp = (tel: string, text = '') => {
    const d = tel.replace(/\D/g, '');
    return `https://wa.me/${/^8\d{8}$/.test(d) ? '258' + d : d}${text ? '?text=' + encodeURIComponent(text) : ''}`;
};

const read = (k: string): string[] => {
    try {
        return JSON.parse(localStorage.getItem(k) || '[]');
    } catch {
        return [];
    }
};
const persist = (k: string, v: string[]) => {
    try {
        localStorage.setItem(k, JSON.stringify(v));
    } catch {
        /* */
    }
};

export default function Notifications() {
    const { s } = useSession();
    const { t } = useLanguage();
    const show = useWarning();
    const [warnings, setWarnings] = useState<Warning[]>([]);
    const [is_open, setIsOpen] = useState(false);
    const [sound, setSound] = useState(soundOn());
    const [notif, setNotif] = useState(notificationsAuthorized());
    const navigate = useNavigate();
    const ref = useRef<HTMLDivElement>(null);
    const keyStock = `stock-avisado-${s?.company.id}-${s?.user.id}`;

    /** Compara o stock baixo com o que já foi avisado; produtos novos na lista → bip + notificação. */
    const checkStock = (list: Warning[]) => {
        const stock = list.find((a) => a.type === 'stock');
        const products = stock?.products || [];
        const key = (p: ProductLow) => `${p.id}:${p.stock <= 0 ? 'zero' : 'minimum'}`;
        const notified = new Set(read(keyStock));
        const new_ones = products.filter((p) => !notified.has(key(p)));
        persist(keyStock, products.map(key)); // quem recuperou o stock sai da lista e volta a ser avisado depois
        if (!new_ones.length) return;
        const sold_out = new_ones.filter((p) => p.stock <= 0);
        beep(sold_out.length ? 'urgent' : 'aviso');
        const title = sold_out.length
            ? `Sem stock: ${sold_out
                  .map((p) => p.name)
                  .slice(0, 3)
                  .join(', ')}`
            : `Stock no mínimo: ${new_ones
                  .map((p) => p.name)
                  .slice(0, 3)
                  .join(', ')}`;
        const text = new_ones
            .slice(0, 5)
            .map(
                (p) =>
                    `${p.name}: ${Number(p.stock).toLocaleString('pt-PT')} ${p.unidade} (mínimo ${Number(p.minimum).toLocaleString('pt-PT')})`,
            )
            .join('\n');
        show(title + (new_ones.length > 3 ? '…' : ''), sold_out.length ? 'erro' : 'info');
        notify(title, text, stock?.link || '/', 'stock');
    };

    useEffect(() => {
        const load = () =>
            api
                .get<Warning[]>('/notifications')
                .then((l) => {
                    setWarnings(l);
                    checkStock(l);
                })
                .catch(() => undefined);
        load();
        const t = setInterval(load, 60_000);
        window.addEventListener('dados-mudaram', load); // logo a seguir a uma venda
        return () => {
            clearInterval(t);
            window.removeEventListener('dados-mudaram', load);
        };
    }, []);
    useEffect(() => {
        const outside = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
        };
        document.addEventListener('mousedown', outside);
        return () => document.removeEventListener('mousedown', outside);
    }, []);

    const flipSound = () => {
        setSound(!sound);
        setSound(!sound);
        if (!sound) beep('aviso', true);
    };
    const turnOnNotifications = async () => {
        const ok = await askNotifications();
        setNotif(ok);
        if (ok) notify(t('Notificações ligadas'), t('Vai ser avisado quando um produto acabar ou chegar ao stock mínimo.'), '/', 'teste');
        else show(t('O navegador não autorizou as notificações. Pode mudar isto no cadeado da barra de endereço.'), 'erro');
    };

    const urgent = warnings.some((a) => a.level === 'erro');
    return (
        <div className="sino" ref={ref}>
            <button
                className={`sino-bt ${warnings.length ? 'tem' : ''} ${urgent ? 'urgente' : ''}`}
                onClick={() => setIsOpen(!is_open)}
                title={t('Avisos')}
            >
                <Bell size={18} />
                {warnings.length > 0 && <span className="sino-n">{warnings.length}</span>}
            </button>
            {is_open && (
                <div className="sino-painel">
                    <div className="sino-cab">
                        <b>{t('Avisos')}</b>
                        <span className="fraco">{warnings.length || t('nada a tratar')}</span>
                    </div>
                    {!warnings.length ? (
                        <div className="vazio fraco">{t('Está tudo em dia.')}</div>
                    ) : (
                        warnings.map((a, i) => (
                            <div
                                key={i}
                                className={`sino-item ${a.level}`}
                                onClick={() => {
                                    setIsOpen(false);
                                    navigate(a.link);
                                }}
                            >
                                <span className="ponto" />
                                <div className="cresce">
                                    <b>{a.title}</b>
                                    <div className="fraco">{a.text}</div>
                                </div>
                                {a.phone && (
                                    <a
                                        className="bt p"
                                        title={t('Lembrar por WhatsApp')}
                                        target="_blank"
                                        rel="noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                        href={linkWhatsApp(
                                            a.phone,
                                            a.type === 'reserva'
                                                ? 'Olá! A sua reserva está pronta para levantar. Obrigado.'
                                                : 'Olá! Lembramos que tem um pagamento pendente connosco. Obrigado.',
                                        )}
                                    >
                                        <MessageCircle size={14} />
                                    </a>
                                )}
                            </div>
                        ))
                    )}
                    <div className="sino-opcoes">
                        <button className="bt p fantasma" onClick={flipSound} title={t('Bip quando um produto acaba ou chega ao mínimo')}>
                            {sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
                            {sound ? t('Som ligado') : t('Som desligado')}
                        </button>
                        <button className="bt p fantasma" onClick={() => beep('urgent', true)}>
                            {t('Testar bip')}
                        </button>
                        {notificationsSupported() && !notif && (
                            <button className="bt p fantasma" onClick={turnOnNotifications}>
                                <BellRing size={15} />
                                {t('Notificações do sistema')}
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
