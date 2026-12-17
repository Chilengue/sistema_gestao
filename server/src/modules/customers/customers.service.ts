// modules/clientes/clientes.service.ts — clientes da empresa. Cada pessoa só pode ser registada uma vez em cada negócio:
// telefone, email, NUIT e documento não se repetem dentro da mesma empresa (podem repetir-se noutra empresa).
import { query, um } from '../../db/connection';
import { Customer } from '../../models';
import { conflict, notFound } from '../../shared/errors';
import type { CustomerData } from './customers.schema';

/** Colunas que se mostram (nunca a senha da conta online do cliente). */
const COLS = `c.id, c.company_id, c.type, c.name, c.phone, c.email, c.nuit, c.document, c.birth_date, c.address, c.obs,
    c.credit_limit, c.active, c.created_at, c.last_login, (c.password_hash IS NOT NULL) AS has_account`;

const FIELDS_UNIQUE = [
    ['phone', 'phone'],
    ['email', 'email'],
    ['nuit', 'NUIT'],
    ['document', 'document'],
] as const;

type Unique = Partial<Pick<CustomerData, 'phone' | 'email' | 'nuit' | 'document'>>;

/** Devolve, por campo, o cliente que já usa esse valor nesta empresa. */
export async function findDuplicates(companyId: number, d: Unique, ignoreId = 0) {
    const found_items: Record<string, { id: number; name: string; active: boolean; message: string }> = {};
    for (const [field, label] of FIELDS_UNIQUE) {
        const v = d[field];
        if (!v) continue;
        const c = await um<{ id: number; name: string; active: boolean; created_at: Date }>(
            `SELECT id, name, active, created_at FROM customers WHERE company_id = $1 AND ${field} = $2 AND id <> $3`,
            [companyId, v, ignoreId],
        );
        if (c) {
            const when = new Date(c.created_at).toLocaleDateString('pt-PT');
            found_items[field] = {
                id: c.id,
                name: c.name,
                active: c.active,
                message: `Este ${label} já pertence ao cliente "${c.name}" (registado em ${when})${c.active ? '' : ' — está desactivado, pode reactivá-lo'}.`,
            };
        }
    }
    return found_items;
}

async function ensureUnique(companyId: number, d: CustomerData, ignoreId = 0) {
    const dup = await findDuplicates(companyId, d, ignoreId);
    const fields = Object.fromEntries(Object.entries(dup).map(([k, v]) => [k, v.message]));
    if (Object.keys(fields).length) {
        throw conflict('Este cliente já está registado nesta empresa. ' + Object.values(fields)[0], fields);
    }
}

export async function list(companyId: number, q: string, includeInactive: boolean) {
    const term = `%${q.trim().toLowerCase()}%`;
    return query(
        `SELECT ${COLS}, (SELECT COALESCE(SUM(value - amount_paid),0) FROM receivables cr WHERE cr.customer_id = c.id AND cr.status = 'aberta') AS debt,
                COALESCE(s.purchases, 0) AS purchases, COALESCE(s.total_spent, 0) AS total_spent, s.last_purchase
         FROM customers c
         LEFT JOIN (SELECT customer_id, COUNT(*) AS purchases, SUM(total) AS total_spent, MAX(created_at) AS last_purchase
                    FROM sales WHERE company_id = $1 AND status = 'concluida' GROUP BY customer_id) s ON s.customer_id = c.id
         WHERE c.company_id = $1 AND ($3 OR c.active)
           AND ($2 = '%%' OR lower(c.name) LIKE $2 OR c.phone LIKE $2 OR c.nuit LIKE $2 OR c.email LIKE $2 OR lower(c.document) LIKE $2)
         ORDER BY c.name LIMIT 300`,
        [companyId, term, includeInactive],
    );
}

export async function get(companyId: number, id: number) {
    const c = await um(`SELECT ${COLS} FROM customers c WHERE c.id = $1 AND c.company_id = $2`, [id, companyId]);
    if (!c) throw notFound('Cliente não encontrado.');
    const purchases = await query(
        `SELECT id, number, total, status, created_at FROM sales WHERE customer_id = $1 AND company_id = $2 ORDER BY created_at DESC LIMIT 20`,
        [id, companyId],
    );
    const summary = await um(
        `SELECT COUNT(*) AS purchases, COALESCE(SUM(total),0) AS total_spent, COALESCE(AVG(total),0) AS ticket_average
         FROM sales WHERE customer_id = $1 AND company_id = $2 AND status = 'concluida'`,
        [id, companyId],
    );
    const accounts = await query(
        `SELECT id, description, value, amount_paid, due_date, status FROM receivables
        WHERE customer_id = $1 ORDER BY (status = 'aberta') DESC, due_date DESC LIMIT 30`,
        [id],
    );
    return { ...c, purchases_recent: purchases, summary, accounts };
}

const FIELDS = ['type', 'name', 'phone', 'email', 'nuit', 'document', 'birth_date', 'address', 'obs'] as const;

export async function create(companyId: number, d: CustomerData, manager = true) {
    await ensureUnique(companyId, d);
    const c: any = await Customer.create({
        ...Object.fromEntries(FIELDS.map((k) => [k, d[k]])),
        company_id: companyId,
        credit_limit: manager ? d.credit_limit : 0,
    });
    const { password_hash, ...r } = c.get({ plain: true });
    return r;
}

export async function update(companyId: number, id: number, d: CustomerData, manager = true) {
    await ensureUnique(companyId, d, id);
    const c: any = await Customer.findByPk(id);
    if (!c) throw notFound('Cliente não encontrado.');
    // só o gerente/administrador mexe no limite de crédito
    await c.update({ ...Object.fromEntries(FIELDS.map((k) => [k, d[k]])), ...(manager ? { credit_limit: d.credit_limit } : {}) });
    const { password_hash, ...r } = c.get({ plain: true });
    return r;
}

export async function setActive(_companyId: number, id: number, active: boolean) {
    const [n] = await Customer.update({ active }, { where: { id } });
    if (!n) throw notFound('Cliente não encontrado.');
    return { id, active };
}
