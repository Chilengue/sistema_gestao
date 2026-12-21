// shared/i18n — interface languages.
//
// Keys are the Portuguese text itself: t('Vendas feitas') returns 'Sales history' in English
// and, when there is no translation yet, returns the original text. So each screen can be translated bit by bit
// without breaking anything. Variables in braces: t('Faltam {n} dias', { n: 5 }).
//
// To add a language: create the dictionary (e.g. fr.ts) and add it to LANGUAGES and DICTIONARIES.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { en } from './en';
import { enPages } from './en-pages';

export type Language = 'pt' | 'en';

export const LANGUAGES: { code: Language; name: string; locale: string }[] = [
    { code: 'pt', name: 'Português', locale: 'pt-PT' },
    { code: 'en', name: 'English', locale: 'en-GB' },
];

const DICTIONARIES: Record<Language, Record<string, string>> = { pt: {}, en: { ...enPages, ...en } };

// The language belongs to EACH user: it is kept under "idioma:<company>:<user>".
// When one user switches to English, others signing in on the same computer are not affected.
// "idioma:entrada" is only for the sign-in screen, before anyone is signed in.
const DEVICE_KEY = 'idioma:entrada';
let userKey: string | null = null;
try { localStorage.removeItem('idioma'); } catch { /* chave antiga, partilhada por todos os utilizadores */ }

function readLanguage(key: string, defaultValue: Language = 'pt'): Language {
    try {
        const v = localStorage.getItem(key);
        if (LANGUAGES.some((i) => i.code === v)) return v as Language;
    } catch { /* sem armazenamento */ }
    return defaultValue;
}

let current: Language = readLanguage(DEVICE_KEY);
document.documentElement.lang = current;

const listeners = new Set<(i: Language) => void>();
function apply(i: Language) {
    current = i;
    document.documentElement.lang = i;
    listeners.forEach((f) => f(i));
    translateScreen();
}

// ---------------------------------------------------------------- automatic screen translation
// Most pages write their text directly in Portuguese (without t()). For those, when the language
// is not Portuguese, every on-screen text found in the dictionary is replaced by its translation: text, placeholder,
// title and aria-label. The original is kept to switch back to Portuguese without reloading.
// Not translated: what the user types (input/textarea values), receipts (iframe = another document),
// or anything inside an element with translate="no".
const ATTRIBUTES = ['placeholder', 'title', 'aria-label'] as const;
const originalText = new WeakMap<Text, { pt: string; placed: string }>();
const originalAttr = new WeakMap<Element, Record<string, { pt: string; placed: string }>>();

/** Translation of an on-screen text, or null. Keeps surrounding spaces; also tries without a trailing ":" / " *". */
function translation(text: string): string | null {
    const dic = DICTIONARIES[current];
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    const core = m[2];
    if (!core || !/[A-Za-zÀ-ú]/.test(core)) return null;
    let tr = dic[core];
    if (tr === undefined) {
        const end = /^(.*?)(\s*\*|:)$/.exec(core);
        if (end && dic[end[1]] !== undefined) tr = dic[end[1]] + end[2];
    }
    return tr === undefined ? null : m[1] + tr + m[3];
}

const ignoreId = (el: Element | null) => !!el?.closest('script, style, textarea, [translate="no"], [contenteditable="true"]');

function translateText(n: Text) {
    const reg = originalText.get(n);
    const amount = n.nodeValue ?? '';
    // React changed the text after the translation: the new value becomes the original
    const pt = reg && amount === reg.placed ? reg.pt : amount;
    if (current === 'pt') {
        if (reg && amount === reg.placed) n.nodeValue = reg.pt;
        originalText.delete(n);
        return;
    }
    if (ignoreId(n.parentElement)) return;
    const tr = translation(pt);
    if (tr === null) { originalText.delete(n); if (reg && amount === reg.placed) n.nodeValue = pt; return; }
    originalText.set(n, { pt, placed: tr });
    if (amount !== tr) n.nodeValue = tr;
}

function translateAttributes(el: Element) {
    if (ignoreId(el)) return;
    let regs = originalAttr.get(el);
    for (const a of ATTRIBUTES) {
        const amount = el.getAttribute(a);
        if (amount === null) continue;
        const reg = regs?.[a];
        const pt = reg && amount === reg.placed ? reg.pt : amount;
        const tr = current === 'pt' ? null : translation(pt);
        if (tr === null) {
            if (reg) { if (amount === reg.placed) el.setAttribute(a, reg.pt); delete regs![a]; }
            continue;
        }
        regs = regs || {};
        regs[a] = { pt, placed: tr };
        originalAttr.set(el, regs);
        if (amount !== tr) el.setAttribute(a, tr);
    }
}

function translateTree(root: Node) {
    if (root.nodeType === Node.TEXT_NODE) { translateText(root as Text); return; }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE) translateAttributes(root as Element);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) translateText(n as Text);
        else translateAttributes(n as Element);
    }
}

let observer: MutationObserver | null = null;
/** Translates the whole screen into the current language and keeps watching what appears next. */
function translateScreen() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!observer) {
        observer = new MutationObserver((muts) => {
            if (current === 'pt') return;
            for (const m of muts) {
                if (m.type === 'characterData') translateText(m.target as Text);
                else if (m.type === 'attributes') translateAttributes(m.target as Element);
                else m.addedNodes.forEach(translateTree);
            }
        });
        observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRIBUTES] });
    }
    translateTree(document.body);
}
if (typeof document !== 'undefined') {
    if (document.body) translateScreen();
    else document.addEventListener('DOMContentLoaded', translateScreen, { once: true });
}

/**
 * Who is signed in ("<company>:<user>"), or null on sign-out: switches to that person's language.
 * Whoever has not chosen yet keeps the sign-in screen language.
 */
export function useUserLanguage(key: string | null) {
    if (key === userKey) return;
    userKey = key;
    const device = readLanguage(DEVICE_KEY);
    apply(key ? readLanguage(`idioma:${key}`, device) : device);
}

export const currentLanguage = () => current;
/** Locale for numbers and dates (toLocaleString) in the chosen language. */
export const currentLocale = () => LANGUAGES.find((i) => i.code === current)!.locale;

const notified = new Set<string>();

/** Translates a Portuguese text into the current language (no translation → returns the original). */
export function t(text: string, vars?: Record<string, string | number>): string {
    let s = DICTIONARIES[current][text];
    if (s === undefined) {
        s = text;
        if (import.meta.env.DEV && current !== 'pt' && !notified.has(text)) {
            notified.add(text);
            console.debug(`[i18n] sem tradução (${current}):`, text);
        }
    }
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

interface Ctx { language: Language; change: (i: Language) => void; t: typeof t }
const Context = createContext<Ctx>({ language: current, change: () => undefined, t });

export function LanguageProvider({ children }: { children: ReactNode }) {
    const [language, setLanguage] = useState<Language>(current);
    useEffect(() => {
        listeners.add(setLanguage);
        setLanguage(current);
        return () => { listeners.delete(setLanguage); };
    }, []);
    const change = useCallback((i: Language) => {
        // signed in: only changes it for this person; on the sign-in screen: changes this device's language
        try { localStorage.setItem(userKey ? `idioma:${userKey}` : DEVICE_KEY, i); } catch { /* */ }
        apply(i);
    }, []);
    return <Context.Provider value={{ language, change, t }}>{children}</Context.Provider>;
}

/** In components: const { t } = useLanguage(); — the component re-renders when the language changes. */
export const useLanguage = () => useContext(Context);
