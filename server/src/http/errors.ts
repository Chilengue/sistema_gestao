// server/src/http/errors.ts — business errors with their HTTP status, and translation of MySQL errors
// (duplicate values, relations, database down) into clear messages.
import { ZodError } from 'zod';

export class AppError extends Error {
    constructor(public status: number, message: string, public fields?: Record<string, string>) {
        super(message);
        this.name = 'ErroApp';
    }
}

export const invalidRequest = (msg: string, fields?: Record<string, string>) => new AppError(400, msg, fields);
export const notAuthenticated = (msg = 'Sessão expirada. Entre novamente.') => new AppError(401, msg);
export const forbidden = (msg = 'Não tem permissão para esta operação.') => new AppError(403, msg);
export const notFound = (msg = 'Registo não encontrado.') => new AppError(404, msg);
export const conflict = (msg: string, fields?: Record<string, string>) => new AppError(409, msg, fields);

/** Clear messages for duplicate values (unique indexes), by index name. */
const DUPLICATES: Record<string, [string, string]> = {
    ux_customers_phone: ['phone', 'Já existe um cliente com este telefone.'],
    ux_customers_tax_id: ['tax_id', 'Já existe um cliente com este NUIT.'],
    ux_customers_email: ['email', 'Já existe um cliente com este email.'],
    ux_customers_document: ['document', 'Já existe um cliente com este documento.'],
    ux_users_email_company: ['email', 'Já existe um utilizador com este email.'],
    ux_users_code: ['username', 'Este código de utilizador já existe.'],
    ux_products_barcode: ['barcode', 'Já existe um produto com este código de barras.'],
    ux_products_code: ['code', 'Já existe um produto com este código.'],
    ux_categories_name: ['name', 'Já existe uma categoria com este nome.'],
    ux_suppliers_name: ['name', 'Já existe um fornecedor com este nome.'],
    ux_cash_registers_open: ['cash_register', 'Já tem um caixa aberto.'],
};

export interface ErrorResponse { status: number; body: { error: string; fields?: Record<string, string> } }

/** Turns any error into the response { status, body: { error, fields } } that the client understands. */
export function toResponse(err: any): ErrorResponse {
    if (err instanceof AppError) return { status: err.status, body: { error: err.message, fields: err.fields } };
    if (err instanceof ZodError) {
        const fields: Record<string, string> = {};
        for (const i of err.issues) {
            const k = i.path.join('.') || '_';
            if (!fields[k]) fields[k] = i.message;
        }
        return { status: 400, body: { error: 'Verifique os dados: ' + Object.values(fields)[0], fields } };
    }
    const number = Number(err?.errno);
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    // 1062 ER_DUP_ENTRY: "Duplicate entry '1-841234567' for key 'customers.ux_customers_phone'" (MySQL 8) or "… for key 'ux_customers_phone'"
    if (number === 1062) {
        const key = /for key '([^']+)'/.exec(msg)?.[1]?.split('.').pop() ?? '';
        const d = DUPLICATES[key];
        return { status: 409, body: { error: d ? d[1] : 'Registo duplicado.', fields: d ? { [d[0]]: d[1] } : undefined } };
    }
    // 1451: deleting something that is in use · 1452: reference to something that does not exist
    if (number === 1451) return { status: 409, body: { error: 'Não é possível: este registo está a ser usado noutros documentos.' } };
    if (number === 1452) return { status: 404, body: { error: 'Um dos registos indicados já não existe.' } };
    // 3819 (MySQL) / 4025 (MariaDB): CHECK constraint
    if (number === 3819 || number === 4025) return { status: 400, body: { error: 'Dados inválidos.' } };
    if (number === 1406) return { status: 400, body: { error: 'Um dos textos é demasiado longo.' } };
    if (number === 1048 || number === 1364) return { status: 400, body: { error: 'Falta preencher um campo obrigatório.' } };
    // 1213 deadlock · 1205 lock wait timeout
    if (number === 1213 || number === 1205) return { status: 503, body: { error: 'A base de dados está ocupada. Tente de novo.' } };
    if (number === 1114 || number === 1021) return { status: 507, body: { error: 'A base de dados está cheia. Fale com o administrador do alojamento.' } };
    if (['ECONNREFUSED', 'ETIMEDOUT', 'PROTOCOL_CONNECTION_LOST', 'ER_CON_COUNT_ERROR', 'ENOTFOUND', 'ER_ACCESS_DENIED_ERROR'].includes(code)) {
        console.error('[db]', code, msg);
        return { status: 503, body: { error: 'A base de dados não está disponível. Tente de novo dentro de momentos.' } };
    }
    console.error(err);
    return { status: 500, body: { error: 'Erro interno do servidor.' } };
}

/** Errors where retrying the whole request is worth it (MySQL rolled the transaction back). */
export const retryable = (err: any) => [1213, 1205].includes(Number(err?.errno));
