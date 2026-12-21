// sw.js — keeps a copy of the interface so the point of sale opens and sells without connection.
//   pages            → network first; without connection, the saved copy of index.html
//   /assets, /icones → saved copy first (file names change with each version)
//   /api/files/…     → product photos: saved copy first
//   other /api       → never here (the app keeps its own data and the sales waiting to be sent)
const SHELL = 'shell-v1';
const FILES = 'files-v1';

self.addEventListener('install', (e) => {
    e.waitUntil((async () => {
        await saveShell().catch(() => undefined);
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (e) => {
    e.waitUntil((async () => {
        for (const k of await caches.keys()) if (k !== SHELL && k !== FILES) await caches.delete(k);
        await self.clients.claim();
    })());
});

/** Saves index.html and every file it loads (JS / CSS of this version); removes those of old versions. */
async function saveShell(response) {
    const cache = await caches.open(SHELL);
    const r = response || await fetch('/index.html', { cache: 'no-store' });
    if (!r.ok) return;
    const html = await r.clone().text();
    await cache.put('/index.html', r);
    const used = new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]));
    for (const u of used) if (!await cache.match(u)) await cache.add(u).catch(() => undefined);
    for (const req of await cache.keys()) {
        const p = new URL(req.url).pathname;
        if (p.startsWith('/assets/') && !used.has(p) && !p.match(/\.(png|svg|woff2?)$/)) await cache.delete(req);
    }
}

async function cacheFirst(name, req) {
    const cache = await caches.open(name);
    const hit = await cache.match(req);
    if (hit) return hit;
    const r = await fetch(req);
    if (r.ok) cache.put(req, r.clone()).catch(() => undefined);
    return r;
}

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.origin !== location.origin) return;

    if (req.mode === 'navigate') {
        e.respondWith((async () => {
            try {
                const r = await fetch(req);
                if (r.ok && (r.headers.get('content-type') || '').includes('text/html')) e.waitUntil(saveShell(r.clone()).catch(() => undefined));
                return r;
            } catch {
                return (await caches.match('/index.html')) || new Response('Sem ligação.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
            }
        })());
        return;
    }
    if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icones/')) { e.respondWith(cacheFirst(SHELL, req)); return; }
    if (/^\/api\/(files|ficheiros)\/\d+$/.test(url.pathname)) { e.respondWith(cacheFirst(FILES, req).catch(() => new Response('', { status: 504 }))); return; }
});
