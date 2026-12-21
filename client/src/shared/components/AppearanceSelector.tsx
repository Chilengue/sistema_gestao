// shared/components/AppearanceSelector.tsx — top bar button: light / dark / automatic mode and side menu colour.
// It is a personal choice (kept in this browser); the company colours stay in Settings.
import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Palette, Pipette, Sun } from 'lucide-react';
import { useLanguage } from '@/shared/i18n';
import { currentAppearance, MENU_COLORS, setAppearance, textAbout, type Appearance, type Mode } from '@/shared/themes/theme';

const MODES: { k: Mode; name: string; icon: typeof Sun }[] = [
    { k: 'claro', name: 'Claro', icon: Sun },
    { k: 'escuro', name: 'Escuro', icon: Moon },
    { k: 'auto', name: 'Automático', icon: Monitor },
];

export default function AppearanceSelector({ companyColor }: { companyColor: string }) {
    const { t } = useLanguage();
    const [a, setA] = useState<Appearance>(currentAppearance());
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const outside = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', outside);
        window.addEventListener('keydown', key);
        return () => { document.removeEventListener('mousedown', outside); window.removeEventListener('keydown', key); };
    }, [open]);

    const change = (x: Partial<Appearance>) => { setAppearance(x); setA(currentAppearance()); };
    const ModeIcon = MODES.find((m) => m.k === a.mode)!.icon;
    const freeColor = a.menu && !MENU_COLORS.some((c) => c.color === a.menu) ? a.menu : null;

    return (
        <div className="aparencia" ref={ref}>
            <button className="sino-bt" onClick={() => setOpen(!open)} title={t('Aparência')} aria-label={t('Aparência')} aria-expanded={open}>
                {a.mode === 'claro' ? <Palette size={17} /> : <ModeIcon size={17} />}
            </button>
            {open && (
                <div className="aparencia-painel" role="dialog" aria-label={t('Aparência')}>
                    <h4>{t('Modo')}</h4>
                    <div className="aparencia-modos">
                        {MODES.map((m) => (
                            <button key={m.k} className={a.mode === m.k ? 'ativo' : ''} onClick={() => change({ mode: m.k })} aria-pressed={a.mode === m.k}>
                                <m.icon size={17} />{t(m.name)}
                            </button>
                        ))}
                    </div>

                    <h4>{t('Cor do menu lateral')}</h4>
                    <div className="aparencia-cores">
                        <button className={`aparencia-cor empresa ${a.menu === null ? 'ativo' : ''}`} title={t('Cor da empresa (Definições)')}
                            style={{ background: companyColor, color: textAbout(companyColor) }} onClick={() => change({ menu: null })}>
                            {a.menu === null ? <Check size={15} /> : t('Empresa')}
                        </button>
                        {MENU_COLORS.map((c) => (
                            <button key={c.color} className={`aparencia-cor ${a.menu === c.color ? 'ativo' : ''}`} title={t(c.name)} aria-label={t(c.name)}
                                style={{ background: c.color, color: textAbout(c.color) }} onClick={() => change({ menu: c.color })}>
                                {a.menu === c.color && <Check size={15} />}
                            </button>
                        ))}
                        <label className={`aparencia-cor ${freeColor ? 'ativo' : ''}`} title={t('Outra cor…')}
                            style={{ background: freeColor || 'var(--sup2)', color: freeColor ? textAbout(freeColor) : 'var(--texto2)' }}>
                            {freeColor ? <Check size={15} /> : <Pipette size={15} />}
                            <input type="color" value={freeColor || '#334155'} onChange={(e) => change({ menu: e.target.value })} aria-label={t('Outra cor…')} />
                        </label>
                    </div>
                    <p className="fraco" style={{ margin: 0 }}>{t('Só para a sua conta, neste dispositivo. As cores da empresa mudam-se em Configurações.')}</p>
                </div>
            )}
        </div>
    );
}
