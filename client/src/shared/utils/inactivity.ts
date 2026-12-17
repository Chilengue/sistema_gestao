// shared/utils/inatividade.ts — termina a sessão depois de X minutos sem uso e obriga a entrar de novo
// quando o separador/aplicação é fechado e reaberto.
//
// - A última actividade fica no localStorage (partilhada entre separadores: usar um mantém os outros vivos).
// - A marca "esta aba tem sessão" fica no sessionStorage, que o navegador apaga ao fechar o separador
//   ou a janela da aplicação; ao reabrir, a interface pede o login mesmo que o cookie ainda exista.
// - O servidor também recusa o token depois de X minutos sem pedidos (JWT com expiração deslizante).

const KEY_ACTIVITY = 'ultima-atividade';
const KEY_WARNING = 'aviso-login';
const EVENTS = ['mousedown', 'mousemove', 'keydown', 'touchstart', 'wheel', 'scroll'] as const;

const read = (k: string, s: Storage) => {
    try {
        return s.getItem(k);
    } catch {
        return null;
    }
};
const persist = (k: string, v: string, s: Storage) => {
    try {
        s.setItem(k, v);
    } catch {
        /* sem armazenamento */
    }
};
const remove = (k: string, s: Storage) => {
    try {
        s.removeItem(k);
    } catch {
        /* sem armazenamento */
    }
};

/** Marca da sessão neste separador ("empresa" ou "plataforma"). */
export const aba = {
    mark: (type: string) => persist('sessao-aba-' + type, '1', sessionStorage),
    has: (type: string) => read('sessao-aba-' + type, sessionStorage) === '1',
    clear: (type: string) => remove('sessao-aba-' + type, sessionStorage),
};

/** Mensagem a mostrar no ecrã de entrada (sobrevive ao recarregar da página). */
export const warningLogin = {
    save: (text: string) => persist(KEY_WARNING, text, sessionStorage),
    read: () => read(KEY_WARNING, sessionStorage),
    clear: () => remove(KEY_WARNING, sessionStorage),
};

/** Vigia a actividade; chama aoExpirar uma vez depois de `minutos` sem uso. Devolve a função para parar. */
export function watchInactivity(minutes: number, onExpire: () => void): () => void {
    const limit = minutes * 60_000;
    let lastRecording = 0;
    let ended = false;

    const mark = () => {
        const now = Date.now();
        if (now - lastRecording < 5_000) return; // no máximo uma escrita a cada 5 s
        lastRecording = now;
        persist(KEY_ACTIVITY, String(now), localStorage);
    };
    const check = () => {
        if (ended) return;
        const last = Number(read(KEY_ACTIVITY, localStorage)) || lastRecording;
        if (Date.now() - last >= limit) {
            ended = true;
            stop();
            onExpire();
        }
    };

    lastRecording = 0;
    mark(); // começa a contar agora (ignora valores antigos de outra sessão)
    for (const e of EVENTS) window.addEventListener(e, mark, { passive: true });
    document.addEventListener('visibilitychange', check); // ao voltar ao separador (ex.: depois de suspender o PC)
    const interval = window.setInterval(check, 15_000);

    function stop() {
        for (const e of EVENTS) window.removeEventListener(e, mark);
        document.removeEventListener('visibilitychange', check);
        window.clearInterval(interval);
    }
    return stop;
}

export const textInactivity = (min: number) => `A sessão terminou após ${min} minutos sem actividade. Entre novamente.`;
