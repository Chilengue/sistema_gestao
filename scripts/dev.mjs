// scripts/dev.mjs — development: server (rebuilt and restarted on save) + Vite client with hot reload.
// Open http://localhost:5174 (Vite proxies /api to the server on PORT, default 3000).
import { context } from 'esbuild';
import { spawn } from 'node:child_process';
import { options } from './build-server.mjs';

let server = null;
const restart = () => {
    if (server) server.kill();
    server = spawn(process.execPath, ['dist-server/server.cjs'], { stdio: 'inherit' });
};

const ctx = await context({
    ...options,
    logLevel: 'warning',
    plugins: [{ name: 'restart', setup(b) { b.onEnd((r) => { if (!r.errors.length) restart(); }); } }],
});
await ctx.watch();

const vite = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite'], { stdio: 'inherit', shell: process.platform === 'win32' });
const stop = () => { server?.kill(); vite.kill(); void ctx.dispose(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
