// shared/themes/tema.ts — aplica as cores da empresa (Definições → Cores) às variáveis CSS, com tons derivados.
export interface Colors {
    primary: string;
    menu: string;
    highlight: string;
    background: string;
}

const hexRgb = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgbHex = (r: number, g: number, b: number) =>
    '#' +
    [r, g, b]
        .map((v) =>
            Math.max(0, Math.min(255, Math.round(v)))
                .toString(16)
                .padStart(2, '0'),
        )
        .join('');

/** Mistura a cor com outra (p = 0..1 da segunda cor). */
export const mix = (a: string, b: string, p: number) => {
    const [r1, g1, b1] = hexRgb(a),
        [r2, g2, b2] = hexRgb(b);
    return rgbHex(r1 + (r2 - r1) * p, g1 + (g2 - g1) * p, b1 + (b2 - b1) * p);
};

/** Luminância relativa (WCAG) para escolher texto claro ou escuro. */
export const luminance = (h: string) => {
    const [r, g, b] = hexRgb(h).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const textAbout = (h: string) => (luminance(h) > 0.45 ? '#111111' : '#ffffff');

/**
 * Variáveis CSS a partir das cores da empresa.
 * escuro = modo escuro: o fundo e os tons suaves passam a escuros (as superfícies e textos neutros
 * mudam no CSS, em [data-tema="escuro"]).
 */
export function variables(c: Colors, dark = false): Record<string, string> {
    const [r, g, b] = hexRgb(c.primary);
    const menuDark = luminance(c.menu) < 0.4;
    const base = dark ? '#16181d' : '#ffffff'; // cor com que se misturam os tons "suaves"
    return {
        '--pri': c.primary,
        '--pri-esc': mix(c.primary, '#000000', 0.18),
        '--pri-suave': mix(c.primary, base, dark ? 0.82 : 0.9),
        '--pri-texto': textAbout(c.primary),
        '--anel': `rgba(${r}, ${g}, ${b}, ${dark ? '.35' : '.2'})`,
        '--destaque': c.highlight,
        '--destaque-suave': mix(c.highlight, base, dark ? 0.8 : 0.88),
        '--fundo': dark ? '#0f1115' : c.background,
        '--menu': c.menu,
        '--menu2': mix(c.menu, menuDark ? '#ffffff' : '#000000', 0.09),
        '--menu-texto': menuDark ? mix(c.menu, '#ffffff', 0.78) : mix(c.menu, '#000000', 0.7),
        '--menu-suave': menuDark ? mix(c.menu, '#ffffff', 0.45) : mix(c.menu, '#000000', 0.45),
        '--menu-ativo': menuDark ? '#ffffff' : '#000000',
        '--menu-vender': menuDark ? '#4ade80' : '#15803d', // "Vender" em verde, legível em menu claro ou escuro
        '--menu-borda': menuDark ? 'transparent' : mix(c.menu, '#000000', 0.1),
    };
}

// ---------------------------------------------------------------- aparência pessoal (este dispositivo)
// Cada utilizador escolhe, na barra de topo, o modo (claro / escuro / automático) e a cor do menu lateral.
// Fica guardado neste navegador e não muda as cores da empresa (essas são das Definições).

export type Mode = 'claro' | 'escuro' | 'auto';
export interface Appearance {
    mode: Mode;
    menu: string | null;
} // menu null = cor da empresa

/** Cores prontas para o menu lateral. */
export const COLORS_MENU: { name: string; color: string }[] = [
    { name: 'Preto', color: '#0b0b0c' },
    { name: 'Grafite', color: '#1f2937' },
    { name: 'Azul-marinho', color: '#0f1e3d' },
    { name: 'Azul', color: '#1d4ed8' },
    { name: 'Verde', color: '#064e3b' },
    { name: 'Vinho', color: '#4c0519' },
    { name: 'Roxo', color: '#2e1065' },
    { name: 'Cinzento claro', color: '#e5e7eb' },
    { name: 'Branco', color: '#ffffff' },
];

// A aparência é de CADA utilizador: fica guardada com a chave "aparencia:<empresa>:<utilizador>".
// Assim, quando um utilizador escolhe o modo escuro, os outros que entram no mesmo computador não são afectados.
// Sem ninguém ligado (ecrã de entrada) usa-se sempre o modo claro.
const FALLBACK: Appearance = { mode: 'claro', menu: null };
const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
let keyUser: string | null = null;
try {
    localStorage.removeItem('appearance');
} catch {
    /* chave antiga, partilhada por todos */
}

function readAppearance(key: string | null): Appearance {
    if (!key) return { ...FALLBACK };
    try {
        const a = JSON.parse(localStorage.getItem(`aparencia:${key}`) || '{}');
        return {
            mode: ['claro', 'escuro', 'auto'].includes(a.mode) ? a.mode : 'claro',
            menu: /^#[0-9a-f]{6}$/i.test(a.menu) ? a.menu : null,
        };
    } catch {
        return { ...FALLBACK };
    }
}

let colorsCompany: Colors | null = null;
let appearance: Appearance = { ...FALLBACK };

export const modeDarkActive = () => appearance.mode === 'escuro' || (appearance.mode === 'auto' && systemDark());

/** Escreve as variáveis CSS: cores da empresa + aparência pessoal. */
function paint() {
    const root = document.documentElement;
    const dark = modeDarkActive();
    root.dataset.tema = dark ? 'escuro' : 'claro';
    root.style.colorScheme = dark ? 'dark' : 'light'; // barras de deslocamento, calendários… no tom certo
    if (!colorsCompany) return;
    const c = { ...colorsCompany, menu: appearance.menu || colorsCompany.menu };
    for (const [k, v] of Object.entries(variables(c, dark))) root.style.setProperty(k, v);
}

/** Aplica as cores da empresa (ao entrar, nas Definições, no painel da plataforma). */
export function applyTheme(c: Colors) {
    colorsCompany = c;
    paint();
}

/** Quem está ligado ("<empresa>:<utilizador>"), ou null ao sair: carrega a aparência dessa pessoa. */
export function setThemeUser(key: string | null) {
    if (key === keyUser) return;
    keyUser = key;
    appearance = readAppearance(key);
    paint();
}

/** Muda a aparência pessoal do utilizador ligado e guarda-a neste navegador. */
export function setAppearance(a: Partial<Appearance>) {
    appearance = { ...appearance, ...a };
    if (keyUser) {
        try {
            localStorage.setItem(`aparencia:${keyUser}`, JSON.stringify(appearance));
        } catch {
            /* sem armazenamento */
        }
    }
    paint();
}

export const appearanceCurrent = () => appearance;

// modo automático: acompanha o sistema quando este muda (ex.: Windows passa a escuro à noite)
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (appearance.mode === 'auto') paint();
});
paint();

/** Paletas prontas nas Definições. */
export const PALETTES: { name: string; colors: Colors }[] = [
    { name: 'Esmeralda (farmácia)', colors: { primary: '#059669', menu: '#053d2e', highlight: '#0ea5e9', background: '#f3f7f5' } },
    { name: 'Laranja (ferragem)', colors: { primary: '#c2410c', menu: '#1c1917', highlight: '#f59e0b', background: '#f5f5f4' } },
    { name: 'Azul hospitalar', colors: { primary: '#0369a1', menu: '#0c2a43', highlight: '#10b981', background: '#f2f6fa' } },
    { name: 'Cruz vermelha', colors: { primary: '#dc2626', menu: '#1f1315', highlight: '#16a34a', background: '#faf6f6' } },
    { name: 'Amarelo obra', colors: { primary: '#ca8a04', menu: '#1a1a1a', highlight: '#2563eb', background: '#f7f6f2' } },
    { name: 'Vinho (restaurante)', colors: { primary: '#be123c', menu: '#1f0b10', highlight: '#f59e0b', background: '#faf6f5' } },
    { name: 'Azul aço', colors: { primary: '#2563eb', menu: '#111827', highlight: '#f97316', background: '#f4f6f9' } },
    { name: 'Roxo', colors: { primary: '#7c3aed', menu: '#1e1b4b', highlight: '#ec4899', background: '#f7f5fc' } },
    { name: 'Claro', colors: { primary: '#0f766e', menu: '#ffffff', highlight: '#e11d48', background: '#f6f7f8' } },
    { name: 'Laranja quente (lanchonete)', colors: { primary: '#ea580c', menu: '#1c0f06', highlight: '#facc15', background: '#fdf8f3' } },
];
