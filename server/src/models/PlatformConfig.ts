// models/PlataformaConfig.ts — tabela "plataforma_config" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M } from './columns';

const { TEXT, JSONB } = DataTypes;

export const PlatformConfig: M = sequelize.define('platform_config', { key: { type: TEXT, primaryKey: true }, value: JSONB });
