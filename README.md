# Gestão Comercial — versão web (Comércio)

A mesma loja da versão desktop (`../gestao-desktop-comercio`): vendas e recibos, cotações, reservas, caixa, produtos e stock,
compras, clientes e crédito, financeiro e relatórios. Esta versão corre num **servidor** e guarda os dados em **MySQL**:
abre-se no navegador, em qualquer computador ou telemóvel, e várias pessoas podem trabalhar ao mesmo tempo.

A versão desktop não foi alterada.

## Como está feito

O código (tabelas, colunas, rotas, variáveis, componentes) está em **inglês**. O texto que aparece no ecrã continua em
**português** (com o seletor PT/EN).

| Parte | Tecnologia | Pasta |
|---|---|---|
| Servidor | Node.js + Express 5 | `server/src/server.ts` |
| Configuração (`.env`) | validada no arranque | `server/src/config/env.ts` |
| Base de dados | MySQL 8 ou MariaDB 10.4+ (`mysql2`) | `server/src/db/database.ts`, `schema.ts` |
| HTTP (rotas, sessão, erros) | Express | `server/src/http/` |
| Lógica da loja (rotas `/api`) | TypeScript | `server/src/modules/` |
| Interface | React 18 + Vite | `client/src/` |

```
server/src/
  config/env.ts        variáveis de ambiente
  db/                  ligação MySQL, transacções, esquema e migrações
  http/                router, sessão/cookie, CSRF, erros
  modules/             um ficheiro por área (sales.ts, quotes.ts, cashRegister.ts, stock.ts, …)
  shared/              validação e utilitários comuns
client/src/
  App.tsx, main.tsx
  routes/              rotas e menus
  pages/               auth, dashboard, inventory, management, pos
  shared/              components, contexts, hooks, i18n, services/api, themes, utils
```

Tabelas: `companies`, `users`, `sessions`, `products`, `categories`, `suppliers`, `customers`, `cash_registers`,
`cash_movements`, `sales`, `sale_items`, `sale_payments`, `quotes`, `quote_items`, `reservations`, `reservation_items`,
`stock_movements`, `purchases`, `purchase_items`, `receivables`, `receivable_payments`, `payables`, `files`, `counters`,
`audit_logs`, `migrations`.

- Cada pedido corre numa **transacção**: ou fica tudo gravado, ou nada.
- Os pedidos que escrevem correm **um de cada vez** (bloqueio no MySQL): o stock, os números de documento e o caixa nunca
  se atropelam, mesmo com várias pessoas a vender ao mesmo tempo.
- As **tabelas criam-se sozinhas** ao arrancar o servidor (e actualizam-se nas versões novas).
- Datas guardadas em UTC; o "dia" das vendas e relatórios segue `TIMEZONE` (por omissão `Africa/Maputo`).

## Balcão do caixa (4 em 1), devoluções, gaveta e modo sem ligação

- **Operador / caixa**: o menu tem só **Vender**. No mesmo ecrã: **Devolução**, **Caixa** (abrir, sangria, suprimento, fechar,
  gaveta) e **Hoje** (as suas vendas de hoje, para reimprimir). O caixa nunca vê as vendas de ontem: o servidor só lhe dá as de hoje
  (lista de vendas, caixas e relatórios).
- **Devolução**: pelo nº da venda no recibo. Só quem fez a venda (ou o gerente) a aceita. **Troca** → os produtos voltam ao stock e
  o cliente recebe um **vale de troca** (usado logo, ou depois com o nº do vale, na forma de pagamento «Vale»). **Leva o dinheiro** →
  sai do caixa aberto. Relatórios: **Devoluções** e **Caixa por dia**.
- **Gaveta**: abre a cada venda concluída, nunca sozinha. Em cada computador (Caixa → Gaveta): pela impressora (Chrome/Edge,
  porta USB/COM, em https ou localhost) ou pelo servidor (`DRAWER_DEVICE` no `.env`, quando o servidor corre no computador da impressora).
- **Sem ligação**: o ecrã de venda continua com a última cópia dos produtos; as vendas ficam guardadas no navegador com nº
  provisório e são enviadas quando a ligação volta (nunca em duplicado). Sem ligação não há crédito, vales, cotações nem reservas.
  Para **abrir** a aplicação sem ligação (e entrar com a palavra-passe já usada nesse computador) o endereço tem de ser
  **https** ou **localhost**; em `http://192.168…` a aba que já está aberta continua a vender.
- **Lanchonete / takeaway**: escolhe-se ao criar a loja (ou em Configurações → Regras → Tipo de negócio). O balcão passa a
  **5 em 1**: Vender, **Pedidos**, Devolução, Caixa e Hoje. Cada venda é um pedido com número do dia (recomeça em 1 todos os dias),
  «para levar / comer aqui» e o nome para chamar; sai o talão da cozinha (sem preços). Em Pedidos: a preparar → pronto (chamar) → entregue.
  Sem cotações nem reservas. Relatório **Pedidos por dia** (comer aqui / levar, valor, minutos até ficar pronto).
- Migrações 2 e 3 (automáticas): devoluções (`returns`, `return_items`) e pedidos da lanchonete (colunas `order_*` em `sales`); precisam de MySQL 8.0.19+ ou MariaDB 10.4+.

## Configurar (no seu computador)

Precisa de **Node.js 20 ou mais recente** e de um **MySQL 8** (ou MariaDB 10.4+).

1. Crie a base de dados e um utilizador no MySQL (MySQL Workbench, phpMyAdmin ou linha de comandos):

   ```sql
   CREATE DATABASE retail_management CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   CREATE USER 'retail'@'localhost' IDENTIFIED BY 'uma-senha-forte';
   GRANT ALL PRIVILEGES ON retail_management.* TO 'retail'@'localhost';
   ```

2. Copie `.env.example` para `.env` e preencha `DB_USER`, `DB_PASSWORD` e `DB_NAME`. Cada variável está explicada no ficheiro.

3. Instale, compile e arranque:

   ```bash
   npm install
   npm run build      # interface (dist/) + servidor (dist-server/server.cjs)
   npm start          # http://localhost:3000
   ```

4. Abra `http://localhost:3000`. Na primeira vez aparece «Configurar a minha loja»: cria a loja e o administrador e mostra o
   **código de utilizador** (`COM-XXXX-XXXX`). Guarde-o, porque é com ele que se entra.

## Comandos

```bash
npm run dev         # desenvolvimento: http://localhost:5174 (interface com recarregamento + servidor que reinicia ao gravar)
npm run type-check  # verifica os tipos (interface e servidor)
npm run build       # verifica tipos e compila tudo
npm start           # arranca o servidor (produção)
npm run db:create   # cria a base de dados DB_NAME (se o utilizador MySQL tiver permissão) e as tabelas
npm run db:migrate  # só cria/actualiza as tabelas
npm run test:e2e    # teste completo da API numa base de dados temporária <DB_NAME>_e2e (porta 3999)
```

O `test:e2e` precisa de `npm run build` antes e de um utilizador MySQL que possa criar e apagar bases de dados.
Com `E2E_KEEP_DB=1` a base de dados de teste não é apagada no fim.

## Variáveis de ambiente (`.env`)

| Variável | Para quê |
|---|---|
| `PORT`, `HOST` | porta e endereço do servidor |
| `TIMEZONE` | fuso horário do "dia" das vendas |
| `TRUST_PROXY`, `COOKIE_SECURE` | atrás de Nginx/cPanel com HTTPS |
| `LOGIN_SHOW_USERS` | mostrar a lista de utilizadores no ecrã de entrada (por omissão `false`) |
| `SESSION_IDLE_MINUTES` | minutos sem actividade até a sessão terminar (por omissão 30) |
| `SESSION_END_ON_RESTART` | terminar todas as sessões quando o servidor reinicia (por omissão `true`) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SOCKET` | ligação ao MySQL |
| `DB_CONNECTIONS` | tamanho do pool de ligações |
| `DB_SSL`, `DB_SSL_VERIFY`, `DB_ALLOW_PUBLIC_KEY` | MySQL na nuvem / com SSL |

## Alojar na Internet

O servidor compilado é **um só ficheiro** (`dist-server/server.cjs`, com todas as dependências lá dentro). No alojamento
bastam as pastas `dist/` e `dist-server/`, o `package.json` e o `.env`. Não é preciso `npm install` no servidor.

### Alojamento partilhado com cPanel (Setup Node.js App)

1. No computador: `npm run build`.
2. cPanel → **MySQL Databases**: crie a base de dados e o utilizador e dê-lhe todas as permissões nessa base.
   (O cPanel põe um prefixo nos nomes: `conta_retail`. Use os nomes completos no `.env`.)
3. Envie para uma pasta (ex.: `~/gestao`) o `package.json`, `dist/` e `dist-server/`, e crie lá o `.env`.
4. cPanel → **Setup Node.js App** → *Create Application*:
   - Node.js 20 ou mais recente · Application mode: Production
   - Application root: `gestao` · Application URL: o seu domínio ou subdomínio
   - Application startup file: `dist-server/server.cjs`
   - (opcional) Variáveis de ambiente: as do `.env` (em vez do ficheiro)
5. *Start App*. As tabelas criam-se sozinhas. Abra o domínio e crie a loja.
6. Active o **HTTPS** (cPanel → SSL/TLS Status → AutoSSL).

### VPS (Ubuntu/Debian) com Nginx

```bash
sudo apt install -y mysql-server nginx
# Node.js 22: https://nodejs.org (ou nvm)
sudo mysql -e "CREATE DATABASE retail_management CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  CREATE USER 'retail'@'localhost' IDENTIFIED BY 'uma-senha-forte';
  GRANT ALL PRIVILEGES ON retail_management.* TO 'retail'@'localhost';"
# copie o projecto para /opt/gestao, crie o .env (PORT=3000) e:
cd /opt/gestao && npm ci && npm run build
```

Serviço `systemd` (`/etc/systemd/system/gestao.service`):

```ini
[Unit]
Description=Retail Management (web)
After=network.target mysql.service

[Service]
WorkingDirectory=/opt/gestao
ExecStart=/usr/bin/node dist-server/server.cjs
Restart=always
User=www-data
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now gestao
```

Nginx (`/etc/nginx/sites-available/gestao`), depois `certbot --nginx -d loja.exemplo.co.mz` para o HTTPS:

```nginx
server {
    server_name loja.exemplo.co.mz;
    client_max_body_size 3m;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Base de dados noutro servidor (nuvem)

Aiven, Azure Database for MySQL, AWS RDS, etc.: ponha `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` e `DB_SSL=true`.

## Cópia de segurança

O administrador clica em **menu do utilizador → «Cópia de segurança»** e o navegador descarrega um ficheiro `.sql` com
tudo (estrutura e dados). Para repor: importe-o no phpMyAdmin ou `mysql -u retail -p retail_management < ficheiro.sql`.
No alojamento, active também as cópias automáticas do MySQL que o painel oferece.

## Segurança

- Sessão num cookie `sid` `HttpOnly` + `SameSite=Strict` (e `Secure` com HTTPS). Na base de dados fica só o hash do código da sessão.
- Quando o servidor reinicia, todas as sessões terminam (`SESSION_END_ON_RESTART=true`): é preciso entrar de novo.
- Pedidos que escrevem exigem o cabeçalho `X-Requested-With: fetch` e a mesma origem (protecção contra CSRF).
- Palavras-passe com bcrypt; bloqueio após 5 tentativas erradas por utilizador e limite de pedidos por IP na entrada.
- A sessão termina após 30 min sem actividade, ou quando a senha/perfil muda ou o utilizador é desactivado.
- Perfis (administrador, gerente, operador) verificados em cada pedido.
- O ecrã de entrada **não** mostra a lista de utilizadores (`LOGIN_SHOW_USERS=false`); entra-se com o código.
- As fotos só se vêem com sessão (excepto o logótipo, que aparece no ecrã de entrada).
- Política de segurança de conteúdo (CSP) sem scripts externos; cabeçalhos HSTS, nosniff e frame-ancestors.

## Diferenças em relação ao desktop

| Desktop | Web |
|---|---|
| SQLite no computador | MySQL / MariaDB no servidor |
| Uma pessoa de cada vez | Várias pessoas ao mesmo tempo, cada uma com a sua sessão |
| Lista de utilizadores no ecrã de entrada | Entra-se com o código `COM-XXXX-XXXX` (a lista pode ligar-se no `.env`) |
| Cópia de segurança `.db` para uma pasta | Descarga de um ficheiro `.sql` |
| Dia segundo o relógio do computador | Dia segundo `TIMEZONE` |
| Tabelas e código em português | Tabelas e código em inglês (ecrã em português) |
