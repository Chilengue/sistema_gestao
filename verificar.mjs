// verificar.mjs — corre antes do "npm start": confirma que está tudo pronto e compila se faltar.
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const exists = (f) => fs.existsSync(new URL(f, import.meta.url));
const stop = (msg) => { console.error(`\n✖ ${msg}\n`); process.exit(1); };

if (!exists('./.env')) stop('Falta o ficheiro .env na pasta gestao-web. Crie-o (veja .env.example) ou corra: npm run configurar');
if (!exists('./server/node_modules') || !exists('./client/node_modules')) {
    console.log('A instalar as dependências do servidor e da interface (só da primeira vez)…');
    execSync('npm run install-all', { stdio: 'inherit' });
}
if (!exists('./server/dist/index.js') || !exists('./client/dist/index.html')) {
    console.log('A compilar o sistema (só da primeira vez ou depois de actualizar)…');
    execSync('npm run build', { stdio: 'inherit' });
}
