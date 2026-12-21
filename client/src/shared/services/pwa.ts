// shared/services/pwa.ts — notice sounds and system notifications.
// The service worker (public/sw.js) keeps a copy of the interface for selling without connection; no «Install» button.

/** Never reported as installed (the «Install» button does not appear). */
export const useCanInstall = () => false;
export async function install() { return false; }

// ---------------------------------------------------------------- sound
let audio: AudioContext | null = null;
function context() {
    try {
        audio ||= new (window.AudioContext || (window as any).webkitAudioContext)();
        if (audio.state === 'suspended') audio.resume().catch(() => undefined);
    } catch { audio = null; }
    return audio;
}

const SOUND_KEY = 'avisos-som';
export const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch { return true; } };
export const setSound = (v: boolean) => { try { localStorage.setItem(SOUND_KEY, v ? '1' : '0'); } catch { /* */ } };

/**
 * Beep: 'urgent' = three high beeps (product out of stock); 'notice' = two beeps (stock at the minimum).
 * force = plays even with the sound off (the «Test sound» button).
 */
export function bip(type: 'urgente' | 'aviso' = 'aviso', force = false) {
    if (!force && !soundOn()) return;
    const ctx = context();
    if (!ctx) return;
    const notes = type === 'urgente' ? [[1320, 0], [1320, 0.22], [1320, 0.44]] : [[880, 0], [660, 0.22]];
    for (const [freq, start] of notes) {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        const t = ctx.currentTime + start;
        vol.gain.setValueAtTime(0.0001, t);
        vol.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
        vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.connect(vol).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.18);
    }
}

// ---------------------------------------------------------------- system notifications
export const supportedNotifications = () => 'Notification' in window;
export const allowedNotifications = () => supportedNotifications() && Notification.permission === 'granted';

export async function askNotifications() {
    if (!supportedNotifications()) return false;
    if (Notification.permission === 'granted') return true;
    return (await Notification.requestPermission()) === 'granted';
}

/** Shows a system notification. */
export async function notify(title: string, text: string, _url = '/', tag = 'aviso') {
    if (!allowedNotifications()) return;
    try { new Notification(title, { body: text, icon: '/icones/icone-192.png', tag: tag }); } catch { /* recusada */ }
}
