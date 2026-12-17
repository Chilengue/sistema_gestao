import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// Em desenvolvimento, /api vai para o servidor Express (porta do .env, 4000 por omissão)
export default defineConfig({
    plugins: [react()],
    // imports a partir de src: import { api } from '@/shared/services/api'
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
        port: 5173,
        proxy: { '/api': { target: process.env.API_URL || 'http://localhost:4000', changeOrigin: true } },
    },
});
