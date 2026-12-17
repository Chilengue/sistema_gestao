// shared/services/api/ApiConfig.ts — instância axios partilhada: base /api, cookie de sessão (withCredentials) e interceptores
// que avisam a aplicação (eventos window) quando a sessão expira, a licença bloqueia ou o servidor cai.
import axios, { HttpStatusCode } from 'axios';
import { toErrorApi } from './ApiError';

export const Api = axios.create({
    // em desenvolvimento o Vite encaminha /api para o Express (vite.config.ts); VITE_API_URL permite outro servidor
    baseURL: import.meta.env.VITE_API_URL || '/api',
    withCredentials: true,
    timeout: 60_000,
    headers: { 'Content-Type': 'application/json' },
});

const alert_listeners = (event: string) => window.dispatchEvent(new Event(event));

Api.interceptors.response.use(
    (response) => response,
    (e) => {
        const error = toErrorApi(e);
        const url: string = e?.config?.url || '';
        if (error.status === 0) alert_listeners('servidor-offline'); // SessaoContext mostra o ecrã "sem ligação"
        if (error.status === HttpStatusCode.Unauthorized) {
            if (url.startsWith('/platform') && url !== '/platform/login') alert_listeners('plataforma-expirada');
            if (!url.startsWith('/auth/') && !url.startsWith('/platform') && !url.startsWith('/public')) alert_listeners('sessao-expirada');
        }
        // licença ou disco cheio: actualiza a faixa do topo
        if (error.status === HttpStatusCode.PaymentRequired || error.status === HttpStatusCode.InsufficientStorage)
            alert_listeners('licenca-bloqueio');
        return Promise.reject(error);
    },
);
