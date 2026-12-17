// models/PagamentoLicenca.ts — tabela "pagamentos_licenca" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, money, company } from './columns';

const { INTEGER, TEXT, DATE } = DataTypes;

export const LicensePayment: M = sequelize.define('license_payments', {
    id: id(),
    company_id: company(),
    plan: TEXT,
    months: INTEGER,
    value: money(),
    method: TEXT,
    reference: text(),
    phone: text(),
    status: TEXT,
    note: text(),
    user_id: INTEGER,
    admin_id: INTEGER,
    created_at: DATE,
    decided_at: DATE,
});
