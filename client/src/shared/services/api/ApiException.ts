// shared/services/api/ApiException.ts — the single error type thrown by every request.
// status = HTTP status (0 = the server did not answer); fields = errors per field.
export class ApiError extends Error {
    constructor(public status: number, message: string, public fields: Record<string, string> = {}) {
        super(message);
        this.name = 'ErroApi';
    }
}

/** Turns any error into an ApiError. */
export function forApiError(e: unknown): ApiError {
    if (e instanceof ApiError) return e;
    return new ApiError(0, e instanceof Error ? e.message : String(e));
}

export function defaultMessage(status: number) {
    switch (status) {
        case 400: return 'Pedido inválido.';
        case 401: return 'Sessão expirada. Entre novamente.';
        case 403: return 'Não tem permissão para esta operação.';
        case 404: return 'Não encontrado.';
        case 500: return 'Erro interno do servidor.';
        case 503: return 'O servidor está ocupado ou a base de dados não responde. Tente de novo.';
        default: return `Erro ${status}`;
    }
}
