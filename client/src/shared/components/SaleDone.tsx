// shared/components/SaleDone.tsx — venda registada: pergunta se quer imprimir o recibo. Nada é impresso sem a pessoa pedir.
import { CheckCircle2, Printer } from 'lucide-react';
import { useSession } from '@/shared/contexts/SessionContext';
import { date, money } from '@/shared/utils/formatting';
import { printReceipt } from '@/shared/utils/print';
import { Modal } from './ui';

export function SaleDone({
    sale,
    title = 'Venda concluída',
    next = 'Nova venda',
    close,
}: {
    sale: any;
    title?: string;
    /** texto do botão que segue em frente sem imprimir */
    next?: string;
    close: () => void;
}) {
    const { company } = useSession();
    return (
        <Modal
            title={title}
            size="estreito"
            close={close}
            rodape={
                <>
                    <button className="bt" onClick={() => printReceipt(sale, company)}>
                        <Printer size={16} />
                        Imprimir recibo
                    </button>
                    <button className="bt pri" autoFocus onClick={close}>
                        {next}
                    </button>
                </>
            }
        >
            <div className="pilha" style={{ alignItems: 'center', textAlign: 'center' }}>
                <CheckCircle2 size={44} color="var(--ok)" />
                <div>
                    <b>Venda nº {sale.number}</b> · {money(sale.total)}
                </div>
                {sale.change_due > 0 && (
                    <div className="troco" style={{ width: '100%' }}>
                        Dê de troco ao cliente<b className="num">{money(sale.change_due)}</b>
                    </div>
                )}
                {sale.credit_due_date && (
                    <div className="alerta aviso" style={{ width: '100%' }}>
                        Crédito a pagar até {date(sale.credit_due_date)}
                    </div>
                )}
                <div>Deseja imprimir o recibo?</div>
            </div>
        </Modal>
    );
}
