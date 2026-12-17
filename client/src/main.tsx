import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from '@/App';
import { ProviderSession } from '@/shared/contexts/SessionContext';
import { ProviderLanguage } from '@/shared/i18n';
import { ProviderWarnings } from '@/shared/contexts/WarningsContext';
import '@/shared/themes/app.css';
import { registerPwa } from '@/shared/services/pwa';

// aplicação instalável (PWA): service worker, botão «Instalar aplicação» e som dos avisos
registerPwa();

createRoot(document.getElementById('raiz')!).render(
    <StrictMode>
        <ProviderLanguage>
            <BrowserRouter>
                <ProviderWarnings>
                    <ProviderSession>
                        <App />
                    </ProviderSession>
                </ProviderWarnings>
            </BrowserRouter>
        </ProviderLanguage>
    </StrictMode>,
);
