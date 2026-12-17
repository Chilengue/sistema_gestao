// models/Empresa.ts — tabela "empresas" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, sim } from './columns';

const { INTEGER, TEXT, DATEONLY, DATE, JSONB } = DataTypes;

export const Company: M = sequelize.define('companies', {
    id: id(),
    name: TEXT,
    type: TEXT,
    nuit: text(),
    phone: text(),
    email: text(),
    address: text(),
    currency: TEXT,
    colors: JSONB,
    config: JSONB,
    active: sim(true),
    plan: TEXT,
    license_until: DATEONLY,
    block_reason: text(),
    last_access: DATE,
    created_at: DATE,
    slug: text(),
    disk_limit_mb: INTEGER,
    disk_usage_bytes: { type: DataTypes.BIGINT, defaultValue: 0 },
    usage_calculated_at: DATE,
});
