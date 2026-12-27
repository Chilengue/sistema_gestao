// shared/components/Icones.tsx — ícones dos produtos e categorias: um EMOJI ou uma FOTO.
//
// Cada tipo de negócio vê só os ícones do seu ramo: a farmácia vê medicamentos, higiene, bebé…;
// a ferragem vê ferramentas, construção, electricidade…; o comércio vê mercearia, bebidas, roupa…;
// o restaurante vê pratos, bebidas e sobremesas.
// A foto é reduzida no navegador (máx. 512 px) antes de ser enviada, para ocupar pouco espaço em disco.
// Um ícone de foto fica gravado como "img:<id>".
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ImagePlus, Smile, Trash2, X } from 'lucide-react';
import { api } from '@/shared/services/api';
import { useSession, type Type } from '@/shared/contexts/SessionContext';
import { Alert, Modal } from './ui';

type Groups = [string, string[]][];

const ICONS_BASE: Record<Exclude<Type, 'lanchonete'>, Groups> = {
    farmacia: [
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
    ferragem: [
        [
            'Peças de viaturas',
            [
                '🚗',
                '🚙',
                '🛻',
                '🚚',
                '🏍️',
                '🛞',
                '⚙️',
                '🔧',
                '🔩',
                '🔋',
                '🛢️',
                '💡',
                '🔌',
                '🪫',
                '🛑',
                '🧯',
                '🪟',
                '🔑',
                '🌡️',
                '💨',
                '🧰',
                '🪛',
                '🧽',
                '🎛️',
            ],
        ],
        ['Ferramentas', ['🔨', '🪛', '🔧', '🪚', '⛏️', '🪓', '🗜️', '🧰', '📏', '📐', '🪜', '⚒️', '🛠️', '🔪', '✂️', '🧲']],
        ['Construção', ['🧱', '🪨', '🏗️', '🪵', '🚧', '🏠', '🏚️', '🪟', '🚪', '🛖', '🏢', '⛺']],
        ['Cimento e agregados', ['🪣', '⛰️', '🏜️', '🪨', '🛢️', '🚜', '🚚', '⚖️']],
        ['Ferro, fixação e segurança', ['⛓️', '🔩', '⚙️', '🪝', '🔗', '🗝️', '🔑', '🔒', '🛡️', '📎']],
        ['Electricidade', ['💡', '🔌', '🔋', '⚡', '🔦', '🕯️', '🪫', '📡', '🎛️', '🔆']],
        ['Canalização', ['🚰', '🚿', '🛁', '🚽', '💧', '🪠', '🧯', '🌊', '🫗']],
        ['Tintas', ['🎨', '🖌️', '🪣', '🖍️', '🌈', '🟥', '🟧', '🟨', '🟩', '🟦', '🟪', '⬛', '⬜', '🟫']],
        ['Jardim, protecção e limpeza', ['🌱', '🪴', '🌳', '🌾', '🧤', '🥽', '🦺', '⛑️', '👢', '🧹', '🧺', '🔥']],
    ],
    comercio: [
        ['Mercearia', ['🍚', '🫘', '🌽', '🥫', '🫒', '🧂', '🍞', '🥚', '🧈', '🧀', '🥛', '🍯', '🍝', '🥜', '🧄', '🧅', '🥔', '🍅']],
        ['Frescos', ['🍎', '🍌', '🍊', '🍉', '🍍', '🥭', '🥥', '🥬', '🥕', '🍗', '🥩', '🐟', '🦐']],
        ['Bebidas', ['💧', '🥤', '🧃', '🧋', '☕', '🍵', '🥛', '🍺', '🍷', '🍾', '🥃', '🧊']],
        ['Doces e snacks', ['🍫', '🍬', '🍭', '🍪', '🍩', '🧁', '🍿', '🥨', '🍦', '🎂']],
        ['Higiene e limpeza', ['🧼', '🧽', '🧴', '🧻', '🪥', '🧹', '🧺', '🪣', '🫧', '🪒']],
        ['Electrónica', ['📱', '💻', '🖥️', '⌨️', '🖱️', '🎧', '📺', '📷', '🔋', '🔌', '🎮', '📻', '🖨️', '⌚', '💾', '🔊']],
        ['Electrodomésticos', ['🧊', '🍳', '🫖', '🔥', '🌀', '💨', '🧺', '💡', '📟', '🔌']],
        [
            'Vestuário e calçado',
            [
                '👕',
                '👖',
                '👗',
                '👔',
                '🧥',
                '👚',
                '🩳',
                '🩱',
                '👟',
                '👞',
                '👠',
                '👡',
                '🥿',
                '🧢',
                '👒',
                '🧦',
                '🧤',
                '🧣',
                '👜',
                '🎒',
                '👓',
                '💍',
            ],
        ],
        ['Papelaria', ['✏️', '🖊️', '🖍️', '📒', '📓', '📚', '📎', '✂️', '📏', '📐', '🗂️', '📁', '📌', '🧮']],
        [
            'Peças de viaturas',
            [
                '🚗',
                '🚙',
                '🛻',
                '🚚',
                '🏍️',
                '🛞',
                '⚙️',
                '🔧',
                '🔩',
                '🔋',
                '🛢️',
                '💡',
                '🔌',
                '🪫',
                '🛑',
                '🧯',
                '🪟',
                '🔑',
                '🌡️',
                '💨',
                '🧰',
                '🪛',
                '🧽',
                '🎛️',
            ],
        ],
        ['Casa e diversos', ['🛏️', '🛋️', '🪑', '🕯️', '🎁', '🧸', '⚽', '🪀', '🎈', '🔑', '👛', '🪴', '🧵', '🧶', '🪡']],
    ],
    restaurante: [
        [
            'Pratos',
            [
                '🍛',
                '🍲',
                '🥘',
                '🍝',
                '🍜',
                '🍚',
                '🍗',
                '🍖',
                '🥩',
                '🍔',
                '🌭',
                '🍕',
                '🌯',
                '🌮',
                '🥪',
                '🍳',
                '🥗',
                '🥙',
                '🫕',
                '🍱',
                '🫔',
                '🥓',
                '🥞',
                '🧇',
                '🍢',
            ],
        ],
        ['Mar', ['🐟', '🐠', '🦐', '🦞', '🦀', '🦑', '🐙', '🦪', '🍤', '🍣']],
        ['Acompanhamentos', ['🍟', '🥔', '🍠', '🥖', '🍞', '🫓', '🥟', '🌽', '🥦', '🥕', '🫘', '🥥', '🥬', '🍅']],
        ['Sobremesas', ['🍰', '🎂', '🧁', '🍮', '🍨', '🍦', '🍩', '🍪', '🍫', '🍌', '🍍', '🥭', '🍉', '🍓', '🍡']],
        ['Bebidas', ['🥤', '🧃', '🧋', '☕', '🍵', '🥛', '💧', '🍺', '🍻', '🍷', '🥂', '🍸', '🍹', '🥃', '🍾', '🧊']],
        ['Outros', ['🍽️', '⭐', '🔥', '🌶️', '🧂', '🥡', '🛵', '🎉', '👨‍🍳', '💚']],
    ],
};
/** A lanchonete usa os ícones de comida do restaurante, com os lanches primeiro. */
export const ICONS_BY_TYPE: Record<Type, Groups> = {
    ...ICONS_BASE,
    lanchonete: [
        ['Lanches', ['🍔', '🌭', '🥪', '🌯', '🌮', '🍕', '🍟', '🍗', '🍖', '🥙', '🧇', '🥞', '🥐', '🍳', '🥗']],
        ...ICONS_BASE.restaurante,
    ],
};

/** Logótipos para o cabeçalho do recibo, da VD e da cotação (de todos os ramos: uma loja de peças pode estar registada como comércio). */
export const LOGOS: Groups = [
    ['Peças de viaturas', ['🚗', '🚙', '🛻', '🚚', '🏍️', '🛞', '⚙️', '🔧', '🔩', '🔋', '🛢️', '🧰']],
    ['Ferragem e construção', ['🔨', '🛠️', '🧱', '🏗️', '🪚', '🪛', '🔩', '⛓️', '🎨', '💡', '🚰', '🪵']],
    ['Farmácia e saúde', ['💊', '⚕️', '🩺', '🏥', '🧴', '🌿']],
    ['Comércio', ['🛒', '🏪', '🛍️', '📦', '🧺', '🏬', '📱', '👕']],
    ['Restaurante', ['🍽️', '🍛', '☕', '🍗', '🥤', '👨‍🍳']],
    ['Outros', ['⭐', '✅', '💎', '🔥', '🏆', '🇲🇿']],
];

/** Categorias prontas a juntar (nome, cor, ícone) — botão "Categorias prontas" nas Configurações. */
export const PACKS_CATEGORIES: [string, [string, string, string][]][] = [
    [
        'Peças de viaturas',
        [
            ['Motor', '#475569', '⚙️'],
            ['Travões', '#dc2626', '🛑'],
            ['Suspensão e direcção', '#7c3aed', '🔩'],
            ['Parte eléctrica', '#eab308', '🔋'],
            ['Iluminação', '#f59e0b', '💡'],
            ['Pneus e jantes', '#1f2937', '🛞'],
            ['Óleos e lubrificantes', '#a16207', '🛢️'],
            ['Filtros', '#0891b2', '💨'],
            ['Arrefecimento', '#0284c7', '🌡️'],
            ['Carroçaria e vidros', '#64748b', '🪟'],
            ['Embraiagem e transmissão', '#ea580c', '🔧'],
            ['Acessórios', '#16a34a', '🚗'],
            ['Motos', '#be123c', '🏍️'],
            ['Ferramentas', '#78716c', '🧰'],
        ],
    ],
    [
        'Ferragem',
        [
            ['Cimento e agregados', '#78716c', '🧱'],
            ['Ferro e aço', '#475569', '⛓️'],
            ['Tintas', '#e11d48', '🎨'],
            ['Canalização', '#0284c7', '🚰'],
            ['Electricidade', '#eab308', '💡'],
            ['Ferramentas', '#ea580c', '🔨'],
            ['Parafusos e pregos', '#64748b', '🔩'],
            ['Madeira', '#a16207', '🪵'],
            ['Jardim', '#16a34a', '🌱'],
            ['Segurança e EPI', '#f97316', '🦺'],
        ],
    ],
    [
        'Farmácia',
        [
            ['Analgésicos e antipiréticos', '#ef4444', '💊'],
            ['Antibióticos', '#8b5cf6', '🧪'],
            ['Anti-inflamatórios', '#f97316', '🩹'],
            ['Vitaminas e suplementos', '#eab308', '🍊'],
            ['Higiene e cuidado pessoal', '#06b6d4', '🧼'],
            ['Primeiros socorros', '#dc2626', '🚑'],
            ['Bebé e mamã', '#ec4899', '🍼'],
            ['Dermocosmética', '#14b8a6', '🧴'],
        ],
    ],
    [
        'Comércio',
        [
            ['Mercearia', '#16a34a', '🍚'],
            ['Bebidas', '#0ea5e9', '🥤'],
            ['Higiene e limpeza', '#06b6d4', '🧽'],
            ['Electrodomésticos', '#6366f1', '🍳'],
            ['Electrónica', '#8b5cf6', '📱'],
            ['Vestuário e calçado', '#ec4899', '👕'],
            ['Papelaria', '#f59e0b', '✏️'],
            ['Diversos', '#64748b', '📦'],
        ],
    ],
];

/** Ícone sugerido pelo nome da categoria (para as que ainda não têm). */
export function iconSuggested(name: string): string {
    const n = name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    for (const [, list] of PACKS_CATEGORIES)
        for (const [k, , i] of list)
            if (
                k
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '') === n
            )
                return i;
    const rules: [RegExp, string][] = [
        [/motor|pistao|cambota/, '⚙️'],
        [/trav|pastilh|disco/, '🛑'],
        [/suspens|amortec|direc/, '🔩'],
        [/bateri|electric|eletric|alternad/, '🔋'],
        [/luz|lamp|ilumin|farol/, '💡'],
        [/pneu|jante|roda/, '🛞'],
        [/oleo|lubrif/, '🛢️'],
        [/filtro|escape/, '💨'],
        [/radiad|arrefec/, '🌡️'],
        [/vidro|carrocar|espelho/, '🪟'],
        [/embraia|transmiss|caixa de vel/, '🔧'],
        [/acessor|viatura|carro|auto/, '🚗'],
        [/moto/, '🏍️'],
        [/ferrament/, '🧰'],
        [/cimento|bloco|areia/, '🧱'],
        [/ferro|aco|varao/, '⛓️'],
        [/tinta/, '🎨'],
        [/canaliz|tubo|agua/, '🚰'],
        [/parafus|prego/, '🔩'],
        [/madeira/, '🪵'],
        [/jardim/, '🌱'],
        [/medic|comprim/, '💊'],
        [/higien/, '🧼'],
        [/bebida/, '🥤'],
        [/mercear|alimen/, '🍚'],
        [/roupa|vestu|calcad/, '👕'],
        [/papel/, '✏️'],
        [/electron|telem/, '📱'],
    ];
    return rules.find(([r]) => r.test(n))?.[1] || '';
}

/** Ícone por omissão quando não há nenhum. */
export const ICON_FALLBACK: Record<Type, string> = { farmacia: '💊', ferragem: '🔧', comercio: '🛒', restaurante: '🍽️', lanchonete: '🍔' };

// ---------------------------------------------------------------- mostrar
// Na página pública do restaurante as fotos vêm de /api/publico/<slug>/ficheiros/<id>.
let slugPublic = '';
export const setPublicPhotosSlug = (slug: string) => {
    slugPublic = slug;
};

export const isPhoto = (v?: string | null) => !!v && /^img:\d+$/.test(v);
export const urlPhoto = (v: string) => {
    const id = v.slice(4);
    return slugPublic ? `/api/public/${encodeURIComponent(slugPublic)}/files/${id}` : `/api/files/${id}`;
};
/** Para texto simples (gráficos, recibos): a foto não aparece, o emoji sim. */
export const iconText = (v?: string | null) => (v && !isPhoto(v) ? v : '');

/** Mostra o ícone: a foto (img) ou o emoji. */
export function Icon({
    value,
    padrao: fallback = '',
    className = '',
    size,
    style,
}: {
    value?: string | null;
    padrao?: string;
    className?: string;
    size?: number;
    style?: CSSProperties;
}) {
    const v = value || fallback;
    if (!v) return null;
    const dim = size ? { width: size, height: size, fontSize: size * 0.6 } : {};
    if (isPhoto(v))
        return (
            <span className={`icone-foto ${className}`} style={{ ...dim, ...style }}>
                <img src={urlPhoto(v)} alt="" loading="lazy" />
            </span>
        );
    return (
        <span className={className} style={{ ...dim, ...style }}>
            {v}
        </span>
    );
}

/**
 * Ícone que se pode ampliar: um clique (ou Enter) na foto ou no emoji abre-o em grande.
 * Funciona dentro de botões (ex.: o cartão do produto no ecrã Vender): o clique no ícone não junta o produto ao carrinho.
 */
export function IconZoomable({ title = '', ...p }: Parameters<typeof Icon>[0] & { title?: string }) {
    const [is_open, setIsOpen] = useState(false);
    const v = p.value || p.padrao;
    if (!v) return null;
    const open = (e: { stopPropagation: () => void; preventDefault: () => void }) => {
        e.stopPropagation();
        e.preventDefault();
        setIsOpen(true);
    };
    return (
        <>
            <span
                className="ampliavel"
                role="button"
                tabIndex={0}
                title="Ampliar"
                onClick={open}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') open(e);
                }}
            >
                <Icon {...p} />
            </span>
            {is_open && <ZoomView value={v} title={title} close={() => setIsOpen(false)} />}
        </>
    );
}

function ZoomView({ value, title, close }: { value: string; title: string; close: () => void }) {
    useEffect(() => {
        // Esc fecha só a ampliação (não a janela que estiver por baixo)
        const k = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                close();
            }
        };
        window.addEventListener('keydown', k, true);
        return () => window.removeEventListener('keydown', k, true);
    }, [close]);
    // os eventos de um portal sobem pela árvore do React: param aqui para não chegarem ao botão do produto
    const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
    return createPortal(
        <div
            className="ampliacao"
            onClick={(e) => {
                stop(e);
                close();
            }}
            onMouseDown={stop}
            onKeyDown={stop}
        >
            <figure onClick={stop}>
                {isPhoto(value) ? <img src={urlPhoto(value)} alt={title} /> : <span className="ampliacao-emoji">{value}</span>}
                {title && <figcaption>{title}</figcaption>}
                <button
                    type="button"
                    className="ampliacao-fechar"
                    autoFocus
                    aria-label="Fechar"
                    onClick={(e) => {
                        stop(e);
                        close();
                    }}
                >
                    <X size={18} />
                </button>
            </figure>
        </div>,
        document.body,
    );
}

// ---------------------------------------------------------------- reduzir a foto antes de enviar
export async function shrinkPhoto(file: File, max = 512): Promise<string> {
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
            // navegador sem WebP: JPEG com fundo branco (o JPEG não tem transparência)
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

// ---------------------------------------------------------------- escolher
/** Botão que mostra o ícone escolhido e abre a janela: ícones do ramo da empresa ou uma foto. */
export function ChooseIcon({
    value,
    change,
    size = 44,
    groups: groupsOwn,
    title = 'Ícone ou foto',
}: {
    value: string;
    change: (v: string) => void;
    size?: number;
    groups?: Groups;
    title?: string;
}) {
    const { type, manager } = useSession();
    const [is_open, setIsOpen] = useState(false);
    const [aba, setAba] = useState<'icons' | 'photo'>(isPhoto(value) ? 'photo' : 'icons');
    const [aSend, setASend] = useState(false);
    const [error, setError] = useState('');
    const entry = useRef<HTMLInputElement>(null);
    const groups = groupsOwn || ICONS_BY_TYPE[type] || ICONS_BY_TYPE.comercio;

    const choose = (v: string) => {
        change(v);
        setIsOpen(false);
    };
    const load = async (f: File | undefined) => {
        if (!f) return;
        setError('');
        if (!/^image\/(jpeg|png|webp|gif|bmp|heic|heif)$/i.test(f.type) && !/\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(f.name)) {
            setError('Escolha uma fotografia (JPG, PNG ou WebP).');
            return;
        }
        if (f.size > 15 * 1024 * 1024) {
            setError('A fotografia é demasiado grande (máximo 15 MB antes de reduzir).');
            return;
        }
        setASend(true);
        try {
            const data = await shrinkPhoto(f);
            const r = await api.post<{ icon: string }>('/files', { name: f.name.slice(0, 120), data });
            choose(r.icon);
        } catch (e: any) {
            setError(e?.message || 'Não foi possível ler esta fotografia. Tente outra (JPG ou PNG).');
        } finally {
            setASend(false);
            if (entry.current) entry.current.value = '';
        }
    };

    return (
        <>
            <button
                type="button"
                className="icone-escolha"
                style={{ width: size, height: size, fontSize: size * 0.55 }}
                title="Escolher ícone ou foto"
                onClick={() => {
                    setError('');
                    setIsOpen(true);
                }}
            >
                {value ? (
                    <Icon value={value} className="dentro" />
                ) : (
                    <span className="fraco" style={{ fontSize: 11 }}>
                        ícone
                    </span>
                )}
            </button>
            {is_open && (
                <Modal
                    title={title}
                    close={() => setIsOpen(false)}
                    rodape={
                        <>
                            <button type="button" className="bt" onClick={() => choose('')}>
                                <Trash2 size={15} />
                                Sem ícone
                            </button>
                            <button type="button" className="bt pri" onClick={() => setIsOpen(false)}>
                                Fechar
                            </button>
                        </>
                    }
                >
                    <div className="pilha">
                        <div className="abas" style={{ marginBottom: 0 }}>
                            <button type="button" className={aba === 'icons' ? 'on' : ''} onClick={() => setAba('icons')}>
                                <Smile size={16} />
                                Ícones
                            </button>
                            <button type="button" className={aba === 'photo' ? 'on' : ''} onClick={() => setAba('photo')}>
                                <Camera size={16} />
                                Foto
                            </button>
                        </div>
                        {aba === 'icons' ? (
                            <>
                                {groups.map(([g, list]) => (
                                    <div key={g}>
                                        <div className="secao" style={{ marginTop: 0 }}>
                                            {g}
                                        </div>
                                        <div className="grelha-icones">
                                            {list.map((i, n) => (
                                                <button
                                                    type="button"
                                                    key={i + n}
                                                    className={value === i ? 'on' : ''}
                                                    onClick={() => choose(i)}
                                                >
                                                    {i}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                                <label className="campo">
                                    <span>Ou escreva / cole outro emoji</span>
                                    <input
                                        className="entrada"
                                        maxLength={8}
                                        value={isPhoto(value) ? '' : value}
                                        onChange={(e) => change(e.target.value)}
                                        style={{ fontSize: 22, width: 90 }}
                                    />
                                </label>
                            </>
                        ) : (
                            <div className="pilha">
                                {error && <Alert>{error}</Alert>}
                                <div className="foto-escolha">
                                    <div className="foto-previa">
                                        {isPhoto(value) ? <img src={urlPhoto(value)} alt="" /> : <ImagePlus size={42} className="fraco" />}
                                    </div>
                                    <div className="pilha" style={{ gap: 8 }}>
                                        <p className="fraco">
                                            Tire uma foto ao produto ou escolha uma imagem do computador ou telemóvel. A foto é reduzida
                                            automaticamente e conta para o espaço em disco do plano.
                                        </p>
                                        <input
                                            ref={entry}
                                            type="file"
                                            accept="image/*"
                                            hidden
                                            onChange={(e) => load(e.target.files?.[0])}
                                        />
                                        <div className="linha quebra">
                                            <button
                                                type="button"
                                                className="bt pri"
                                                disabled={aSend || !manager}
                                                onClick={() => entry.current?.click()}
                                            >
                                                <Camera size={16} />
                                                {aSend ? 'A enviar…' : isPhoto(value) ? 'Trocar foto' : 'Escolher foto'}
                                            </button>
                                            {isPhoto(value) && (
                                                <button type="button" className="bt" onClick={() => choose('')}>
                                                    <Trash2 size={15} />
                                                    Tirar foto
                                                </button>
                                            )}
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

// ---------------------------------------------------------------- foto do utilizador
/** Foto (ou emoji) do utilizador; sem foto, a inicial do nome. */
export function Avatar({ name, photo, size = 32, zoom = false }: { name: string; photo?: string | null; size?: number; zoom?: boolean }) {
    const style = { width: size, height: size, fontSize: size * 0.45 };
    if (photo && isPhoto(photo)) {
        const img = (
            <span className="avatar avatar-foto" style={style}>
                <img src={urlPhoto(photo)} alt="" />
            </span>
        );
        return zoom ? <IconZoomable value={photo} title={name} className="avatar avatar-foto" size={size} /> : img;
    }
    if (photo)
        return (
            <span className="avatar" style={{ ...style, fontSize: size * 0.6 }}>
                {photo}
            </span>
        );
    return (
        <span className="avatar" style={style}>
            {(name || '?').trim().charAt(0).toUpperCase()}
        </span>
    );
}
