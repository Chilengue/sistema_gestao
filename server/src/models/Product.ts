// models/Produto.ts — tabela "produtos" (criada pelas migrações SQL; aqui só se descrevem as colunas).
import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database';
import { type M, id, text, money, qty, sim, company } from './columns';

const { INTEGER, TEXT, DATE } = DataTypes;

export const Product: M = sequelize.define('products', {
    id: id(),
    company_id: company(),
    code: text(),
    barcode: text(),
    name: TEXT,
    category_id: INTEGER,
    supplier_id: INTEGER,
    unidade: TEXT,
    allow_fraction: sim(false),
    embalagem: text(),
    pack_units: qty(),
    pack_price: money(),
    sale_price: money(),
    cost_price: money(),
    wholesale_price: money(),
    wholesale_qty: qty(),
    stock: qty(),
    min_stock: qty(),
    track_stock: sim(true),
    active_ingredient: text(),
    dosage: text(),
    method: text(),
    requires_prescription: sim(false),
    track_batches: sim(false),
    brand: text(),
    location: text(),
    active: sim(true),
    created_at: DATE,
    updated_at: DATE,
    icon: text(),
    description: text(),
    available: sim(true),
});
