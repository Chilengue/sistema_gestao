// middleware/erros.ts — tratamento central de erros (respostas sempre em JSON { erro, campos }).
// As classes de erro de negócio estão em shared/errors.
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ZodError } from 'zod';
import { atProduction } from '../config/env';
import { ErrorApp } from '../shared/errors';

/** Mensagens claras para as restrições UNIQUE da base de dados. */
const DUPLICATES: Record<string, [string, string]> = {
    ux_customers_phone: ['phone', 'Já existe um cliente com este telefone nesta empresa.'],
    ux_customers_nuit: ['nuit', 'Já existe um cliente com este NUIT nesta empresa.'],
    ux_customers_email: ['email', 'Já existe um cliente com este email nesta empresa.'],
    ux_customers_document: ['document', 'Já existe um cliente com este documento nesta empresa.'],
    ux_users_email_company: ['email', 'Já existe um utilizador com este email nesta empresa.'],
    ux_users_code: ['user', 'Este código de utilizador já existe.'],
    ux_companies_nuit: ['nuit', 'Já existe uma empresa registada com este NUIT.'],
    ux_companies_email: ['email', 'Já existe uma empresa registada com este email.'],
    ux_companies_phone: ['phone', 'Já existe uma empresa registada com este telefone.'],
    ux_products_bars: ['barcode', 'Já existe um produto com este código de barras.'],
    ux_products_code: ['code', 'Já existe um produto com este código.'],
    ux_categories_name: ['name', 'Já existe uma categoria com este nome.'],
    ux_suppliers_name: ['name', 'Já existe um fornecedor com este nome.'],
    ux_platform_admins_email: ['email', 'Já existe um administrador com este email.'],
    ux_payments_reference: ['reference', 'Este código de transacção já foi informado.'],
    batches_product_id_number_key: ['batch', 'Este número de lote já existe para este produto.'],
};

export const routeMissing: RequestHandler = (_req, res) => {
    res.status(StatusCodes.NOT_FOUND).json({ erro: 'Endereço da API não encontrado.' });
};

export const handleErrors: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ErrorApp) {
        res.status(err.status).json({ erro: err.message, fields: err.fields });
        return;
    }
    if (err instanceof ZodError) {
        const fields: Record<string, string> = {};
        for (const i of err.issues) {
            const k = i.path.join('.') || '_';
            if (!fields[k]) fields[k] = i.message;
        }
        res.status(StatusCodes.BAD_REQUEST).json({ erro: 'Verifique os dados: ' + Object.values(fields)[0], fields });
        return;
    }
    // erros do PostgreSQL (directos ou embrulhados pelo Sequelize em err.parent)
    const pg = err?.parent ?? err?.original ?? err;
    if (pg?.code === '23505') {
        const d = DUPLICATES[pg.constraint as string];
        res.status(StatusCodes.CONFLICT).json({ erro: d ? d[1] : 'Registo duplicado.', fields: d ? { [d[0]]: d[1] } : undefined });
        return;
    }
    if (pg?.code === '23503' && pg.constraint === 'mesma_empresa') {
        // gatilho da migração 006: registo de outra empresa
        res.status(StatusCodes.NOT_FOUND).json({
            erro: 'Registo não encontrado nesta empresa.',
            fields: pg.hint ? { [pg.hint]: 'Não pertence a esta empresa.' } : undefined,
        });
        return;
    }
    if (pg?.code === '23503') {
        res.status(StatusCodes.CONFLICT).json({ erro: 'Não é possível: este registo está a ser usado noutros documentos.' });
        return;
    }
    if (pg?.code === '42501') {
        // violação de Row-Level Security: tentativa de mexer em dados de outra empresa
        res.status(StatusCodes.FORBIDDEN).json({ erro: 'Acesso negado a dados de outra empresa.' });
        return;
    }
    if (err?.type === 'entity.too.large') {
        res.status(StatusCodes.REQUEST_TOO_LONG).json({ erro: 'O pedido é demasiado grande. Divida em partes mais pequenas.' });
        return;
    }
    if (err?.type === 'entity.parse.failed') {
        res.status(StatusCodes.BAD_REQUEST).json({ erro: 'JSON inválido no pedido.' });
        return;
    }
    console.error(err);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
        erro: 'Erro interno do servidor.',
        detail: atProduction ? undefined : String(err?.message || err),
    });
};
