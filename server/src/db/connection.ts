// db/conexao.ts — Sequelize (PostgreSQL) com ISOLAMENTO POR EMPRESA (multi-tenant).
//
// Cada pedido de uma empresa corre numa TRANSACÇÃO onde se faz SET LOCAL app.empresa_id.
// As políticas de Row-Level Security (migração 002) só deixam ler/gravar linhas dessa empresa,
// mesmo que uma consulta se esqueça do "WHERE empresa_id". Como é SET LOCAL, o valor desaparece
// sozinho no COMMIT/ROLLBACK: nunca passa para outro pedido.
// Graças ao CLS, os modelos Sequelize e as consultas SQL dentro do contexto usam essa transacção sem
// ser preciso passá-la à mão.
import { QueryTypes, Transaction } from 'sequelize';
import { space, sequelize } from '../config/database';

export { sequelize };

/** Interface simples para SQL dentro de transacções: c.query(sql, [params]) → { rows }. */
export interface Tx {
    query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>;
}

async function sql<T>(text: string, params: unknown[] = []): Promise<T[]> {
    return sequelize.query(text, { bind: params.length ? (params as any[]) : undefined, type: QueryTypes.SELECT, raw: true }) as Promise<
        T[]
    >;
}

const tx: Tx = {
    async query<T>(text: string, params: unknown[] = []) {
        const rows = await sql<T>(text, params);
        return { rows, rowCount: rows.length };
    },
};

/** SQL directo (relatórios, painel, bloqueios FOR UPDATE). O 3º parâmetro existe só por compatibilidade. */
export const query = <T = any>(text: string, params: unknown[] = [], _c?: Tx) => sql<T>(text, params);
export const um = async <T = any>(text: string, params: unknown[] = [], _c?: Tx): Promise<T | null> =>
    (await sql<T>(text, params))[0] ?? null;

const transactionCurrent = (): Transaction | undefined => space.get('transaction') || undefined;

// ---------------------------------------------------------------- garantia do isolamento
// Se a aplicação estiver ligada com um utilizador que IGNORA o Row-Level Security (o "postgres", superutilizador,
// ou um papel com BYPASSRLS), as políticas não se aplicam e uma empresa via os dados das outras.
// Para isso nunca acontecer, cada pedido de empresa troca (SET LOCAL ROLE) para um papel sem privilégios
// especiais, "gestao_inquilino", a quem o RLS se aplica SEMPRE. O papel é criado no arranque.
export const ROLE_TENANT = 'gestao_inquilino';
let swapRole = false;

/**
 * Prepara o papel sem privilégios e confirma, na própria base de dados, que o RLS se aplica aos pedidos das empresas.
 * Corre no arranque, DEPOIS das migrações (para dar acesso às tabelas novas). Lança erro se não conseguir garantir o isolamento.
 */
export async function prepareIsolation(): Promise<{ user: string; mode: 'directo' | 'role' }> {
    const role = await checkRole();
    swapRole = false;
    if (role.ignoresRls) {
        try {
            await sequelize.transaction({ transaction: undefined }, async () => {
                await sql(`DO $$ BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROLE_TENANT}') THEN
                        CREATE ROLE ${ROLE_TENANT} NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
                    END IF; END $$`);
                await sql(`ALTER ROLE ${ROLE_TENANT} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
                await sql(`GRANT USAGE ON SCHEMA public TO ${ROLE_TENANT}`);
                await sql(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${ROLE_TENANT}`);
                await sql(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${ROLE_TENANT}`);
                await sql(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${ROLE_TENANT}`);
                await sql(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${ROLE_TENANT}`);
                await sql(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${ROLE_TENANT}`);
                // um papel com BYPASSRLS mas sem superpoderes só pode trocar para papéis de que é membro
                await sql(`DO $$ BEGIN
                    IF NOT pg_has_role(current_user, '${ROLE_TENANT}', 'MEMBER') THEN EXECUTE format('GRANT ${ROLE_TENANT} TO %I', current_user); END IF;
                    END $$`);
            });
        } catch (e) {
            throw new Error(
                `O utilizador "${role.user}" ignora o isolamento entre empresas e não foi possível criar o papel "${ROLE_TENANT}" ` +
                    `(${(e as Error).message}). Use um utilizador próprio da aplicação: corra "npm run create-db".`,
            );
        }
        swapRole = true;
    }
    // prova real: dentro do contexto de uma empresa o PostgreSQL TEM de aplicar o RLS
    const [r] = await withContext(-1, false, () =>
        sql<{ active: boolean; role: string }>(`SELECT row_security_active('companies') AS active, current_user AS role`),
    );
    if (!r?.active) {
        swapRole = false;
        throw new Error(
            `O isolamento entre empresas (Row-Level Security) NÃO está activo para "${r?.role}". O servidor não arranca para não misturar dados.`,
        );
    }
    return { user: role.user, mode: swapRole ? 'role' : 'directo' };
}

async function withContext<T>(company: number | null, platform: boolean, fn: () => Promise<T>): Promise<T> {
    // transacção independente (não reaproveita a de fora): cada contexto tem a sua marca
    return sequelize.transaction({ transaction: undefined }, async () => {
        await sql(`SELECT set_config('app.empresa_id', $1, true), set_config('app.plataforma', $2, true)`, [
            company ? String(company) : '',
            platform ? 'on' : '',
        ]);
        // pedidos de empresa: papel sem privilégios (o RLS aplica-se mesmo que a ligação seja de superutilizador)
        if (swapRole && !platform) await sequelize.query(`SET LOCAL ROLE ${ROLE_TENANT}`, { raw: true });
        return fn();
    });
}

/** Operações de uma empresa: o PostgreSQL só mostra os dados dela. */
export const withCompany = <T>(companyId: number, fn: () => Promise<T>) => withContext(companyId, false, fn);

/** Operações da plataforma (login, registo, painel administrativo): vê todas as empresas. */
export const withPlatform = <T>(fn: () => Promise<T>) => withContext(null, true, fn);

/** Tudo-ou-nada dentro do pedido: SAVEPOINT na transacção do contexto (ou transacção nova fora dele). */
export async function transaction<T>(fn: (c: Tx) => Promise<T>): Promise<T> {
    return sequelize.transaction({ transaction: transactionCurrent() }, () => fn(tx));
}

/** Próximo número de documento por empresa (vendas, orçamentos…), sem buracos nem repetições. */
export async function nextNumber(c: Tx, companyId: number, type: string): Promise<number> {
    const { rows } = await c.query<{ last: number }>(
        `INSERT INTO counters (company_id, type, last) VALUES ($1, $2, 1)
         ON CONFLICT (company_id, type) DO UPDATE SET last = counters.last + 1 RETURNING last`,
        [companyId, type],
    );
    return rows[0].last;
}

/** Verifica se a ligação está sujeita ao RLS (não é superutilizador nem tem BYPASSRLS). */
export async function checkRole(): Promise<{ user: string; ignoresRls: boolean }> {
    const [r] = await sql<{ u: string; s: boolean; b: boolean }>(
        `SELECT current_user AS u, rolsuper AS s, rolbypassrls AS b FROM pg_roles WHERE rolname = current_user`,
    );
    return { user: r.u, ignoresRls: r.s || r.b };
}

/** Executa um ficheiro SQL inteiro (migrações) numa transacção com acesso de plataforma. */
export async function runFile(text: string) {
    await sequelize.transaction({ transaction: undefined }, async () => {
        await sql(`SELECT set_config('app.plataforma', 'on', true)`);
        await sequelize.query(text, { raw: true });
    });
}
