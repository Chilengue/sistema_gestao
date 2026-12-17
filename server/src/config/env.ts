// config/env.ts — lê e valida as variáveis do ficheiro .env (falha logo no arranque se faltar alguma).
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// .env na raiz do projecto (gestao-web/.env) ou na pasta server/
dotenv.config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

// .env antigos (nomes em português) continuam a funcionar: cada chave antiga vale como a nova, se a nova não existir.
const OLD_KEYS: Record<string, string> = {
    PORTA: 'PORT',
    ORIGEM_WEB: 'WEB_ORIGIN',
    JWT_SEGREDO: 'JWT_SECRET',
    JWT_VALIDADE: 'JWT_EXPIRES_IN',
    SESSAO_TERMINA_AO_REINICIAR: 'SESSION_ENDS_ON_RESTART',
    SESSAO_INATIVIDADE_MIN: 'SESSION_INACTIVITY_MIN',
    FUSO_HORARIO: 'TIME_ZONE',
    MOEDA: 'CURRENCY',
    COOKIE_SEGURO: 'SECURE_COOKIE',
    PERMITIR_SUPERUTILIZADOR: 'ALLOW_SUPERUSER',
    PLATAFORMA_EMAIL: 'PLATFORM_EMAIL',
    PLATAFORMA_SENHA: 'PLATFORM_PASSWORD',
    JWT_SEGREDO_PLATAFORMA: 'PLATFORM_JWT_SECRET',
    REGISTO_PUBLICO: 'PUBLIC_SIGNUP',
    LICENCA_TESTE_DIAS: 'TRIAL_LICENSE_DAYS',
    LOGIN_MAX_TENTATIVAS: 'LOGIN_MAX_ATTEMPTS',
    LOG_PEDIDOS: 'LOG_REQUESTS',
};
const oldUsed: string[] = [];
for (const [old, key] of Object.entries(OLD_KEYS)) {
    if (process.env[old] !== undefined && process.env[key] === undefined) {
        process.env[key] = process.env[old];
        oldUsed.push(`${old} → ${key}`);
    }
}
if (oldUsed.length) console.warn(`  ! O .env usa nomes antigos (funcionam, mas mude quando puder): ${oldUsed.join(', ')}`);

const schema = z.object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL é obrigatório (ex.: postgres://utilizador:senha@localhost:5432/gestao)'),
    DB_SSL: z
        .enum(['true', 'false'])
        .default('false')
        .transform((v) => v === 'true'),
    JWT_SECRET: z.string().min(32, 'JWT_SECRET deve ter pelo menos 32 caracteres'),
    JWT_EXPIRES_IN: z.string().default('12h'),
    // Minutos sem actividade até a sessão terminar e pedir login de novo
    // true = reiniciar o servidor termina todas as sessões (todos voltam ao login)
    SESSION_ENDS_ON_RESTART: z
        .enum(['true', 'false'])
        .default('true')
        .transform((v) => v === 'true'),
    SESSION_INACTIVITY_MIN: z.coerce.number().int().min(1).max(1440).default(30),
    TIME_ZONE: z.string().default('Africa/Maputo'),
    WEB_ORIGIN: z.string().default('http://localhost:5173'),
    CURRENCY: z.string().default('MZN'),
    // cookie só por HTTPS? auto = sim em produção. Use false numa rede local sem HTTPS (http://192.168.x.x).
    SECURE_COOKIE: z.enum(['auto', 'true', 'false']).default('auto'),
    // Só para "npm run create-db": ligação de administrador do PostgreSQL (ex.: utilizador postgres).
    DATABASE_ADMIN_URL: z.string().optional(),
    // A aplicação recusa arrancar ligada como superutilizador (o isolamento por empresa deixava de funcionar).
    ALLOW_SUPERUSER: z
        .enum(['true', 'false'])
        .default('false')
        .transform((v) => v === 'true'),
    // Primeiro administrador da plataforma (criado no arranque se ainda não houver nenhum).
    PLATFORM_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.email('PLATFORM_EMAIL inválido').optional()),
    PLATFORM_PASSWORD: z.preprocess(
        (v) => (v === '' ? undefined : v),
        z.string().min(10, 'PLATFORM_PASSWORD: mínimo 10 caracteres').optional(),
    ),
    // Sessões do painel da plataforma (por omissão igual a JWT_SECRET, mas com outra "audiência")
    PLATFORM_JWT_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(32).optional()),
    // Tentativas de login falhadas antes de bloquear o email durante 15 minutos
    // false = só o painel da plataforma cria empresas (o botão "Criar acesso de empresa" desaparece)
    PUBLIC_SIGNUP: z
        .enum(['true', 'false'])
        .default('true')
        .transform((v) => v === 'true'),
    // Dias de licença de teste para empresas criadas pelo registo público (0 = sem prazo)
    TRIAL_LICENSE_DAYS: z.coerce.number().int().min(0).max(3650).default(0),
    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(50).default(5),
});

const r = schema.safeParse(process.env);
if (!r.success) {
    console.error('\n✖ Configuração inválida no .env:');
    for (const i of r.error.issues) console.error(`  - ${i.path.join('.')}: ${i.message}`);
    console.error('  Copie .env.example para .env e preencha os valores.\n');
    process.exit(1);
}

export const env = r.data;
export const atProduction = env.NODE_ENV === 'production';
export const secureCookie = env.SECURE_COOKIE === 'auto' ? atProduction : env.SECURE_COOKIE === 'true';
