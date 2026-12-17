// index.ts — arranque: verifica a ligação e o utilizador da base de dados, aplica migrações e abre o servidor.
import { env, atProduction } from './config/env';
import { prepareIsolation, sequelize, checkRole } from './db/connection';
import { migrate } from './db/migrate';
import { createApp } from './app';
import { createFirstAdmin } from './modules/platform/platform.routes';

async function start() {
    const role = await checkRole().catch((e) => {
        console.error(
            `✖ Não foi possível ligar ao PostgreSQL (${e.message}).\n  Verifique DATABASE_URL no .env, ou prepare a base com: npm run create-db`,
        );
        process.exit(1);
    });
    if (role.ignoresRls) {
        const msg = `O utilizador "${role.user}" é superutilizador (ou tem BYPASSRLS).`;
        if (atProduction && !env.ALLOW_SUPERUSER) {
            console.error(`✖ ${msg} Use um utilizador próprio da aplicação (npm run create-db cria-o).`);
            process.exit(1);
        }
        console.warn(
            `  ! ${msg} Os pedidos das empresas vão correr com o papel sem privilégios "gestao_inquilino" para manter cada empresa isolada.`,
        );
    }
    await migrate();
    // garante (e confirma na base de dados) que nenhuma empresa vê os dados de outra
    const iso = await prepareIsolation().catch((e) => {
        console.error('✖ ' + e.message);
        process.exit(1);
    });
    console.log(`  ✔ isolamento entre empresas activo (${iso.mode === 'role' ? 'papel gestao_inquilino' : 'Row-Level Security'})`);
    await createFirstAdmin();
    const server = createApp().listen(env.PORT, () => {
        console.log(`✔ Servidor em http://localhost:${env.PORT}  (${env.NODE_ENV}, fuso ${env.TIME_ZONE}, BD como "${role.user}")`);
        console.log(`  Painel da plataforma: http://localhost:${env.PORT}/plataforma`);
    });
    const stop = () => server.close(() => sequelize.close().then(() => process.exit(0)));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
}

start().catch((e) => {
    console.error(e);
    process.exit(1);
});
