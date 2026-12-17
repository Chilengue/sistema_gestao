// shared/utils/aparelho.ts — dados deste aparelho para o registo de acessos (Configurações → Acessos).
//
// O navegador não revela o nome do computador. Por isso cada aparelho recebe um identificador aleatório
// (guardado no navegador) e pode ter um nome dado aqui mesmo ("Caixa 1", "Telemóvel do gerente").
// A localização só é enviada se a pessoa autorizar quando o navegador perguntar.
import { api } from '@/shared/services/api';

const KEY_ID = 'aparelho-id';
const KEY_NAME = 'aparelho-nome';

const read = (k: string) => {
    try {
        return localStorage.getItem(k) || '';
    } catch {
        return '';
    }
};
const persist = (k: string, v: string) => {
    try {
        localStorage.setItem(k, v);
    } catch {
        /* sem armazenamento */
    }
};

export function idDevice() {
    let id = read(KEY_ID);
    if (!id) {
        id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).slice(0, 64);
        persist(KEY_ID, id);
    }
    return id;
}
export const nameDevice = () => read(KEY_NAME);
export const setNameDevice = (name: string) => persist(KEY_NAME, name.trim().slice(0, 60));

/** Aberto como aplicação instalada (PWA), e não num separador do navegador. */
export const appInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

/** O que se envia ao entrar: identificador, nome, modelo (Android/Chromium), sistema, ecrã, idioma e fuso horário. */
export async function dataDevice() {
    let layout = '';
    let version_system = '';
    let platform = (navigator as any).userAgentDate?.platform || navigator.platform || '';
    try {
        const uad = (navigator as any).userAgentDate;
        if (uad?.getHighEntropyValues) {
            const v = await uad.getHighEntropyValues(['model', 'platformVersion']);
            layout = v.model || '';
            version_system = v.platformVersion || '';
            platform = uad.platform || platform;
        }
    } catch {
        /* o navegador não deu */
    }
    return {
        id: idDevice(),
        name: nameDevice(),
        layout,
        version_system,
        platform: String(platform).slice(0, 60),
        screen: `${screen.width}×${screen.height}`,
        language: navigator.language || '',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        installed: appInstalled(),
        tap: navigator.maxTouchPoints > 0,
    };
}

/** Pede a localização ao navegador (uma vez por sessão) e envia-a. Se a pessoa recusar, não acontece nada. */
export function sendLocation(userId: number) {
    if (!('geolocation' in navigator)) return;
    const key = `localizacao-enviada-${userId}`;
    try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, '1');
    } catch {
        /* */
    }
    navigator.geolocation.getCurrentPosition(
        (p) => {
            api.put('/account/location', { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }).catch(
                () => undefined,
            );
        },
        () => undefined,
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 },
    );
}
