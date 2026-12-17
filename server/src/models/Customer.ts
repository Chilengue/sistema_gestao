// models/Cliente.ts — tabela "clientes" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, money, sim, company } from './columns';

const { INTEGER, TEXT, DATEONLY, DATE } = DataTypes;

export const Customer: M = sequelize.define(
    'customers',
    {
        id: id(),
        company_id: company(),
        type: { type: TEXT, allowNull: false, defaultValue: 'individual' },
        name: TEXT,
        phone: text(),
        email: text(),
        nuit: text(),
        document: text(),
        birth_date: DATEONLY,
        address: text(),
        obs: text(),
        credit_limit: money(),
        active: sim(true),
        created_at: DATE,
        password_hash: TEXT,
        session_version: { type: INTEGER, defaultValue: 1 },
        last_login: DATE,
    },
    { defaultScope: { attributes: { exclude: ['password_hash'] } }, scopes: { withPassword: {} } },
);
