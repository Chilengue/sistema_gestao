// shared/components/SeletorAparencia.tsx — botão da barra de topo: modo claro / escuro / automático e cor do menu lateral.
// É uma escolha pessoal (fica neste navegador); as cores da empresa continuam nas Definições.
import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Palette, Pipette, Sun } from 'lucide-react';
import { useLanguage } from '@/shared/i18n';
import { appearanceCurrent, COLORS_MENU, setAppearance, textAbout, type Appearance, type Mode } from '@/shared/themes/theme';

const MODES: { k: Mode; name: string; icon: typeof Sun }[] = [
    { k: 'claro', name: 'Claro', icon: Sun },
    { k: 'escuro', name: 'Escuro', icon: Moon },
    { k: 'auto', name: 'Automático', icon: Monitor },
];

export default function AppearanceSelector({ colorCompany }: { colorCompany: string }) {
    const { t } = useLanguage();
    const [a, setA] = useState<Appearance>(appearanceCurrent());
    const [is_open, setIsOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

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

    const change = (x: Partial<Appearance>) => {
        setAppearance(x);
        setA(appearanceCurrent());
    };
    const IconMode = MODES.find((m) => m.k === a.mode)!.icon;
    const colorFree = a.menu && !COLORS_MENU.some((c) => c.color === a.menu) ? a.menu : null;

    return (
        <div className="aparencia" ref={ref}>
            <button
                className="sino-bt"
                onClick={() => setIsOpen(!is_open)}
                title={t('Aparência')}
                aria-label={t('Aparência')}
                aria-expanded={is_open}
            >
                {a.mode === 'claro' ? <Palette size={17} /> : <IconMode size={17} />}
            </button>
            {is_open && (
                <div className="aparencia-painel" role="dialog" aria-label={t('Aparência')}>
                    <h4>{t('Modo')}</h4>
                    <div className="aparencia-modos">
                        {MODES.map((m) => (
                            <button
                                key={m.k}
                                className={a.mode === m.k ? 'ativo' : ''}
                                onClick={() => change({ mode: m.k })}
                                aria-pressed={a.mode === m.k}
                            >
                                <m.icon size={17} />
                                {t(m.name)}
                            </button>
                        ))}
                    </div>

                    <h4>{t('Cor do menu lateral')}</h4>
                    <div className="aparencia-cores">
                        <button
                            className={`aparencia-cor empresa ${a.menu === null ? 'ativo' : ''}`}
                            title={t('Cor da empresa (Definições)')}
                            style={{ background: colorCompany, color: textAbout(colorCompany) }}
                            onClick={() => change({ menu: null })}
                        >
                            {a.menu === null ? <Check size={15} /> : t('Empresa')}
                        </button>
                        {COLORS_MENU.map((c) => (
                            <button
                                key={c.color}
                                className={`aparencia-cor ${a.menu === c.color ? 'ativo' : ''}`}
                                title={t(c.name)}
                                aria-label={t(c.name)}
                                style={{ background: c.color, color: textAbout(c.color) }}
                                onClick={() => change({ menu: c.color })}
                            >
                                {a.menu === c.color && <Check size={15} />}
                            </button>
                        ))}
                        <label
                            className={`aparencia-cor ${colorFree ? 'ativo' : ''}`}
                            title={t('Outra cor…')}
                            style={{ background: colorFree || 'var(--sup2)', color: colorFree ? textAbout(colorFree) : 'var(--texto2)' }}
                        >
                            {colorFree ? <Check size={15} /> : <Pipette size={15} />}
                            <input
                                type="color"
                                value={colorFree || '#334155'}
                                onChange={(e) => change({ menu: e.target.value })}
                                aria-label={t('Outra cor…')}
                            />
                        </label>
                    </div>
                    <p className="fraco" style={{ margin: 0 }}>
                        {t('Só para a sua conta, neste dispositivo. As cores da empresa mudam-se em Configurações.')}
                    </p>
                </div>
            )}
        </div>
    );
}
