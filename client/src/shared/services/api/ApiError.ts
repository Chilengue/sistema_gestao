// shared/services/api/ErroException.ts — erro único devolvido por todos os pedidos à API.
// estado = código HTTP (0 = sem ligação ao servidor); campos = erros por campo enviados pelo servidor.
import { AxiosError, HttpStatusCode } from 'axios';

export class ErrorApi extends Error {
    constructor(
        public status: number,
        message: string,
        public fields: Record<string, string> = {},
    ) {
        super(message);
        this.name = 'ErroApi';
    }
}

/** Converte qualquer erro do axios no formato do servidor ({ erro, campos }) num ErroApi. */
export function toErrorApi(e: unknown): ErrorApi {
    if (e instanceof ErrorApi) return e;
    if (e instanceof AxiosError) {
        if (!e.response) return new ErrorApi(0, 'Sem ligação ao servidor. Verifique a internet ou se o servidor está ligado.');
        const { status, data } = e.response;
        const body = (data && typeof data === 'object' ? data : {}) as { erro?: string; fields?: Record<string, string> };
        return new ErrorApi(status, body.erro || messageFallback(status), body.fields || {});
    }
    return new ErrorApi(0, e instanceof Error ? e.message : String(e));
}

function messageFallback(status: number) {
    switch (status) {
        case HttpStatusCode.BadRequest:
            return 'Pedido inválido.';
        case HttpStatusCode.Unauthorized:
            return 'Sessão expirada. Entre novamente.';
        case HttpStatusCode.Forbidden:
            return 'Não tem permissão para esta operação.';
        case HttpStatusCode.NotFound:
            return 'Não encontrado.';
        case HttpStatusCode.InternalServerError:
            return 'Erro interno do servidor.';
        default:
            return `Erro ${status}`;
    }
}
