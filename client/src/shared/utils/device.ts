// shared/utils/device.ts — this device's details for the access log (Settings → Access).
//
// The browser does not reveal the computer name. So each device gets a random identifier
// (kept in the browser) and can be given a name right here ("Caixa 1", "Telemóvel do gerente").
// The location is only sent if the person allows it when the browser asks.
import { api } from '@/shared/services/api';

const KEY_ID = 'aparelho-id';
const NAME_KEY = 'aparelho-nome';

const read = (k: string) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

export function deviceId() {
    let id = read(KEY_ID);
    if (!id) {
        id = (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).slice(0, 64);
        save(KEY_ID, id);
    }
    return id;
}
export const deviceName = () => read(NAME_KEY);
export const setNameDevice = (name: string) => save(NAME_KEY, name.trim().slice(0, 60));

/** Opened as an installed app (PWA), not in a browser tab. */
export const appInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

/** What is sent on sign-in: identifier, name, model (Android/Chromium), system, screen, language and time zone. */
export async function deviceData() {
    let template = '';
    let system_version = '';
    let platform = (navigator as any).userAgentData?.platform || navigator.platform || '';
    try {
        const uad = (navigator as any).userAgentData;
        if (uad?.getHighEntropyValues) {
            const v = await uad.getHighEntropyValues(['model', 'platformVersion']);
            template = v.model || '';
            system_version = v.platformVersion || '';
            platform = uad.platform || platform;
        }
    } catch { /* o navegador não deu */ }
    return {
        id: deviceId(), name: deviceName(), template, system_version, platform: String(platform).slice(0, 60),
        screen: `${screen.width}×${screen.height}`, language: navigator.language || '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        installed: appInstalled(), touch: navigator.maxTouchPoints > 0,
    };
}

/** Asks the browser for the location (once per session) and sends it. If the person refuses, nothing happens. */
export function sendLocation(userId: number) {
    if (!('geolocation' in navigator)) return;
    const key = `localizacao-enviada-${userId}`;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* */ }
    navigator.geolocation.getCurrentPosition(
        (p) => { api.put('/account/location', { latitude: p.coords.latitude, longitude: p.coords.longitude, precision: p.coords.accuracy }).catch(() => undefined); },
        () => undefined,
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 },
    );
}
