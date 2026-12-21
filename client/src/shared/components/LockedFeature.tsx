// shared/components/LockedFeature.tsx — message on locked screens when the licence is overdue.
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { prettyPhone } from '@/shared/utils/format';

export default function LockedFeature({ name }: { name: string }) {
    const { s } = useSession();
    return (
        <div className="cartao vazio" style={{ padding: 40 }}>
            <Lock size={36} color="var(--erro)" />
            <h2 style={{ margin: '8px 0' }}>{name}: bloqueado até ao pagamento</h2>
            <p className="mudo">A licença terminou. Pode continuar a vender; esta função volta logo que o pagamento for confirmado.<br />
                Pague por M-Pesa para <b>{prettyPhone(s.support.mpesa || s.support.phone)}</b> e informe o pagamento.</p>
            <Link className="bt pri" to="/support" style={{ marginTop: 12 }}>Pagar agora</Link>
        </div>
    );
}
