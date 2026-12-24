// server/src/server.ts — web server of the retail management app (Express + MySQL).
//
//   /api/…            → store routes (server/src/modules), each request in one MySQL transaction
//   /api/files/<id>   → photos (logo, products, users)
//   /api/backup       → backup (.sql) — administrator only
//   everything else   → React client (dist/ folder); unknown paths open index.html
//
// Commands:  node dist-server/server.cjs              → start
//            node dist-server/server.cjs --create-db   → creates the database (if missing) and the tables, then exits
//            node dist-server/server.cjs --migrate     → creates/updates the tables, then exits
import { config, production } from './config/env';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import { open, writeBackup, createDatabase, close, q1, run } from './db/database';
import { COOKIE, INACTIVITY_MIN, sessionFromToken, handleRequest, type Origin } from './http/router';
import { withConnection } from './db/database';
import './modules';

const UI_FOLDER = [path.resolve(__dirname, '../dist'), path.resolve(process.cwd(), 'dist')].find((p) => fs.existsSync(path.join(p, 'index.html')));

// ---------------------------------------------------------------- cookies and request origin
function readCookie(req: Request, name: string): string | null {
    for (const part of (req.headers.cookie || '').split(';')) {
        const i = part.indexOf('=');
        if (i > 0 && part.slice(0, i).trim() === name) {
            const v = part.slice(i + 1).trim();
            return /^[\w-]{20,100}$/.test(v) ? v : null;
        }
    }
    return null;
}

const origin = (req: Request): Origin => ({
    token: readCookie(req, COOKIE),
    ip: req.ip || '',
    device: String(req.headers['user-agent'] || ''),
});

const safe = (req: Request) => (config.secureCookie === 'auto' ? req.secure : config.secureCookie === 'true');

function setCookie(req: Request, res: Response, token: string | null) {
    const parts = [
        `${COOKIE}=${token ?? ''}`, 'Path=/', 'HttpOnly', 'SameSite=Strict',
        token ? `Max-Age=${Math.max(INACTIVITY_MIN, 24 * 60) * 60}` : 'Max-Age=0',
    ];
    if (safe(req)) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
}

// ---------------------------------------------------------------- rate limit (sign-in and store creation)
const attempts = new Map<string, { n: number; since: number }>();
function limit(max: number, windowMin: number) {
    return (req: Request, res: Response, next: NextFunction) => {
        const key = `${req.path}:${req.ip}`;
        const now = Date.now();
        const t = attempts.get(key);
        if (!t || now - t.since > windowMin * 60_000) attempts.set(key, { n: 1, since: now });
        else if (++t.n > max) { res.status(429).json({ error: 'Demasiados pedidos. Espere alguns minutos e tente de novo.' }); return; }
        next();
    };
}
setInterval(() => { const now = Date.now(); for (const [k, t] of attempts) if (now - t.since > 60 * 60_000) attempts.delete(k); }, 10 * 60_000).unref();

// ---------------------------------------------------------------- application
function createApp() {
    const app = express();
    app.disable('x-powered-by');
    const proxy = config.trustProxy;
    app.set('trust proxy', proxy === 'true' ? true : proxy === 'false' ? false : /^\d+$/.test(proxy) ? Number(proxy) : proxy);
    app.use(compression());

    // security headers
    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Referrer-Policy', 'same-origin');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
        res.setHeader('Content-Security-Policy',
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; " +
            "connect-src 'self'; frame-src 'self' about: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'");
        if (safe(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
        next();
    });

    // /api: never cache; writing requests only from the site itself (CSRF protection)
    app.use('/api', (req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            const site = req.headers['sec-fetch-site'];
            if ((site && site !== 'same-origin' && site !== 'none') || req.headers['x-requested-with'] !== 'fetch') {
                res.status(403).json({ error: 'Pedido recusado.' });
                return;
            }
        }
        next();
    });
    app.use('/api', express.json({ limit: '2mb' }));

    app.use('/api/auth/login', limit(30, 15));
    app.use('/api/auth/register', limit(10, 60));

    // service worker (dist/sw.js): keeps a copy of the interface so the point of sale opens without connection.
    // Never cached by the browser, so a new version is picked up straight away.
    app.get('/sw.js', (_req, res) => {
        const file = UI_FOLDER && path.join(UI_FOLDER, 'sw.js');
        if (!file || !fs.existsSync(file)) { res.status(404).end(); return; }
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Service-Worker-Allowed', '/');
        res.sendFile(file);
    });

    // photos: the logo is visible on the sign-in screen; the others need a session
    app.get(['/api/files/:id', '/api/ficheiros/:id'], async (req, res, next) => {
        try {
            if (!/^\d{1,10}$/.test(String(req.params.id))) { res.status(404).end(); return; }
            const id = Number(req.params.id);
            const f = await withConnection(false, () => q1<{ mime: string; data: Buffer; company_id: number; logo: string | null }>(
                `SELECT f.mime, f.data, f.company_id, JSON_UNQUOTE(JSON_EXTRACT(e.config, '$.receipt.icon')) AS logo
                 FROM files f JOIN companies e ON e.id = f.company_id WHERE f.id = ?`, id));
            if (!f) { res.status(404).end(); return; }
            if (f.logo !== `img:${id}`) {
                const s = await sessionFromToken(origin(req));
                if (!s || s.companyId !== f.company_id) { res.status(401).end(); return; }
            }
            res.setHeader('Content-Type', f.mime);
            res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
            res.send(Buffer.from(f.data));
        } catch (e) { next(e); }
    });

    // backup: .sql file with the whole database (administrator only)
    app.get('/api/backup', async (req, res, next) => {
        try {
            const s = await sessionFromToken(origin(req));
            if (!s) { res.status(401).json({ error: 'Sessão terminada. Entre novamente.' }); return; }
            if (s.role !== 'admin') { res.status(403).json({ error: 'Só o administrador pode fazer a cópia de segurança.' }); return; }
            const d = new Date();
            const name = `gestao-copia-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.sql`;
            res.setHeader('Content-Type', 'application/sql; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
            await writeBackup((t) => res.write(t));
            res.end();
        } catch (e) { next(e); }
    });

    // every other /api route
    app.use('/api', async (req, res) => {
        const r = await handleRequest(req.method, req.originalUrl, req.body, origin(req));
        if (r.newToken) setCookie(req, res, r.newToken);
        else if (r.clearCookie) setCookie(req, res, null);
        res.status(r.status).json(r.body === undefined ? {} : r.body);
    });

    // client (React)
    if (UI_FOLDER) {
        app.use('/assets', express.static(path.join(UI_FOLDER, 'assets'), { immutable: true, maxAge: '365d', index: false }));
        app.use(express.static(UI_FOLDER, { index: false, maxAge: '1h' }));
        const index = path.join(UI_FOLDER, 'index.html');
        app.use((req, res, next) => {
            if (req.method !== 'GET' && req.method !== 'HEAD') { next(); return; }
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(index);
        });
    } else {
        app.get('/', (_req, res) => { res.type('text').send('Interface não compilada: corra "npm run build" (ou use "npm run dev").'); });
    }

    // unexpected errors (invalid JSON, body too large…)
    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
        if (err?.type === 'entity.too.large') { res.status(413).json({ error: 'O pedido é demasiado grande.' }); return; }
        if (err?.type === 'entity.parse.failed') { res.status(400).json({ error: 'Pedido inválido.' }); return; }
        console.error(err);
        if (!res.headersSent) res.status(500).json({ error: 'Erro interno do servidor.' });
        else res.end();
    });
    return app;
}

/** Opens the address in the computer's browser (npm start on the shop computer). Never on a host (OPEN_BROWSER=false). */
function openBrowser(url: string) {
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] as const
        : process.platform === 'darwin' ? ['open', [url]] as const : ['xdg-open', [url]] as const;
    try {
        const p = spawn(cmd[0], [...cmd[1]], { stdio: 'ignore', detached: true, windowsHide: true });
        p.on('error', () => undefined);
        p.unref();
    } catch { /* no browser (server without a screen) */ }
}

// ---------------------------------------------------------------- startup
async function start() {
    const args = process.argv.slice(2);
    if (args.includes('--create-db')) {
        await createDatabase();
        console.log(`[db] database "${config.db.name}" ready.`);
    }
    await open();
    console.log(`[db] connected to ${config.db.socket || `${config.db.host}:${config.db.port}`} / ${config.db.name}`);
    if (args.includes('--create-db') || args.includes('--migrate')) {
        console.log('[db] tables up to date.');
        await close();
        return;
    }
    if (config.endSessionsOnStart) {
        const { changes } = await run('DELETE FROM sessions');
        if (changes) console.log(`[sessions] ${changes} previous session(s) ended: users must sign in again.`);
    }
    const app = createApp();
    const server = app.listen(config.port, config.host, () => {
        // 127.0.0.1 and not "localhost": another program on the same port over IPv6 would answer "localhost" instead of this one
        const url = `http://127.0.0.1:${config.port}`;
        console.log(`Retail management (web) running on ${url}  ·  time zone ${config.timezone}${production ? '' : '  ·  development'}`);
        if (!UI_FOLDER) console.log('Warning: the client is not built (npm run build).');
        else if (config.openBrowser) openBrowser(url);
    });
    const stop = () => {
        console.log('Stopping…');
        server.close(() => { void close().then(() => process.exit(0)); });
        setTimeout(() => process.exit(0), 8000).unref();
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
}

start().catch((e) => {
    const code = e?.code ? ` (${e.code})` : '';
    console.error(`Could not start${code}: ${e?.message || e}`);
    if (e?.code === 'ER_BAD_DB_ERROR') console.error(`Database "${config.db.name}" does not exist. Create it in the hosting panel or run: npm run db:create`);
    if (e?.code === 'ER_ACCESS_DENIED_ERROR') console.error('Wrong MySQL user or password: check DB_USER and DB_PASSWORD in the .env file');
    if (e?.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED') console.error('MySQL 8 requires the public key: use DB_SSL=true or set DB_ALLOW_PUBLIC_KEY=true in the .env file');
    if (e?.code === 'ECONNREFUSED') console.error(`MySQL is not answering on ${config.db.host}:${config.db.port}: check DB_HOST, DB_PORT and that MySQL is running.`);
    process.exit(1);
});
