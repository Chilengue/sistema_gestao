// shared/components/Download.tsx — "Baixar: Excel | PDF | CSV". Os dados só se pedem quando se carrega no botão.
import { useState } from 'react';
import { Download as DownloadIcon } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { useError } from '@/shared/contexts/WarningsContext';
import { downloadReport, type Format } from '@/shared/utils/download';
import type { Rel } from '@/shared/utils/print';

const FORMATS: [Format, string][] = [
    ['excel', 'Excel'],
    ['pdf', 'PDF'],
    ['csv', 'CSV'],
];

export default function Download({
    load,
    disabled,
    label = 'Baixar',
}: {
    load: () => Rel | Promise<Rel>;
    disabled?: boolean;
    label?: string;
}) {
    const { company } = useSession();
    const showError = useError();
    const [busy, setBusy] = useState<Format | null>(null);
    const go = async (f: Format) => {
        setBusy(f);
        try {
            const r = await load();
            if (!r.lines.length) throw new Error('Não há dados para baixar.');
            await downloadReport(r, company, f);
        } catch (e) {
            showError(e);
        } finally {
            setBusy(null);
        }
    };
    return (
        <div className="baixar" role="group" aria-label={label}>
            <span>
                <DownloadIcon size={15} />
                <span>{label}</span>
            </span>
            {FORMATS.map(([f, name]) => (
                <button key={f} type="button" disabled={disabled || !!busy} onClick={() => go(f)}>
                    {busy === f ? '…' : name}
                </button>
            ))}
        </div>
    );
}
