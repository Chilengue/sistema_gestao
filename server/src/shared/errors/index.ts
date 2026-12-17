// shared/errors — erros de negócio com o código HTTP certo (http-status-codes).
// Lançados nos serviços/rotas; o middleware/erros.ts converte-os em resposta JSON { erro, campos }.
import { StatusCodes } from 'http-status-codes';

export class ErrorApp extends Error {
    constructor(
        public status: number,
        message: string,
        public fields?: Record<string, string>,
    ) {
        super(message);
        this.name = 'ErroApp';
    }
}

/** 400 — dados inválidos. */
export const badRequest = (msg: string, fields?: Record<string, string>) => new ErrorApp(StatusCodes.BAD_REQUEST, msg, fields);
/** 401 — sem sessão ou sessão expirada. */
export const unauthenticated = (msg = 'Sessão expirada. Entre novamente.') => new ErrorApp(StatusCodes.UNAUTHORIZED, msg);
/** 402 — licença expirada / função bloqueada por falta de pagamento. */
export const paymentRequired = (msg: string, fields?: Record<string, string>) => new ErrorApp(StatusCodes.PAYMENT_REQUIRED, msg, fields);
/** 403 — sem permissão. */
export const forbidden = (msg = 'Não tem permissão para esta operação.') => new ErrorApp(StatusCodes.FORBIDDEN, msg);
/** 404 — registo inexistente. */
export const notFound = (msg = 'Registo não encontrado.') => new ErrorApp(StatusCodes.NOT_FOUND, msg);
/** 409 — conflito (duplicado, estado incompatível). */
export const conflict = (msg: string, fields?: Record<string, string>) => new ErrorApp(StatusCodes.CONFLICT, msg, fields);
