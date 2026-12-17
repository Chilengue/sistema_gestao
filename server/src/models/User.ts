// models/Utilizador.ts — tabela "utilizadores" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, sim, company } from './columns';

const { INTEGER, TEXT, DATE } = DataTypes;

export const User: M = sequelize.define(
    'users',
    {
        id: id(),
        company_id: company(),
        user: TEXT,
        name: TEXT,
        email: text(),
        password_hash: TEXT,
        role: TEXT,
        active: sim(true),
        session_version: { type: INTEGER, defaultValue: 1 },
        last_login: DATE,
        created_at: DATE,
        photo: text(),
    },
    { defaultScope: { attributes: { exclude: ['password_hash'] } }, scopes: { withPassword: {} } },
);
