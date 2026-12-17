// shared/components/SeletorIdioma.tsx — botão da barra de topo (ao lado da calculadora) para mudar o idioma da interface.
// A escolha fica guardada neste navegador.
import { useEffect, useRef, useState } from 'react';
import { Check, Languages } from 'lucide-react';
import { LANGUAGES, useLanguage } from '@/shared/i18n';

export default function LanguageSelector() {
    const { language, change, t } = useLanguage();
    const [is_open, setIsOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    // clicar fora ou Esc fecha
    useEffect(() => {
        if (!is_open) return;
        const outside = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
        };
        const key_press = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', outside);
        window.addEventListener('keydown', key_press);
        return () => {
            document.removeEventListener('mousedown', outside);
            window.removeEventListener('keydown', key_press);
        };
    }, [is_open]);

    return (
        <div className="idioma" ref={ref}>
            <button
                className="sino-bt idioma-bt"
                onClick={() => setIsOpen(!is_open)}
                title={t('Idioma')}
                aria-label={t('Idioma')}
                aria-expanded={is_open}
                aria-haspopup="listbox"
            >
                <Languages size={17} />
                <span className="idioma-codigo">{language.toUpperCase()}</span>
            </button>
            {is_open && (
                <div className="idioma-painel" role="listbox" aria-label={t('Idioma')}>
                    {LANGUAGES.map((i) => (
                        <button
                            key={i.code}
                            role="option"
                            aria-selected={i.code === language}
                            className={i.code === language ? 'ativo' : ''}
                            onClick={() => {
                                change(i.code);
                                setIsOpen(false);
                            }}
                        >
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
