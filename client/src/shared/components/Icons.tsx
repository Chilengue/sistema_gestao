// shared/components/Icons.tsx — product and category icons: an EMOJI or a PHOTO.
//
// Each business type only sees the icons of its trade: a pharmacy sees medicines, hygiene, baby…;
// a hardware store sees tools, construction, electrical…; retail sees groceries, drinks, clothes…;
// a restaurant sees dishes, drinks and desserts.
// The photo is shrunk in the browser (max. 512 px) before it is sent, so it takes little disk space.
// A photo icon is saved as "img:<id>".
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ImagePlus, Smile, Trash2, X } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession, type Type } from '@/shared/contexts/SessionContext';
import { Alert, Modal } from './ui';

type Groups = [string, string[]][];

export const ICONS_BY_TYPE: Record<Type, Groups> = {
    pharmacy: [
        ['Medicamentos', ['💊', '💉', '🩹', '🧴', '🧪', '🌡️', '🩺', '🫙', '🥄', '💧', '🩸', '⚕️', '🧫', '🔬', '📦', '🏷️']],
        ['Dor, febre e gripe', ['🤒', '🤧', '😷', '🤕', '🤢', '🥵', '🥶', '🫁', '👃', '👂', '🗣️', '🍯', '🍋', '😴']],
        ['Corpo e especialidades', ['❤️', '🫀', '🧠', '🦷', '👁️', '🦴', '🦵', '🦶', '💪', '🫃', '🤰', '♀️', '♂️', '🩻']],
        ['Vitaminas e suplementos', ['🍊', '🥕', '🥦', '🐟', '🥛', '🥚', '🫐', '🌿', '🍃', '🌱', '⚡', '🍯']],
        ['Higiene e cuidado pessoal', ['🧼', '🪥', '🧻', '🧽', '🪒', '🛁', '🚿', '🧖', '💅', '🫧', '🪞', '🧷']],
        ['Bebé e mamã', ['🍼', '👶', '🧸', '🤱', '🧷', '🎀', '🧦', '🛁']],
        ['Primeiros socorros', ['🩹', '🚑', '🏥', '⛑️', '🆘', '✂️', '🩼', '🦽', '🔦']],
        ['Dermocosmética e beleza', ['🧴', '☀️', '🌞', '💄', '💋', '💆', '🌸', '🌺', '🕶️', '✨']],
        ['Testes e aparelhos', ['🌡️', '🩺', '🩸', '🧪', '⚖️', '🔋', '🦯', '👓']],
    ],
    hardware: [
        ['Peças de viaturas', ['🚗', '🚙', '🛻', '🚚', '🏍️', '🛞', '⚙️', '🔧', '🔩', '🔋', '🛢️', '💡', '🔌', '🪫', '🛑', '🧯', '🪟', '🔑', '🌡️', '💨', '🧰', '🪛', '🧽', '🎛️']],
        ['Ferramentas', ['🔨', '🪛', '🔧', '🪚', '⛏️', '🪓', '🗜️', '🧰', '📏', '📐', '🪜', '⚒️', '🛠️', '🔪', '✂️', '🧲']],
        ['Construção', ['🧱', '🪨', '🏗️', '🪵', '🚧', '🏠', '🏚️', '🪟', '🚪', '🛖', '🏢', '⛺']],
        ['Cimento e agregados', ['🪣', '⛰️', '🏜️', '🪨', '🛢️', '🚜', '🚚', '⚖️']],
        ['Ferro, fixação e segurança', ['⛓️', '🔩', '⚙️', '🪝', '🔗', '🗝️', '🔑', '🔒', '🛡️', '📎']],
        ['Electricidade', ['💡', '🔌', '🔋', '⚡', '🔦', '🕯️', '🪫', '📡', '🎛️', '🔆']],
        ['Canalização', ['🚰', '🚿', '🛁', '🚽', '💧', '🪠', '🧯', '🌊', '🫗']],
        ['Tintas', ['🎨', '🖌️', '🪣', '🖍️', '🌈', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '⬛', '⬜', '🟫']],
        ['Jardim, protecção e limpeza', ['🌱', '🪴', '🌳', '🌾', '🧤', '🥽', '🦺', '⛑️', '👢', '🧹', '🧺', '🔥']],
    ],
    retail: [
        ['Mercearia', ['🍚', '🫘', '🌽', '🥫', '🫒', '🧂', '🍞', '🥚', '🧈', '🧀', '🥛', '🍯', '🍝', '🥜', '🧄', '🧅', '🥔', '🍅']],
        ['Frescos', ['🍎', '🍌', '🍊', '🍉', '🍍', '🥭', '🥥', '🥬', '🥕', '🍗', '🥩', '🐟', '🦐']],
        ['Bebidas', ['💧', '🥤', '🧃', '🧋', '☕', '🍵', '🥛', '🍺', '🍷', '🍾', '🥃', '🧊']],
        ['Doces e snacks', ['🍫', '🍬', '🍭', '🍪', '🍩', '🧁', '🍿', '🥨', '🍦', '🎂']],
        ['Higiene e limpeza', ['🧼', '🧽', '🧴', '🧻', '🪥', '🧹', '🧺', '🪣', '🫧', '🪒']],
        ['Electrónica', ['📱', '💻', '🖥️', '⌨️', '🖱️', '🎧', '📺', '📷', '🔋', '🔌', '🎮', '📻', '🖨️', '⌚', '💾', '🔊']],
        ['Electrodomésticos', ['🧊', '🍳', '🫖', '🔥', '🌀', '💨', '🧺', '💡', '📟', '🔌']],
        ['Vestuário e calçado', ['👕', '👖', '👗', '👔', '🧥', '👚', '🩳', '🩱', '👟', '👞', '👠', '👡', '🥿', '🧢', '👒', '🧦', '🧤', '🧣', '👜', '🎒', '👓', '💍']],
        ['Papelaria', ['✏️', '🖊️', '🖍️', '📒', '📓', '📚', '📎', '✂️', '📏', '📐', '🗂️', '📁', '📌', '🧮']],
        ['Peças de viaturas', ['🚗', '🚙', '🛻', '🚚', '🏍️', '🛞', '⚙️', '🔧', '🔩', '🔋', '🛢️', '💡', '🔌', '🪫', '🛑', '🧯', '🪟', '🔑', '🌡️', '💨', '🧰', '🪛', '🧽', '🎛️']],
        ['Casa e diversos', ['🛏️', '🛋️', '🪑', '🕯️', '🎁', '🧸', '⚽', '🪀', '🎈', '🔑', '👛', '🪴', '🧵', '🧶', '🪡']],
    ],
    restaurant: [
        ['Pratos', ['🍛', '🍲', '🥘', '🍝', '🍜', '🍚', '🍗', '🍖', '🥩', '🍔', '🌭', '🍕', '🌯', '🌮', '🥪', '🍳', '🥗', '🥙', '🫕', '🍱', '🫔', '🥓', '🥞', '🧇', '🍢']],
        ['Mar', ['🐟', '🐠', '🦐', '🦞', '🦀', '🦑', '🐙', '🦪', '🍤', '🍣']],
        ['Acompanhamentos', ['🍟', '🥔', '🍠', '🥖', '🍞', '🫓', '🥟', '🌽', '🥦', '🥕', '🫘', '🥥', '🥬', '🍅']],
        ['Sobremesas', ['🍰', '🎂', '🧁', '🍮', '🍨', '🍦', '🍩', '🍪', '🍫', '🍌', '🍍', '🥭', '🍉', '🍓', '🍡']],
        ['Bebidas', ['🥤', '🧃', '🧋', '☕', '🍵', '🥛', '💧', '🍺', '🍻', '🍷', '🥂', '🍸', '🍹', '🥃', '🍾', '🧊']],
        ['Outros', ['🍽️', '⭐', '🔥', '🌶️', '🧂', '🥡', '🛵', '🎉', '👨‍🍳', '💚']],
    ],
    snackbar: [
        ['Pratos', ['🍛', '🍲', '🥘', '🍝', '🍜', '🍚', '🍗', '🍖', '🥩', '🍔', '🌭', '🍕', '🌯', '🌮', '🥪', '🍳', '🥗', '🥙', '🫕', '🍱', '🫔', '🥓', '🥞', '🧇', '🍢']],
        ['Mar', ['🐟', '🐠', '🦐', '🦞', '🦀', '🦑', '🐙', '🦪', '🍤', '🍣']],
        ['Acompanhamentos', ['🍟', '🥔', '🍠', '🥖', '🍞', '🫓', '🥟', '🌽', '🥦', '🥕', '🫘', '🥥', '🥬', '🍅']],
        ['Sobremesas', ['🍰', '🎂', '🧁', '🍮', '🍨', '🍦', '🍩', '🍪', '🍫', '🍌', '🍍', '🥭', '🍉', '🍓', '🍡']],
        ['Bebidas', ['🥤', '🧃', '🧋', '☕', '🍵', '🥛', '💧', '🍺', '🍻', '🍷', '🥂', '🍸', '🍹', '🥃', '🍾', '🧊']],
        ['Outros', ['🍽️', '⭐', '🔥', '🌶️', '🧂', '🥡', '🛵', '🎉', '👨‍🍳', '💚']],
    ],
};

/** Logos for the header of the receipt, the cash sale and the quote (from every trade: a parts shop may be registered as retail). */
export const LOGOS: Groups = [
    ['Peças de viaturas', ['🚗', '🚙', '🛻', '🚚', '🏍️', '🛞', '⚙️', '🔧', '🔩', '🔋', '🛢️', '🧰']],
    ['Ferragem e construção', ['🔨', '🛠️', '🧱', '🏗️', '🪚', '🪛', '🔩', '⛓️', '🎨', '💡', '🚰', '🪵']],
    ['Farmácia e saúde', ['💊', '⚕️', '🩺', '🏥', '🧴', '🌿']],
    ['Comércio', ['🛒', '🏪', '🛍️', '📦', '🧺', '🏬', '📱', '👕']],
    ['Restaurante', ['🍽️', '🍛', '☕', '🍗', '🥤', '👨‍🍳']],
    ['Outros', ['⭐', '✅', '💎', '🔥', '🏆', '🇲🇿']],
];

/** Ready-made categories to add (name, colour, icon) — "Ready-made categories" button in Settings. */
export const BUNDLES_CATEGORIES: [string, [string, string, string][]][] = [
    ['Peças de viaturas', [
        ['Motor', '#475569', '⚙️'], ['Travões', '#dc2626', '🛑'], ['Suspensão e direcção', '#7c3aed', '🔩'],
        ['Parte eléctrica', '#eab308', '🔋'], ['Iluminação', '#f59e0b', '💡'], ['Pneus e jantes', '#1f2937', '🛞'],
        ['Óleos e lubrificantes', '#a16207', '🛢️'], ['Filtros', '#0891b2', '💨'], ['Arrefecimento', '#0284c7', '🌡️'],
        ['Carroçaria e vidros', '#64748b', '🪟'], ['Embraiagem e transmissão', '#ea580c', '🔧'], ['Acessórios', '#16a34a', '🚗'],
        ['Motos', '#be123c', '🏍️'], ['Ferramentas', '#78716c', '🧰'],
    ]],
    ['Ferragem', [
        ['Cimento e agregados', '#78716c', '🧱'], ['Ferro e aço', '#475569', '⛓️'], ['Tintas', '#e11d48', '🎨'],
        ['Canalização', '#0284c7', '🚰'], ['Electricidade', '#eab308', '💡'], ['Ferramentas', '#ea580c', '🔨'],
        ['Parafusos e pregos', '#64748b', '🔩'], ['Madeira', '#a16207', '🪵'], ['Jardim', '#16a34a', '🌱'], ['Segurança e EPI', '#f97316', '🦺'],
    ]],
    ['Farmácia', [
        ['Analgésicos e antipiréticos', '#ef4444', '💊'], ['Antibióticos', '#8b5cf6', '🧪'], ['Anti-inflamatórios', '#f97316', '🩹'],
        ['Vitaminas e suplementos', '#eab308', '🍊'], ['Higiene e cuidado pessoal', '#06b6d4', '🧼'], ['Primeiros socorros', '#dc2626', '🚑'],
        ['Bebé e mamã', '#ec4899', '🍼'], ['Dermocosmética', '#14b8a6', '🧴'],
    ]],
    ['Comércio', [
        ['Mercearia', '#16a34a', '🍚'], ['Bebidas', '#0ea5e9', '🥤'], ['Higiene e limpeza', '#06b6d4', '🧽'], ['Electrodomésticos', '#6366f1', '🍳'],
        ['Electrónica', '#8b5cf6', '📱'], ['Vestuário e calçado', '#ec4899', '👕'], ['Papelaria', '#f59e0b', '✏️'], ['Diversos', '#64748b', '📦'],
    ]],
];

/** Icon suggested by the category name (for those that still have none). */
export function suggestedIcon(name: string): string {
    const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (const [, list] of BUNDLES_CATEGORIES) for (const [k, , i] of list) if (k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') === n) return i;
    const rules: [RegExp, string][] = [
        [/motor|pistao|cambota/, '⚙️'], [/trav|pastilh|disco/, '🛑'], [/suspens|amortec|direc/, '🔩'], [/bateri|electric|eletric|alternad/, '🔋'],
        [/luz|lamp|ilumin|farol/, '💡'], [/pneu|jante|roda/, '🛞'], [/oleo|lubrif/, '🛢️'], [/filtro|escape/, '💨'], [/radiad|arrefec/, '🌡️'],
        [/vidro|carrocar|espelho/, '🪟'], [/embraia|transmiss|caixa de vel/, '🔧'], [/acessor|viatura|carro|auto/, '🚗'], [/moto/, '🏍️'],
        [/ferrament/, '🧰'], [/cimento|bloco|areia/, '🧱'], [/ferro|aco|varao/, '⛓️'], [/tinta/, '🎨'], [/canaliz|tubo|agua/, '🚰'],
        [/parafus|prego/, '🔩'], [/madeira/, '🪵'], [/jardim/, '🌱'], [/medic|comprim/, '💊'], [/higien/, '🧼'], [/bebida/, '🥤'],
        [/mercear|alimen/, '🍚'], [/roupa|vestu|calcad/, '👕'], [/papel/, '✏️'], [/electron|telem/, '📱'],
    ];
    return rules.find(([r]) => r.test(n))?.[1] || '';
}

/** Default icon when there is none. */
export const DEFAULT_ICON: Record<Type, string> = { pharmacy: '💊', hardware: '🔧', retail: '🛒', restaurant: '🍽️', snackbar: '🍔' };

// ---------------------------------------------------------------- display
// Photos are served from /api/files/<id>.
let slugPublico = '';
export const usePublicPhotos = (slug: string) => { slugPublico = slug; };

export const isPhoto = (v?: string | null) => !!v && /^img:\d+$/.test(v);
export const photoUrl = (v: string) => {
    const id = v.slice(4);
    return slugPublico ? `/api/public/${encodeURIComponent(slugPublico)}/files/${id}` : `/api/files/${id}`;
};
/** For plain text (charts, receipts): the photo does not appear, the emoji does. */
export const textIcon = (v?: string | null) => (v && !isPhoto(v) ? v : '');

/** Shows the icon: the photo (img) or the emoji. */
export function Icon({ value, fallback = '', className = '', size, style }: { value?: string | null; fallback?: string; className?: string; size?: number; style?: CSSProperties }) {
    const v = value || fallback;
    if (!v) return null;
    const dim = size ? { width: size, height: size, fontSize: size * 0.6 } : {};
    if (isPhoto(v)) return <span className={`icone-foto ${className}`} style={{ ...dim, ...style }}><img src={photoUrl(v)} alt="" loading="lazy" /></span>;
    return <span className={className} style={{ ...dim, ...style }}>{v}</span>;
}

/**
 * Zoomable icon: a click (or Enter) on the photo or emoji opens it large.
 * Works inside buttons (e.g. the product card on the sale screen): clicking the icon does not add the product to the cart.
 */
export function ZoomableIcon({ title = '', ...p }: Parameters<typeof Icon>[0] & { title?: string }) {
    const [open, setOpen] = useState(false);
    const v = p.value || p.fallback;
    if (!v) return null;
    const openZoom = (e: { stopPropagation: () => void; preventDefault: () => void }) => { e.stopPropagation(); e.preventDefault(); setOpen(true); };
    return (
        <>
            <span className="ampliavel" role="button" tabIndex={0} title="Ampliar" onClick={openZoom}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openZoom(e); }}>
                <Icon {...p} />
            </span>
            {open && <Zoom amount={v} title={title} close={() => setOpen(false)} />}
        </>
    );
}

function Zoom({ amount, title, close }: { amount: string; title: string; close: () => void }) {
    useEffect(() => {
        // Esc only closes the zoom (not the dialog underneath)
        const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        window.addEventListener('keydown', k, true);
        return () => window.removeEventListener('keydown', k, true);
    }, [close]);
    // events from a portal bubble up the React tree: stop them here so they do not reach the product button
    const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
    return createPortal(
        <div className="ampliacao" onClick={(e) => { stop(e); close(); }} onMouseDown={stop} onKeyDown={stop}>
            <figure onClick={stop}>
                {isPhoto(amount) ? <img src={photoUrl(amount)} alt={title} /> : <span className="ampliacao-emoji">{amount}</span>}
                {title && <figcaption>{title}</figcaption>}
                <button type="button" className="ampliacao-fechar" autoFocus aria-label="Fechar" onClick={(e) => { stop(e); close(); }}><X size={18} /></button>
            </figure>
        </div>,
        document.body,
    );
}

// ---------------------------------------------------------------- shrink the photo before sending
export async function reducePhoto(file: File, max = 512): Promise<string> {
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        let data = c.toDataURL('image/webp', 0.82);
        if (!data.startsWith('data:image/webp')) {
            // browser without WebP: JPEG on a white background (JPEG has no transparency)
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
            data = c.toDataURL('image/jpeg', 0.85);
        }
        return data;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// ---------------------------------------------------------------- choose
/** Button that shows the chosen icon and opens the dialog: icons of the company's trade or a photo. */
export function ChooseIcon({ value, onChange, size = 44, groups: ownGroups, title = 'Ícone ou foto' }: { value: string; onChange: (v: string) => void; size?: number; groups?: Groups; title?: string }) {
    const { type, manager } = useSession();
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<'icons' | 'photo'>(isPhoto(value) ? 'photo' : 'icons');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState('');
    const entry = useRef<HTMLInputElement>(null);
    const groups = ownGroups || ICONS_BY_TYPE[type] || ICONS_BY_TYPE.retail;

    const choose = (v: string) => { onChange(v); setOpen(false); };
    const load = async (f: File | undefined) => {
        if (!f) return;
        setError('');
        if (!/^image\/(jpeg|png|webp|gif|bmp|heic|heif)$/i.test(f.type) && !/\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(f.name)) { setError('Escolha uma fotografia (JPG, PNG ou WebP).'); return; }
        if (f.size > 15 * 1024 * 1024) { setError('A fotografia é demasiado grande (máximo 15 MB antes de reduzir).'); return; }
        setSending(true);
        try {
            const data = await reducePhoto(f);
            const r = await api.post<{ icon: string }>('/files', { name: f.name.slice(0, 120), data });
            choose(r.icon);
        } catch (e: any) {
            setError(e?.message || 'Não foi possível ler esta fotografia. Tente outra (JPG ou PNG).');
        } finally {
            setSending(false);
            if (entry.current) entry.current.value = '';
        }
    };

    return (
        <>
            <button type="button" className="icone-escolha" style={{ width: size, height: size, fontSize: size * 0.55 }}
                title="Escolher ícone ou foto" onClick={() => { setError(''); setOpen(true); }}>
                {value ? <Icon value={value} className="dentro" /> : <span className="fraco" style={{ fontSize: 11 }}>ícone</span>}
            </button>
            {open && (
                <Modal title={title} close={() => setOpen(false)}
                    footer={<><button type="button" className="bt" onClick={() => choose('')}><Trash2 size={15} />Sem ícone</button>
                        <button type="button" className="bt pri" onClick={() => setOpen(false)}>Fechar</button></>}>
                    <div className="pilha">
                        <div className="abas" style={{ marginBottom: 0 }}>
                            <button type="button" className={tab === 'icons' ? 'on' : ''} onClick={() => setTab('icons')}><Smile size={16} />Ícones</button>
                            <button type="button" className={tab === 'photo' ? 'on' : ''} onClick={() => setTab('photo')}><Camera size={16} />Foto</button>
                        </div>
                        {tab === 'icons' ? (
                            <>
                                {groups.map(([g, list]) => (
                                    <div key={g}>
                                        <div className="secao" style={{ marginTop: 0 }}>{g}</div>
                                        <div className="grelha-icones">
                                            {list.map((i, n) => <button type="button" key={i + n} className={value === i ? 'on' : ''} onClick={() => choose(i)}>{i}</button>)}
                                        </div>
                                    </div>
                                ))}
                                <label className="campo"><span>Ou escreva / cole outro emoji</span>
                                    <input className="entrada" maxLength={8} value={isPhoto(value) ? '' : value} onChange={(e) => onChange(e.target.value)} style={{ fontSize: 22, width: 90 }} /></label>
                            </>
                        ) : (
                            <div className="pilha">
                                {error && <Alert>{error}</Alert>}
                                <div className="foto-escolha">
                                    <div className="foto-previa">{isPhoto(value) ? <img src={photoUrl(value)} alt="" /> : <ImagePlus size={42} className="fraco" />}</div>
                                    <div className="pilha" style={{ gap: 8 }}>
                                        <p className="fraco">Tire uma foto ao produto ou escolha uma imagem do computador ou telemóvel. A foto é reduzida automaticamente e conta para o espaço em disco do plano.</p>
                                        <input ref={entry} type="file" accept="image/*" hidden onChange={(e) => load(e.target.files?.[0])} />
                                        <div className="linha quebra">
                                            <button type="button" className="bt pri" disabled={sending || !manager} onClick={() => entry.current?.click()}>
                                                <Camera size={16} />{sending ? 'A enviar…' : isPhoto(value) ? 'Trocar foto' : 'Escolher foto'}
                                            </button>
                                            {isPhoto(value) && <button type="button" className="bt" onClick={() => choose('')}><Trash2 size={15} />Tirar foto</button>}
                                        </div>
                                        {!manager && <span className="fraco">Só o gerente ou o administrador pode carregar fotos.</span>}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </Modal>
            )}
        </>
    );
}

// ---------------------------------------------------------------- user photo
/** User photo (or emoji); without a photo, the initial of the name. */
export function Avatar({ name, photo, size = 32, zoom = false }: { name: string; photo?: string | null; size?: number; zoom?: boolean }) {
    const style = { width: size, height: size, fontSize: size * 0.45 };
    if (photo && isPhoto(photo)) {
        const img = <span className="avatar avatar-foto" style={style}><img src={photoUrl(photo)} alt="" /></span>;
        return zoom ? <ZoomableIcon value={photo} title={name} className="avatar avatar-foto" size={size} /> : img;
    }
    if (photo) return <span className="avatar" style={{ ...style, fontSize: size * 0.6 }}>{photo}</span>;
    return <span className="avatar" style={style}>{(name || '?').trim().charAt(0).toUpperCase()}</span>;
}
