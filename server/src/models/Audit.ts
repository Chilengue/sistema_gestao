// models/Auditoria.ts — tabela "auditoria" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, company } from './columns';

const { INTEGER, TEXT, DATE } = DataTypes;

export const Audit: M = sequelize.define('audit', {
    id: id(),
    company_id: company(),
    user_id: INTEGER,
    action: TEXT,
    detail: text(),
    created_at: DATE,
});
