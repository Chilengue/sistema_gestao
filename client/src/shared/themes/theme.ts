// shared/themes/theme.ts — applies the company colours (Settings → Colours) to the CSS variables, with derived shades.
export interface Colors { primary: string; menu: string; accent: string; background: string }

const hexRgb = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgbHex = (r: number, g: number, b: number) =>
    '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

/** Mixes the colour with another one (p = 0..1 of the second colour). */
export const mix = (a: string, b: string, p: number) => {
    const [r1, g1, b1] = hexRgb(a), [r2, g2, b2] = hexRgb(b);
    return rgbHex(r1 + (r2 - r1) * p, g1 + (g2 - g1) * p, b1 + (b2 - b1) * p);
};

/** Relative luminance (WCAG) to pick light or dark text. */
export const luminance = (h: string) => {
    const [r, g, b] = hexRgb(h).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const textAbout = (h: string) => (luminance(h) > 0.45 ? '#111111' : '#ffffff');

/**
 * CSS variables from the company colours.
 * dark = dark mode: the background and soft shades become dark (neutral surfaces and texts
 * change in the CSS, under [data-tema="escuro"]).
 */
export function variables(c: Colors, dark = false): Record<string, string> {
    const [r, g, b] = hexRgb(c.primary);
    const darkMenu = luminance(c.menu) < 0.4;
    const base = dark ? '#16181d' : '#ffffff';   // colour the "soft" shades are mixed with
    return {
        '--pri': c.primary,
        '--pri-esc': mix(c.primary, '#000000', 0.18),
        '--pri-suave': mix(c.primary, base, dark ? 0.82 : 0.9),
        '--pri-texto': textAbout(c.primary),
        '--anel': `rgba(${r}, ${g}, ${b}, ${dark ? '.35' : '.2'})`,
        '--destaque': c.accent,
        '--destaque-suave': mix(c.accent, base, dark ? 0.8 : 0.88),
        '--fundo': dark ? '#0f1115' : c.background,
        '--menu': c.menu,
        '--menu2': mix(c.menu, darkMenu ? '#ffffff' : '#000000', 0.09),
        '--menu-texto': darkMenu ? mix(c.menu, '#ffffff', 0.78) : mix(c.menu, '#000000', 0.7),
        '--menu-suave': darkMenu ? mix(c.menu, '#ffffff', 0.45) : mix(c.menu, '#000000', 0.45),
        '--menu-ativo': darkMenu ? '#ffffff' : '#000000',
        '--menu-vender': darkMenu ? '#4ade80' : '#15803d',   // "Vender" em verde, legível em menu claro ou escuro
        '--menu-borda': darkMenu ? 'transparent' : mix(c.menu, '#000000', 0.1),
    };
}

// ---------------------------------------------------------------- personal appearance (this device)
// Each user picks, in the top bar, the mode (light / dark / automatic) and the side menu colour.
// It is kept in this browser and does not change the company colours (those live in Settings).

export type Mode = 'claro' | 'escuro' | 'auto';
export interface Appearance { mode: Mode; menu: string | null }   // menu null = company colour

/** Ready-made colours for the side menu. */
export const MENU_COLORS: { name: string; color: string }[] = [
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

// Appearance belongs to EACH user: it is kept under the key "aparencia:<company>:<user>".
// So when one user picks dark mode, others signing in on the same computer are not affected.
// With nobody signed in (sign-in screen) light mode is always used.
const DEFAULT: Appearance = { mode: 'claro', menu: null };
const darkSystem = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
let userKey: string | null = null;
try { localStorage.removeItem('aparencia'); } catch { /* chave antiga, partilhada por todos */ }

function readAppearance(key: string | null): Appearance {
    if (!key) return { ...DEFAULT };
    try {
        const a = JSON.parse(localStorage.getItem(`aparencia:${key}`) || '{}');
        return { mode: ['claro', 'escuro', 'auto'].includes(a.mode) ? a.mode : 'claro', menu: /^#[0-9a-f]{6}$/i.test(a.menu) ? a.menu : null };
    } catch { return { ...DEFAULT }; }
}

let companyColors: Colors | null = null;
let appearance: Appearance = { ...DEFAULT };

export const darkModeActive = () => appearance.mode === 'escuro' || (appearance.mode === 'auto' && darkSystem());

/** Writes the CSS variables: company colours + personal appearance. */
function paint() {
    const root = document.documentElement;
    const dark = darkModeActive();
    root.dataset.tema = dark ? 'escuro' : 'claro';
    root.style.colorScheme = dark ? 'dark' : 'light';   // scroll bars, calendars… in the right tone
    if (!companyColors) return;
    const c = { ...companyColors, menu: appearance.menu || companyColors.menu };
    for (const [k, v] of Object.entries(variables(c, dark))) root.style.setProperty(k, v);
}

/** Applies the company colours (on sign-in, in Settings). */
export function applyTheme(c: Colors) {
    companyColors = c;
    paint();
}

/** Who is signed in ("<company>:<user>"), or null on sign-out: loads that person's appearance. */
export function useUser(key: string | null) {
    if (key === userKey) return;
    userKey = key;
    appearance = readAppearance(key);
    paint();
}

/** Changes the personal appearance of the signed-in user and keeps it in this browser. */
export function setAppearance(a: Partial<Appearance>) {
    appearance = { ...appearance, ...a };
    if (userKey) {
        try { localStorage.setItem(`aparencia:${userKey}`, JSON.stringify(appearance)); } catch { /* sem armazenamento */ }
    }
    paint();
}

export const currentAppearance = () => appearance;

// automatic mode: follows the system when it changes (e.g. Windows switches to dark at night)
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (appearance.mode === 'auto') paint(); });
paint();

/** Ready-made palettes in Settings. */
export const PALETTES: { name: string; colors: Colors }[] = [
    { name: 'Esmeralda (farmácia)', colors: { primary: '#059669', menu: '#053d2e', accent: '#0ea5e9', background: '#f3f7f5' } },
    { name: 'Laranja (ferragem)', colors: { primary: '#c2410c', menu: '#1c1917', accent: '#f59e0b', background: '#f5f5f4' } },
    { name: 'Azul hospitalar', colors: { primary: '#0369a1', menu: '#0c2a43', accent: '#10b981', background: '#f2f6fa' } },
    { name: 'Cruz vermelha', colors: { primary: '#dc2626', menu: '#1f1315', accent: '#16a34a', background: '#faf6f6' } },
    { name: 'Amarelo obra', colors: { primary: '#ca8a04', menu: '#1a1a1a', accent: '#2563eb', background: '#f7f6f2' } },
    { name: 'Laranja quente (lanchonete)', colors: { primary: '#ea580c', menu: '#1c1410', accent: '#facc15', background: '#fbf7f2' } },
    { name: 'Vinho (restaurante)', colors: { primary: '#be123c', menu: '#1f0b10', accent: '#f59e0b', background: '#faf6f5' } },
    { name: 'Azul aço', colors: { primary: '#2563eb', menu: '#111827', accent: '#f97316', background: '#f4f6f9' } },
    { name: 'Roxo', colors: { primary: '#7c3aed', menu: '#1e1b4b', accent: '#ec4899', background: '#f7f5fc' } },
    { name: 'Claro', colors: { primary: '#0f766e', menu: '#ffffff', accent: '#e11d48', background: '#f6f7f8' } },
];
