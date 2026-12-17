// models/PedidoSuporte.ts — tabela "pedidos_suporte" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, company } from './columns';

const { INTEGER, TEXT, DATE } = DataTypes;

export const SupportRequest: M = sequelize.define('support_requests', {
    id: id(),
    company_id: company(),
    user_id: INTEGER,
    subject: TEXT,
    message: TEXT,
    status: TEXT,
    response: text(),
    answered_at: DATE,
    created_at: DATE,
});
