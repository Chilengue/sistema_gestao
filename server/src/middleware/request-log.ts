// middleware/registo.ts — mostra no console do servidor o que cada pessoa faz no sistema.
//
//   08:31:05  ✔ 200  PUT  /api/conta/foto            Foto do utilizador        Mickel Auto (admin) · empresa 3 · 192.168.1.20 · 45 ms
//
// Por omissão mostra só o que ALTERA dados (POST, PUT, PATCH, DELETE) e os erros.
// Para ver também as consultas (GET), ponha LOG_REQUESTS=todos no .env; LOG_REQUESTS=nao desliga.
// Nunca mostra o conteúdo dos pedidos (palavras-passe, fotos…).
import type { RequestHandler } from 'express';
import { ipFrom } from './auth';

const MODE = (process.env.LOG_REQUESTS || 'alteracoes').toLowerCase();

/** Nome amigável da acção (o primeiro padrão que servir). */
const ACTIONS: [RegExp, string][] = [
    [/^POST \/api\/auth\/login/, 'Entrada no sistema'],
    [/^POST \/api\/auth\/logout/, 'Saída do sistema'],
    [/^POST \/api\/auth\/register/, 'Empresa registada'],
    [/^POST \/api\/sales\/\d+\/cancel/, 'Venda cancelada'],
    [/^POST \/api\/sales$/, 'Venda registada'],
    [/^POST \/api\/quotes\/\d+\/cancel/, 'Cotação cancelada'],
    [/^POST \/api\/quotes$/, 'Cotação guardada'],
    [/^POST \/api\/reservations/, 'Reserva'],
    [/^POST \/api\/cash-register\/open/, 'Caixa aberto'],
    [/^POST \/api\/cash-register\/close/, 'Caixa fechado'],
    [/^POST \/api\/cash-register\/(withdrawal|deposit)/, 'Movimento de caixa'],
    [/^POST \/api\/products\/import/, 'Produtos por Excel'],
    [/^(POST|PUT|PATCH) \/api\/products/, 'Produto alterado'],
    [/^(POST|PUT|DELETE) \/api\/categories/, 'Categoria alterada'],
    [/^(POST|PUT|PATCH) \/api\/customers/, 'Cliente alterado'],
    [/^(POST|PUT|PATCH) \/api\/suppliers/, 'Fornecedor alterado'],
    [/^(POST|PUT) \/api\/stock/, 'Stock alterado'],
    [/^(POST|PUT) \/api\/purchases/, 'Compra'],
    [/^(POST|PUT) \/api\/finance/, 'Financeiro'],
    [/^PUT \/api\/company\/receipt/, 'Definições do recibo'],
    [/^PUT \/api\/company\/colors/, 'Cores'],
    [/^PUT \/api\/company\/config/, 'Regras de venda'],
    [/^PUT \/api\/company$/, 'Dados da empresa'],
    [/^(POST|PUT) \/api\/users/, 'Utilizador alterado'],
    [/^PUT \/api\/account\/photo/, 'Foto do utilizador'],
    [/^PUT \/api\/account\/location/, 'Localização'],
    [/^POST \/api\/access-logs\/\d+\/terminate/, 'Sessão terminada'],
    [/^POST \/api\/files/, 'Foto carregada'],
    [/^(POST|PUT|PATCH) \/api\/restaurant/, 'Pedido / restaurante'],
    [/^\w+ \/api\/platform/, 'Painel da plataforma'],
];

const color = (n: number, t: string) => (process.stdout.isTTY ? `\x1b[${n}m${t}\x1b[0m` : t);

export const registerOrders: RequestHandler = (req, res, next) => {
    if (MODE === 'not' || !req.path.startsWith('/api/')) return next();
    const home = process.hrtime.bigint();
    res.on('finish', () => {
        const change = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
        const error = res.statusCode >= 400;
        if (!change && !error && MODE !== 'todos') return;
        const caminho = req.originalUrl.split('?')[0];
        const key = `${req.method} ${caminho}`;
        const action = ACTIONS.find(([re]) => re.test(key))?.[1] || '';
        const ms = Number(process.hrtime.bigint() - home) / 1e6;
        const s = req.session;
        const code = typeof req.body?.user === 'string' ? req.body.user.slice(0, 20).toUpperCase() : ''; // ao entrar (nunca a senha)
        const who = s
            ? `${s.name} (${s.role}) · empresa ${s.eid}`
            : req.platform
              ? `plataforma: ${req.platform.name}`
              : code
                ? `utilizador ${code}`
                : 'sem sessão';
        const hour = new Date().toLocaleTimeString('pt-PT', { hour12: false });
        const status = error ? color(31, `✖ ${res.statusCode}`) : color(32, `✔ ${res.statusCode}`);
        console.log(
            `${color(90, hour)}  ${status}  ${req.method.padEnd(6)} ${caminho.padEnd(32)} ${color(36, action.padEnd(22))} ${who} · ${ipFrom(req)} · ${ms.toFixed(0)} ms`,
        );
    });
    next();
};
