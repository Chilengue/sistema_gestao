// sw.js — service worker da aplicação instalável (PWA).
//   · a interface (HTML, JS, CSS, ícones) fica guardada: abre depressa e mostra um aviso se não houver rede;
//   · os dados (/api/…) vêm SEMPRE do servidor e nunca ficam guardados (dados de empresas diferentes no mesmo aparelho);
//   · as notificações do sistema (stock esgotado) abrem a página certa ao tocar.
// Ao mudar este ficheiro, aumente a VERSAO para os aparelhos receberem a nova interface.
const VERSAO = 'gestao-v3';   // v3: nomes em inglês (força os aparelhos a carregar a interface nova)
const BASE = ['/', '/manifest.webmanifest', '/icones/icone-192.png', '/icones/icone-512.png'];

self.addEventListener('install', (e) => {
    e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
    e.waitUntil(caches.keys()
        .then((chaves) => Promise.all(chaves.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
        .then(() => self.clients.claim()));
});

const SEM_REDE = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sem ligação</title><style>body{font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f4f6fa;color:#1e293b;text-align:center;padding:20px}
button{font:inherit;padding:10px 18px;border-radius:8px;border:0;background:#1e293b;color:#fff;cursor:pointer}</style></head>
<body><div><h1>Sem ligação ao servidor</h1><p>Verifique a internet ou a rede da loja e tente outra vez.</p><button onclick="location.reload()">Tentar outra vez</button></div></body></html>`;

self.addEventListener('fetch', (e) => {
    const pedido = e.request;
    if (pedido.method !== 'GET') return;
    const url = new URL(pedido.url);
    if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;   // dados: sempre do servidor

    // páginas: primeiro a rede (versão mais recente); sem rede, a interface guardada
    if (pedido.mode === 'navigate') {
        e.respondWith(fetch(pedido)
            .then((r) => { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put('/', copia)); return r; })
            .catch(() => caches.match('/').then((r) => r || new Response(SEM_REDE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))));
        return;
    }
    // ficheiros da interface (/assets/… têm o nome mudado a cada versão): da cache, ou da rede e guarda
    e.respondWith(caches.match(pedido).then((guardado) => {
        const rede = fetch(pedido).then((r) => {
            if (r.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icones/'))) {
                const copia = r.clone();
                caches.open(VERSAO).then((c) => c.put(pedido, copia));
            }
            return r;
        });
        return guardado || rede;
    }));
});

// tocar numa notificação (ex.: "Produto sem stock") abre / foca a aplicação na página indicada
self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    const destino = (e.notification.data && e.notification.data.url) || '/';
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((janelas) => {
        for (const j of janelas) if ('focus' in j) { j.navigate?.(destino); return j.focus(); }
        return self.clients.openWindow(destino);
    }));
});
