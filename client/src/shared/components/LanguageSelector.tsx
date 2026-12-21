// shared/components/LanguageSelector.tsx — top bar button (next to the calculator) to change the interface language.
// The choice is kept in this browser.
import { useEffect, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { LANGUAGES, useLanguage } from '@/shared/i18n';

export default function LanguageSelector() {
    const { language, change, t } = useLanguage();
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    // clicking outside or Esc closes it
    useEffect(() => {
        if (!open) return;
        const outside = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', outside);
        window.addEventListener('keydown', key);
        return () => { document.removeEventListener('mousedown', outside); window.removeEventListener('keydown', key); };
    }, [open]);

    return (
        <div className="idioma" ref={ref}>
            <button className="sino-bt idioma-bt" onClick={() => setOpen(!open)} title={t('Idioma')} aria-label={t('Idioma')} aria-expanded={open} aria-haspopup="listbox">
                <Languages size={17} />
                <span className="idioma-codigo">{language.toUpperCase()}</span>
            </button>
            {open && (
                <div className="idioma-painel" role="listbox" aria-label={t('Idioma')}>
                    {LANGUAGES.map((i) => (
                        <button key={i.code} role="option" aria-selected={i.code === language} className={i.code === language ? 'ativo' : ''}
                            onClick={() => { change(i.code); setOpen(false); }}>
                            <span className="idioma-codigo">{i.code.toUpperCase()}</span>
                            <span className="cresce">{i.name}</span>
                            {i.code === language && <Check size={15} />}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
