// db/migrate.ts — aplica, por ordem, os ficheiros db/migrations/NNN_*.sql ainda não aplicados.
// Uso: npm run migrate   (também corre automaticamente no arranque do servidor)
import fs from 'node:fs';
import path from 'node:path';
import { query, runFile, sequelize } from './connection';

const FOLDER = path.resolve(__dirname, 'migrations');

export async function migrate(log = true): Promise<void> {
    // the control table used to be "schema_migracoes (versao, aplicada_em)": renamed once, so no migration runs twice
    await sequelize.query(`DO $$ BEGIN
        IF to_regclass('public.schema_migracoes') IS NOT NULL AND to_regclass('public.schema_migrations') IS NULL THEN
            ALTER TABLE schema_migracoes RENAME TO schema_migrations;
            ALTER TABLE schema_migrations RENAME COLUMN versao TO version;
            ALTER TABLE schema_migrations RENAME COLUMN aplicada_em TO applied_at;
            ALTER TABLE schema_migrations RENAME CONSTRAINT schema_migracoes_pkey TO schema_migrations_pkey;
        END IF;
    END $$`);
    await sequelize.query(
        `CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    );
    const made_ones = new Set((await query<{ version: string }>('SELECT version FROM schema_migrations')).map((r) => r.version));
    const files = fs
        .readdirSync(FOLDER)
        .filter((f) => /^\d+_.+\.sql$/.test(f))
        .sort();
    for (const f of files) {
        if (made_ones.has(f)) continue;
        const sql = fs.readFileSync(path.join(FOLDER, f), 'utf8');
        try {
            // a migração e o registo dela na mesma transacção: ou fica tudo, ou nada
            await runFile(sql + `\n;INSERT INTO schema_migrations (version) VALUES ('${f.replace(/'/g, "''")}');`);
            if (log) console.log(`  ✔ migração aplicada: ${f}`);
        } catch (e) {
            throw new Error(`Falhou a migração ${f}: ${(e as Error).message}`);
        }
    }
}

if (require.main === module) {
    migrate()
        .then(() => {
            console.log('Base de dados actualizada.');
            return sequelize.close();
        })
        .catch((e) => {
            console.error(e.message);
            process.exit(1);
        });
}
