// config/database.ts — ligação Sequelize ao PostgreSQL (uma única instância para toda a aplicação).
// O isolamento por empresa (RLS, transacções por pedido) vive em db/conexao.ts, que usa esta instância.
import cls from 'cls-hooked';
import pg from 'pg';
import { DataTypes, Sequelize } from 'sequelize';
import { env } from './env';

/** Namespace CLS: os modelos e consultas dentro de uma transacção usam-na sem ser preciso passá-la à mão. */
export const space = cls.createNamespace('gestao-web');
Sequelize.useCLS(space);

// NUMERIC e BIGINT (COUNT) como número; DATE como 'AAAA-MM-DD'.
// O Sequelize tem os seus próprios conversores (devolvia NUMERIC como texto): ajustam-se antes de criar a ligação.
const pgTypes = (DataTypes as any).postgres;
pgTypes.DECIMAL.parse = (v: string) => (v === null ? null : parseFloat(v));
pgTypes.BIGINT.parse = (v: string) => (v === null ? null : parseInt(v, 10));
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
pg.types.setTypeParser(1082, (v) => v);

export const sequelize = new Sequelize(env.DATABASE_URL, {
    dialect: 'postgres',
    dialectModule: pg,
    logging: false,
    timezone: env.TIME_ZONE,
    pool: { max: 15, min: 0, idle: 10_000, acquire: 30_000 },
    dialectOptions: env.DB_SSL ? { ssl: { require: true, rejectUnauthorized: false } } : {},
    define: { timestamps: false, freezeTableName: true },
});
