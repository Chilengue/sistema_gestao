// shared/services/pwa.ts — aplicação instalável (PWA), notificações do sistema e o bip dos avisos.
//
// · registarPWA(): activa o service worker (só na versão compilada) e guarda o pedido de instalação do navegador,
//   para o botão «Instalar aplicação» do menu do utilizador.
// · bip(): som curto feito no próprio navegador (sem ficheiros de áudio). Os navegadores só deixam tocar som
//   depois de a pessoa tocar/clicar na página uma vez, por isso o som é "desbloqueado" no primeiro clique.
// · notificar(): notificação do sistema (aparece mesmo com a janela minimizada), se a pessoa autorizar.
import { useEffect, useState } from 'react';

// ---------------------------------------------------------------- instalação
let orderInstallation: any = null;
const listeners = new Set<() => void>();
const alert_listeners = () => listeners.forEach((f) => f());

export function registerPwa() {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        orderInstallation = e;
        alert_listeners();
    });
    window.addEventListener('appinstalled', () => {
        orderInstallation = null;
        alert_listeners();
    });
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('/sw.js').catch(() => undefined);
        });
    }
    // desbloqueia o som no primeiro toque / clique
    const unlock = () => {
        context();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
}

/** true quando o navegador permite instalar (Chrome, Edge, Android). No iPhone instala-se pelo botão Partilhar → «Ecrã principal». */
export function useCanInstall() {
    const [can, setCan] = useState(!!orderInstallation);
    useEffect(() => {
        const f = () => setCan(!!orderInstallation);
        listeners.add(f);
        return () => {
            listeners.delete(f);
        };
    }, []);
    return can;
}

export async function install() {
    if (!orderInstallation) return false;
    orderInstallation.prompt();
    const r = await orderInstallation.userChoice.catch(() => null);
    orderInstallation = null;
    alert_listeners();
    return r?.outcome === 'accepted';
}

// ---------------------------------------------------------------- som
let audio: AudioContext | null = null;
function context() {
    try {
        audio ||= new (window.AudioContext || (window as any).webkitAudioContext)();
        if (audio.state === 'suspended') audio.resume().catch(() => undefined);
    } catch {
        audio = null;
    }
    return audio;
}

const KEY_SOUND = 'avisos-som';
export const soundOn = () => {
    try {
        return localStorage.getItem(KEY_SOUND) !== '0';
    } catch {
        return true;
    }
};
export const setSound = (v: boolean) => {
    try {
        localStorage.setItem(KEY_SOUND, v ? '1' : '0');
    } catch {
        /* */
    }
};

/**
 * Bip: 'urgente' = três bips agudos (produto esgotado); 'aviso' = dois bips (stock no mínimo).
 * forcar = toca mesmo com o som desligado (botão «Testar som»).
 */
export function beep(type: 'urgent' | 'aviso' = 'aviso', force = false) {
    if (!force && !soundOn()) return;
    const ctx = context();
    if (!ctx) return;
    const notes =
        type === 'urgent'
            ? [
                  [1320, 0],
                  [1320, 0.22],
                  [1320, 0.44],
              ]
            : [
                  [880, 0],
                  [660, 0.22],
              ];
    for (const [freq, home] of notes) {
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        const t = ctx.currentTime + home;
        vol.gain.setValueAtTime(0.0001, t);
        vol.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
        vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.connect(vol).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.18);
    }
}

// ---------------------------------------------------------------- notificações do sistema
export const notificationsSupported = () => 'Notification' in window;
export const notificationsAuthorized = () => notificationsSupported() && Notification.permission === 'granted';

export async function askNotifications() {
    if (!notificationsSupported()) return false;
    if (Notification.permission === 'granted') return true;
    return (await Notification.requestPermission()) === 'granted';
}

/** Mostra uma notificação do sistema (pelo service worker quando existe: funciona também na app instalada no telemóvel). */
export async function notify(title: string, text: string, url = '/', tag = 'aviso') {
    if (!notificationsAuthorized()) return;
    const options: NotificationOptions = {
        body: text,
        icon: '/icones/icone-192.png',
        badge: '/icones/icone-192.png',
        tag: tag,
        data: { url },
    };
    try {
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
        if (reg) await reg.showNotification(title, options);
        else new Notification(title, options);
    } catch {
        /* o navegador recusou */
    }
}
