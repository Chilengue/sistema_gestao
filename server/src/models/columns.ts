// models/colunas.ts — definições de colunas reutilizadas pelos modelos.
import { DataTypes, type Model, type ModelStatic } from 'sequelize';

const { INTEGER, TEXT, BOOLEAN, DECIMAL } = DataTypes;

export type M = ModelStatic<Model<any, any>>;

// funções (e não objectos partilhados): o Sequelize altera a definição de cada coluna
export const id = () => ({ type: INTEGER, primaryKey: true, autoIncrement: true });
export const text = () => ({ type: TEXT, allowNull: false, defaultValue: '' });
export const money = () => ({ type: DECIMAL(14, 2), allowNull: false, defaultValue: 0 });
export const qty = () => ({ type: DECIMAL(14, 3), allowNull: false, defaultValue: 0 });
export const sim = (v: boolean) => ({ type: BOOLEAN, allowNull: false, defaultValue: v });
// empresa_id não tem valor por omissão aqui: se não for indicado, a base de dados usa app_empresa()
export const company = () => ({ type: INTEGER });
