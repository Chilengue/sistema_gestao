// server/src/db/database.ts — MySQL / MariaDB database (mysql2), same interface as the desktop version (SQLite):
//
// await q(sql, ...p)   → every row                await q1(sql, ...p) → the first row (or null)
// await run(sql, ...p) → { changes, id }          await insert(table, data) → id
// await transaction(fn) → all-or-nothing (nested transactions use SAVEPOINT)
//
// Each HTTP request runs on a single connection (kept in the request's async context) and a single transaction:
// either everything is saved or nothing is. Requests that write run one at a time (GET_LOCK), like the desktop app,
// so stock, document numbers and the cash register never collide — even with several server processes.
//
// SQL helpers available to the modules:
//   - local_day(col) / local_month(col) → day/month in the store time zone (TIMEZONE), from dates stored in UTC
//   - LOWER(x) is plain MySQL
//   - ?1, ?2… → numbered parameters (reports)
//   - 0/1 booleans come back as true/false; JSON columns come back as objects; dates/times come back as ISO UTC text
import mysql, { type Pool, type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from '../config/env';
import { MIGRATIONS } from './schema';
import { AppError } from '../http/errors';

let pool: Pool | null = null;

interface Context { con: PoolConnection; level: number }
const context = new AsyncLocalStorage<Context>();

/** Columns stored as 0/1 that the client expects as true/false. */
const COLUMNS_BOOLEANS = new Set([
    'active', 'allows_fraction', 'tracks_stock', 'requires_prescription', 'tracks_batches', 'available', 'from_reservation',
    'vat_added', 'is_expired', 'online', 'this_session', 'has_account', 'is_valid', 'is_overdue',
]);
/** Columns stored as JSON text. */
const COLUMNS_JSON = new Set(['colors', 'config', 'batches', 'expected', 'counted', 'items', 'payments', 'by_method']);

function convertLine(l: any) {
    if (!l || typeof l !== 'object') return l;
    const o: Record<string, unknown> = {};
    for (const k in l) {
        const v = l[k];
        if (COLUMNS_BOOLEANS.has(k) && (v === 0 || v === 1)) o[k] = v === 1;
        else if (COLUMNS_JSON.has(k) && typeof v === 'string') { try { o[k] = JSON.parse(v); } catch { o[k] = v; } }
        else if (v instanceof Date) o[k] = Number.isNaN(v.getTime()) ? null : v.toISOString();
        else o[k] = v;
    }
    return o;
}

/** ISO UTC instant ("2026-12-08T10:15:00.000Z") → "2026-12-08 10:15:00.000" (DATETIME in UTC). */
const ISO_UTC = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?)Z$/;

function amountParam(v: unknown): any {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Date) return v.toISOString().replace('T', ' ').replace('Z', '');
    if (typeof v === 'string') { const m = ISO_UTC.exec(v); return m ? `${m[1]} ${m[2]}` : v; }
    if (Buffer.isBuffer(v)) return v;
    if (v instanceof Uint8Array) return Buffer.from(v);
    if (v !== null && typeof v === 'object') return JSON.stringify(v);
    return v;
}

/** Minutes between the store time zone and UTC, right now (Maputo: +120). */
const deviationMin = () => -new Date().getTimezoneOffset();

/** Expands the local_day/local_month helpers and turns numbered ?N parameters into plain ?. */
function translateSql(sql: string, p: unknown[]): [string, unknown[]] {
    if (sql.includes('local_day(') || sql.includes('local_month(')) {
        const d = deviationMin();
        sql = sql
            .replace(/local_day\(([^()]+)\)/g, (_, c) => `DATE_FORMAT(${c} + INTERVAL ${d} MINUTE, '%Y-%m-%d')`)
            .replace(/local_month\(([^()]+)\)/g, (_, c) => `DATE_FORMAT(${c} + INTERVAL ${d} MINUTE, '%Y-%m')`);
    }
    if (/\?\d/.test(sql)) {
        const ordered: unknown[] = [];
        sql = sql.replace(/\?(\d+)/g, (_, n) => { ordered.push(p[Number(n) - 1]); return '?'; });
        return [sql, ordered.map(amountParam)];
    }
    return [sql, p.map(amountParam)];
}

// ---------------------------------------------------------------- connection
function connectionOptions(withBase = true): mysql.PoolOptions {
    const b = config.db;
    return {
        ...(b.socket ? { socketPath: b.socket } : { host: b.host, port: b.port }),
        user: b.username,
        password: b.password,
        database: withBase ? b.name : undefined,
        charset: 'utf8mb4_unicode_ci',
        timezone: 'Z',                 // DATETIME guardados em UTC
        dateStrings: ['DATE'],         // datas simples ("AAAA-MM-DD") voltam como texto, igual ao desktop
        decimalNumbers: true,          // SUM/AVG voltam como número (não como texto)
        supportBigNumbers: true,
        bigNumberStrings: false,
        multipleStatements: false,
        connectTimeout: 15_000,
        ssl: b.ssl ? { rejectUnauthorized: b.sslRejectUnauthorized } : undefined,
        allowPublicKeyRetrieval: !b.ssl && b.publicKey,
    };
}

/** Fixed SQL mode (hosts have different settings): strict, without ONLY_FULL_GROUP_BY. */
const SQL_MODE = 'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

export async function open() {
    pool = mysql.createPool({ ...connectionOptions(), waitForConnections: true, connectionLimit: config.db.connections, maxIdle: config.db.connections, idleTimeout: 60_000, enableKeepAlive: true });
    // every new connection: UTC and the fixed SQL mode
    pool.on('connection', (c) => {
        c.query(`SET SESSION time_zone = '+00:00', SESSION sql_mode = '${SQL_MODE}'`);
    });
    await pool.query('SELECT 1');
    await migrate();
    return pool;
}

/** Creates the database (if it does not exist yet). Needs a MySQL user with the CREATE privilege. */
export async function createDatabase() {
    const con = await mysql.createConnection(connectionOptions(false));
    try {
        await con.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.name.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    } finally { await con.end(); }
}

export async function close() {
    const p = pool;
    pool = null;
    if (p) await p.end().catch(() => undefined);
}

const connection = () => {
    if (!pool) throw new Error('Base de dados não aberta.');
    return pool;
};

/** Where queries run: the request connection (inside its transaction) or, outside a request, the pool. */
const executor = () => context.getStore()?.con ?? connection();

// ---------------------------------------------------------------- migrations
async function migrate() {
    const con = await connection().getConnection();
    try {
        // several server copies starting at the same time: only one migrates
        await con.query('SELECT GET_LOCK(?, 60)', [`${config.db.name}:migracoes`.slice(0, 64)]);
        await con.query(`CREATE TABLE IF NOT EXISTS migrations (
            version INT NOT NULL PRIMARY KEY,
            applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        const [lines] = await con.query<any[]>('SELECT COALESCE(MAX(version), 0) AS v FROM migrations');
        const version = Number(lines[0].v);
        for (let i = version; i < MIGRATIONS.length; i++) {
            console.log(`[db] applying migration ${i + 1}…`);
            // in MySQL, CREATE/ALTER statements commit immediately (no transaction): each one runs on its own
            for (const instruction of MIGRATIONS[i]) await con.query(instruction);
            await con.query('INSERT INTO migrations (version) VALUES (?)', [i + 1]);
        }
    } finally {
        await con.query('SELECT RELEASE_LOCK(?)', [`${config.db.name}:migracoes`.slice(0, 64)]).catch(() => undefined);
        con.release();
    }
}

// ---------------------------------------------------------------- queries
export async function q<T = any>(sql: string, ...p: unknown[]): Promise<T[]> {
    const [s, v] = translateSql(sql, p);
    const [lines] = await executor().query(s, v);
    return (lines as any[]).map(convertLine) as T[];
}

export async function q1<T = any>(sql: string, ...p: unknown[]): Promise<T | null> {
    const lines = await q<T>(sql, ...p);
    return lines[0] ?? null;
}

export async function run(sql: string, ...p: unknown[]) {
    const [s, v] = translateSql(sql, p);
    const [r] = await executor().query<ResultSetHeader>(s, v);
    return { changes: Number(r.affectedRows), id: Number(r.insertId) };
}

/** INSERT from an object { column: value }; returns the id. */
export async function insert(table: string, data: Record<string, unknown>): Promise<number> {
    const cols = Object.keys(data).filter((k) => data[k] !== undefined);
    return (await run(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...cols.map((k) => data[k]))).id;
}

/** UPDATE of the given columns; returns how many rows matched. */
export async function update(table: string, data: Record<string, unknown>, where: string, ...p: unknown[]): Promise<number> {
    const cols = Object.keys(data).filter((k) => data[k] !== undefined);
    if (!cols.length) return 0;
    return (await run(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${where}`, ...cols.map((k) => data[k]), ...p)).changes;
}

// ---------------------------------------------------------------- transactions
/** All-or-nothing. Inside another transaction it becomes a SAVEPOINT (only this part is rolled back on error). */
export async function transaction<T>(fn: () => Promise<T>): Promise<T> {
    const ctx = context.getStore();
    if (!ctx) return withConnection(false, () => transaction(fn));
    const { con } = ctx;
    const name = `sp${ctx.level}`;
    await con.query(ctx.level === 0 ? 'START TRANSACTION' : `SAVEPOINT ${name}`);
    ctx.level++;
    try {
        const r = await fn();
        ctx.level--;
        await con.query(ctx.level === 0 ? 'COMMIT' : `RELEASE SAVEPOINT ${name}`);
        return r;
    } catch (e) {
        ctx.level--;
        try {
            if (ctx.level === 0) await con.query('ROLLBACK');
            else { await con.query(`ROLLBACK TO SAVEPOINT ${name}`); await con.query(`RELEASE SAVEPOINT ${name}`); }
        } catch { /* já desfeita */ }
        throw e;
    }
}

const WRITE_KEY = () => `${config.db.name}:escrita`.slice(0, 64);

/**
 * Runs fn on a connection of its own (the "request"). write = one writing request at a time
 * (what SQLite guaranteed on the desktop), also across several server processes.
 */
export async function withConnection<T>(write: boolean, fn: () => Promise<T>): Promise<T> {
    let con: PoolConnection;
    try { con = await connection().getConnection(); }
    catch (e) { console.error('[db] no connection:', (e as Error).message); throw new AppError(503, 'A base de dados não está disponível. Tente de novo dentro de momentos.'); }
    let locked = false;
    try {
        if (write) {
            const [r] = await con.query<any[]>('SELECT GET_LOCK(?, 20) AS ok', [WRITE_KEY()]);
            if (Number(r[0]?.ok) !== 1) throw new AppError(503, 'O servidor está ocupado. Tente de novo.');
            locked = true;
        }
        return await context.run({ con, level: 0 }, fn);
    } finally {
        if (locked) await con.query('SELECT RELEASE_LOCK(?)', [WRITE_KEY()]).catch(() => undefined);
        con.release();
    }
}

/** Next document number (sales, quotes…), with no gaps and no repeats. */
export async function nextNumber(companyId: number, type: string): Promise<number> {
    await run(`INSERT INTO counters (company_id, type, last_number) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE last_number = last_number + 1`, companyId, type);
    return (await q1<{ last_number: number }>('SELECT last_number FROM counters WHERE company_id = ? AND type = ?', companyId, type))!.last_number;
}

// ---------------------------------------------------------------- dates (in the store time zone: TIMEZONE)
const p2 = (n: number) => String(n).padStart(2, '0');
/** "YYYY-MM-DD" in the local time zone. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const today = () => localDay();
/** Today + n days ("YYYY-MM-DD"). */
export const todayPlus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };
/** ISO instant of now. */
export const now = () => new Date().toISOString();
/** Days between two "YYYY-MM-DD" dates (b - a). */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
/** Start of the local day of a "YYYY-MM-DD" date, in ISO UTC (to compare with created_at). */
export const dayStart = (day: string) => new Date(`${day}T00:00:00`).toISOString();
/** Start of the next local day. */
export const dayEnd = (day: string) => { const d = new Date(`${day}T00:00:00`); d.setDate(d.getDate() + 1); return d.toISOString(); };
/** ISO instant of n minutes/days ago. */
export const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

// ---------------------------------------------------------------- backup (.sql file)
/** Writes an SQL file with the structure and the data (can be imported in phpMyAdmin or with "mysql < file.sql"). */
export async function writeBackup(write: (text: string) => void) {
    const con = await connection().getConnection();
    try {
        await con.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
        const [tables] = await con.query<any[]>(
            `SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME`);
        write(`-- Gestão Comercial — cópia de segurança\n-- Base de dados: ${config.db.name}\n-- Data: ${new Date().toISOString()}\n\n`);
        write(`SET NAMES utf8mb4;\nSET time_zone = '+00:00';\nSET FOREIGN_KEY_CHECKS = 0;\n\n`);
        for (const { t } of tables) {
            const [[create]] = await con.query<any[]>(`SHOW CREATE TABLE \`${t}\``);
            write(`DROP TABLE IF EXISTS \`${t}\`;\n${create['Create Table']};\n\n`);
            // generated columns (unique indexes) are not inserted
            const [cols] = await con.query<any[]>(
                `SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?
                 AND (EXTRA NOT LIKE '%GENERATED%' OR EXTRA IS NULL) ORDER BY ORDINAL_POSITION`, [t]);
            const list = cols.map((x) => `\`${x.c}\``).join(', ');
            const [lines] = await con.query<any[]>({ sql: `SELECT ${list} FROM \`${t}\``, rowsAsArray: true });
            for (let i = 0; i < lines.length; i += 200) {
                const block = lines.slice(i, i + 200).map((l: unknown[]) => `(${l.map((v) => con.escape(v)).join(', ')})`).join(',\n');
                write(`INSERT INTO \`${t}\` (${list}) VALUES\n${block};\n`);
            }
            write('\n');
        }
        write('SET FOREIGN_KEY_CHECKS = 1;\n');
        await con.query('COMMIT');
    } finally {
        con.release();
    }
}
