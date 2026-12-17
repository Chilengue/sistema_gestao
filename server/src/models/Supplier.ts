// models/Fornecedor.ts — tabela "fornecedores" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, sim, company } from './columns';

const { TEXT, DATE } = DataTypes;

export const Supplier: M = sequelize.define('suppliers', {
    id: id(),
    company_id: company(),
    name: TEXT,
    nuit: text(),
    phone: text(),
    email: text(),
    address: text(),
    active: sim(true),
    created_at: DATE,
});
