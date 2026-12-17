// shared/i18n — idiomas da interface.
//
// As chaves são o próprio texto em português: t('Vendas feitas') devolve 'Sales history' em inglês
// e, se ainda não houver tradução, devolve o texto original. Assim cada ecrã pode ser traduzido aos poucos
// sem nada partir. Variáveis entre chavetas: t('Faltam {n} dias', { n: 5 }).
//
// Para acrescentar um idioma: criar o dicionário (ex.: fr.ts) e juntá-lo a IDIOMAS e DICIONARIOS.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { en } from './en';
import { enPages } from './en-pages';

export type Language = 'pt' | 'en';

export const LANGUAGES: { code: Language; name: string; locale: string }[] = [
    { code: 'pt', name: 'Português', locale: 'pt-PT' },
    { code: 'en', name: 'English', locale: 'en-GB' },
];

const DICIONARIOS: Record<Language, Record<string, string>> = { pt: {}, en: { ...enPages, ...en } };

// O idioma é de CADA utilizador: fica guardado em "idioma:<empresa>:<utilizador>".
// Quando um utilizador muda para inglês, os outros que entram no mesmo computador não são afectados.
// "idioma:entrada" é só o do ecrã de entrada, antes de alguém estar ligado.
const KEY_DEVICE = 'idioma:entrada';
let keyUser: string | null = null;
try {
    localStorage.removeItem('language');
} catch {
    /* chave antiga, partilhada por todos os utilizadores */
}

function readLanguage(key: string, omissao: Language = 'pt'): Language {
    try {
        const v = localStorage.getItem(key);
        if (LANGUAGES.some((i) => i.code === v)) return v as Language;
    } catch {
        /* sem armazenamento */
    }
    return omissao;
}

let current: Language = readLanguage(KEY_DEVICE);
document.documentElement.lang = current;

const listeners = new Set<(i: Language) => void>();
function apply(i: Language) {
    current = i;
    document.documentElement.lang = i;
    listeners.forEach((f) => f(i));
    traduzirScreen();
}

// ---------------------------------------------------------------- tradução automática do ecrã
// A maior parte das páginas escreve o texto directamente em português (sem t()). Para essas, quando o idioma
// não é português, cada texto do ecrã que exista no dicionário é trocado pela tradução: textos, placeholder,
// title e aria-label. Guarda-se o original para voltar a português sem recarregar.
// Não se traduz: o que o utilizador escreve (valores de input/textarea), os recibos (iframe = outro documento),
// nem nada dentro de um elemento com translate="no".
const ATRIBUTOS = ['placeholder', 'title', 'aria-label'] as const;
const originalText = new WeakMap<Text, { pt: string; posto: string }>();
const originalAttr = new WeakMap<Element, Record<string, { pt: string; posto: string }>>();

/** Tradução de um texto do ecrã, ou null. Mantém os espaços à volta; tenta também sem ":" / " *" no fim. */
function traducao(text: string): string | null {
    const dic = DICIONARIOS[current];
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    const core = m[2];
    if (!core || !/[A-Za-zÀ-ú]/.test(core)) return null;
    let tr = dic[core];
    if (tr === undefined) {
        const fim = /^(.*?)(\s*\*|:)$/.exec(core);
        if (fim && dic[fim[1]] !== undefined) tr = dic[fim[1]] + fim[2];
    }
    return tr === undefined ? null : m[1] + tr + m[3];
}

const ignore = (el: Element | null) => !!el?.closest('script, style, textarea, [translate="no"], [contenteditable="true"]');

function traduzirText(n: Text) {
    const reg = originalText.get(n);
    const value = n.nodeValue ?? '';
    // o React mudou o texto depois da tradução: o novo valor passa a ser o original
    const pt = reg && value === reg.posto ? reg.pt : value;
    if (current === 'pt') {
        if (reg && value === reg.posto) n.nodeValue = reg.pt;
        originalText.delete(n);
        return;
    }
    if (ignore(n.parentElement)) return;
    const tr = traducao(pt);
    if (tr === null) {
        originalText.delete(n);
        if (reg && value === reg.posto) n.nodeValue = pt;
        return;
    }
    originalText.set(n, { pt, posto: tr });
    if (value !== tr) n.nodeValue = tr;
}

function traduzirAtributos(el: Element) {
    if (ignore(el)) return;
    let regs = originalAttr.get(el);
    for (const a of ATRIBUTOS) {
        const value = el.getAttribute(a);
        if (value === null) continue;
        const reg = regs?.[a];
        const pt = reg && value === reg.posto ? reg.pt : value;
        const tr = current === 'pt' ? null : traducao(pt);
        if (tr === null) {
            if (reg) {
                if (value === reg.posto) el.setAttribute(a, reg.pt);
                delete regs![a];
            }
            continue;
        }
        regs = regs || {};
        regs[a] = { pt, posto: tr };
        originalAttr.set(el, regs);
        if (value !== tr) el.setAttribute(a, tr);
    }
}

function traduzirArvore(root: Node) {
    if (root.nodeType === Node.TEXT_NODE) {
        traduzirText(root as Text);
        return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
    if (root.nodeType === Node.ELEMENT_NODE) traduzirAtributos(root as Element);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) traduzirText(n as Text);
        else traduzirAtributos(n as Element);
    }
}

let observador: MutationObserver | null = null;
/** Traduz o ecrã inteiro para o idioma actual e fica a vigiar o que aparece de novo. */
function traduzirScreen() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!observador) {
        observador = new MutationObserver((muts) => {
            if (current === 'pt') return;
            for (const m of muts) {
                if (m.type === 'characterData') traduzirText(m.target as Text);
                else if (m.type === 'attributes') traduzirAtributos(m.target as Element);
                else m.addedNodes.forEach(traduzirArvore);
            }
        });
        observador.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: [...ATRIBUTOS],
        });
    }
    traduzirArvore(document.body);
}
if (typeof document !== 'undefined') {
    if (document.body) traduzirScreen();
    else document.addEventListener('DOMContentLoaded', traduzirScreen, { once: true });
}

/**
 * Quem está ligado ("<empresa>:<utilizador>"), ou null ao sair: passa ao idioma dessa pessoa.
 * Quem ainda não escolheu fica com o idioma do ecrã de entrada.
 */
export function setLanguageUser(key: string | null) {
    if (key === keyUser) return;
    keyUser = key;
    const device = readLanguage(KEY_DEVICE);
    apply(key ? readLanguage(`idioma:${key}`, device) : device);
}

export const languageCurrent = () => current;
/** Locale para números e datas (toLocaleString) no idioma escolhido. */
export const localeCurrent = () => LANGUAGES.find((i) => i.code === current)!.locale;

const notified = new Set<string>();

/** Traduz um texto em português para o idioma actual (sem tradução → devolve o original). */
export function t(text: string, vars?: Record<string, string | number>): string {
    let s = DICIONARIOS[current][text];
    if (s === undefined) {
        s = text;
        if (import.meta.env.DEV && current !== 'pt' && !notified.has(text)) {
            notified.add(text);
            console.debug(`[i18n] sem tradução (${current}):`, text);
        }
    }
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

interface Ctx {
    language: Language;
    change: (i: Language) => void;
    t: typeof t;
}
const Context = createContext<Ctx>({ language: current, change: () => undefined, t });

export function ProviderLanguage({ children }: { children: ReactNode }) {
    const [language, setLanguage] = useState<Language>(current);
    useEffect(() => {
        listeners.add(setLanguage);
        setLanguage(current);
        return () => {
            listeners.delete(setLanguage);
        };
    }, []);
    const change = useCallback((i: Language) => {
        // ligado: só muda para esta pessoa; no ecrã de entrada: muda o idioma deste aparelho
        try {
            localStorage.setItem(keyUser ? `idioma:${keyUser}` : KEY_DEVICE, i);
        } catch {
            /* */
        }
        apply(i);
    }, []);
    return <Context.Provider value={{ language, change, t }}>{children}</Context.Provider>;
}

/** Nos componentes: const { t } = useIdioma(); — o componente volta a desenhar-se quando o idioma muda. */
export const useLanguage = () => useContext(Context);
