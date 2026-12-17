// scripts/demo.ts — cria duas empresas de demonstração (farmácia e ferragem) com produtos, clientes e
// vendas espalhadas pelos últimos meses, para ver o painel com dados.  Uso: npm run demo
//   Farmácia: FAR-DEMO-FARM · Ferragem: FER-DEMO-FERR · Comércio: COM-DEMO-LOJA   (palavra-passe: demo1234)
//   Restaurante: RES-DEMO-DONO (dono) · RES-DEMO-GEST (gestor) · RES-DEMO-TRAB (trabalhadora)   (palavra-passe: demo1234)
//   Cliente online do restaurante: /r/restaurante-sabor-da-terra · telefone 84 999 0000 · palavra-passe demo1234
import { sequelize, um, query, withCompany, withPlatform, prepareIsolation } from '../src/db/connection';
import { open as openCashRegister } from '../src/modules/cash-register/cash-register.service';
import { migrate } from '../src/db/migrate';
import { createCompanyWith } from '../src/modules/auth/auth.service';
import * as products from '../src/modules/products/products.service';
import * as customers from '../src/modules/customers/customers.service';
import { createSale } from '../src/modules/sales/sales.service';
import type { Session } from '../src/middleware/auth';
import { productSchema } from '../src/modules/products/products.schema';
import { customerSchema } from '../src/modules/customers/customers.schema';
import bcrypt from 'bcryptjs';
import * as restaurant from '../src/modules/restaurant/restaurant.service';

const random = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const choose = <T>(l: T[]) => l[random(0, l.length - 1)];

/** Cria a empresa de demonstração com um código de utilizador fixo e fácil de escrever. */
async function company(
    type: 'farmacia' | 'ferragem' | 'comercio' | 'restaurante',
    name: string,
    code: string,
    phone: string,
): Promise<Session | null> {
    if (await withPlatform(() => um('SELECT 1 FROM users WHERE "user" = $1', [code]))) {
        console.log(`  · ${name} já existe (${code})`);
        return null;
    }
    const adminName =
        type === 'farmacia'
            ? 'Ana Macuácua'
            : type === 'ferragem'
              ? 'Carlos Nhantumbo'
              : type === 'restaurante'
                ? 'Joana Sitoe'
                : 'Fátima Comé';
    // as empresas são únicas por telefone: se já houver uma empresa real com este número, a demonstração salta-a
    if (await withPlatform(() => um('SELECT 1 FROM companies WHERE phone = $1', [phone]))) {
        console.log(`  · ${name}: o telefone ${phone} já pertence a outra empresa — demonstração não criada`);
        return null;
    }
    const r = await withPlatform(() =>
        createCompanyWith(
            {
                company: { name, type, nuit: '', phone, email: '', address: 'Maputo' },
                admin: { name: adminName, email: '', password: 'demo1234', confirm: 'demo1234' },
            },
            { plan: 'teste', license_until: null },
        ),
    );
    const session: Session = { uid: r.userId, eid: r.companyId, role: 'admin', type, name: adminName, ver: 1 };
    await withPlatform(() => query('UPDATE users SET "user" = $1 WHERE id = $2', [code, session.uid]));
    return session;
}

async function catId(s: Session, name: string) {
    return (await um<{ id: number }>('SELECT id FROM categories WHERE company_id = $1 AND name = $2', [s.eid, name]))?.id ?? null;
}

async function main() {
    await migrate(false);
    await prepareIsolation();
    const expiry = (months: number) => {
        const d = new Date();
        d.setMonth(d.getMonth() + months);
        return d.toISOString().slice(0, 10);
    };

    // ------------------------------------------------------------------ farmácia
    const f = await company('farmacia', 'Farmácia Esperança', 'FAR-DEMO-FARM', '840000001');
    if (f)
        await withCompany(f.eid, async () => {
            await openCashRegister(f, 2000, 'Demo');
            const meds: any[] = [
                [
                    'Paracetamol 500mg',
                    'Analgésicos e antipiréticos',
                    'comprimido',
                    'cash_register',
                    20,
                    5,
                    85,
                    2.8,
                    'Paracetamol',
                    '500mg',
                    false,
                ],
                ['Ibuprofeno 400mg', 'Anti-inflamatórios', 'comprimido', 'cash_register', 20, 8, 140, 4.5, 'Ibuprofeno', '400mg', false],
                ['Amoxicilina 500mg', 'Antibióticos', 'cápsula', 'cash_register', 16, 15, 220, 8, 'Amoxicilina', '500mg', true],
                [
                    'Coartem 20/120',
                    'Antibióticos',
                    'comprimido',
                    'cash_register',
                    24,
                    12,
                    260,
                    7,
                    'Artemeter + Lumefantrina',
                    '20/120mg',
                    true,
                ],
                ['Vitamina C 1000mg', 'Vitaminas e suplementos', 'comprimido', 'tubo', 20, 9, 160, 5, 'Ácido ascórbico', '1000mg', false],
                ['Sais de reidratação oral', 'Primeiros socorros', 'saqueta', 'cash_register', 10, 15, 130, 8, 'SRO', '', false],
                [
                    'Xarope para a tosse 100ml',
                    'Analgésicos e antipiréticos',
                    'frasco',
                    '',
                    0,
                    280,
                    0,
                    170,
                    'Dextrometorfano',
                    '15mg/5ml',
                    false,
                ],
                ['Fraldas bebé M (pacote)', 'Bebé e mamã', 'pack', '', 0, 520, 0, 360, '', '', false],
                ['Protector solar FPS50', 'Dermocosmética', 'un', '', 0, 890, 0, 560, '', '', false],
                ['Ligadura elástica 10cm', 'Primeiros socorros', 'un', '', 0, 95, 0, 50, '', '', false],
            ];
            const ids: { id: number; pack: boolean }[] = [];
            for (const [name, cat, un, pack, nPack, pv, pe, pc, pa, dos, rec] of meds) {
                const batch = !['pack', 'un'].includes(un);
                const d = productSchema.parse({
                    name,
                    category_id: await catId(f, cat),
                    unidade: un,
                    embalagem: pack,
                    pack_units: nPack,
                    sale_price: pv,
                    pack_price: pe,
                    cost_price: pc,
                    active_ingredient: pa,
                    dosage: dos,
                    requires_prescription: rec,
                    track_batches: batch,
                    min_stock: pack ? nPack * 5 : 10,
                    initial_stock: pack ? nPack * 900 : 1500,
                    batch_initial: batch ? 'L' + random(1000, 9999) : '',
                    expiry_initial: batch ? expiry(random(8, 30)) : '',
                });
                const p: any = await products.create(f, d);
                ids.push({ id: p.id, pack: !!pack });
            }
            // um lote a expirar e um expirado para os avisos
            await query(
                `INSERT INTO batches (company_id, product_id, number, expiry, quantity) VALUES ($1,$2,'EXP-01', CURRENT_DATE - 10, 40), ($1,$3,'QUASE-07', CURRENT_DATE + 25, 60)`,
                [f.eid, ids[1].id, ids[4].id],
            );
            await query(`UPDATE products SET stock = stock + 40 WHERE id = $1; `, [ids[1].id]);
            await query(`UPDATE products SET stock = stock + 60 WHERE id = $1`, [ids[4].id]);
            const cl = [];
            for (const [name, tel] of [
                ['João Mabunda', '849998877'],
                ['Maria Cossa', '823456789'],
                ['Rosa Sitoe', '867778899'],
                ['Pedro Langa', '845551234'],
            ])
                cl.push(await customers.create(f.eid, customerSchema.parse({ name, phone: tel })));
            await salesOld(
                f,
                ids,
                cl.map((c: any) => c.id),
                700,
            );
            await clearCashRegisterDemo();
            console.log('  ✔ Farmácia Esperança — utilizador FAR-DEMO-FARM / demo1234');
        });

    // ------------------------------------------------------------------ ferragem
    const g = await company('ferragem', 'Ferragem Progresso', 'FER-DEMO-FERR', '860000002');
    if (g)
        await withCompany(g.eid, async () => {
            await openCashRegister(g, 5000, 'Demo');
            const mats: any[] = [
                ['Cimento Portland 42.5', 'Cimento e agregados', 'kg', true, 'bag', 50, 12, 560, 9, 0, 0],
                ['Varão de ferro 12mm', 'Ferro e aço', 'bar', false, '', 0, 480, 0, 380, 450, 20],
                ['Pregos 3"', 'Parafusos e pregos', 'kg', true, 'cash_register', 25, 150, 3400, 100, 130, 10],
                ['Arame queimado', 'Ferro e aço', 'kg', true, 'rolo', 25, 140, 3200, 95, 0, 0],
                ['Tinta plástica branca', 'Tintas', 'litro', false, 'balde', 20, 210, 3900, 140, 0, 0],
                ['Tubo PVC 1/2"', 'Canalização', 'm', true, 'bar', 6, 45, 250, 28, 0, 0],
                ['Cabo eléctrico 2,5mm', 'Electricidade', 'm', true, 'rolo', 100, 38, 3500, 24, 0, 0],
                ['Areia grossa', 'Cimento e agregados', 'm³', true, '', 0, 1800, 0, 1200, 0, 0],
                ['Martelo de carpinteiro', 'Ferramentas', 'un', false, '', 0, 650, 0, 420, 0, 0],
                ['Tábua de pinho 3m', 'Madeira', 'un', false, '', 0, 320, 0, 210, 290, 30],
            ];
            const ids: { id: number; pack: boolean }[] = [];
            for (const [name, cat, un, frac, pack, nPack, pv, pe, pc, pg, qg] of mats) {
                const d = productSchema.parse({
                    name,
                    category_id: await catId(g, cat),
                    unidade: un,
                    allow_fraction: frac,
                    embalagem: pack,
                    pack_units: nPack,
                    sale_price: pv,
                    pack_price: pe,
                    cost_price: pc,
                    wholesale_price: pg,
                    wholesale_qty: qg,
                    min_stock: pack ? nPack * 4 : 20,
                    initial_stock: pack ? nPack * 2000 : 9000,
                });
                const p: any = await products.create(g, d);
                ids.push({ id: p.id, pack: !!pack });
            }
            const cl = [];
            for (const [name, tel] of [
                ['Construtora Matola Lda', '842223344'],
                ['Alberto Chissano', '826667788'],
                ['Obras Xai-Xai', '871112233'],
            ])
                cl.push(await customers.create(g.eid, customerSchema.parse({ name, phone: tel })));
            await salesOld(
                g,
                ids,
                cl.map((c: any) => c.id),
                450,
            );
            await clearCashRegisterDemo();
            console.log('  ✔ Ferragem Progresso — utilizador FER-DEMO-FERR / demo1234');
        });
    // ------------------------------------------------------------------ comércio
    const l = await company('comercio', 'Loja Bom Preço', 'COM-DEMO-LOJA', '870000003');
    if (l)
        await withCompany(l.eid, async () => {
            await openCashRegister(l, 1500, 'Demo');
            const arts: any[] = [
                ['Arroz 25kg', 'Mercearia', 'un', false, '', 0, 1450, 0, 1150],
                ['Óleo alimentar 1L', 'Mercearia', 'garrafa', false, 'cash_register', 12, 145, 1650, 110],
                ['Açúcar castanho 1kg', 'Mercearia', 'kg', true, 'bag', 25, 85, 2000, 65],
                ['Refrigerante 330ml', 'Bebidas', 'lata', false, 'fardo', 24, 45, 960, 30],
                ['Água mineral 1,5L', 'Bebidas', 'garrafa', false, 'fardo', 6, 50, 270, 33],
                ['Sabão em barra', 'Higiene e limpeza', 'un', false, 'cash_register', 40, 35, 1250, 22],
                ['Detergente em pó 1kg', 'Higiene e limpeza', 'un', false, '', 0, 180, 0, 125],
                ['Caderno A4 96 folhas', 'Papelaria', 'un', false, 'pack', 10, 75, 650, 45],
                ['Chinelos', 'Vestuário e calçado', 'par', false, '', 0, 250, 0, 140],
                ['Carregador USB', 'Electrónica', 'un', false, '', 0, 450, 0, 260],
            ];
            const ids: { id: number; pack: boolean }[] = [];
            for (const [name, cat, un, frac, pack, nPack, pv, pe, pc] of arts) {
                const p: any = await products.create(
                    l,
                    productSchema.parse({
                        name,
                        category_id: await catId(l, cat),
                        unidade: un,
                        allow_fraction: frac,
                        embalagem: pack,
                        pack_units: nPack,
                        sale_price: pv,
                        pack_price: pe,
                        cost_price: pc,
                        min_stock: pack ? nPack * 3 : 10,
                        initial_stock: pack ? nPack * 800 : 4000,
                    }),
                );
                ids.push({ id: p.id, pack: !!pack });
            }
            const cl = [];
            for (const [name, tel] of [
                ['Restaurante Costa do Sol', '843334455'],
                ['Escola Primária Polana', '829998877'],
            ])
                cl.push(await customers.create(l.eid, customerSchema.parse({ name, phone: tel })));
            await salesOld(
                l,
                ids,
                cl.map((c: any) => c.id),
                500,
            );
            await clearCashRegisterDemo();
            console.log('  ✔ Loja Bom Preço — utilizador COM-DEMO-LOJA / demo1234');
        });
    // ------------------------------------------------------------------ restaurante
    const r = await company('restaurante', 'Restaurante Sabor da Terra', 'RES-DEMO-DONO', '840000004');
    if (r)
        await withCompany(r.eid, async () => {
            const hash = await bcrypt.hash('demo1234', 11);
            const accounts: [string, string, string][] = [
                ['Paulo Gestor', 'gerente', 'RES-DEMO-GEST'],
                ['Maria Trabalhadora', 'operador', 'RES-DEMO-TRAB'],
            ];
            const uids: number[] = [];
            for (const [name, role, code] of accounts)
                uids.push(
                    (await um<{ id: number }>(
                        `INSERT INTO users (company_id, name, email, "user", role, password_hash) VALUES ($1,$2,'',$3,$4,$5) RETURNING id`,
                        [r.eid, name, code, role, hash],
                    ))!.id,
                );
            await openCashRegister(r, 1000, 'Demo');
            const dishes: any[] = [
                // nome, categoria, ícone, descrição, unidade, preço, custo, controla stock
                ['Salada mista', 'Entradas', '🥗', 'Alface, tomate, cebola, pepino e ovo cozido', 'dose', 180, 60, false],
                ['Chamuças (4 un)', 'Entradas', '🥟', 'Chamuças de carne picada, estaladiças', 'dose', 150, 55, false],
                ['Frango grelhado', 'Grelhados', '🍗', 'Meio frango à zambeziana com batata frita ou xima', 'dish', 450, 190, false],
                ['Bife com ovo', 'Grelhados', '🥩', 'Bife de vaca, ovo estrelado, arroz e salada', 'dish', 520, 230, false],
                [
                    'Matapa com caranguejo',
                    'Pratos principais',
                    '🥘',
                    'Folhas de mandioca com amendoim e coco, servida com arroz',
                    'dish',
                    480,
                    200,
                    false,
                ],
                ['Caril de galinha', 'Pratos principais', '🍛', 'Caril suave com arroz branco', 'dish', 420, 170, false],
                ['Camarão grelhado', 'Mariscos', '🦐', '500 g de camarão com molho de alho e limão', 'dish', 950, 520, false],
                ['Peixe do dia', 'Mariscos', '🐟', 'Peixe fresco grelhado com legumes', 'dish', 600, 280, false],
                ['Batata frita', 'Acompanhamentos', '🍟', '', 'dose', 100, 30, false],
                ['Xima', 'Acompanhamentos', '🍚', '', 'dose', 60, 15, false],
                ['Pudim caseiro', 'Sobremesas', '🍮', 'Pudim de leite com caramelo', 'fatia', 120, 35, false],
                ['Salada de frutas', 'Sobremesas', '🍉', 'Manga, papaia, ananás e banana', 'dose', 130, 45, false],
                ['Refrigerante 330ml', 'Bebidas', '🥤', '', 'lata', 60, 35, true],
                ['Sumo natural de manga', 'Bebidas', '🧃', 'Feito na hora', 'copo', 90, 30, false],
                ['Água 500ml', 'Bebidas', '💧', '', 'garrafa', 40, 20, true],
                ['Cerveja 2M', 'Bebidas', '🍺', '', 'garrafa', 90, 55, true],
                ['Café expresso', 'Cafetaria', '☕', '', 'chávena', 60, 15, false],
            ];
            const ids: { id: number; pack: boolean }[] = [];
            const byName: Record<string, number> = {};
            for (const [name, cat, icon, description, un, pv, pc, stock] of dishes) {
                const p: any = await products.create(
                    r,
                    productSchema.parse({
                        name,
                        category_id: await catId(r, cat),
                        icon,
                        description,
                        unidade: un,
                        sale_price: pv,
                        cost_price: pc,
                        track_stock: stock,
                        initial_stock: stock ? 5000 : 0,
                        min_stock: stock ? 24 : 0,
                    }),
                );
                ids.push({ id: p.id, pack: false });
                byName[name] = p.id;
            }
            const cl = [];
            for (const [name, tel] of [
                ['Sr. Mondlane', '845556677'],
                ['Escritório Polana', '823334455'],
            ])
                cl.push(await customers.create(r.eid, customerSchema.parse({ name, phone: tel })));
            await salesOld(
                r,
                ids,
                cl.map((c: any) => c.id),
                600,
            );
            await clearCashRegisterDemo();
            await openCashRegister(r, 1000, 'Demo');
            // menu do dia com preço especial
            await restaurant.setDailyMenu(r.eid, restaurant.today(), [
                { product_id: byName['Matapa com caranguejo'], special_price: 400, highlight: true },
                { product_id: byName['Frango grelhado'], special_price: null, highlight: false },
                { product_id: byName['Peixe do dia'], special_price: 550, highlight: false },
                { product_id: byName['Sumo natural de manga'], special_price: 70, highlight: false },
            ]);
            // cliente com conta online e alguns pedidos em curso
            const cid = (await um<{ id: number }>(
                `INSERT INTO customers (company_id, name, phone, address, password_hash, obs) VALUES ($1,'Rui Cliente','849990000','Av. Julius Nyerere 100, Polana',$2,'Conta criada na página online') RETURNING id`,
                [r.eid, hash],
            ))!.id;
            const base = { mesa: '', customer_id: null, customer_name: '', phone: '', address: '', obs: '' };
            const p1 = await restaurant.createOrder(
                r.eid,
                {
                    ...base,
                    type: 'mesa',
                    mesa: '3',
                    items: [
                        { product_id: byName['Matapa com caranguejo'], qty: 2, obs: '' },
                        { product_id: byName['Cerveja 2M'], qty: 2, obs: 'bem gelada' },
                    ],
                },
                'balcao',
                uids[1],
            );
            const p2 = await restaurant.createOrder(
                r.eid,
                {
                    ...base,
                    type: 'levar',
                    customer_name: 'Ana',
                    phone: '841112222',
                    items: [{ product_id: byName['Frango grelhado'], qty: 1, obs: 'com xima' }],
                },
                'balcao',
                uids[1],
            );
            const p3 = await restaurant.createOrder(
                r.eid,
                {
                    ...base,
                    type: 'entrega',
                    customer_id: cid,
                    customer_name: 'Rui Cliente',
                    phone: '849990000',
                    address: 'Av. Julius Nyerere 100, Polana',
                    obs: 'Tocar à campainha',
                    items: [
                        { product_id: byName['Camarão grelhado'], qty: 1, obs: '' },
                        { product_id: byName['Sumo natural de manga'], qty: 2, obs: '' },
                    ],
                },
                'online',
                null,
            );
            const p4 = await restaurant.createOrder(
                r.eid,
                {
                    ...base,
                    type: 'mesa',
                    mesa: '7',
                    items: [
                        { product_id: byName['Bife com ovo'], qty: 1, obs: 'bem passado' },
                        { product_id: byName['Refrigerante 330ml'], qty: 1, obs: '' },
                    ],
                },
                'balcao',
                uids[1],
            );
            await restaurant.changeStatus(p1, 'preparacao');
            await restaurant.changeStatus(p2, 'preparacao');
            await restaurant.changeStatus(p2, 'pronto');
            await restaurant.changeStatus(p4, 'preparacao');
            await restaurant.changeStatus(p4, 'pronto');
            await restaurant.changeStatus(p4, 'entregue');
            await query(`UPDATE orders SET created_at = now() - (random() * interval '25 minutes') WHERE company_id = $1`, [r.eid]);
            void p3;
            console.log('  ✔ Restaurante Sabor da Terra — RES-DEMO-DONO / RES-DEMO-GEST / RES-DEMO-TRAB (demo1234)');
            console.log('    Página dos clientes: /r/restaurante-sabor-da-terra  (cliente 84 999 0000 / demo1234)');
        });
    await sequelize.close();
}

/** Cria vendas reais (com stock e lotes) e depois espalha-as pelos últimos ~400 dias, mais nos meses recentes. */
async function salesOld(s: Session, prods: { id: number; pack: boolean }[], customerIds: number[], n: number) {
    const hardware = s.type === 'ferragem';
    for (let i = 0; i < n; i++) {
        const items = Array.from({ length: random(1, 3) }, () => {
            const p = choose(prods);
            const mode = p.pack && Math.random() < 0.55 ? ('embalagem' as const) : ('unidade' as const);
            const qty = mode === 'embalagem' ? random(1, hardware ? 6 : 2) : hardware ? random(1, 40) / 2 : random(1, 12);
            return { product_id: p.id, mode, qty };
        });
        const unique = [...new Map(items.map((x) => [`${x.product_id}:${x.mode}`, x])).values()];
        try {
            const v: any = await createSale(s, {
                customer_id: Math.random() < 0.35 ? choose(customerIds) : null,
                items: unique,
                discount: 0,
                payments: [
                    {
                        method: choose([
                            'numerario',
                            'numerario',
                            'mpesa',
                            'mpesa',
                            'emola',
                            'cartao',
                            hardware ? 'transferencia' : 'numerario',
                        ]),
                        value: 1e7,
                    },
                ],
                prescription_number: 'R-' + random(1000, 9999),
                prescription_doctor: '',
                quote_id: null,
                obs: '',
            }).catch(async (e) => {
                if (/troco/.test(e.message)) return null;
                throw e;
            });
            if (!v) {
                // pagamento electrónico com valor exacto
                const t: any = await createSale(s, {
                    customer_id: null,
                    items: unique,
                    discount: 0,
                    payments: [{ method: 'numerario', value: 1e7 }],
                    prescription_number: 'R-1',
                    prescription_doctor: '',
                    quote_id: null,
                    obs: '',
                });
                await go_back(t.id);
            } else await go_back(v.id);
        } catch {
            /* sem stock: ignora */
        }
    }
    // pagamentos: valor = total (o 1e7 era só para passar a validação); troco 0
    await query(`UPDATE sale_payments vp SET value = v.total FROM sales v WHERE v.id = vp.sale_id AND v.company_id = $1`, [s.eid]);
    await query(`UPDATE sales SET received = total, change_due = 0 WHERE company_id = $1`, [s.eid]);
    await query(
        `UPDATE sales SET prescription_number = '' WHERE company_id = $1 AND id NOT IN (
        SELECT DISTINCT vi.sale_id FROM sale_items vi JOIN products p ON p.id = vi.product_id WHERE p.requires_prescription)`,
        [s.eid],
    );
}

/** No fim da demo o caixa começa limpo (as vendas antigas não ficam no caixa de hoje). */
async function clearCashRegisterDemo() {
    await query('UPDATE sales SET cash_register_id = NULL');
    await query('DELETE FROM cash_movements');
    await query('DELETE FROM cash_registers');
}

async function go_back(saleId: number) {
    // ~3% hoje, o resto espalhado pelos últimos ~14 meses, com um pouco mais de peso nos meses recentes
    const r = Math.random();
    const days = r < 0.03 ? 0 : Math.floor(Math.pow(Math.random(), 1.25) * 420);
    const minutes = random(8 * 60, 18 * 60);
    await query(
        `UPDATE sales SET created_at = date_trunc('day', now()) - ($1 || ' days')::interval + ($2 || ' minutes')::interval WHERE id = $3`,
        [days, minutes, saleId],
    );
    await query(`UPDATE sales SET created_at = now() - interval '5 minutes' WHERE id = $1 AND created_at > now()`, [saleId]);
}

main().catch(async (e) => {
    console.error(e);
    await sequelize.close();
    process.exit(1);
});
