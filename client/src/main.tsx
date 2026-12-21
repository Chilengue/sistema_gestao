import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from '@/App';
import { SessionProvider } from '@/shared/contexts/SessionContext';
import { LanguageProvider } from '@/shared/i18n';
import { ToastProvider } from '@/shared/contexts/ToastContext';
import '@/shared/themes/app.css';

// Copy of the interface (public/sw.js): the point of sale opens and sells without connection.
// Needs https or localhost (browsers only allow service workers there); on plain http the open tab still sells offline.
if ('serviceWorker' in navigator && window.isSecureContext && import.meta.env.PROD) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => undefined); });
}

createRoot(document.getElementById('raiz')!).render(
    <StrictMode>
        <LanguageProvider>
        <BrowserRouter>
            <ToastProvider>
                <SessionProvider>
                    <App />
                </SessionProvider>
            </ToastProvider>
        </BrowserRouter>
        </LanguageProvider>
    </StrictMode>,
);
