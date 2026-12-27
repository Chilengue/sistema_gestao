// scripts/teste.ts — testa a API de ponta a ponta numa base de dados PostgreSQL de testes.
// Uso (a base de testes é APAGADA e criada de novo):
//   DATABASE_ADMIN_URL=postgres://postgres:SENHA@localhost:5432/postgres \
//   DATABASE_URL=postgres://gestao_teste_app:teste123@localhost:5432/gestao_teste \
//   PLATFORM_EMAIL=dono@plataforma.co.mz PLATFORM_PASSWORD=DonoSeguro2026  npm test
// A aplicação liga-se com um utilizador SEM superpoderes, por isso o isolamento por empresa (RLS) é testado a sério.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { Client } from 'pg';
import { sequelize, withCompany, withPlatform, query, um, checkRole, prepareIsolation, runFile } from '../src/db/connection';
import { migrate } from '../src/db/migrate';
import { prepareBaseData } from '../src/db/create-db';
import { createApp } from '../src/app';
import { createFirstAdmin } from '../src/modules/platform/platform.routes';

let base = '';
let ok = 0;

class Customer {
    cookie = '';
    agent = ''; // User-Agent (para testar o registo de acessos)
    async ask(method: string, url: string, body?: unknown) {
        const r = await fetch(base + url, {
            method: method,
            headers: {
                'Content-Type': 'application/json',
                ...(this.cookie ? { Cookie: this.cookie } : {}),
                ...(this.agent ? { 'User-Agent': this.agent } : {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const c = r.headers.get('set-cookie');
        if (c) this.cookie = c.split(';')[0];
        return { status: r.status, data: (await r.json()) as any };
    }
    get = (u: string) => this.ask('GET', u);
    post = (u: string, c?: unknown) => this.ask('POST', u, c ?? {});
    put = (u: string, c: unknown) => this.ask('PUT', u, c);
    patch = (u: string, c: unknown) => this.ask('PATCH', u, c);
}

async function check(name: string, fn: () => Promise<void>) {
    try {
        await fn();
        ok++;
        console.log(`  ✔ ${name}`);
    } catch (e) {
        console.error(`  ✖ ${name}\n    ${(e as Error).message}`);
        process.exitCode = 1;
    }
}

async function main() {
    if (!/teste|test/.test(new URL(process.env.DATABASE_URL || 'x://x/x').pathname))
        throw new Error('Use uma base de dados de testes (o nome deve conter "teste").');
    if (!process.env.DATABASE_ADMIN_URL) throw new Error('Defina DATABASE_ADMIN_URL (utilizador postgres) para recriar a base de testes.');
    const admin = new Client({ connectionString: process.env.DATABASE_ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${new URL(process.env.DATABASE_URL!).pathname.slice(1)} WITH (FORCE)`);
    await admin.end();
    await prepareBaseData(process.env.DATABASE_ADMIN_URL, process.env.DATABASE_URL!, () => undefined);
    await migrate(false);
    await prepareIsolation();
    await createFirstAdmin();
    const srv = createApp().listen(0);
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api`;

    const pharm = new Customer();
    const hw = new Customer();
    let paracetamol = 0,
        amoxi = 0,
        cement = 0,
        nails = 0,
        customerPharm = 0;
    let codeAna = '',
        codeCarlos = '';

    console.log('\nEmpresas e login');
    await check('cria farmácia com administrador', async () => {
        const r = await pharm.post('/auth/register', {
            company: { name: 'Farmácia Esperança', type: 'farmacia', nuit: '400123456', phone: '84 123 4567', email: '' },
            admin: { name: 'Ana Macuácua', email: 'ana@farmacia.co.mz', password: 'segredo123', confirm: 'segredo123' },
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.company.type, 'farmacia');
        assert.equal(r.data.company.colors.primary, '#059669');
        codeAna = r.data.credentials.user;
        assert.match(codeAna, /^FAR-[A-Z2-9]{4}-[A-Z2-9]{4}$/, 'código de farmácia FAR-XXXX-XXXX');
        assert.ok(r.data.units.base.includes('comprimido'));
    });
    await check('cria ferragem com administrador', async () => {
        const r = await hw.post('/auth/register', {
            company: { name: 'Ferragem Progresso', type: 'ferragem', phone: '+258 86 555 0000' },
            admin: { name: 'Carlos Nhantumbo', email: 'carlos@ferragem.co.mz', password: 'ferro2026x', confirm: 'ferro2026x' },
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.company.colors.primary, '#c2410c');
        codeCarlos = r.data.credentials.user;
        assert.match(codeCarlos, /^FER-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
        assert.equal(r.data.license.status, 'teste', 'começa no período grátis');
        assert.ok(r.data.license.days >= 59 && r.data.license.days <= 60, `2 meses grátis (${r.data.license.days})`);
        assert.equal(r.data.support.phone, '876164747');
    });
    await check('rejeita registo com dados inválidos', async () => {
        const r = await new Customer().post('/auth/register', {
            company: { name: 'X', type: 'padaria', phone: '123' },
            admin: { name: 'A1', email: 'mau', password: 'curta', confirm: 'outra' },
        });
        assert.equal(r.status, 400);
        for (const c of ['company.name', 'company.type', 'company.phone', 'admin.name', 'admin.password'])
            assert.ok(r.data.fields[c], `falta erro em ${c}: ${JSON.stringify(r.data.fields)}`);
    });
    await check('não deixa registar a mesma empresa duas vezes (mesmo email, telefone ou NUIT)', async () => {
        const base = { name: 'Ana Macuácua', password: 'segredo123', confirm: 'segredo123' };
        const sameEmail = await new Customer().post('/auth/register', {
            company: { name: 'Outra Ferragem', type: 'ferragem', phone: '821112233' },
            admin: { ...base, email: 'ANA@farmacia.co.mz' },
        });
        assert.equal(sameEmail.status, 409, JSON.stringify(sameEmail.data));
        assert.ok(sameEmail.data.fields['admin.email']);
        const sameTel = await new Customer().post('/auth/register', {
            company: { name: 'Farmácia Esperança 2', type: 'farmacia', phone: '841234567' },
            admin: { ...base, email: 'novo@x.co.mz' },
        });
        assert.equal(sameTel.status, 409);
        assert.ok(sameTel.data.fields['company.phone']);
        const sameNuit = await new Customer().post('/auth/register', {
            company: { name: 'Outra', type: 'comercio', phone: '821119999', nuit: '400123456' },
            admin: { ...base, email: 'n2@x.co.mz' },
        });
        assert.equal(sameNuit.status, 409);
        // 4 pedidos ao mesmo tempo com os mesmos dados → só 1 empresa é criada
        const data = { company: { name: 'Loja Dupla', type: 'comercio', phone: '829990000' }, admin: { ...base, email: 'dupla@x.co.mz' } };
        const rs = await Promise.all([1, 2, 3, 4].map(() => new Customer().post('/auth/register', data)));
        assert.deepEqual(rs.map((x) => x.status).sort(), [201, 409, 409, 409]);
        await withPlatform(async () =>
            assert.equal((await um('SELECT count(*)::int AS n FROM companies WHERE phone = $1', ['829990000'])).n, 1),
        );
    });
    await check('códigos gerados nunca se repetem (1000 gerados)', async () => {
        const { generateCode } = await import('../src/shared/utils/codes');
        const s = new Set(Array.from({ length: 1000 }, () => generateCode('comercio')));
        assert.equal(s.size, 1000);
        assert.ok(
            [...s].every((c) => /^COM-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(c)),
            'sem I, O, 0 ou 1',
        );
    });
    await check('login com o código (aceita minúsculas e sem hífens)', async () => {
        const c = new Customer();
        assert.equal((await c.post('/auth/login', { user: codeAna, password: 'errada' })).status, 401);
        assert.equal(
            (await c.post('/auth/login', { user: 'ana@farmacia.co.mz', password: 'segredo123' })).status,
            400,
            'email já não serve para entrar',
        );
        const r = await c.post('/auth/login', { user: codeAna.toLowerCase().replace(/-/g, ' '), password: 'segredo123' });
        assert.equal(r.status, 200);
        assert.equal((await c.get('/auth/me')).data.company.name, 'Farmácia Esperança');
    });
    await check('sem sessão não entra', async () => {
        assert.equal((await new Customer().get('/products')).status, 401);
    });
    await check('endereços antigos em português continuam a funcionar (/api/produtos → /api/products)', async () => {
        assert.equal((await pharm.get('/produtos')).status, 200);
        assert.equal((await pharm.get('/auth/eu')).status, 200);
        assert.equal((await pharm.get('/relatorios/vendas-dia')).status, 200);
        const { caminhoNewOne } = await import('../src/routes/legacy-routes');
        assert.equal(caminhoNewOne('/compras/3/receber'), '/purchases/3/receive');
        assert.equal(caminhoNewOne('/financeiro/receber/3/pagamento'), '/finance/receivables/3/payment');
        assert.equal(caminhoNewOne('/publico/vendas/pedidos'), '/public/vendas/orders', 'o nome do restaurante não é traduzido');
    });

    console.log('\nBase de dados multi-empresa (RLS)');
    await check('a aplicação liga-se SEM superpoderes (o RLS aplica-se)', async () => {
        assert.equal((await checkRole()).ignoresRls, false);
    });

    console.log('\nCaixa');
    await check('sem caixa aberto não vende', async () => {
        const r = await pharm.post('/sales', { items: [{ product_id: 1, qty: 1 }], payments: [{ method: 'numerario', value: 10 }] });
        assert.equal(r.status, 409, JSON.stringify(r.data));
        assert.match(r.data.erro, /caixa/i);
    });
    await check('abre caixa com fundo', async () => {
        const a = await pharm.post('/cash-register/open', { background: 500 });
        assert.equal(a.status, 201, JSON.stringify(a.data));
        assert.equal(a.data.expected_now.numerario, 500);
        assert.equal((await pharm.post('/cash-register/open', { background: 1 })).status, 409);
        assert.equal((await hw.post('/cash-register/open', { background: 1000 })).status, 201);
    });

    console.log('\nCores e definições');
    await check('muda e repõe cores', async () => {
        let r = await pharm.put('/company/colors', { primary: '#7c3aed', menu: '#1e1b4b', highlight: '#f43f5e', background: '#faf5ff' });
        assert.equal(r.data.company.colors.primary, '#7c3aed');
        assert.equal(
            (await pharm.put('/company/colors', { primary: 'roxo', menu: '#000000', highlight: '#000000', background: '#000000' })).status,
            400,
        );
        r = await pharm.post('/company/colors/reset');
        assert.equal(r.data.company.colors.primary, '#059669');
    });

    console.log('\nProdutos e stock');
    await check('farmácia: medicamento por caixa e comprimido com lote', async () => {
        const r = await pharm.post('/products', {
            name: 'Paracetamol 500mg',
            unidade: 'comprimido',
            embalagem: 'caixa',
            pack_units: 20,
            sale_price: 5,
            pack_price: 90,
            cost_price: 3,
            active_ingredient: 'Paracetamol',
            dosage: '500mg',
            track_batches: true,
            initial_stock: 100,
            batch_initial: 'L001',
            expiry_initial: '2030-12-31',
            min_stock: 40,
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        paracetamol = r.data.id;
        assert.equal(r.data.stock, 100);
        // segundo lote que expira antes → deve sair primeiro (FEFO)
        const e = await pharm.post('/stock/entries', {
            product_id: paracetamol,
            quantity: 2,
            mode: 'embalagem',
            unit_cost: 60,
            batch: 'L000',
            expiry: '2029-01-31',
        });
        assert.equal(e.status, 201, JSON.stringify(e.data));
        assert.equal(e.data.saldo, 140);
        // lote expirado: conta no stock mas não se vende
        const x = await pharm.post('/stock/entries', { product_id: paracetamol, quantity: 10, batch: 'VELHO', expiry: '2020-01-01' });
        assert.equal(x.data.saldo, 150);
    });
    await check('farmácia: antibiótico exige receita', async () => {
        const r = await pharm.post('/products', {
            name: 'Amoxicilina 500mg',
            unidade: 'cápsula',
            embalagem: 'caixa',
            pack_units: 16,
            sale_price: 12,
            cost_price: 7,
            requires_prescription: true,
            track_batches: true,
            initial_stock: 32,
            batch_initial: 'A1',
            expiry_initial: '2031-06-30',
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        amoxi = r.data.id;
    });
    await check('ferragem: cimento por kg e por saco, pregos ao kg com grosso', async () => {
        let r = await hw.post('/products', {
            name: 'Cimento Portland 42.5',
            unidade: 'kg',
            allow_fraction: true,
            embalagem: 'saco',
            pack_units: 50,
            sale_price: 12,
            pack_price: 550,
            cost_price: 9,
            initial_stock: 1000,
            brand: 'Cimentos de Moçambique',
            track_batches: true,
            requires_prescription: true,
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.track_batches, false, 'ferragem não usa lotes');
        cement = r.data.id;
        r = await hw.post('/products', {
            name: 'Pregos 3"',
            unidade: 'kg',
            allow_fraction: true,
            sale_price: 150,
            wholesale_price: 130,
            wholesale_qty: 10,
            cost_price: 100,
            initial_stock: 50,
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        nails = r.data.id;
    });
    await check('valida produto (embalagem sem quantidade, grosso maior que preço)', async () => {
        const r = await hw.post('/products', {
            name: 'Tinta',
            unidade: 'litro',
            embalagem: 'lata',
            sale_price: 100,
            wholesale_price: 120,
            wholesale_qty: 5,
        });
        assert.equal(r.status, 400);
        assert.ok(r.data.fields.pack_units && r.data.fields.wholesale_price);
    });
    await check('produtos de uma empresa não aparecem na outra', async () => {
        assert.equal((await hw.get(`/products/${paracetamol}`)).status, 404);
        assert.ok(!(await hw.get('/products')).data.some((p: any) => p.id === paracetamol));
    });

    console.log('\nClientes (um registo por empresa)');
    await check('cria cliente com dados válidos (telefone normalizado)', async () => {
        const r = await pharm.post('/customers', {
            name: 'João Mabunda',
            phone: '+258 84 999 8877',
            email: 'Joao@Mail.com',
            nuit: '123 456 789',
            document: '110100123456a',
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.phone, '849998877');
        assert.equal(r.data.email, 'joao@mail.com');
        assert.equal(r.data.document, '110100123456A');
        customerPharm = r.data.id;
    });
    await check('rejeita o mesmo cliente outra vez na mesma empresa', async () => {
        const r = await pharm.post('/customers', { name: 'João M.', phone: '849998877' });
        assert.equal(r.status, 409);
        assert.match(r.data.fields.phone, /João Mabunda/);
        const r2 = await pharm.post('/customers', { name: 'Outro Nome', phone: '821234567', nuit: '123456789' });
        assert.equal(r2.status, 409);
        assert.ok(r2.data.fields.nuit);
    });
    await check('o mesmo cliente pode registar-se noutra empresa', async () => {
        const r = await hw.post('/customers', { name: 'João Mabunda', phone: '849998877', nuit: '123456789' });
        assert.equal(r.status, 201, JSON.stringify(r.data));
    });
    await check('verificação em tempo real indica duplicado', async () => {
        const r = await pharm.get('/customers/check?phone=84%20999%208877');
        assert.equal(r.data.phone.id, customerPharm);
    });
    await check('valida campos do cliente', async () => {
        const r = await pharm.post('/customers', { name: 'J', phone: '12345', email: 'x@', nuit: '12', birth_date: '2999-01-01' });
        assert.equal(r.status, 400);
        for (const c of ['name', 'phone', 'email', 'nuit', 'birth_date']) assert.ok(r.data.fields[c], `falta ${c}`);
    });

    console.log('\nVendas');
    let salePharm = 0;
    await check('farmácia: vende 1 caixa + 6 comprimidos, sai do lote que expira primeiro', async () => {
        const r = await pharm.post('/sales', {
            customer_id: customerPharm,
            items: [
                { product_id: paracetamol, mode: 'embalagem', qty: 1 },
                { product_id: paracetamol, mode: 'unidade', qty: 6 },
            ],
            payments: [{ method: 'numerario', value: 200 }],
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        salePharm = r.data.id;
        assert.equal(r.data.total, 120); // 90 + 6×5
        assert.equal(r.data.change_due, 80);
        assert.equal(r.data.items[0].sale_unit, 'caixa');
        assert.equal(r.data.items[0].quantity, 20);
        assert.equal(r.data.items[0].batches[0].number, 'L000');
        const p = (await pharm.get(`/products/${paracetamol}`)).data;
        assert.equal(p.stock, 124);
    });
    await check('farmácia: não vende lote expirado', async () => {
        const r = await pharm.post('/sales', {
            items: [{ product_id: paracetamol, mode: 'unidade', qty: 125 }],
            payments: [{ method: 'numerario', value: 1000 }],
        });
        assert.equal(r.status, 409);
        assert.match(r.data.erro, /expirados/);
    });
    await check('farmácia: sem número de receita não vende antibiótico', async () => {
        const without = await pharm.post('/sales', {
            items: [{ product_id: amoxi, mode: 'embalagem', qty: 1 }],
            payments: [{ method: 'mpesa', value: 192 }],
        });
        assert.equal(without.status, 400);
        const withValue = await pharm.post('/sales', {
            items: [{ product_id: amoxi, mode: 'embalagem', qty: 1 }],
            payments: [{ method: 'mpesa', value: 192 }],
            prescription_number: 'R-2026-001',
        });
        assert.equal(withValue.status, 201, JSON.stringify(withValue.data));
    });
    await check('ferragem: 2 sacos de cimento + 12,5 kg de pregos (preço de grosso)', async () => {
        const r = await hw.post('/sales', {
            items: [
                { product_id: cement, mode: 'embalagem', qty: 2 },
                { product_id: nails, mode: 'unidade', qty: 12.5 },
                { product_id: cement, mode: 'unidade', qty: 7.5 },
            ],
            payments: [
                { method: 'mpesa', value: 1000 },
                { method: 'numerario', value: 2000 },
            ],
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.total, 1100 + 1625 + 90); // 2×550 + 12,5×130 + 7,5×12
        assert.equal((await hw.get(`/products/${cement}`)).data.stock, 892.5);
    });
    await check('não deixa vender mais do que há', async () => {
        const r = await hw.post('/sales', {
            items: [{ product_id: nails, mode: 'unidade', qty: 100 }],
            payments: [{ method: 'numerario', value: 99999 }],
        });
        assert.equal(r.status, 409);
    });
    await check('pagamento insuficiente e troco de M-Pesa são rejeitados', async () => {
        let r = await hw.post('/sales', {
            items: [{ product_id: nails, mode: 'unidade', qty: 1 }],
            payments: [{ method: 'numerario', value: 10 }],
        });
        assert.equal(r.status, 400);
        r = await hw.post('/sales', {
            items: [{ product_id: nails, mode: 'unidade', qty: 1 }],
            payments: [{ method: 'mpesa', value: 500 }],
        });
        assert.equal(r.status, 400);
    });
    await check('cancelar venda devolve ao mesmo lote', async () => {
        const r = await pharm.post(`/sales/${salePharm}/cancel`, { reason: 'Cliente desistiu' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.status, 'cancelada');
        assert.equal((await pharm.get(`/products/${paracetamol}`)).data.stock, 150);
        const batches = (await pharm.get(`/stock/batches/${paracetamol}`)).data;
        assert.equal(batches.find((l: any) => l.number === 'L000').quantity, 40);
    });

    console.log('\nOrçamentos (ferragem)');
    await check('orçamento → venda com o preço garantido', async () => {
        const o = await hw.post('/quotes', { customer_name: 'Obra Matola', items: [{ product_id: cement, mode: 'embalagem', qty: 10 }] });
        assert.equal(o.status, 201, JSON.stringify(o.data));
        await hw.put(`/products/${cement}`, { ...(await hw.get(`/products/${cement}`)).data, pack_price: 600, expiry_initial: '' });
        const v = await hw.post('/sales', {
            quote_id: o.data.id,
            items: [{ product_id: cement, mode: 'embalagem', qty: 10 }],
            payments: [{ method: 'transferencia', value: 5500 }],
        });
        assert.equal(v.status, 201, JSON.stringify(v.data));
        assert.equal(v.data.total, 5500);
        assert.equal((await hw.get(`/quotes/${o.data.id}`)).data.status, 'convertido');
    });
    await check('farmácia também faz orçamentos (proformas)', async () => {
        assert.equal((await pharm.get('/quotes')).status, 200);
    });
    await check('recibo: dados do cabeçalho, modelo VD em A5 e ícones dos produtos na cotação e na venda', async () => {
        const receipt = {
            paper: 'a5',
            layout: 'vd',
            header: '',
            rodape: 'Obrigado!',
            show_vat: true,
            iva: 16,
            copies: 2,
            auto_print: false,
            icon: '🚗',
            designation: 'Sociedade Unipessoal, Lda',
            activity: 'Venda de todo tipo de peças de viaturas',
            mobiles: '85 075 5680 / 86 735 0762',
            locality: 'Maputo - Moçambique',
            sale_title: 'VENDA A DINHEIRO',
            quote_title: 'COTAÇÃO',
            show_icons: true,
        };
        const r = await hw.put('/company/receipt', receipt);
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.company.config.receipt.activity, receipt.activity);
        assert.equal(r.data.company.config.receipt.layout, 'vd');
        assert.equal((await hw.put('/company/receipt', { ...receipt, icon: 'img:999999' })).status, 400, 'logótipo de foto inexistente');
        assert.equal((await hw.put('/company/receipt', { ...receipt, paper: 'a3' })).status, 400);
        const p = (await hw.get(`/products/${cement}`)).data;
        await hw.put(`/products/${cement}`, { ...p, icon: '🧱', expiry_initial: '' });
        const o = await hw.post('/quotes', { customer_name: 'Oficina', items: [{ product_id: cement, mode: 'embalagem', qty: 1 }] });
        assert.equal((await hw.get(`/quotes/${o.data.id}`)).data.items[0].icon, '🧱');
        const v = await hw.post('/sales', {
            items: [{ product_id: cement, mode: 'embalagem', qty: 1 }],
            payments: [{ method: 'numerario', value: 600 }],
        });
        assert.equal(v.status, 201, JSON.stringify(v.data));
        assert.equal(v.data.items[0].icon, '🧱');
        // desfaz para não mexer nos totais verificados mais à frente (painel)
        assert.equal((await hw.post(`/sales/${v.data.id}/cancel`, { reason: 'Teste do recibo' })).status, 200);
        await hw.post(`/quotes/${o.data.id}/cancel`);
    });

    console.log('\nIVA, tipo de cliente / compra e validade da cotação');
    await check('recibo: dois telemóveis (os antigos "A / B" separam-se sozinhos) e logótipo como papel timbrado', async () => {
        const before = (await hw.get('/auth/me')).data.company.config.receipt;
        assert.equal(before.mobiles, '85 075 5680');
        assert.equal(before.telemovel2, '86 735 0762');
        const r = await hw.put('/company/receipt', { ...before, telemovel2: '84 000 1111', logo_background: true });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.company.config.receipt.telemovel2, '84 000 1111');
        assert.equal(r.data.company.config.receipt.logo_background, true);
        // no separador Empresa: mais três números, que vão para o recibo
        const e = r.data.company;
        const d = await hw.put('/company', {
            name: e.name,
            nuit: e.nuit,
            phone: e.phone,
            email: e.email,
            address: e.address,
            phones_extra: ['86 000 0002', '87 000 0003', ''],
        });
        assert.equal(d.status, 200, JSON.stringify(d.data));
        const rc = d.data.company.config.receipt;
        assert.deepEqual([rc.telemovel2, rc.telemovel3, rc.telemovel4, rc.logo_background], ['86 000 0002', '87 000 0003', '', true]);
        assert.equal(
            (
                await hw.put('/company', {
                    name: e.name,
                    nuit: e.nuit,
                    phone: e.phone,
                    email: e.email,
                    address: e.address,
                    phones_extra: ['1', '2', '3', '4'],
                })
            ).status,
            400,
        );
    });
    await check('cliente empresarial aceita nome de empresa; individual só letras', async () => {
        const co = await hw.post('/customers', {
            type: 'empresa',
            name: 'Construções & Filhos, Lda',
            phone: '841110001',
            nuit: '400111222',
        });
        assert.equal(co.status, 201, JSON.stringify(co.data));
        assert.equal(co.data.type, 'empresa');
        assert.equal((await hw.post('/customers', { type: 'individual', name: 'Construções & Filhos 2', phone: '841110002' })).status, 400);
        assert.equal((await hw.post('/customers', { type: 'outro', name: 'Ana Muianga', phone: '841110003' })).status, 400);
        assert.equal((await hw.get(`/customers/${co.data.id}`)).data.type, 'empresa');
    });
    await check('IVA acrescentado ao total, sem IVA e IVA incluído; tipo de compra no recibo; resumo do caixa', async () => {
        const receipt = (await hw.get('/auth/me')).data.company.config.receipt;
        assert.equal((await hw.put('/company/receipt', { ...receipt, vat_mode: 'acrescido', iva: 16, show_vat: true })).status, 200);
        const item = [{ product_id: cement, mode: 'embalagem', qty: 1 }]; // 600,00
        const ivaBefore = (await hw.get('/cash-register/current')).data.sales.iva;
        // com IVA acrescentado: 600 + 16% = 696; pagar só 600 não chega
        assert.equal(
            (await hw.post('/sales', { items: item, with_vat: true, payments: [{ method: 'numerario', value: 600 }] })).status,
            400,
        );
        const withValue = await hw.post('/sales', {
            items: item,
            with_vat: true,
            purchase_type: 'empresa',
            payments: [{ method: 'mpesa', value: 696 }],
        });
        assert.equal(withValue.status, 201, JSON.stringify(withValue.data));
        assert.deepEqual(
            [
                withValue.data.total,
                withValue.data.vat_rate,
                withValue.data.vat_amount,
                withValue.data.vat_added,
                withValue.data.purchase_type,
            ],
            [696, 16, 96, true, 'empresa'],
        );
        // a mesma venda sem IVA
        const without = await hw.post('/sales', { items: item, with_vat: false, payments: [{ method: 'numerario', value: 600 }] });
        assert.equal(without.status, 201, JSON.stringify(without.data));
        assert.deepEqual(
            [without.data.total, without.data.vat_rate, without.data.vat_amount, without.data.purchase_type],
            [600, 0, 0, 'individual'],
        );
        // o resumo do caixa separa as formas de pagamento e soma o IVA
        const cx = (await hw.get('/cash-register/current')).data;
        assert.equal(Math.round((cx.sales.iva - ivaBefore) * 100) / 100, 96);
        assert.ok(cx.sales.by_method.mpesa >= 696, JSON.stringify(cx.sales));
        assert.equal(
            cx.sales.pago,
            Object.entries(cx.sales.by_method)
                .filter(([f]) => f !== 'credito' && f !== 'sinal')
                .reduce((t, [, v]) => t + (v as number), 0),
        );
        // IVA incluído (modo antigo): o total não muda, só mostra a parte do IVA
        await hw.put('/company/receipt', { ...receipt, vat_mode: 'incluido', iva: 16, show_vat: true });
        const inc = await hw.post('/sales', { items: item, with_vat: true, payments: [{ method: 'numerario', value: 600 }] });
        assert.deepEqual([inc.data.total, inc.data.vat_amount, inc.data.vat_added], [600, 82.76, false]);
        // desfaz para não mexer nos totais verificados mais à frente (painel)
        for (const v of [withValue, without, inc])
            assert.equal((await hw.post(`/sales/${v.data.id}/cancel`, { reason: 'Teste do IVA' })).status, 200);
        assert.equal((await hw.put('/company/receipt', receipt)).status, 200);
    });
    await check('cotação com data de validade escolhida, IVA opcional e tipo de compra', async () => {
        const item = [{ product_id: cement, mode: 'embalagem', qty: 2 }]; // 1200,00
        const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
        assert.equal((await hw.post('/quotes', { customer_name: 'Obra', items: item, expiry: yesterday })).status, 400);
        const from_here = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
        const receipt = (await hw.get('/auth/me')).data.company.config.receipt;
        await hw.put('/company/receipt', { ...receipt, vat_mode: 'acrescido', iva: 16 });
        const c = await hw.post('/quotes', {
            customer_name: 'Construções & Filhos, Lda',
            items: item,
            expiry: from_here,
            with_vat: true,
            purchase_type: 'empresa',
        });
        assert.equal(c.status, 201, JSON.stringify(c.data));
        const o = (await hw.get(`/quotes/${c.data.id}`)).data;
        assert.deepEqual([o.expiry, o.total, o.vat_amount, o.vat_added, o.purchase_type], [from_here, 1392, 192, true, 'empresa']);
        const s = (await hw.get(`/quotes/${(await hw.post('/quotes', { customer_name: 'Obra', items: item, with_vat: false })).data.id}`))
            .data;
        assert.deepEqual([s.total, s.vat_rate], [1200, 0]);
        for (const id of [c.data.id, s.id]) await hw.post(`/quotes/${id}/cancel`);
        await hw.put('/company/receipt', receipt);
    });

    console.log('\nAcessos, foto do utilizador e aviso de stock');
    await check('cada entrada regista o aparelho, o IP e a localização; o administrador termina uma sessão', async () => {
        const tel = new Customer();
        tel.agent =
            'Mozilla/5.0 (Linux; Android 13; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
        const r = await tel.post('/auth/login', {
            user: codeCarlos,
            password: 'ferro2026x',
            device: {
                id: 'aparelho-teste-1',
                name: 'Telemóvel do Carlos',
                screen: '412×915',
                language: 'pt-PT',
                timezone: 'Africa/Maputo',
                tap: true,
            },
        });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal((await tel.put('/account/location', { latitude: -25.9692, longitude: 32.5732, accuracy: 30 })).status, 200);
        const a = (await hw.get('/access-logs')).data.find((x: any) => x.device_id === 'aparelho-teste-1');
        assert.ok(a, 'acesso registado');
        assert.deepEqual(
            [a.device, a.system, a.browser, a.device_type, a.online, a.latitude, a.accuracy_m, a.details.timezone],
            ['Telemóvel do Carlos', 'Android 13', 'Chrome 131', 'telemóvel', true, -25.9692, 30, 'Africa/Maputo'],
        );
        assert.ok(a.ip, 'IP registado');
        // terminar só a sessão desse telemóvel: o próximo pedido dele dá 401, a do computador continua
        assert.equal((await hw.post(`/access-logs/${a.id}/terminate`)).status, 200);
        assert.equal((await tel.get('/products')).status, 401);
        assert.equal((await hw.get('/products')).status, 200);
        assert.ok((await hw.get('/access-logs/actions')).data.some((x: any) => x.action === 'session.terminada'));
        assert.equal((await new Customer().get('/access-logs')).status, 401);
    });
    await check('cada utilizador põe a sua foto (fica na sessão)', async () => {
        const png1x1 =
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        const r = await hw.put('/account/photo', { data: png1x1 });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.match(r.data.photo, /^img:\d+$/);
        assert.equal((await hw.get('/auth/me')).data.user.photo, r.data.photo);
        assert.equal((await hw.put('/account/photo', { photo: 'img:999999' })).status, 400, 'foto inexistente / de outra empresa');
        assert.equal((await hw.put('/account/photo', { photo: '' })).status, 200);
        assert.equal((await hw.get('/auth/me')).data.user.photo, '');
    });
    await check('stock esgotado ou no mínimo aparece no sino com a lista de produtos (para o bip)', async () => {
        const p = await hw.post('/products', {
            name: 'Fita isoladora',
            unidade: 'un',
            sale_price: 50,
            cost_price: 30,
            initial_stock: 3,
            min_stock: 5,
        });
        assert.equal(p.status, 201, JSON.stringify(p.data));
        const stock = (await hw.get('/notifications')).data.find((x: any) => x.type === 'stock');
        assert.ok(
            stock?.products.some((x: any) => x.id === p.data.id && x.stock === 3 && x.minimum === 5),
            JSON.stringify(stock),
        );
        // desactivado: sai do aviso (e não mexe nos totais verificados mais à frente)
        assert.equal((await hw.patch(`/products/${p.data.id}/active`, { active: false })).status, 200);
        const after = (await hw.get('/notifications')).data.find((x: any) => x.type === 'stock');
        assert.ok(!after?.products.some((x: any) => x.id === p.data.id));
    });

    console.log('\nPainel (dashboard)');
    await check('ganhos diário, mensal, trimestral e anual', async () => {
        const r = await hw.get('/dashboard');
        assert.equal(r.status, 200, JSON.stringify(r.data));
        const g = r.data.earnings;
        for (const k of ['dia', 'mes', 'trimestre', 'ano']) assert.ok(g[k], `falta ${k}`);
        assert.equal(g.dia.revenue, 2815 + 5500);
        assert.equal(g.ano.sales, 2);
        assert.ok(g.dia.profit > 0);
        assert.equal(r.data.days.length, 30);
        assert.equal(r.data.months.length, 12);
        const kg = r.data.units.find((u: any) => u.unidade === 'kg');
        assert.equal(kg.quantity, 20); // 12,5 kg pregos + 7,5 kg cimento
        assert.equal(r.data.units.find((u: any) => u.unidade === 'saco').quantity, 12);
        assert.equal(r.data.quotes.converted_this_month, 1);
    });
    await check('farmácia: validades e receitas no painel', async () => {
        const r = await pharm.get('/dashboard');
        assert.equal(r.data.farmacia.expired_batches, 1);
        assert.equal(r.data.farmacia.prescriptions_this_month, 1);
        assert.equal(r.data.earnings.dia.revenue, 192); // a venda cancelada não conta
        const v = await pharm.get('/stock/expiries');
        assert.equal(v.data[0].status, 'expirado');
    });

    console.log('\nUtilizadores e permissões');
    await check('operador não mexe em produtos e só vê as suas vendas', async () => {
        const r = await pharm.post('/users', { name: 'Beto Operador', role: 'operador', password: 'caixa1234' });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.match(r.data.user, /^FAR-/);
        const op = new Customer();
        assert.equal((await op.post('/auth/login', { user: r.data.user, password: 'caixa1234' })).status, 200);
        assert.equal((await op.post('/products', { name: 'X', unidade: 'un', sale_price: 1 })).status, 403);
        assert.equal((await op.get('/sales')).data.length, 0);
        const p = await op.get('/dashboard');
        assert.equal(p.data.earnings.mes.profit, null);
        await op.post('/cash-register/open', { background: 0 });
        const d = await op.post('/sales', {
            items: [{ product_id: paracetamol, mode: 'unidade', qty: 10 }],
            discount: 20,
            payments: [{ method: 'numerario', value: 50 }],
        });
        assert.equal(d.status, 403, 'desconto acima de 10% precisa de gerente');
    });

    const ePharm = (await pharm.get('/auth/me')).data.company.id;
    const eHw = (await hw.get('/auth/me')).data.company.id;

    console.log('\nIsolamento na base de dados (Row-Level Security)');
    await check('sem contexto de empresa, as tabelas aparecem vazias', async () => {
        assert.equal((await query('SELECT * FROM products')).length, 0);
        assert.equal((await query('SELECT * FROM customers')).length, 0);
    });
    await check('mesmo sem "WHERE empresa_id", cada empresa só vê o que é seu', async () => {
        const n = await withCompany(eHw, () => query('SELECT id, company_id FROM products'));
        assert.ok(n.length > 0 && n.every((p) => p.company_id === eHw));
        const p = await withCompany(eHw, () => um('SELECT * FROM products WHERE id = $1', [paracetamol]));
        assert.equal(p, null, 'ferragem não pode ver o produto da farmácia');
    });
    await check('não deixa gravar dados noutra empresa', async () => {
        await assert.rejects(
            withCompany(eHw, () => um(`INSERT INTO customers (company_id, name) VALUES ($1, 'Intruso') RETURNING id`, [ePharm])),
            /row-level security/,
        );
        const changed = await withCompany(eHw, () => query('UPDATE products SET sale_price = 1 WHERE id = $1 RETURNING id', [paracetamol]));
        assert.equal(changed.length, 0);
    });

    await check('relações: não usa categoria, fornecedor, cliente ou produto de outra empresa', async () => {
        const catPharm = (await pharm.get('/categories')).data[0].id;
        const r = await hw.post('/products', { name: 'Teste', unidade: 'un', sale_price: 5, category_id: catPharm });
        assert.equal(r.status, 404, JSON.stringify(r.data));
        // mesmo directamente na base de dados (sem passar pela validação da API), o gatilho recusa
        await assert.rejects(
            withCompany(eHw, () => um(`INSERT INTO products (name, category_id) VALUES ('X', $1) RETURNING id`, [catPharm])),
            /não pertence a esta empresa/,
        );
        await assert.rejects(
            withCompany(eHw, () =>
                um(`INSERT INTO batches (product_id, number, expiry) VALUES ($1, 'L', '2030-01-01') RETURNING id`, [paracetamol]),
            ),
            /não pertence a esta empresa/,
        );
        await assert.rejects(
            withPlatform(() =>
                um(`INSERT INTO batches (company_id, product_id, number, expiry) VALUES ($1, $2, 'L', '2030-01-01') RETURNING id`, [
                    eHw,
                    paracetamol,
                ]),
            ),
            /não pertence a esta empresa/,
            'nem com acesso de plataforma',
        );
    });
    await check('isolamento garantido mesmo com a ligação de superutilizador (papel gestao_inquilino)', async () => {
        const { Sequelize } = await import('sequelize');
        const url = new URL(process.env.DATABASE_ADMIN_URL!);
        url.pathname = new URL(process.env.DATABASE_URL!).pathname;
        const su = new Sequelize(url.toString(), { logging: false });
        // como superutilizador, sem trocar de papel, o RLS NÃO se aplica: vê tudo
        const [all_of] = await su.query(`SELECT count(*)::int AS n FROM categories`);
        assert.ok((all_of as any)[0].n > 8);
        // com o papel sem privilégios (o que a aplicação faz em cada pedido), só vê as da empresa
        await su.query(
            `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gestao_inquilino') THEN CREATE ROLE gestao_inquilino NOLOGIN; END IF; END $$`,
        );
        await su.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO gestao_inquilino`);
        const n = await su.transaction(async (t) => {
            await su.query(`SELECT set_config('app.empresa_id', '${eHw}', true)`, { transaction: t });
            await su.query(`SET LOCAL ROLE gestao_inquilino`, { transaction: t });
            const [r] = await su.query(`SELECT count(*)::int AS n, bool_and(company_id = ${eHw}) AS so FROM categories`, {
                transaction: t,
            });
            return (r as any)[0];
        });
        assert.ok(n.so, 'só categorias da ferragem');
        await su.close();
    });

    console.log('\nCrédito e financeiro');
    let accountId = 0;
    await check('crédito sem limite: operador não pode, admin pode', async () => {
        const cl = (await hw.get('/customers')).data.find((c: any) => c.name === 'João Mabunda');
        const without = await hw.post('/sales', { items: [{ product_id: nails, qty: 1 }], payments: [{ method: 'credito', value: 150 }] });
        assert.equal(without.status, 400, 'crédito sem cliente');
        const v = await hw.post('/sales', {
            customer_id: cl.id,
            items: [{ product_id: nails, qty: 2 }],
            payments: [
                { method: 'credito', value: 200 },
                { method: 'numerario', value: 100 },
            ],
        });
        assert.equal(v.status, 201, JSON.stringify(v.data));
        const accounts = (await hw.get('/finance/receivables')).data;
        assert.equal(accounts[0].missing_amount, 200);
        accountId = accounts[0].id;
    });
    await check('receber parte do crédito entra no caixa', async () => {
        const r = await hw.post(`/finance/receivables/${accountId}/payment`, { value: 120, method: 'mpesa' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal((await hw.post(`/finance/receivables/${accountId}/payment`, { value: 999, method: 'mpesa' })).status, 400);
        const cx = (await hw.get('/cash-register/current')).data;
        assert.equal(cx.expected_now.mpesa, 1000 + 5500 * 0 + 120); // M-Pesa da 1ª venda + recebimento
    });
    await check('despesa paga do caixa sai do numerário', async () => {
        const before = (await hw.get('/cash-register/current')).data.expected_now.numerario;
        const d = await hw.post('/finance/payables', {
            description: 'Transporte de material',
            category: 'Transporte',
            value: 300,
            due_date: '2026-01-01',
            paga: true,
            method: 'numerario',
            from_cash_register: true,
        });
        assert.equal(d.status, 201, JSON.stringify(d.data));
        assert.equal((await hw.get('/cash-register/current')).data.expected_now.numerario, before - 300);
    });

    console.log('\nDevoluções, trocas, vendas offline e gaveta');
    const stockCement = async () => (await hw.get(`/products/${cement}`)).data.stock as number;
    const cashCashRegister = async () => (await hw.get('/cash-register/current')).data.expected_now.numerario as number;
    let saleDev = 0,
        itemDev = 0,
        priceBag = 0;
    await check('devolver 1 de 2 sacos: o stock volta e o dinheiro sai do caixa', async () => {
        const v = await hw.post('/sales', {
            items: [{ product_id: cement, mode: 'embalagem', qty: 2 }],
            payments: [{ method: 'numerario', value: 5000 }],
        });
        assert.equal(v.status, 201, JSON.stringify(v.data));
        saleDev = v.data.id;
        itemDev = v.data.items[0].id;
        priceBag = v.data.total / 2;
        const [s0, n0] = [await stockCement(), await cashCashRegister()];
        const d = await hw.post(`/sales/${saleDev}/returns`, {
            items: [{ sale_item_id: itemDev, qty: 1 }],
            type: 'reembolso',
            method: 'numerario',
            reason: 'Produto errado',
        });
        assert.equal(d.status, 201, JSON.stringify(d.data));
        assert.equal(d.data.value, priceBag);
        assert.equal(d.data.refunded, priceBag);
        assert.equal(await stockCement(), s0 + 50, 'o saco (50 kg) volta ao stock');
        assert.equal(await cashCashRegister(), n0 - priceBag, 'o dinheiro sai do caixa');
        const vd = (await hw.get(`/sales/${saleDev}`)).data;
        assert.equal(vd.items[0].returned_qty, 1);
        assert.equal(vd.sale_returns.length, 1);
    });
    await check('não deixa devolver mais do que foi vendido', async () => {
        const r = await hw.post(`/sales/${saleDev}/returns`, {
            items: [{ sale_item_id: itemDev, qty: 2 }],
            type: 'reembolso',
            reason: 'Outra vez',
        });
        assert.equal(r.status, 400);
        assert.match(r.data.erro, /só pode devolver 1/);
    });
    await check('produto estragado: o dinheiro volta mas o produto NÃO volta ao stock', async () => {
        const s0 = await stockCement();
        const r = await hw.post(`/sales/${saleDev}/returns`, {
            items: [{ sale_item_id: itemDev, qty: 1, restock: false }],
            type: 'reembolso',
            reason: 'Saco rasgado',
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(await stockCement(), s0);
    });
    await check('venda a crédito: a devolução abate primeiro a dívida (não sai dinheiro do caixa)', async () => {
        const cl = await hw.post('/customers', { name: 'Carlos Devolve', phone: '84 777 1212', credit_limit: 5000 });
        const v = await hw.post('/sales', {
            customer_id: cl.data.id,
            items: [{ product_id: cement, mode: 'embalagem', qty: 1 }],
            payments: [{ method: 'credito', value: priceBag }],
        });
        assert.equal(v.status, 201, JSON.stringify(v.data));
        const n0 = await cashCashRegister();
        const d = await hw.post(`/sales/${v.data.id}/returns`, {
            items: [{ sale_item_id: v.data.items[0].id, qty: 1 }],
            type: 'reembolso',
            reason: 'Não precisou',
        });
        assert.equal(d.status, 201, JSON.stringify(d.data));
        assert.equal(d.data.credit_deducted, priceBag);
        assert.equal(d.data.refunded, 0);
        assert.equal(await cashCashRegister(), n0);
        const accounts = (await hw.get('/finance/receivables?status=todas')).data.filter((c: any) => c.sale_id === v.data.id);
        assert.equal(accounts[0].status, 'paga', 'a dívida fica saldada');
    });
    await check('troca: o crédito paga o produto novo e o cliente paga só a diferença', async () => {
        const v = await hw.post('/sales', {
            items: [{ product_id: cement, mode: 'embalagem', qty: 1 }],
            payments: [{ method: 'numerario', value: priceBag }],
        });
        const d = await hw.post(`/sales/${v.data.id}/returns`, {
            items: [{ sale_item_id: v.data.items[0].id, qty: 1 }],
            type: 'troca',
            reason: 'Queria outro',
        });
        assert.equal(d.status, 201, JSON.stringify(d.data));
        assert.equal(d.data.credit_available, priceBag);
        const n0 = await cashCashRegister();
        // leva 2 sacos: o crédito paga 1, paga o outro em numerário
        const new_one = await hw.post('/sales', {
            sale_return_id: d.data.id,
            items: [{ product_id: cement, mode: 'embalagem', qty: 2 }],
            payments: [{ method: 'numerario', value: priceBag }],
        });
        assert.equal(new_one.status, 201, JSON.stringify(new_one.data));
        assert.ok(new_one.data.payments.some((p: any) => p.method === 'troca' && p.value === priceBag));
        assert.equal(await cashCashRegister(), n0 + priceBag, 'só a diferença entra no caixa');
        assert.equal(
            (
                await hw.post('/sales', {
                    sale_return_id: d.data.id,
                    items: [{ product_id: cement, mode: 'unidade', qty: 1 }],
                    payments: [{ method: 'numerario', value: 100 }],
                })
            ).status,
            409,
            'o crédito não se usa duas vezes',
        );
    });
    await check('troca por um produto mais barato: a diferença volta ao cliente (sai do caixa)', async () => {
        const v = await hw.post('/sales', {
            items: [{ product_id: cement, mode: 'embalagem', qty: 1 }],
            payments: [{ method: 'numerario', value: priceBag }],
        });
        const d = await hw.post(`/sales/${v.data.id}/returns`, {
            items: [{ sale_item_id: v.data.items[0].id, qty: 1 }],
            type: 'troca',
            reason: 'Trocou por pregos',
        });
        const n0 = await cashCashRegister();
        const new_one = await hw.post('/sales', {
            sale_return_id: d.data.id,
            items: [{ product_id: nails, mode: 'unidade', qty: 1 }],
            payments: [],
        });
        assert.equal(new_one.status, 201, JSON.stringify(new_one.data));
        const leftover = priceBag - new_one.data.total;
        assert.ok(leftover > 0);
        assert.equal(
            Math.round((await cashCashRegister()) * 100) / 100,
            Math.round((n0 - leftover) * 100) / 100,
            'a diferença sai do caixa',
        );
    });
    await check('venda offline: enviada duas vezes grava uma só vez, mesmo com o caixa fechado', async () => {
        const uuid = '5f0c9a2e-1b7d-4c3e-9a8b-112233445566';
        const body = {
            client_uuid: uuid,
            made_at: new Date().toISOString(),
            items: [{ product_id: nails, mode: 'unidade', qty: 2 }],
            payments: [{ method: 'numerario', value: 1000 }],
        };
        const a = await hw.post('/sales', body);
        assert.equal(a.status, 201, JSON.stringify(a.data));
        const b = await hw.post('/sales', body);
        assert.equal(b.data.id, a.data.id, 'reenvio devolve a mesma venda');
        assert.ok(a.data.made_offline_at);
    });
    await check('gaveta: abre com a venda em numerário e à mão (com motivo); vendas de hoje no caixa', async () => {
        assert.equal((await hw.post('/cash-register/drawer', { reason: '' })).status, 400, 'à mão exige motivo');
        assert.equal((await hw.post('/cash-register/drawer', { reason: 'Troco para o vizinho' })).status, 201);
        const g = (await hw.get('/cash-register/drawer')).data;
        assert.ok(g.some((x: any) => x.manual && x.reason === 'Troco para o vizinho'));
        assert.ok(
            g.some((x: any) => !x.manual && x.sale_number),
            'a venda em numerário também fica registada',
        );
        const today = (await hw.get('/cash-register/today')).data;
        assert.ok(today.n >= 5 && today.sales.length >= 5 && today.methods.length >= 1);
        assert.ok(today.sale_returns.n >= 3);
    });
    await check('relatórios: devoluções, produtos mais devolvidos e aberturas da gaveta', async () => {
        for (const id of ['returns', 'returned-products', 'cash-drawer']) {
            const r = await hw.get(`/reports/${id}`);
            assert.equal(r.status, 200, id);
            assert.ok(r.data.lines.length >= 1, `${id} vazio`);
        }
        const list = (await hw.get('/returns')).data;
        assert.ok(list.length >= 4 && list[0].products);
    });

    console.log('\nReservas');
    let reservationId = 0;
    await check('reserva com sinal separa o material do stock', async () => {
        const before = (await hw.get(`/products/${cement}`)).data.stock;
        const r = await hw.post('/reservations', {
            customer_name: 'Obra Machava',
            phone: '84 111 2233',
            items: [{ product_id: cement, mode: 'embalagem', qty: 4 }],
            sinal: 1000,
            deposit_method: 'numerario',
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        reservationId = r.data.id;
        assert.equal((await hw.get(`/products/${cement}`)).data.stock, before - 200);
    });
    await check('levantar a reserva faz a venda com o sinal descontado', async () => {
        const rsv = (await hw.get(`/reservations/${reservationId}`)).data;
        const v = await hw.post(`/reservations/${reservationId}/pick-up`, { payments: [{ method: 'numerario', value: rsv.total - 1000 }] });
        assert.equal(v.status, 200, JSON.stringify(v.data));
        assert.ok(v.data.payments.some((p: any) => p.method === 'sinal' && p.value === 1000));
        assert.equal((await hw.get(`/reservations/${reservationId}`)).data.status, 'levantada');
    });
    await check('cancelar reserva devolve o stock', async () => {
        const before = (await hw.get(`/products/${nails}`)).data.stock;
        const r = await hw.post('/reservations', { customer_name: 'Sr. Tembe', items: [{ product_id: nails, qty: 3 }] });
        assert.equal((await hw.get(`/products/${nails}`)).data.stock, before - 3);
        await hw.post(`/reservations/${r.data.id}/cancel`, {});
        assert.equal((await hw.get(`/products/${nails}`)).data.stock, before);
    });

    console.log('\nCompras');
    await check('encomenda → receber com lote → stock, custo médio e conta a pagar', async () => {
        const f = await pharm.post('/suppliers', { name: 'Armazém Medimoc', phone: '21 300 400' });
        assert.equal(f.status, 201, JSON.stringify(f.data));
        const c = await pharm.post('/purchases', {
            supplier_id: f.data.id,
            items: [{ product_id: paracetamol, mode: 'embalagem', quantity: 5, unit_cost: 50 }],
        });
        assert.equal(c.status, 201, JSON.stringify(c.data));
        const det = (await pharm.get(`/purchases/${c.data.id}`)).data;
        assert.equal(det.items[0].quantity, 100);
        const before = (await pharm.get(`/products/${paracetamol}`)).data.stock;
        const rec = await pharm.post(`/purchases/${c.data.id}/receive`, {
            document: 'FT 2026/88',
            pagamento: 'prazo',
            due_date: '2027-01-15',
            items: [{ id: det.items[0].id, quantity: 100, unit_cost: 2.5, batch: 'NOVO1', expiry: '2031-01-01' }],
        });
        assert.equal(rec.status, 200, JSON.stringify(rec.data));
        assert.equal((await pharm.get(`/products/${paracetamol}`)).data.stock, before + 100);
        assert.ok((await pharm.get('/finance/payables')).data.some((x: any) => x.description.includes('Compra nº')));
    });

    console.log('\nRelatórios, avisos e fecho de caixa');
    await check('lista e gera relatórios (só os do tipo da empresa)', async () => {
        const l = (await pharm.get('/reports')).data;
        assert.ok(l.some((x: any) => x.id === 'expiries'));
        assert.ok(!(await hw.get('/reports')).data.some((x: any) => x.id === 'expiries'));
        const r = (await hw.get('/reports/sales-by-unit')).data;
        assert.ok(r.lines.find((x: any) => x.unidade === 'saco'));
        assert.ok(r.totals.total > 0);
    });
    await check('sino mostra crédito e stock', async () => {
        const n = (await hw.get('/notifications')).data;
        assert.ok(Array.isArray(n));
        assert.ok((await pharm.get('/notifications')).data.some((x: any) => x.type === 'expiry'));
    });
    await check('fecha o caixa e calcula a diferença', async () => {
        const esp = (await pharm.get('/cash-register/current')).data.expected_now;
        const f = await pharm.post('/cash-register/close', { counted: { ...esp, numerario: esp.numerario - 10 } });
        assert.equal(f.status, 200, JSON.stringify(f.data));
        assert.equal(f.data.difference, -10);
        assert.equal((await pharm.get('/cash-register/current')).data, null);
    });

    console.log('\nComércio (vendas comerciais)');
    await check('cria loja comercial com cor e unidades próprias', async () => {
        const c = new Customer();
        const r = await c.post('/auth/register', {
            company: { name: 'Loja Bom Preço', type: 'comercio', phone: '847770000' },
            admin: { name: 'Fátima Comé', email: 'fatima@loja.co.mz', password: 'loja12345', confirm: 'loja12345' },
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(r.data.company.colors.primary, '#2563eb');
        assert.ok(r.data.units.packs.includes('fardo'));
    });

    console.log('\nPainel da plataforma');
    const owner = new Customer();
    await check('entra e vê todas as empresas', async () => {
        assert.equal((await owner.get('/platform/companies')).status, 401);
        const e = await owner.post('/platform/login', { email: 'dono@plataforma.co.mz', password: process.env.PLATFORM_PASSWORD });
        assert.equal(e.status, 200, JSON.stringify(e.data));
        const l = (await owner.get('/platform/companies')).data;
        assert.equal(l.length, 4);
        assert.ok((await owner.get('/platform/dashboard')).data.totals.companies === 4);
        assert.equal((await pharm.get('/platform/companies')).status, 401, 'sessão de empresa não entra na plataforma');
    });
    await check('suspender empresa bloqueia logo os utilizadores', async () => {
        const e = (await owner.get(`/platform/companies/${eHw}`)).data;
        const r = await owner.put(`/platform/companies/${eHw}`, {
            name: e.name,
            nuit: '',
            phone: e.phone,
            email: '',
            plan: 'basico',
            license_until: null,
            active: false,
            block_reason: 'Pagamento em atraso',
        });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        const b = await hw.get('/products');
        assert.equal(b.status, 403);
        assert.match(b.data.erro, /Pagamento em atraso/);
        await owner.put(`/platform/companies/${eHw}`, {
            name: e.name,
            nuit: '',
            phone: e.phone,
            email: '',
            plan: 'basico',
            license_until: null,
            active: true,
            block_reason: '',
        });
        assert.equal((await hw.get('/products')).status, 200);
    });
    const putLic = async (license_until: string | null, plan = 'basico') => {
        const e = (await owner.get(`/platform/companies/${eHw}`)).data;
        return owner.put(`/platform/companies/${eHw}`, {
            name: e.name,
            nuit: '',
            phone: e.phone,
            email: '',
            plan,
            license_until,
            active: true,
            block_reason: '',
        });
    };
    const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    await check('licença terminada (tolerância): bloqueia algumas funções mas continua a vender', async () => {
        await putLic(daysAgo(5));
        assert.equal(
            (await new Customer().post('/auth/login', { user: codeCarlos, password: 'ferro2026x' })).status,
            200,
            'consegue entrar para ver a cobrança',
        );
        const eu = (await hw.get('/auth/me')).data;
        assert.equal(eu.license.status, 'at_overdue');
        const rel = await hw.get('/reports');
        assert.equal(rel.status, 402);
        assert.match(rel.data.erro, /876164747/);
        assert.equal((await hw.post('/products', { name: 'Novo', unidade: 'un', sale_price: 10 })).status, 402);
        assert.equal((await hw.get('/products')).status, 200, 'consultar continua');
        const v = await hw.post('/sales', { items: [{ product_id: nails, qty: 1 }], payments: [{ method: 'numerario', value: 200 }] });
        assert.equal(v.status, 201, 'vender continua: ' + JSON.stringify(v.data));
    });
    await check('depois da tolerância: só pagamento e suporte', async () => {
        await putLic(daysAgo(40));
        assert.equal((await hw.get('/products')).status, 402);
        assert.equal(
            (await hw.post('/sales', { items: [{ product_id: nails, qty: 1 }], payments: [{ method: 'numerario', value: 200 }] })).status,
            402,
        );
        assert.equal((await hw.get('/subscription')).status, 200);
    });
    await check('empresa informa pagamento M-Pesa → plataforma confirma → licença prolongada', async () => {
        const p = await hw.post('/subscription/payments', {
            plan: 'basico',
            months: 3,
            method: 'mpesa',
            reference: 'cfh72kd91x',
            phone: '845556677',
        });
        assert.equal(p.status, 201, JSON.stringify(p.data));
        assert.equal(p.data.value, 4500, '3 × 1500 MZN');
        assert.equal(
            (await hw.post('/subscription/payments', { plan: 'basico', months: 1, method: 'mpesa', reference: 'CFH72KD91X' })).status,
            409,
            'mesma referência não se usa duas vezes',
        );
        const pend = (await owner.get('/platform/payments?status=pendente')).data;
        assert.equal(pend.length, 1);
        const c = await owner.post(`/platform/payments/${pend[0].id}/confirm`);
        assert.equal(c.status, 200, JSON.stringify(c.data));
        const eu = (await hw.get('/auth/me')).data;
        assert.equal(eu.license.status, 'ativa');
        assert.equal(eu.company.plan, 'basico');
        assert.ok(eu.license.days >= 88, `cerca de 3 meses a partir de hoje (${eu.license.days})`);
        assert.equal((await hw.get('/reports')).status, 200, 'funções desbloqueadas');
    });
    await check('pedido de ajuda → resposta da plataforma', async () => {
        const p = await hw.post('/subscription/support', { subject: 'Impressora', message: 'O talão não sai na impressora térmica.' });
        assert.equal(p.status, 201, JSON.stringify(p.data));
        const list = (await owner.get('/platform/support')).data;
        await owner.post(`/platform/support/${list[0].id}/reply`, { response: 'Escolha o papel 80 mm em Configurações → Recibo.' });
        const a = (await hw.get('/subscription')).data;
        assert.equal(a.orders[0].status, 'respondido');
        assert.match(a.orders[0].response, /80 mm/);
    });
    await check('activar/desactivar empresa com um clique', async () => {
        assert.equal((await owner.ask('PATCH', `/platform/companies/${eHw}/status`, { active: false, reason: 'Teste' })).status, 200);
        assert.equal((await hw.get('/products')).status, 403);
        await owner.ask('PATCH', `/platform/companies/${eHw}/status`, { active: true, reason: '' });
        assert.equal((await hw.get('/products')).status, 200);
    });
    await check('repor a senha termina as sessões antigas', async () => {
        const e = (await owner.get(`/platform/companies/${eHw}`)).data;
        const r = await owner.post(`/platform/companies/${eHw}/reset-password`, { user_id: e.users[0].id, password: 'newOneSenha99' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.user, codeCarlos);
        assert.equal((await hw.get('/products')).status, 401);
        assert.equal((await hw.post('/auth/login', { user: codeCarlos, password: 'newOneSenha99' })).status, 200);
    });
    await check('bloqueia o utilizador depois de várias senhas erradas', async () => {
        const c = new Customer();
        for (let i = 0; i < 5; i++) await c.post('/auth/login', { user: codeAna, password: 'errada' + i });
        assert.equal((await c.post('/auth/login', { user: codeAna, password: 'segredo123' })).status, 429);
    });
    await check('plataforma: NUIT, email e telefone únicos (o nome pode repetir-se); apagar empresa', async () => {
        const d = {
            company: { name: 'Ferragem Progresso', type: 'ferragem', phone: '865550000' },
            admin: { name: 'Carlos Nhantumbo', email: '', password: 'ferro2026x', confirm: 'ferro2026x' },
        };
        assert.equal((await owner.post('/platform/companies', d)).status, 409, 'mesmo telefone: recusa');
        assert.equal((await owner.post('/platform/companies', { ...d, allow_duplicate: true })).status, 409, 'já não há excepção');
        const r = await owner.post('/platform/companies', { ...d, company: { ...d.company, phone: '865550099' } });
        assert.equal(r.status, 201, 'o mesmo NOME com outro telefone é aceite: ' + JSON.stringify(r.data));
        const l = (await owner.get('/platform/companies')).data;
        const new_one = l.find((e: any) => e.id === r.data.id);
        assert.equal(new_one.duplicates, 0);
        assert.ok(new_one.disk && new_one.disk.limit_mb > 0, 'lista mostra o disco');
        // editar no painel para o telefone de outra empresa: recusa
        const ed = await owner.put(`/platform/companies/${r.data.id}`, {
            name: 'Ferragem Progresso',
            nuit: '',
            phone: '865550000',
            email: '',
            plan: 'teste',
            license_until: null,
            active: true,
            block_reason: '',
        });
        assert.equal(ed.status, 409, JSON.stringify(ed.data));
        assert.equal((await owner.ask('DELETE', `/platform/companies/${r.data.id}`, { confirm_name: 'errado' })).status, 400);
        assert.equal((await owner.ask('DELETE', `/platform/companies/${r.data.id}`, { confirm_name: d.company.name })).status, 200);
        assert.ok(!(await owner.get('/platform/companies')).data.find((e: any) => e.id === r.data.id));
    });
    await check('empresa não pode mudar para o NUIT / telefone / email de outra', async () => {
        const eu = (await hw.get('/auth/me')).data.company;
        const r = await hw.put('/company', { name: eu.name, nuit: '400123456', phone: eu.phone, email: eu.email, address: '' });
        assert.equal(r.status, 409, JSON.stringify(r.data));
        assert.ok(r.data.fields.nuit);
        const t = await hw.put('/company', { name: eu.name, nuit: '', phone: '841234567', email: eu.email, address: '' });
        assert.equal(t.status, 409);
        assert.ok(t.data.fields.phone);
        assert.equal(
            (await hw.put('/company', { name: eu.name, nuit: '', phone: eu.phone, email: eu.email, address: 'Av. 25 de Setembro' })).status,
            200,
            'os seus próprios dados: aceita',
        );
    });
    await check('limite de disco por plano (definido no painel)', async () => {
        const cfg = (await owner.get('/platform/config')).data;
        assert.equal(cfg.armazenamento.profissional, 2048);
        const g = await owner.put('/platform/config', { ...cfg, armazenamento: { ...cfg.armazenamento, teste: 300 } });
        assert.equal(g.status, 200, JSON.stringify(g.data));
        const a = (await pharm.get('/auth/me')).data.armazenamento;
        assert.ok(a.used > 0, 'calcula o espaço usado');
        // limite próprio minúsculo para a farmácia → disco cheio: não cria produtos, mas continua a vender
        await withPlatform(() =>
            um(
                'UPDATE companies SET disk_limit_mb = 10, disk_usage_bytes = 11 * 1024 * 1024, usage_calculated_at = now() WHERE id = $1 RETURNING id',
                [ePharm],
            ),
        );
        const p = await pharm.post('/products', { name: 'Ibuprofeno 400', unidade: 'comprimido', sale_price: 4 });
        assert.equal(p.status, 507, JSON.stringify(p.data));
        assert.equal((await pharm.get('/products')).status, 200, 'consultar continua');
        await withPlatform(() =>
            um('UPDATE companies SET disk_limit_mb = NULL, usage_calculated_at = NULL WHERE id = $1 RETURNING id', [ePharm]),
        );
        assert.equal((await pharm.post('/products', { name: 'Ibuprofeno 400', unidade: 'comprimido', sale_price: 4 })).status, 201);
        const det = (await owner.get(`/platform/companies/${ePharm}`)).data;
        assert.equal(det.armazenamento.limit_mb, ({ ...cfg.armazenamento, teste: 300 } as any)[det.plan]);
        assert.ok(det.armazenamento.do_plan);
    });

    // ================================================================= restaurante
    console.log('\nRestaurante (cardápio, menu do dia, pedidos, cozinha, cliente online)');
    const rest = new Customer();
    let slug = '',
        chicken = 0,
        sumo = 0,
        codeOwner = '',
        orderOnline = 0,
        manager = new Customer(),
        waiter = new Customer();
    await check('cria restaurante: código RES, categorias com ícones, link da página', async () => {
        const r = await rest.post('/auth/register', {
            company: { name: 'Restaurante Sabor da Terra', type: 'restaurante', phone: '843330000' },
            admin: { name: 'Joana Dono', email: 'joana@sabor.co.mz', password: 'sabor12345', confirm: 'sabor12345' },
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        codeOwner = r.data.credentials.user;
        assert.match(codeOwner, /^RES-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
        slug = r.data.company.slug;
        assert.equal(slug, 'restaurante-sabor-da-terra');
        const cats = (await rest.get('/categories')).data;
        assert.ok(cats.find((c: any) => c.name === 'Bebidas' && c.icon === '🥤'));
    });
    await check('contas de acesso: dono, gestor e trabalhadora', async () => {
        const g = await rest.post('/users', { name: 'Paulo Gestor', role: 'gerente', password: 'gestor1234' });
        const t = await rest.post('/users', { name: 'Maria Garçonete', role: 'operador', password: 'garcom1234' });
        assert.equal(g.status, 201, JSON.stringify(g.data));
        assert.match(t.data.user, /^RES-/);
        assert.equal((await manager.post('/auth/login', { user: g.data.user, password: 'gestor1234' })).status, 200);
        assert.equal((await waiter.post('/auth/login', { user: t.data.user, password: 'garcom1234' })).status, 200);
    });
    await check('cardápio com ícone e descrição; editar preço; esgotado', async () => {
        const cats = (await rest.get('/categories')).data;
        const dish = cats.find((c: any) => c.name === 'Grelhados').id,
            beb = cats.find((c: any) => c.name === 'Bebidas').id;
        let r = await manager.post('/products', {
            name: 'Frango grelhado',
            unidade: 'prato',
            sale_price: 450,
            cost_price: 200,
            category_id: dish,
            icon: '🍗',
            description: 'Meio frango com batata frita e salada',
            track_stock: false,
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        chicken = r.data.id;
        assert.equal(r.data.icon, '🍗');
        r = await manager.post('/products', {
            name: 'Sumo natural',
            unidade: 'copo',
            sale_price: 80,
            cost_price: 30,
            category_id: beb,
            icon: '🧃',
            initial_stock: 50,
        });
        sumo = r.data.id;
        assert.equal((await waiter.patch(`/products/${chicken}/price`, { sale_price: 1 })).status, 403, 'trabalhadora não muda preços');
        r = await manager.patch(`/products/${chicken}/price`, { sale_price: 480 });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.sale_price, 480);
        assert.equal((await waiter.patch(`/products/${sumo}/available`, { available: false })).status, 200, 'trabalhadora marca esgotado');
    });
    await check('menu do dia com preço especial (só o gestor define)', async () => {
        const day = (await rest.get('/restaurant/daily-menu')).data;
        assert.deepEqual(day, []);
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TIME_ZONE || 'Africa/Maputo' }).format(new Date());
        assert.equal((await waiter.put('/restaurant/daily-menu', { date: today, items: [{ product_id: chicken }] })).status, 403);
        const r = await manager.put('/restaurant/daily-menu', {
            date: today,
            items: [{ product_id: chicken, special_price: 400, highlight: true }],
        });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data[0].price, 400);
        assert.equal((await pharm.get('/restaurant/daily-menu')).status, 403, 'farmácia não tem módulo de restaurante');
    });
    await check('cliente vê a página pública, cria conta (uma vez) e faz pedido online', async () => {
        const anon = new Customer();
        const pay = await anon.get(`/public/${slug}`);
        assert.equal(pay.status, 200, JSON.stringify(pay.data));
        assert.equal(pay.data.daily_menu[0].price, 400);
        assert.ok(pay.data.categories.some((c: any) => c.products.some((p: any) => p.id === sumo && p.available === false)));
        assert.equal(
            (await anon.post(`/public/${slug}/orders`, { type: 'levar', items: [{ product_id: chicken, qty: 1 }] })).status,
            401,
            'precisa de conta',
        );
        assert.equal((await anon.get('/public/nao-existe')).status, 404);

        const cli = new Customer();
        const reg = await cli.post(`/public/${slug}/register`, {
            name: 'Rui Cliente',
            phone: '84 999 1111',
            password: 'cliente123',
            address: 'Av. Julius Nyerere 100',
        });
        assert.equal(reg.status, 201, JSON.stringify(reg.data));
        assert.equal(
            (await new Customer().post(`/public/${slug}/register`, { name: 'Outro', phone: '849991111', password: 'cliente123' })).status,
            409,
            'só uma conta por telefone',
        );
        assert.equal(
            (await cli.post(`/public/${slug}/orders`, { type: 'entrega', items: [{ product_id: sumo, qty: 1 }] })).status,
            409,
            'sold_out',
        );
        const p = await cli.post(`/public/${slug}/orders`, {
            type: 'entrega',
            obs: 'Sem picante',
            items: [{ product_id: chicken, qty: 2 }],
        });
        assert.equal(p.status, 201, JSON.stringify(p.data));
        assert.equal(p.data.total, 800, 'usa o preço do menu do dia');
        assert.equal(p.data.origin, 'online');
        assert.equal(p.data.address, 'Av. Julius Nyerere 100', 'usa o endereço da conta');
        orderOnline = p.data.id;
        // a sessão do cliente não serve noutro restaurante nem na área dos trabalhadores
        assert.equal((await cli.get('/products')).status, 401);
        const enters = await new Customer().post(`/public/${slug}/login`, { phone: '849991111', password: 'cliente123' });
        assert.equal(enters.status, 200);
        assert.equal((await new Customer().post(`/public/${slug}/login`, { phone: '849991111', password: 'errada' })).status, 401);
        const eu = (await cli.get(`/public/${slug}/me`)).data;
        assert.equal(eu.orders.length, 1);
        const cl = (await rest.get('/customers')).data.find((x: any) => x.phone === '849991111');
        assert.ok(cl && cl.has_account && cl.password_hash === undefined, 'aparece nos clientes, sem a senha');
    });
    await check('sino e painel mostram pedidos novos; cozinha avança o estado', async () => {
        assert.ok((await waiter.get('/notifications')).data.some((x: any) => x.type === 'order'));
        assert.equal((await rest.get('/dashboard')).data.restaurante.new_ones, 1);
        assert.equal((await waiter.patch(`/restaurant/orders/${orderOnline}/status`, { status: 'preparacao' })).status, 200);
        const cli = new Customer();
        await cli.post(`/public/${slug}/login`, { phone: '849991111', password: 'cliente123' });
        assert.equal((await cli.post(`/public/${slug}/orders/${orderOnline}/cancel`)).status, 409, 'a cozinha já começou');
        assert.equal((await waiter.patch(`/restaurant/orders/${orderOnline}/status`, { status: 'pronto' })).status, 200);
        assert.equal((await waiter.patch(`/restaurant/orders/${orderOnline}/status`, { status: 'entregue' })).status, 200);
        assert.equal((await waiter.patch(`/restaurant/orders/${orderOnline}/status`, { status: 'preparacao' })).status, 409);
    });
    await check('pedido de mesa no balcão → cobrar → venda com caixa e recibo', async () => {
        assert.equal(
            (await waiter.post('/restaurant/orders', { type: 'mesa', items: [{ product_id: chicken, qty: 1 }] })).status,
            400,
            'falta a mesa',
        );
        await manager.patch(`/products/${sumo}/available`, { available: true });
        const p = await waiter.post('/restaurant/orders', {
            type: 'mesa',
            mesa: '5',
            items: [
                { product_id: chicken, qty: 1 },
                { product_id: sumo, qty: 2 },
            ],
        });
        assert.equal(p.status, 201, JSON.stringify(p.data));
        assert.equal(p.data.total, 560);
        assert.equal(
            (await waiter.post(`/restaurant/orders/${p.data.id}/charge`, { payments: [{ method: 'numerario', value: 600 }] })).status,
            409,
            'caixa fechado',
        );
        await waiter.post('/cash-register/open', { background: 500 });
        const v = await waiter.post(`/restaurant/orders/${p.data.id}/charge`, { payments: [{ method: 'numerario', value: 600 }] });
        assert.equal(v.status, 200, JSON.stringify(v.data));
        assert.equal(v.data.total, 560);
        assert.equal(v.data.change_due, 40);
        assert.match(v.data.obs, /mesa 5/);
        assert.equal(
            (await waiter.post(`/restaurant/orders/${p.data.id}/charge`, { payments: [{ method: 'numerario', value: 600 }] })).status,
            409,
            'não cobra 2 vezes',
        );
        const sumoNow = (await rest.get(`/products/${sumo}`)).data;
        assert.equal(sumoNow.stock, 48, 'bebidas saem do stock');
        // o pedido online (entregue) também se cobra, em M-Pesa
        const v2 = await waiter.post(`/restaurant/orders/${orderOnline}/charge`, { payments: [{ method: 'mpesa', value: 800 }] });
        assert.equal(v2.status, 200, JSON.stringify(v2.data));
        const active_ones = (await waiter.get('/restaurant/orders?active_ones=1')).data;
        assert.ok(!active_ones.find((x: any) => x.id === orderOnline), 'entregue e pago sai do quadro');
        const sales = (await rest.get('/sales')).data;
        assert.equal(sales.length, 2);
    });
    await check('fotos: carregar, usar como ícone, outra empresa não vê', async () => {
        const png = Buffer.from(
            '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5f0000000049454e44ae426082',
            'hex',
        );
        assert.equal(
            (await rest.post('/files', { data: Buffer.from('ola mundo, isto nao e imagem').toString('base64') })).status,
            400,
            'não é imagem',
        );
        const f = await rest.post('/files', { name: 'chicken.png', data: 'data:image/png;base64,' + png.toString('base64') });
        assert.equal(f.status, 201, JSON.stringify(f.data));
        assert.equal(f.data.icon, `img:${f.data.id}`);
        const p = (await rest.get(`/products/${chicken}`)).data;
        const e = await rest.put(`/products/${chicken}`, {
            ...p,
            icon: f.data.icon,
            category_id: p.category_id,
            supplier_id: p.supplier_id,
        });
        assert.equal(e.status, 200, JSON.stringify(e.data));
        const img = await fetch(`${base}/ficheiros/${f.data.id}`, { headers: { Cookie: rest.cookie } });
        assert.equal(img.status, 200);
        assert.equal(img.headers.get('content-type'), 'image/png');
        assert.equal(
            (await fetch(`${base}/ficheiros/${f.data.id}`, { headers: { Cookie: pharm.cookie } })).status,
            404,
            'a farmácia não vê a foto do restaurante',
        );
        assert.equal((await fetch(`${base}/publico/${slug}/ficheiros/${f.data.id}`)).status, 200, 'página pública mostra a foto do prato');
        const use = await pharm.post('/categories', { name: 'Com foto alheia', icon: f.data.icon });
        assert.equal(use.status, 400, 'não usa a foto de outra empresa');
    });
    await check('cancelar pedido não cobrado; outra empresa não vê os pedidos', async () => {
        const p = await waiter.post('/restaurant/orders', { type: 'levar', customer_name: 'Zé', items: [{ product_id: chicken, qty: 1 }] });
        assert.equal(
            (await waiter.post(`/restaurant/orders/${p.data.id}/cancel`, { reason: 'Cliente desistiu' })).data.status,
            'cancelado',
        );
        await withCompany(ePharm, async () => assert.equal((await um('SELECT count(*)::int AS n FROM orders')).n, 0));
    });

    // ================================================================= lanchonete (5.º negócio)
    console.log('\nLanchonete / takeaway (pedidos ao balcão, cozinha, cobrança)');
    await check('lanchonete: código LAN, categorias e cores próprias, pedido para levar cobrado', async () => {
        const lan = new Customer();
        const r = await lan.post('/auth/register', {
            company: { name: 'Lanchonete Bom Petisco', type: 'lanchonete', phone: '846660000' },
            admin: { name: 'Ana Petisco', email: '', password: 'petisco123', confirm: 'petisco123' },
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.match(r.data.credentials.user, /^LAN-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
        const me = (await lan.get('/auth/me')).data;
        assert.equal(me.company.type, 'lanchonete');
        const cats = (await lan.get('/categories')).data;
        const burgers = cats.find((c: any) => c.name === 'Hambúrgueres');
        assert.ok(burgers && burgers.icon === '🍔', JSON.stringify(cats));
        const pr = await lan.post('/products', {
            name: 'Hambúrguer',
            unidade: 'un',
            sale_price: 250,
            category_id: burgers.id,
            track_stock: false,
        });
        assert.equal(pr.status, 201, JSON.stringify(pr.data));
        const o = await lan.post('/restaurant/orders', { type: 'levar', customer_name: 'Zé', items: [{ product_id: pr.data.id, qty: 2 }] });
        assert.equal(o.status, 201, JSON.stringify(o.data));
        await lan.post('/cash-register/open', { background: 0 });
        const v = await lan.post(`/restaurant/orders/${o.data.id}/charge`, { payments: [{ method: 'numerario', value: 500 }] });
        assert.equal(v.status, 200, JSON.stringify(v.data));
        assert.equal(v.data.total, 500);
        assert.equal((await lan.get('/dashboard')).status, 200);
        assert.equal((await new Customer().get(`/public/${r.data.company.slug}`)).status, 200, 'página de pedidos online');
        assert.equal((await pharm.get('/restaurant/orders')).status, 403, 'farmácia continua sem pedidos');
    });

    console.log('\nProdutos por Excel e contadores');
    const shop = new Customer();
    let catBefore = 0;
    const row = (line: number, o: object) => ({ line, unidade: 'un', sale_price: 10, ...o });
    const imp = (c: Customer, rows: object[], confirm = false) => c.post('/products/import', { rows, confirm });
    await check('Excel: conferir não guarda; confirmar cria produtos, categorias, fornecedores e stock', async () => {
        const reg = await shop.post('/auth/register', {
            company: { name: 'Mercearia Excel', type: 'comercio', phone: '823334455' },
            admin: { name: 'Rui Excel', email: '', password: 'segredo123', confirm: 'segredo123' },
        });
        assert.equal(reg.status, 201, JSON.stringify(reg.data));
        await shop.post('/categories', { name: 'Mercearia' }); // a empresa nova pode já trazer esta
        catBefore = (await shop.get('/categories')).data.length;
        const rows = [
            row(2, {
                name: 'Óleo 1L',
                barcode: '0012345',
                category: 'mercearia',
                supplier: 'Armazém Sul',
                sale_price: 145.5,
                cost_price: 110,
                initial_stock: 60,
            }),
            row(3, {
                name: 'Arroz 25kg',
                category: 'Cereais',
                embalagem: 'saco',
                pack_units: 2,
                pack_price: 19,
                wholesale_price: 9,
                wholesale_qty: 5,
            }),
            row(5, { name: 'Sal', category: 'CEREAIS', track_stock: false }),
        ];
        const a = await imp(shop, rows);
        assert.equal(a.status, 200, JSON.stringify(a.data));
        assert.deepEqual([a.data.ready, a.data.saved, a.data.errors.length], [3, 0, 0], JSON.stringify(a.data));
        assert.deepEqual([a.data.new_categories, a.data.new_suppliers], [['Cereais'], ['Armazém Sul']]);
        assert.equal((await shop.get('/products')).data.length, 0, 'conferir não guarda');
        assert.equal((await imp(shop, rows, true)).data.saved, 3);
        const l = (await shop.get('/products')).data;
        const oil = l.find((p: any) => p.name === 'Óleo 1L');
        assert.deepEqual(
            [oil.barcode, oil.category, oil.supplier, oil.sale_price, oil.cost_price, oil.stock],
            ['0012345', 'Mercearia', 'Armazém Sul', 145.5, 110, 60],
        );
        const rice = l.find((p: any) => p.name === 'Arroz 25kg');
        assert.deepEqual([rice.embalagem, rice.pack_units, rice.pack_price, rice.wholesale_price], ['saco', 2, 19, 9]);
        assert.equal((await shop.get('/categories')).data.length, catBefore + 1);
    });
    await check('Excel: produto que já existe não é alterado', async () => {
        const r = await imp(shop, [row(2, { name: ' óleo  1l', sale_price: 1, initial_stock: 999 }), row(3, { name: 'Açúcar' })], true);
        assert.deepEqual([r.data.saved, r.data.existing.length], [1, 1], JSON.stringify(r.data));
        const oil = (await shop.get('/products')).data.find((p: any) => p.name === 'Óleo 1L');
        assert.deepEqual([oil.sale_price, oil.stock], [145.5, 60]);
    });
    await check('Excel: uma linha com erro e nada é guardado', async () => {
        const rows = [
            row(2, { name: 'Bom', category: 'Nova Categoria' }),
            row(3, { name: 'Sem preço', sale_price: undefined }),
            row(4, { name: 'Repetido A', barcode: '777888' }),
            row(5, { name: 'Repetido B', barcode: '777888' }),
            row(6, { name: 'Usado', barcode: '0012345' }),
        ];
        const a = await imp(shop, rows);
        assert.deepEqual(
            a.data.errors.map((e: any) => [e.line, e.field]),
            [
                [3, 'sale_price'],
                [5, 'barcode'],
                [6, 'barcode'],
            ],
            JSON.stringify(a.data.errors),
        );
        assert.equal((await imp(shop, rows, true)).status, 400);
        assert.equal((await shop.get('/products')).data.length, 4);
        assert.equal((await shop.get('/categories')).data.length, catBefore + 1);
    });
    await check('Excel: farmácia exige lote e validade do stock inicial; operador não carrega', async () => {
        const med = { name: 'Ibuprofeno', dosage: '400mg', unidade: 'comprimido', track_batches: true, initial_stock: 30 };
        const bad = await imp(pharm, [row(2, med)]);
        assert.deepEqual(bad.data.errors.map((e: any) => e.field).sort(), ['batch_initial', 'expiry_initial']);
        const ok2 = await imp(pharm, [row(2, { ...med, batch_initial: 'X1', expiry_initial: '2099-12-31' })], true);
        assert.equal(ok2.data.saved, 1, JSON.stringify(ok2.data));
        const p = (await pharm.get('/products?q=ibuprofeno')).data[0];
        const b = (await pharm.get(`/stock/batches/${p.id}`)).data;
        assert.deepEqual([b[0].number, b[0].quantity], ['X1', 30]);
        assert.equal((await imp(waiter, [row(2, { name: 'Pirata' })], true)).status, 403);
    });
    await check('Excel: o produto fica igual ao registado no formulário (stock, custo, lote e movimento)', async () => {
        const base = {
            unidade: 'comprimido',
            sale_price: 7.5,
            cost_price: 3.25,
            embalagem: 'caixa',
            pack_units: 20,
            pack_price: 140,
            min_stock: 5,
            active_ingredient: 'Cetirizina',
            dosage: '10mg',
            method: 'Comprimido',
            requires_prescription: true,
            track_batches: true,
            initial_stock: 40,
            batch_initial: 'ab-1',
            expiry_initial: '2099-06-30',
            description: 'Teste',
            icon: '💊',
        };
        assert.equal((await pharm.post('/products', { ...base, name: 'Igual Form' })).status, 201);
        assert.equal((await imp(pharm, [row(2, { ...base, name: 'Igual Excel' })], true)).data.saved, 1);
        const full = async (name: string) => {
            const p = (await pharm.get('/products?q=' + encodeURIComponent(name))).data[0];
            return withCompany(ePharm, async () => {
                const clean = (x: any, ...drop: string[]) => Object.fromEntries(Object.entries(x).filter(([k]) => !drop.includes(k)));
                const ids = ['id', 'name', 'product_id', 'batch_id', 'created_at', 'updated_at'];
                const rows = async (sql: string) => (await query<any>(sql, [p.id])).map((x) => clean(x, ...ids));
                return {
                    product: await rows('SELECT * FROM products WHERE id = $1'),
                    batches: await rows('SELECT * FROM batches WHERE product_id = $1'),
                    moves: await rows('SELECT *, batch_id IS NOT NULL AS has_batch FROM stock_movements WHERE product_id = $1'),
                };
            });
        };
        const excel = await full('Igual Excel');
        assert.equal(excel.moves.length, 1);
        assert.deepEqual(excel, await full('Igual Form'));
    });
    await check('Excel: 2000 produtos de uma vez (mais do que isso é recusado)', async () => {
        const many = Array.from({ length: 2000 }, (_, i) =>
            row(i + 2, { name: `Artigo ${i}`, code: `A${i}`, description: 'd'.repeat(300), initial_stock: 5, category: 'Lote grande' }),
        );
        assert.equal((await imp(shop, [...many, row(2002, { name: 'A mais' })])).status, 400);
        const t = Date.now();
        const r = await imp(shop, many, true);
        assert.equal(r.data.saved, 2000, JSON.stringify(r.data).slice(0, 300));
        console.log(`    (2000 produtos em ${((Date.now() - t) / 1000).toFixed(1)} s)`);
        assert.equal((await shop.get('/products')).data.length, 2004);
    });
    await check('migração 011: numeração das cotações continua e unidades voltam ao português', async () => {
        const p = (await shop.get('/products?q=sal')).data.find((x: any) => x.name === 'Sal');
        const quote = { customer_name: 'Obra', items: [{ product_id: p.id, mode: 'unidade', qty: 1 }] };
        const q1 = await shop.post('/quotes', quote);
        assert.equal(q1.status, 201, JSON.stringify(q1.data));
        const id = (await shop.get('/auth/me')).data.company.id;
        // como ficou numa empresa com a versão anterior: contador com outro nome e unidades em inglês
        await withCompany(id, async () => {
            await query("UPDATE counters SET type = 'quote' WHERE type = 'orcamento'");
            await query("UPDATE products SET embalagem = 'cash_register', pack_units = 2, unidade = 'bag' WHERE id = $1", [p.id]);
        });
        await runFile(fs.readFileSync(path.resolve(__dirname, '../src/db/migrations/011_fix_counters_units.sql'), 'utf8'));
        const q2 = await shop.post('/quotes', quote);
        assert.equal(q2.status, 201, JSON.stringify(q2.data));
        const numbers = await withCompany(id, () => query<any>('SELECT number FROM quotes ORDER BY id'));
        assert.equal(numbers[1].number, numbers[0].number + 1);
        const after = (await shop.get(`/products/${p.id}`)).data;
        assert.deepEqual([after.embalagem, after.unidade], ['caixa', 'saco']);
    });

    console.log('\nAnálise de vendas');
    await check('análise: mais vendidos, nunca vendidos, parados, a subir e a descer, categorias, pares e conselhos', async () => {
        const c = new Customer();
        const reg = await c.post('/auth/register', {
            company: { name: 'Bar Análise', type: 'restaurante', phone: '825556677' },
            admin: { name: 'Lina Dona', email: '', password: 'segredo123', confirm: 'segredo123' },
        });
        assert.equal(reg.status, 201, JSON.stringify(reg.data));
        const item = (line: number, name: string, sale_price: number, cost_price: number, o: object = {}) =>
            row(line, { name, sale_price, cost_price, unidade: 'prato', track_stock: false, ...o });
        const r = await imp(
            c,
            [
                item(2, 'Frango', 400, 200, { category: 'Grelhas' }),
                item(3, 'Batata', 100, 20, { category: 'Acompanha' }),
                item(4, 'Caril', 300, 100, { category: 'Grelhas' }),
                item(5, 'Sopa', 80, 30),
                item(6, 'Vinho', 500, 250, { track_stock: true, initial_stock: 4, unidade: 'garrafa' }),
            ],
            true,
        );
        assert.equal(r.data.saved, 5, JSON.stringify(r.data));
        const id = Object.fromEntries((await c.get('/products')).data.map((p: any) => [p.name, p.id]));
        const eid = (await c.get('/auth/me')).data.company.id;
        await c.post('/cash-register/open', { background: 0 });
        const sell = async (items: [string, number][], daysAgo: number, total: number) => {
            const v = await c.post('/sales', {
                items: items.map(([n, qty]) => ({ product_id: id[n], mode: 'unidade', qty })),
                payments: [{ method: 'numerario', value: total }],
            });
            assert.equal(v.status, 201, JSON.stringify(v.data));
            await withCompany(eid, () =>
                query(`UPDATE sales SET created_at = CURRENT_DATE - $1::int + interval '12 hours' WHERE id = $2`, [daysAgo, v.data.id]),
            );
            return v.data.id;
        };
        for (let i = 1; i <= 5; i++)
            await sell(
                [
                    ['Frango', 1],
                    ['Batata', 3],
                ],
                i,
                700,
            );
        await sell([['Caril', 1]], 2, 300);
        for (let i = 0; i < 4; i++) await sell([['Caril', 1]], 12 + i, 300); // período anterior (10 dias antes)
        await sell([['Sopa', 1]], 100, 80); // vendeu há muito tempo
        const bad = await sell([['Sopa', 9]], 1, 720);
        assert.equal((await c.post(`/sales/${bad}/cancel`, { reason: 'Engano do teste' })).status, 200);
        await withCompany(eid, () => query(`UPDATE products SET created_at = now() - interval '200 days'`));

        const day = (n: number) => new Date(Date.now() + 2 * 3600e3 - n * 864e5).toISOString().slice(0, 10); // Maputo
        const a = await c.get(`/reports/analysis?from=${day(9)}&until=${day(0)}`);
        assert.equal(a.status, 200, JSON.stringify(a.data));
        const d = a.data;
        const names = (l: any[]) => l.map((p) => p.name);
        assert.deepEqual([d.totals.sales, d.totals.revenue, d.before.sales, d.before.revenue], [6, 3800, 4, 1200]);
        assert.equal(d.totals.profit, 5 * 200 + 15 * 80 + 200);
        assert.deepEqual(names(d.top.total), ['Frango', 'Batata', 'Caril'], 'vendas canceladas não contam');
        assert.deepEqual([d.top.quantity[0].name, d.top.quantity[0].quantity, d.top.profit[0].name], ['Batata', 15, 'Batata']);
        assert.deepEqual(names(d.lists.low.lines), ['Caril', 'Batata', 'Frango']);
        assert.deepEqual([names(d.lists.never.lines), d.lists.never.stuck], [['Vinho'], 1000]);
        assert.deepEqual([names(d.lists.idle.lines), d.lists.idle.lines[0].last_sale], [['Sopa'], day(100)]);
        assert.deepEqual([names(d.lists.falling.lines), d.lists.falling.lines[0].change], [['Caril'], -900]);
        assert.deepEqual(names(d.lists.rising.lines), ['Frango', 'Batata']);
        assert.deepEqual(
            d.categories.total.map((x: any) => [x.name, x.total]),
            [
                ['Grelhas', 2300],
                ['Acompanha', 1500],
            ],
        );
        assert.deepEqual(d.pairs, [{ a: 'Frango', b: 'Batata', times: 5, share: 100 }]);
        assert.equal(d.trend.length, 10);
        assert.equal(
            d.trend.reduce((s: number, x: any) => s + x.revenue, 0),
            3800,
        );
        assert.equal(
            d.heat.reduce((s: number, x: any) => s + x.sales, 0),
            6,
        );
        assert.ok(
            d.heat.every((x: any) => x.hour === 12),
            'hora do país',
        );
        const kinds = d.advice.map((x: any) => x.kind);
        assert.ok(['never', 'idle', 'combo'].every((k) => kinds.includes(k)) && !kinds.includes('peak'), kinds.join());
        for (const [n, unit] of [
            [90, 'week'],
            [400, 'month'],
        ] as const) {
            const g = (await c.get(`/reports/analysis?from=${day(n)}&until=${day(0)}`)).data;
            assert.equal(g.unit, unit);
            assert.equal(
                g.trend.reduce((s: number, x: any) => s + x.revenue, 0),
                g.totals.revenue,
                `o gráfico por ${unit} soma tudo`,
            );
        }
        assert.equal((await c.get(`/reports/analysis?from=${day(0)}&until=${day(5)}`)).status, 400);
        assert.equal((await waiter.get('/reports/analysis')).status, 403, 'operador não vê ganhos');
        assert.equal(
            (await pharm.get('/reports/analysis')).data.lists.never.lines.some((p: any) => p.name === 'Vinho'),
            false,
        );
    });

    console.log('\nContabilidade');
    await check('contas certas: IVA, devoluções, custo, quebras, despesas e situação', async () => {
        const c = new Customer();
        // os testes acima gastam as 30 entradas permitidas por endereço em 15 minutos: aqui usa-se o endereço IPv6 local
        base = base.replace('127.0.0.1', '[::1]');
        const reg = await c.post('/auth/register', {
            company: { name: 'Loja das Contas', type: 'comercio', phone: '823334466' },
            admin: { name: 'Rita Contas', email: '', password: 'segredo123', confirm: 'segredo123' },
        });
        assert.equal(reg.status, 201, JSON.stringify(reg.data));
        const done = async (p: Promise<{ status: number; data: any }>) => {
            const r = await p;
            assert.ok(r.status < 300, JSON.stringify(r.data));
            return r.data;
        };
        // 116 com 16% de IVA incluído = 100 + 16; custa 60
        const p = await done(c.post('/products', { name: 'Balde', unidade: 'un', sale_price: 116, cost_price: 60, initial_stock: 20 }));
        await done(c.post('/cash-register/open', { opening_float: 0 }));
        const v = await done(
            c.post('/sales', { items: [{ product_id: p.id, qty: 5 }], with_vat: true, payments: [{ method: 'numerario', value: 600 }] }),
        );
        const item = (await done(c.get(`/sales/${v.id}`))).items[0].id;
        const back = (qty: number, restock: boolean) =>
            done(
                c.post(`/sales/${v.id}/returns`, {
                    items: [{ sale_item_id: item, qty, restock }],
                    type: 'reembolso',
                    method: 'numerario',
                    reason: 'Teste das contas',
                }),
            );
        await back(2, true);
        await back(1, false); // estragado: o custo não volta
        await done(c.post('/stock/adjustments', { product_id: p.id, quantity: 16, reason: 'Partiu-se um', perda: true }));
        const due = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Maputo' }).format(new Date());
        await done(c.post('/finance/payables', { description: 'Renda', category: 'Renda', value: 50, due_date: due }));
        await done(c.post('/finance/payables', { description: 'ISPC', category: 'Impostos', value: 10, due_date: due, paga: true }));
        await done(c.post('/finance/payables', { description: 'Mercadoria', category: 'Fornecedores', value: 500, due_date: due }));

        const rel = async (id: string) => done(c.get(`/reports/${id}?from=${due}&until=${due}`));
        const value = (r: any, label: string) => r.lines.find((l: any) => l.label === label)?.value;
        const res = await rel('income-statement');
        assert.deepEqual(
            res.lines.map((l: any) => l.value),
            [580, -348, -32, 200, -180, -60, -40, -50, -90, -10, -100],
            JSON.stringify(res.lines),
        );
        const pos = await rel('financial-position');
        assert.equal(value(pos, 'Mercadoria em stock (a preço de custo)'), 960);
        assert.equal(value(pos, 'Diferença (sem contar caixa e banco)'), 410);
        assert.deepEqual((await rel('vat-summary')).totals, { base: 200, vat: 32, total: 232 });
        const journal = await rel('sales-journal');
        assert.equal(journal.lines.length, 3);
        assert.deepEqual(journal.totals, { base: 200, vat: 32, total: 232 });
        assert.deepEqual((await rel('money-by-method')).totals, { received: 580, paid: 358, balance: 222 });
        assert.equal((await rel('expenses-journal')).totals.value, 60, 'a mercadoria não é despesa');
    });
    await check('todos os relatórios abrem; o operador não vê a contabilidade', async () => {
        const list = (await pharm.get('/reports')).data;
        assert.equal(list.filter((x: any) => x.group === 'Contabilidade').length, 7);
        assert.ok(list.every((x: any) => !('sql' in x) && !('build' in x)));
        for (const x of list) assert.equal((await pharm.get(`/reports/${x.id}`)).status, 200, x.id);
        const u = await pharm.post('/users', { name: 'Olga Balcão', role: 'operador', password: 'segredo123', email: '' });
        assert.ok(u.status < 300, JSON.stringify(u.data));
        const op = new Customer();
        const login = await op.post('/auth/login', { user: (u.data.credentials ?? u.data).user, password: 'segredo123' });
        assert.equal(login.status, 200, JSON.stringify(login.data));
        assert.equal((await op.get('/reports/income-statement')).status, 403);
    });

    srv.close();
    await sequelize.close();
    console.log(`\n${ok} verificações passaram${process.exitCode ? ' — HÁ FALHAS' : ''}.\n`);
}

main().catch(async (e) => {
    console.error(e);
    await sequelize.close();
    process.exit(1);
});
