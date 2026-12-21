// shared/components/ErrorBoundary.tsx — if a page fails while rendering, shows a message instead of leaving
// the whole app blank. The menu keeps working and the error goes away when the page changes.
import { Component, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props { children: ReactNode; key: string }
interface Status { error: Error | null; key: string }

export default class ErrorBoundary extends Component<Props, Status> {
    state: Status = { error: null, key: this.props.key };

    static getDerivedStateFromError(error: Error) { return { error }; }

    /** The page changed: try rendering again. */
    static getDerivedStateFromProps(p: Props, e: Status) {
        return p.key !== e.key ? { error: null, key: p.key } : null;
    }

    componentDidCatch(error: Error) { console.error('Erro na página:', error); }

    render() {
        if (!this.state.error) return this.props.children;
        return (
            <div className="cartao pilha" style={{ maxWidth: 560, margin: '40px auto', textAlign: 'center', alignItems: 'center' }}>
                <AlertTriangle size={36} color="var(--erro, #dc2626)" />
                <h2>Esta página teve um problema</h2>
                <p className="mudo">Os seus dados estão guardados. Pode abrir outra página no menu ou tentar de novo.</p>
                <code className="fraco" style={{ fontSize: 12 }}>{this.state.error.message}</code>
                <button className="bt pri" onClick={() => location.reload()}><RotateCcw size={15} />Tentar de novo</button>
            </div>
        );
    }
}
