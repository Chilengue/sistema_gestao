// server/src/config/env.ts — configuration read from environment variables
// (a .env file next to package.json, or the hosting panel). Every variable is documented in .env.example.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// .env next to package.json (works with "npm start" and with a server started by the hosting panel)
for (const f of [path.resolve(process.cwd(), '.env'), path.resolve(__dirname, '../.env')]) {
    if (fs.existsSync(f)) { dotenv.config({ path: f, quiet: true } as dotenv.DotenvConfigOptions); break; }
}

const text = (k: string, d = '') => (process.env[k] ?? d).trim();
const number = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && process.env[k] !== '' ? n : d; };
const boolean = (k: string, d: boolean) => { const v = text(k).toLowerCase(); return v ? ['1', 'true', 'yes', 'on'].includes(v) : d; };
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];

export const production = text('NODE_ENV') === 'production';

export const config = {
    port: number('PORT', 3000),
    host: text('HOST', '0.0.0.0'),
    /** Store time zone: defines the "day" of sales, reports and cash register closing. */
    timezone: text('TIMEZONE', 'Africa/Maputo'),
    /** Behind a proxy (Nginx, Apache, cPanel/Passenger, Cloudflare): number of proxies or "true". */
    trustProxy: text('TRUST_PROXY', '1'),
    /** HTTPS-only cookie. "auto" follows the request (https → secure). */
    secureCookie: text('COOKIE_SECURE', 'auto') as 'auto' | 'true' | 'false',
    /** Sign-in screen lists the users (like the desktop app). Off by default on the Internet. */
    loginUsersList: boolean('LOGIN_SHOW_USERS', false),
    /** Minutes without activity before the session ends. */
    inactivityMin: Math.max(5, number('SESSION_IDLE_MINUTES', 30)),
    /** On server start every session ends (everyone signs in again with their password). */
    endSessionsOnStart: boolean('SESSION_END_ON_RESTART', true),
    /**
     * Cash drawer plugged into the receipt printer, on the computer where this server runs (optional).
     * Path the server writes the "open drawer" command (ESC/POS) to, on every sale:
     *   Windows: the shared printer, e.g. \\localhost\POS80   ·   Linux: /dev/usb/lp0
     */
    drawerDevice: text('DRAWER_DEVICE'),
    /** npm start opens the browser on this computer. Default: yes, except NODE_ENV=production (a server on the Internet has no screen). */
    openBrowser: boolean('OPEN_BROWSER', text('NODE_ENV') !== 'production'),
    db: {
        host: text('DB_HOST', '127.0.0.1'),
        port: number('DB_PORT', 3306),
        username: text('DB_USER', 'root'),
        password: process.env.DB_PASSWORD ?? '',
        name: text('DB_NAME', 'retail_management'),
        /** Unix socket (some shared hosts): when set, host/port are ignored. */
        socket: text('DB_SOCKET'),
        connections: Math.max(2, number('DB_CONNECTIONS', 10)),
        /** TLS for managed databases (Aiven, Azure, AWS RDS, PlanetScale…). */
        ssl: boolean('DB_SSL', false),
        sslRejectUnauthorized: boolean('DB_SSL_VERIFY', true),
        /** MySQL 8 without TLS (caching_sha2_password): ask the server for its public key. Default: local connections only. */
        publicKey: boolean('DB_ALLOW_PUBLIC_KEY', LOCAL_HOSTS.includes(text('DB_HOST', '127.0.0.1')) || !!text('DB_SOCKET')),
    },
};

// the time zone affects every Node date (local day, start of month…): set it before any computation
process.env.TZ = config.timezone;
