// db/create-db.ts — prepara o PostgreSQL instalado no computador/servidor (sem Docker).
//
//   npm run create-db
//
// Usa DATABASE_ADMIN_URL (o utilizador "postgres" da instalação) para criar:
//   • o utilizador da aplicação indicado em DATABASE_URL — SEM superpoderes (NOSUPERUSER, NOBYPASSRLS),
//     para que o isolamento por empresa (Row-Level Security) seja sempre aplicado;
//   • a base de dados, com esse utilizador como dono.
// Depois aplica as migrações. Pode correr-se várias vezes sem estragar nada.
import { Client } from 'pg';
import { env } from '../config/env';
import { migrate } from './migrate';
import { sequelize } from './connection';

const ident = (s: string) => '"' + s.replace(/"/g, '""') + '"';
const literal = (s: string) => "'" + s.replace(/'/g, "''") + "'";

export async function prepareBaseData(adminUrl: string, appUrl: string, log = console.log): Promise<void> {
    const app = new URL(appUrl);
    const user = decodeURIComponent(app.username);
    const password = decodeURIComponent(app.password);
    const base = app.pathname.replace(/^\//, '');
    if (!user || !password || !base)
        throw new Error('DATABASE_URL tem de ter utilizador, senha e base de dados: postgres://gestao_app:SENHA@localhost:5432/gestao');
    if (user === 'postgres')
        throw new Error('Não use o utilizador "postgres" na DATABASE_URL: crie um próprio para a aplicação (ex.: gestao_app).');

    const admin = new Client({ connectionString: adminUrl, ssl: env.DB_SSL ? { rejectUnauthorized: false } : undefined });
    await admin.connect();
    try {
        const exists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [user]);
        if (exists.rowCount) {
            await admin.query(`ALTER ROLE ${ident(user)} WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE PASSWORD ${literal(password)}`);
            log(`  ✔ utilizador ${user} actualizado (sem superpoderes)`);
        } else {
            await admin.query(
                `CREATE ROLE ${ident(user)} WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${literal(password)}`,
            );
            log(`  ✔ utilizador ${user} criado`);
        }
        const db = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [base]);
        if (!db.rowCount) {
            await admin.query(`CREATE DATABASE ${ident(base)} OWNER ${ident(user)} ENCODING 'UTF8' TEMPLATE template0`);
            log(`  ✔ base de dados ${base} criada`);
        } else {
            await admin.query(`ALTER DATABASE ${ident(base)} OWNER TO ${ident(user)}`);
            log(`  ✔ base de dados ${base} já existia`);
        }
    } finally {
        await admin.end();
    }
    // o esquema public tem de pertencer à aplicação (PostgreSQL 15+ já não deixa criar tabelas por omissão)
    const adminBase = new URL(adminUrl);
    adminBase.pathname = '/' + base;
    const a2 = new Client({ connectionString: adminBase.toString(), ssl: env.DB_SSL ? { rejectUnauthorized: false } : undefined });
    await a2.connect();
    try {
        await a2.query(`ALTER SCHEMA public OWNER TO ${ident(user)}`);
    } finally {
        await a2.end();
    }
}

if (require.main === module) {
    (async () => {
        if (!env.DATABASE_ADMIN_URL) {
            console.error('✖ Defina DATABASE_ADMIN_URL no .env (ex.: postgres://postgres:SENHA_DO_POSTGRES@localhost:5432/postgres)');
            process.exit(1);
        }
        console.log('A preparar o PostgreSQL…');
        await prepareBaseData(env.DATABASE_ADMIN_URL, env.DATABASE_URL);
        await migrate();
        await sequelize.close();
        console.log('Pronto. Já pode remover DATABASE_ADMIN_URL do .env (só é precisa para esta preparação).');
    })().catch((e) => {
        console.error('✖', e.message);
        process.exit(1);
    });
}
