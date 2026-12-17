// models/index.ts — modelos Sequelize das tabelas de cadastro (CRUD sem SQL à mão).
// As tabelas são criadas pelas migrações SQL (db/migracoes), que também activam o Row-Level Security;
// os modelos só descrevem as colunas. Relatórios, painel e operações de stock usam SQL directo
// (consultar/um), onde o SQL é mais claro e mais rápido.
import { Company } from './Company';
import { User } from './User';
import { Category } from './Category';
import { Supplier } from './Supplier';
import { Customer } from './Customer';
import { Product } from './Product';
import { Audit } from './Audit';
import { PlatformAdmin } from './PlatformAdmin';
import { PlatformConfig } from './PlatformConfig';
import { LicensePayment } from './LicensePayment';
import { SupportRequest } from './SupportRequest';

export { Company, User, Category, Supplier, Customer, Product, Audit, PlatformAdmin, PlatformConfig, LicensePayment, SupportRequest };

// colunas com valor por omissão na base de dados não são enviadas quando ficam vazias
for (const m of [Company, User, Supplier, Customer, Product, Audit, PlatformAdmin, LicensePayment, SupportRequest]) {
    for (const c of ['created_at', 'id']) if ((m.rawAttributes as any)[c]) (m.rawAttributes as any)[c].allowNull = true;
}
