// shared/components/FuncaoBloqueada.tsx — mensagem nos ecrãs bloqueados quando a licença está em atraso.
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { phonePretty } from '@/shared/utils/formatting';

export default function BlockedFeature({ name }: { name: string }) {
    const { s } = useSession();
    return (
        <div className="cartao vazio" style={{ padding: 40 }}>
            <Lock size={36} color="var(--erro)" />
            <h2 style={{ margin: '8px 0' }}>{name}: bloqueado até ao pagamento</h2>
            <p className="mudo">
                A licença terminou. Pode continuar a vender; esta função volta logo que o pagamento for confirmado.
                <br />
                Pague por M-Pesa para <b>{phonePretty(s.support.mpesa || s.support.phone)}</b> e informe o pagamento.
            </p>
            <Link className="bt pri" to="/support" style={{ marginTop: 12 }}>
                Pagar agora
            </Link>
        </div>
    );
}
