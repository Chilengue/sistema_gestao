// models/PlataformaAdmin.ts — tabela "plataforma_admins" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, sim } from './columns';

const { INTEGER, TEXT, DATE } = DataTypes;

export const PlatformAdmin: M = sequelize.define(
    'platform_admins',
    {
        id: id(),
        name: TEXT,
        email: TEXT,
        password_hash: TEXT,
        active: sim(true),
        session_version: { type: INTEGER, defaultValue: 1 },
        last_login: DATE,
        created_at: DATE,
    },
    { defaultScope: { attributes: { exclude: ['password_hash'] } }, scopes: { withPassword: {} } },
);
