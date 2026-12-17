// shared/components/Disco.tsx — barra do espaço em disco usado pela empresa (limite conforme o plano).
import { sizeDisk } from '@/shared/utils/formatting';

export function BarDisk({ used, limitMb, compact = false }: { used: number; limitMb: number; compact?: boolean }) {
    const limit = limitMb * 1024 * 1024;
    const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
    const color = pct >= 100 ? 'var(--erro)' : pct >= 80 ? 'var(--aviso)' : 'var(--ok)';
    return (
        <div className={`disco ${compact ? 'compacta' : ''}`} title={`${sizeDisk(used)} de ${sizeDisk(limit)} (${pct.toFixed(0)}%)`}>
            <span className="trilho">
                <span className="enchimento" style={{ width: `${Math.max(pct, 1.5)}%`, background: color }} />
            </span>
            <span className="fraco num">
                {sizeDisk(used)} / {sizeDisk(limit)}
            </span>
        </div>
    );
}
