// models/Categoria.ts — tabela "categorias" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, company } from './columns';

const { INTEGER, TEXT } = DataTypes;

export const Category: M = sequelize.define('categories', {
    id: id(),
    company_id: company(),
    name: TEXT,
    color: TEXT,
    icon: text(),
    sort_order: { type: INTEGER, defaultValue: 0 },
});
