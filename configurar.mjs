#!/usr/bin/env node
// configurar.mjs — assistente que prepara tudo: liga ao PostgreSQL, cria a base de dados e o utilizador
// da aplicação, escreve o .env (com segredos fortes gerados aqui) e cria o administrador da plataforma.
//
//   npm run configurar        (ou, no Windows, duplo clique em configurar.bat)
//
// Pode correr-se outra vez sem perder dados: o .env antigo é guardado como .env.copia-AAAAMMDD-HHMMSS.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const FOLDER = path.dirname(fileURLToPath(import.meta.url));
const ENV = path.join(FOLDER, '.env');
const color = (n) => (t) => (process.stdout.isTTY ? `\x1b[${n}m${t}\x1b[0m` : t);
const verde = color(32), vermelho = color(31), amarelo = color(33), negrito = color(1), cinza = color(90);

// ---------------------------------------------------------------- perguntas
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const lines = [];
let esperando = null;
rl.on('line', (l) => (esperando ? (esperando(l), (esperando = null)) : lines.push(l)));
const readLine = () => new Promise((r) => (lines.length ? r(lines.shift()) : (esperando = r)));

async function perguntar(text, fallback = '') {
    process.stdout.write(`${text}${fallback ? cinza(` [${fallback}]`) : ''}: `);
    const r = (await readLine()).trim();
    return r || fallback;
}

/** Palavra-passe sem aparecer no ecrã (quando há terminal). */
async function perguntarPassword(text) {
    if (!process.stdin.isTTY) return perguntar(text);
    process.stdout.write(`${text}: `);
    const mudo = rl._writeToOutput;
    rl._writeToOutput = () => {};
    const r = await readLine();
    rl._writeToOutput = mudo;
    process.stdout.write('\n');
    return r;
}

async function sim(text, fallback = true) {
    const r = (await perguntar(`${text} (s/n)`, fallback ? 's' : 'n')).toLowerCase();
    return r.startsWith('s') || r.startsWith('y');
}

const secret = (n = 48) => randomBytes(n).toString('hex');
const passwordFacil = () => randomBytes(9).toString('base64').replace(/[+/=]/g, '').slice(0, 10) + '7a';
const step = (n, t) => console.log(`\n${negrito(`${n}.`)} ${negrito(t)}`);
const ok = (t) => console.log(`   ${verde('✔')} ${t}`);
const warning = (t) => console.log(`   ${amarelo('!')} ${t}`);
const error = (t) => console.log(`   ${vermelho('✖')} ${t}`);

function ipsDaRede() {
    return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
}

function explicarErrorPg(e) {
    const c = e.code;
    if (c === 'ECONNREFUSED') return 'O PostgreSQL não está a correr neste endereço/porta. No Windows: Serviços → "postgresql-x64-…" → Iniciar.';
    if (c === 'ENOTFOUND') return 'Servidor não encontrado. Verifique o endereço.';
    if (c === '28P01') return 'Palavra-passe errada para este utilizador do PostgreSQL.';
    if (c === '28000') return 'Utilizador do PostgreSQL não existe ou não tem acesso (pg_hba.conf).';
    if (c === '3D000') return 'A base de dados de administração não existe.';
    return e.message;
}

// ---------------------------------------------------------------- assistente
async function main() {
    console.log(negrito('\n  Gestão Web — configuração da base de dados e do .env\n'));
    console.log(cinza('  Precisa do PostgreSQL instalado e da palavra-passe do utilizador "postgres" (escolhida na instalação).'));

    if (Number(process.versions.node.split('.')[0]) < 20) {
        error(`Node.js ${process.versions.node} é antigo. Instale a versão 20 ou mais recente: https://nodejs.org`);
        process.exit(1);
    }
    if (!fs.existsSync(path.join(FOLDER, 'server', 'node_modules', 'pg'))) {
        warning('Dependências ainda não instaladas. A instalar (pode demorar)…');
        execSync('npm run install-all', { cwd: FOLDER, stdio: 'inherit' });
    }
    const { Client } = createRequire(path.join(FOLDER, 'server', 'package.json'))('pg');

    // 1. ligação de administrador ------------------------------------------------
    step(1, 'Ligação ao PostgreSQL (administrador)');
    let host, port, adminUser, adminPassword;
    for (;;) {
        host = await perguntar('   Servidor', 'localhost');
        port = await perguntar('   Porta', '5432');
        adminUser = await perguntar('   Utilizador administrador', 'postgres');
        adminPassword = await perguntarPassword(`   Palavra-passe do "${adminUser}"`);
        const c = new Client({ host, port: Number(port), user: adminUser, password: adminPassword, database: 'postgres' });
        try {
            await c.connect();
            const v = (await c.query('SHOW server_version')).rows[0].server_version;
            await c.end();
            ok(`Ligado ao PostgreSQL ${v}`);
            if (Number(v.split('.')[0]) < 14) warning('Recomenda-se PostgreSQL 14 ou mais recente.');
            break;
        } catch (e) {
            error(explicarErrorPg(e));
            if (!(await sim('   Tentar outra vez?'))) process.exit(1);
        }
    }
    const ssl = host !== 'localhost' && host !== '127.0.0.1' ? await sim('   O servidor exige SSL (Neon, Supabase, Render…)?', false) : false;

    // 2. base de dados da aplicação -------------------------------------------------
    step(2, 'Base de dados da aplicação');
    const base = (await perguntar('   Nome da base de dados', 'management')).replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    const appUser = (await perguntar('   Utilizador da aplicação (sem superpoderes)', 'management_app')).replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    if (appUser === adminUser || appUser === 'postgres') { error('O utilizador da aplicação tem de ser diferente do administrador.'); process.exit(1); }
    let appPassword = secret(16);
    // se o .env já tem a senha deste utilizador, mantém-na (para não estragar outras instalações)
    if (fs.existsSync(ENV)) {
        const m = fs.readFileSync(ENV, 'utf8').match(/^DATABASE_URL=postgres:\/\/([^:]+):([^@]+)@/m);
        if (m && decodeURIComponent(m[1]) === appUser) appPassword = decodeURIComponent(m[2]);
    }
    ok(`Palavra-passe do ${appUser} gerada automaticamente (fica só no .env)`);

    // 3. rede ----------------------------------------------------------------------
    step(3, 'Onde vai ser usado?');
    console.log('   1) Só neste computador');
    console.log('   2) Na rede da loja (outros computadores/telemóveis abrem pelo IP)');
    console.log('   3) Na internet, com domínio e HTTPS');
    const mode = await perguntar('   Escolha', '2');
    const portApp = await perguntar('   Porta do sistema', '4000');
    let origin = `http://localhost:${portApp}`, cookie = 'false';
    if (mode === '2') {
        const ips = ipsDaRede();
        origin = [origin, ...ips.map((ip) => `http://${ip}:${portApp}`)].join(',');
        ok(`Na rede: ${ips.map((ip) => `http://${ip}:${portApp}`).join('  ') || '(sem rede detectada)'}`);
    } else if (mode === '3') {
        const dominio = (await perguntar('   Domínio (ex.: gestao.minhaempresa.co.mz)')).replace(/^https?:\/\//, '').replace(/\/$/, '');
        origin = `https://${dominio}`;
        cookie = 'true';
        warning('Coloque um proxy com HTTPS (Nginx, Caddy, Cloudflare) à frente da porta ' + portApp + '.');
    }

    // 4. administrador da plataforma -------------------------------------------------
    step(4, 'Administrador da plataforma (o dono do sistema, entra em /platform)');
    const platEmail = await perguntar('   Email', 'admin@gestao.co.mz');
    let platPassword = await perguntarPassword('   Palavra-passe (vazio = gerar uma)');
    if (!platPassword) { platPassword = passwordFacil(); ok(`Palavra-passe gerada: ${negrito(platPassword)}  ${cinza('(guarde-a!)')}`); }
    else if (platPassword.length < 10 || !/[a-z]/i.test(platPassword) || !/\d/.test(platPassword)) {
        warning('Palavra-passe fraca (mínimo 10 caracteres, letras e números). Foi gerada outra.');
        platPassword = passwordFacil();
        ok(`Palavra-passe gerada: ${negrito(platPassword)}  ${cinza('(guarde-a!)')}`);
    }
    const publicValue = await sim('   Qualquer empresa pode criar conta sozinha (com 2 meses grátis)?', true);

    // 5. escrever o .env -------------------------------------------------------------
    step(5, 'Escrever o ficheiro .env');
    if (fs.existsSync(ENV)) {
        const d = new Date(), z = (n) => String(n).padStart(2, '0');
        const copia = `.env.copia-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
        fs.copyFileSync(ENV, path.join(FOLDER, copia));
        ok(`.env anterior guardado em ${copia}`);
    }
    const url = (u, s, b) => `postgres://${encodeURIComponent(u)}:${encodeURIComponent(s)}@${host}:${port}/${b}`;
    const content = `# .env — gerado por "npm run configurar" em ${new Date().toLocaleString('pt-PT')}
# NUNCA partilhe este ficheiro nem o envie para o GitHub.

NODE_ENV=production
PORT=${portApp}
WEB_ORIGIN=${origin}
SECURE_COOKIE=${cookie}

# Base de dados (utilizador próprio da aplicação, sem superpoderes → isolamento por empresa)
DATABASE_URL=${url(appUser, appPassword, base)}
DB_SSL=${ssl}
# Só para "npm run create-db" (o assistente apaga esta linha no fim)
DATABASE_ADMIN_URL=${url(adminUser, adminPassword, 'postgres')}

# Segurança (gerado automaticamente)
JWT_SECRET=${secret()}
PLATFORM_JWT_SECRET=${secret()}
JWT_EXPIRES_IN=12h
LOGIN_MAX_ATTEMPTS=5

# Painel da plataforma (http://…:${portApp}/platform)
PLATFORM_EMAIL=${platEmail}
PLATFORM_PASSWORD=${platPassword}

# Registo de empresas
PUBLIC_SIGNUP=${publicValue}
TRIAL_LICENSE_DAYS=60

TIME_ZONE=Africa/Maputo
CURRENCY=MZN
`;
    fs.writeFileSync(ENV, content, { mode: 0o600 });
    try { fs.chmodSync(ENV, 0o600); } catch { /* Windows: sem permissões Unix */ }
    ok('.env criado (só o seu utilizador o pode ler)');

    // 6. criar base de dados, utilizador e tabelas -------------------------------------
    step(6, 'Criar a base de dados, o utilizador e as tabelas');
    try {
        execSync('npm run create-db', { cwd: path.join(FOLDER, 'server'), stdio: 'inherit' });
    } catch {
        error('Falhou a criação da base de dados (veja a mensagem acima). Corrija e corra "npm run configurar" outra vez.');
        process.exit(1);
    }
    // a ligação de administrador já não é precisa: tirar do .env por segurança
    fs.writeFileSync(ENV, fs.readFileSync(ENV, 'utf8').replace(/^# Só para "npm run create-db".*\nDATABASE_ADMIN_URL=.*\n/m, ''), { mode: 0o600 });
    ok('Ligação de administrador retirada do .env (já não é precisa)');

    // 7. compilar e (opcional) dados de exemplo -----------------------------------------
    step(7, 'Compilar o sistema');
    execSync('npm run build', { cwd: FOLDER, stdio: 'inherit' });
    if (await sim('\n   Criar empresas de demonstração (para experimentar)?', false)) {
        execSync('npm run demo', { cwd: FOLDER, stdio: 'inherit' });
    }

    console.log(`\n${verde(negrito('  Tudo pronto!'))}\n`);
    console.log(`  Arrancar:            ${negrito('npm start')}   ${cinza('(Windows: iniciar.bat)')}`);
    console.log(`  Abrir:               ${negrito(`http://localhost:${portApp}`)}`);
    if (mode === '2') for (const ip of ipsDaRede()) console.log(`  Na rede da loja:     ${negrito(`http://${ip}:${portApp}`)}`);
    console.log(`  Painel da plataforma: ${negrito(`http://localhost:${portApp}/platform`)}  →  ${platEmail}`);
    console.log(cinza('\n  Depois de entrar no painel, mude a palavra-passe em "A minha conta" e apague PLATFORM_PASSWORD do .env.\n'));
    rl.close();
}

main().catch((e) => { error(e.message); process.exit(1); });
