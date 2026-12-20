// app.ts — aplicação Express: segurança, JSON, rotas da API e (em produção) a interface web compilada.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { env, atProduction } from './config/env';
import { caminhoNewOne } from './routes/legacy-routes';
import { handleErrors } from './middleware/errors';
import { registerOrders } from './middleware/request-log';
import routes from './routes';

export function createApp() {
    const app = express();
    app.set('trust proxy', 1);
    app.use(
        helmet({
            contentSecurityPolicy: {
                useDefaults: true,
                directives: {
                    'default-src': ["'self'"],
                    'script-src': ["'self'"],
                    'style-src': ["'self'", "'unsafe-inline'"],
                    'img-src': ["'self'", 'data:', 'blob:'],
                    'connect-src': ["'self'"],
                    'frame-ancestors': ["'none'"],
                    'upgrade-insecure-requests': atProduction && env.SECURE_COOKIE !== 'false' ? [] : null,
                },
            },
            crossOriginEmbedderPolicy: false,
        }),
    );
    app.use(cors({ origin: env.WEB_ORIGIN.split(',').map((o) => o.trim()), credentials: true }));
    app.use('/api/products/import', express.json({ limit: '5mb' })); // até 2000 produtos do Excel
    app.use(express.json({ limit: '1mb' }));
    app.use(cookieParser());
    app.use(registerOrders); // console: quem fez o quê (só alterações e erros; LOG_REQUESTS=todos mostra tudo)
    // a API nunca deve ficar em cache (dados de empresas diferentes no mesmo computador)
    app.use('/api', (_req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    // endereços antigos em português (/api/vendas → /api/sales): continuam a funcionar
    app.use('/api', (req, _res, next) => {
        const i = req.url.indexOf('?');
        const caminho = i < 0 ? req.url : req.url.slice(0, i);
        const new_one = caminhoNewOne(caminho);
        if (new_one !== caminho) req.url = new_one + (i < 0 ? '' : req.url.slice(i));
        next();
    });

    // todas as rotas da API: routes/index.ts
    app.use('/api', routes);

    // interface React compilada (client/dist) servida pelo mesmo servidor em produção
    const web = path.resolve(__dirname, '../../client/dist');
    if (fs.existsSync(web)) {
        app.use(
            express.static(web, {
                index: false,
                maxAge: '1h',
                // aplicação instalável (PWA): o service worker e o manifesto têm de ser sempre os mais recentes
                setHeaders: (res, file) => {
                    if (/(sw\.js|manifest\.webmanifest)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
                },
            }),
        );
        app.get(/^\/(?!api\/).*/, (_req, res) => {
            res.sendFile(path.join(web, 'index.html'));
        });
    }

    app.use(handleErrors);
    return app;
}
