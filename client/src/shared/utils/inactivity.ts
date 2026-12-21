// shared/utils/inactivity.ts — ends the session after X minutes without use and requires signing in again
// when the tab/app is closed and reopened.
//
// - The last activity lives in localStorage (shared between tabs: using one keeps the others alive).
// - The "this tab has a session" mark lives in sessionStorage, which the browser clears when the tab
//   or the app window is closed; on reopening, the client asks for sign-in even if the cookie still exists.
// - The server also refuses the session after X minutes without requests (sliding expiry).

const ACTIVITY_KEY = 'ultima-atividade';
const NOTICE_KEY = 'aviso-login';
const EVENTS = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'wheel', 'scroll'] as const;

const read = (k: string, s: Storage) => { try { return s.getItem(k); } catch { return null; } };
const save = (k: string, v: string, s: Storage) => { try { s.setItem(k, v); } catch { /* sem armazenamento */ } };
const remove = (k: string, s: Storage) => { try { s.removeItem(k); } catch { /* sem armazenamento */ } };

/** Session mark in this tab ("empresa" or "plataforma"). */
export const tab = {
    mark: (type: string) => save('sessao-aba-' + type, '1', sessionStorage),
    has: (type: string) => read('sessao-aba-' + type, sessionStorage) === '1',
    clear: (type: string) => remove('sessao-aba-' + type, sessionStorage),
};

/** Message to show on the sign-in screen (survives a page reload). */
export const noticeLogin = {
    save: (text: string) => save(NOTICE_KEY, text, sessionStorage),
    read: () => read(NOTICE_KEY, sessionStorage),
    clear: () => remove(NOTICE_KEY, sessionStorage),
};

/** Watches activity; calls onExpire once after `minutes` without use. Returns the function to stop. */
export function watchInactivity(minutes: number, onExpire: () => void): () => void {
    const limit = minutes * 60_000;
    let lastSaving = 0;
    let ended = false;

    const mark = () => {
        const now = Date.now();
        if (now - lastSaving < 5_000) return;   // at most one write every 5 s
        lastSaving = now;
        save(ACTIVITY_KEY, String(now), localStorage);
    };
    const check = () => {
        if (ended) return;
        const last = Number(read(ACTIVITY_KEY, localStorage)) || lastSaving;
        if (Date.now() - last >= limit) { ended = true; stop(); onExpire(); }
    };

    lastSaving = 0;
    mark();   // starts counting now (ignores old values from another session)
    for (const e of EVENTS) window.addEventListener(e, mark, { passive: true });
    document.addEventListener('visibilitychange', check);   // when coming back to the tab (e.g. after the PC was suspended)
    const interval = window.setInterval(check, 15_000);

    function stop() {
        for (const e of EVENTS) window.removeEventListener(e, mark);
        document.removeEventListener('visibilitychange', check);
        window.clearInterval(interval);
    }
    return stop;
}

export const inactivityText = (min: number) => `A sessão terminou após ${min} minutos sem actividade. Entre novamente.`;
