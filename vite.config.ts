import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// React client. In production it is served by the Express server from dist/.
// In development (npm run dev) Vite runs on port 5174 and proxies /api to the server (PORT, default 3000).
const API = `http://localhost:${process.env.PORT || 3000}`;

export default defineConfig({
    root: 'client',
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('./client/src', import.meta.url)) } },
    base: '/',
    build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
    server: { port: 5174, strictPort: true, proxy: { '/api': { target: API, changeOrigin: false } } },
});
