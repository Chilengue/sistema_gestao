# Gestão Web: farmácias, ferragens, comércio e restaurantes

Sistema de gestão comercial **web** e **multi-empresa (multi-tenant)**. Muitas empresas usam o mesmo servidor e a mesma base de dados, e cada uma vê apenas os seus dados. O dono do sistema gere-as num **painel da plataforma**.

**Feito com:** Node.js, TypeScript, Express 5, **Sequelize** (PostgreSQL, com Row-Level Security), **zod** (validações), **http-status-codes**, **cors**, helmet, JWT em cookie httpOnly, React 18 e Vite. **Não usa Docker.**

| | **Farmácia** | **Ferragem** | **Comércio** | **Restaurante** |
|---|---|---|---|---|
| Vende por | comprimido, cápsula ou **caixa** | **kg / metro** (com casas decimais), **saco**, rolo ou unidade | unidade, **caixa**, **fardo**, kg | prato, dose, copo, garrafa… |
| Específico | **lote + validade** (sai primeiro o que expira primeiro e nunca vende expirados), **receita médica**, ecrã **Validades** | preço de **grosso** | preço de **grosso** | **cardápio com ícones**, **menu do dia**, **pedidos** e **cozinha**, **página online** onde o cliente cria conta e faz o pedido |
| Cor de origem | verde | laranja | azul | vinho |

O menu lateral está organizado por áreas na farmácia, ferragem e comércio (o restaurante tem o seu, ver a secção 6-A):

- **Início**
- **Balcão:** Vender, Orçamentos, Reservas, Caixa, Vendas feitas
- **Armazém:** Produtos (na farmácia, Medicamentos), Stock, Validades (só farmácia), Compras, Fornecedores
- **Gestão:** Clientes, Financeiro, Relatórios, Configurações

É uma aplicação **web**, feita para o navegador:

- **No computador:** menu lateral fixo, que se pode **encolher** para só ícones (a escolha fica guardada no navegador).
- **No telemóvel e tablet:** o menu abre com o botão **☰** e fecha ao escolher uma página, ao tocar fora ou com Esc. As tabelas deslizam para o lado.
- **Barra de topo:** mostra onde está (ex.: *Armazém / Medicamentos*), o **sino** de avisos e o menu do utilizador (ajuda e sair).
- Não há atalhos de teclas F nem Ctrl + número, que no navegador recarregam a página ou mudam de separador. A tecla **/** vai para a caixa de pesquisa da página, como em muitos sites. O zoom é o do navegador (Ctrl + / Ctrl − / Ctrl 0).

---

## 1. Instalar (Windows, Linux ou servidor, sem Docker)

### Forma rápida: assistente de configuração

1. Instale o **Node.js 20+** (<https://nodejs.org>) e o **PostgreSQL 14+** (<https://www.postgresql.org/download/>). Guarde a palavra-passe que escolher para o utilizador `postgres`.
2. Corra o assistente. No **Windows**, faça duplo clique em **`configurar.bat`**. Noutro sistema, corra `npm run configurar`.
3. O assistente pergunta:
   - o servidor e a palavra-passe do `postgres` (testa a ligação e explica os erros mais comuns);
   - o nome da base de dados;
   - onde o sistema vai ser usado: só neste computador, na rede da loja (detecta o IP) ou na internet com HTTPS;
   - o email do administrador da plataforma.
4. Depois disso, o assistente faz o resto sozinho:
   - cria o utilizador da aplicação **sem superpoderes**, com uma palavra-passe forte gerada automaticamente;
   - cria a base de dados e todas as tabelas;
   - escreve o **`.env`** com segredos JWT aleatórios (o `.env` antigo fica guardado como `.env.copia-…`);
   - **tira do `.env` a palavra-passe do `postgres`**, que só era precisa para criar a base;
   - compila o sistema e, se quiser, cria as empresas de demonstração.
5. Para arrancar: no Windows, duplo clique em **`iniciar.bat`** (abre o navegador). Noutro sistema, `npm start`.

### Forma manual

1. **Node.js 20 ou mais recente:** <https://nodejs.org>
2. **PostgreSQL 14 ou mais recente:** <https://www.postgresql.org/download/>. No Windows use o instalador e **guarde a senha** que escolher para o utilizador `postgres`.
3. No terminal, dentro da pasta do projecto:

```bash
copy .env.example .env        # Windows   (Linux/Mac: cp .env.example .env)
```

4. Abra o `.env` e preencha:
   - **`DATABASE_ADMIN_URL`**: a senha do `postgres` escolhida no passo 2.
   - **`DATABASE_URL`**: invente uma senha para o utilizador da aplicação (`gestao_app`).
   - **`JWT_SEGREDO`**: gere-o com `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
   - **`PLATAFORMA_EMAIL`** e **`PLATAFORMA_SENHA`**: o seu acesso ao painel da plataforma.

5. Instale e prepare a base de dados:

```bash
npm run install-all    # instala as dependências do servidor e da interface
npm run create-db    # cria o utilizador gestao_app (sem superpoderes), a base de dados e as tabelas
npm run build        # compila
npm start            # http://localhost:4000   ·   painel da plataforma: http://localhost:4000/platform
```

Depois do `create-db` pode apagar `DATABASE_ADMIN_URL` do `.env`.

**Dados de exemplo:** `npm run demo` cria três empresas, todas com a palavra-passe `demo1234`:

- Farmácia: utilizador **`FAR-DEMO-FARM`**
- Ferragem: utilizador **`FER-DEMO-FERR`**
- Comércio: utilizador **`COM-DEMO-LOJA`**

**Modo de desenvolvimento:** `npm run dev`. A API fica em :4000 e a interface com recarregamento automático em :5173.

**Na rede da loja:** os outros computadores abrem `http://IP-DO-SERVIDOR:4000`. Sem HTTPS, ponha `COOKIE_SEGURO=false`.

## 2. Utilizadores: código aleatório, sem conflitos

Cada pessoa entra com um **código gerado pelo sistema**, com o prefixo do tipo de negócio:

| Negócio | Exemplo |
|---|---|
| Farmácia | `FAR-DFTG-FTD3` |
| Ferragem | `FER-XOPR-ZFTW` |
| Comércio | `COM-K7QM-2HNA` |
| Restaurante | `RES-4WQP-ZK8D` |

- O código é **gerado ao criar** a empresa ou o utilizador e é mostrado logo, com botões para copiar e imprimir.
- **Nunca há dois iguais.** São 32⁸ ≈ 1 bilião de combinações, e a base de dados tem um índice único (`ux_utilizadores_codigo`). Se por acaso sair um repetido, o sistema gera outro sozinho, sem erro para o utilizador.
- O código não usa `I`, `O`, `0` nem `1`, que se confundem ao ditar ou escrever.
- **Ao entrar**, aceita minúsculas e espaços: `fer xopr zftw` vale o mesmo que `FER-XOPR-ZFTW`.
- O **email é opcional** e só não se pode repetir **dentro** da mesma empresa.
- **Empresas repetidas são recusadas.** No registo público não se pode criar outra empresa com o **mesmo telefone, email ou NUIT** de uma que já existe (nem com o email de um administrador já registado). Os pedidos de registo são feitos um de cada vez (bloqueio na base de dados), por isso carregar 4 vezes no botão cria **uma** empresa só. O nome pode repetir-se, mas o NUIT, o email e o telefone são únicos: também o painel da plataforma tem de usar dados diferentes para outra loja.
- O administrador vê os códigos de todos em *Configurações → Utilizadores*. O painel da plataforma também os mostra, e repõe senhas.

## 3. Período grátis, cobrança e bloqueio gradual

- **Empresas novas têm 2 meses grátis** (60 dias). Uma faixa no topo mostra quantos dias faltam e o número de pagamento.
- **Antes de terminar** (10 dias), a faixa passa a amarelo.
- **Depois de terminar, durante a tolerância** (15 dias), o sistema **começa a bloquear algumas funções**:
  - ficam bloqueados os relatórios, as compras e as alterações a produtos, stock, utilizadores, configurações, orçamentos e reservas;
  - **continua a vender**, a abrir e fechar o caixa e a registar clientes, para a loja não parar;
  - a faixa fica vermelha e diz quando o bloqueio vai ser total.
- **Depois da tolerância**, abre só a página de **pagamento e suporte**. **Os dados nunca se perdem.**
- **Como a empresa paga:**
  1. Envia o valor por M-Pesa para o **número central 876164747**.
  2. Em *Ajuda e suporte*, escolhe o plano e os meses e escreve o **código da transacção**. O valor é calculado pelo preço do plano, e o mesmo código não se pode usar duas vezes.
  3. A plataforma confere e **confirma**. A licença é prolongada automaticamente a partir da data de fim, ou de hoje se já tiver terminado.
- **Ajuda e suporte** (menu Gestão):
  - estado da licença;
  - central de apoio: telefone, WhatsApp, email e horário;
  - como pagar e histórico de pagamentos;
  - **pedidos de ajuda** (a resposta da plataforma aparece aqui e no sino);
  - perguntas frequentes.
- O número central, o WhatsApp, o titular do M-Pesa, os **preços por plano**, os **dias grátis** e a **tolerância** mudam-se no painel da plataforma, em **Cobrança e preços**.

## 4. Multi-tenant e segurança da base de dados

O isolamento entre empresas tem **duas camadas**:

1. **Na aplicação:** a empresa vem sempre do token de sessão, nunca do pedido.
2. **No PostgreSQL (Row-Level Security):** cada pedido corre numa transacção Sequelize onde se faz `SET LOCAL app.empresa_id`. Graças ao CLS (`cls-hooked`), os modelos e o SQL usam essa transacção automaticamente. As políticas `isolamento_empresa` (migração `002`) só deixam **ler e gravar linhas dessa empresa**. Isto vale mesmo que uma consulta se esqueça do `WHERE empresa_id = …`. Sem empresa marcada, as tabelas aparecem **vazias**.

Pormenores:

- O `npm run create-db` cria o utilizador da aplicação com `NOSUPERUSER NOBYPASSRLS`. Em produção, o servidor **recusa arrancar** ligado como superutilizador.
- **Ligado como `postgres` (superutilizador), uma empresa via os dados das outras**, porque o PostgreSQL não aplica o RLS a superutilizadores. Agora, se a ligação ignorar o RLS (por exemplo em desenvolvimento), cada pedido de empresa faz `SET LOCAL ROLE gestao_inquilino`: um papel sem privilégios, criado no arranque, ao qual o RLS se aplica sempre.
- **No arranque, o servidor confirma na base de dados** (`row_security_active`) que o RLS está activo para os pedidos das empresas. Se não estiver, não arranca.
- **Relações entre tabelas (migração `006`):** as chaves estrangeiras do PostgreSQL não passam pelo RLS. Antes era possível gravar um produto com a categoria de outra empresa, uma venda com o cliente de outra, etc. Um gatilho em cada tabela (`verificar_mesma_empresa`) recusa agora qualquer referência a um registo de outra empresa, mesmo com acesso de plataforma. A migração limpa as ligações erradas antigas.
- **Empresas únicas:** o nome pode repetir-se, mas o **NUIT**, o **email** e o **telefone** identificam a empresa. Não se pode registar nem alterar uma empresa para os dados de outra (nem no painel da plataforma).
- As tabelas usam `FORCE ROW LEVEL SECURITY`, por isso a regra vale também para o dono das tabelas.
- Como é `SET LOCAL`, a marca desaparece sozinha no COMMIT ou ROLLBACK. A empresa de um pedido nunca passa para o pedido seguinte.
- **A resposta só é enviada depois do COMMIT.** O cliente nunca recebe "gravado" de algo que acabou por ser desfeito.
- Só três operações usam o acesso de "plataforma" (ver todas as empresas): o login (procura o email em todas as empresas), o registo e o painel da plataforma.

Os testes ligam-se sem superpoderes e provam que:

- sem contexto não se vê nada;
- uma empresa não vê o produto de outra, mesmo pedindo pelo ID;
- `INSERT` e `UPDATE` noutra empresa são recusados pelo próprio PostgreSQL;
- não se usa a categoria, o produto ou a foto de outra empresa;
- ligado como superutilizador, o papel `gestao_inquilino` continua a isolar as empresas.

**Outras protecções**

- Palavras-passe com bcrypt. Mínimo de 8 caracteres, com letras e números.
- Login:
  - a mesma resposta para utilizador inexistente e senha errada, e com o mesmo tempo de resposta;
  - limite de tentativas por IP;
  - **bloqueio do utilizador durante 15 minutos** depois de 5 senhas erradas.
- Sessão em **cookie httpOnly, SameSite=strict**, Secure em HTTPS. As sessões das empresas e as da plataforma são separadas (audiências JWT diferentes).
- **Validação ao vivo em cada pedido**, com efeito imediato:
  - empresa desactivada → 403;
  - licença em atraso ou bloqueada → 402 nas funções bloqueadas;
  - utilizador desactivado → 401;
  - **senha alterada → as sessões antigas terminam** (versão de sessão).
- Cabeçalhos de segurança (helmet, CSP sem scripts externos, `frame-ancestors 'none'`). A API responde com `Cache-Control: no-store`.
- Validação de todos os dados com zod, no servidor e também no navegador.
- Auditoria das acções sensíveis: logins, cancelamentos, utilizadores, fecho de caixa e acções da plataforma, com o IP.

### Espaço em disco por plano

- Em **Cobrança e preços**, o painel da plataforma define o espaço de cada plano (por omissão: grátis 200 MB, básico 500 MB, profissional 2 GB, empresarial 10 GB).
- Em **Empresas → abrir a empresa**, pode dar-se um **limite próprio** a uma empresa (vazio = o do plano) e recalcular o espaço usado. A lista de empresas mostra a barra de disco de cada uma.
- O espaço conta tudo o que a empresa guarda (linhas em todas as tabelas, incluindo as fotos). É recalculado de 10 em 10 minutos.
- Com o disco cheio, **a empresa continua a vender**, mas não carrega fotos nem cria novos produtos, categorias, clientes, fornecedores ou compras (HTTP 507). Aparece uma faixa no topo e a barra em Configurações → Empresa.

### Ícones e fotos dos produtos

- Cada tipo de negócio vê só os ícones do seu ramo: a farmácia vê medicamentos, higiene, bebé, primeiros socorros…; a ferragem vê ferramentas, construção, electricidade, canalização, tintas…; o comércio vê mercearia, bebidas, electrónica, roupa, papelaria…; o restaurante vê pratos, mar, bebidas e sobremesas.
- No separador **Foto** pode carregar-se uma fotografia do produto ou da categoria. O navegador reduz a foto (máx. 512 px) antes de a enviar. A foto fica na base de dados (tabela `ficheiros`, com RLS) e conta para o disco do plano. As fotos que deixam de ser usadas são apagadas.

## 5. Painel da plataforma (`/platform`)

Para o dono do sistema gerir as empresas que usam a plataforma:

- **Visão geral:**
  - empresas activas, suspensas, com licença expirada ou a expirar;
  - empresas com actividade nos últimos 7 dias;
  - empresas por tipo e novas por mês;
  - empresas com mais vendas.
- **Empresas:**
  - **activar ou desactivar com um clique** na lista, com um motivo que os utilizadores vêem;
  - pesquisa (também pelo código de utilizador);
  - uso de cada uma: utilizadores, produtos, vendas do mês, último acesso;
  - criar empresa com o administrador, plano e licença;
  - **suspender ou reactivar** com um motivo que os utilizadores vêem;
  - **licença** com os botões +1, +3 e +12 meses;
  - **repor a senha** de um utilizador e **terminar as sessões** da empresa;
  - gráfico de 12 meses e actividade recente da empresa;
  - etiqueta **"repetida"** nas empresas com o mesmo telefone, email ou NUIT de outra;
  - **apagar empresa** (repetidas ou de teste), escrevendo o nome para confirmar.
- **Pagamentos:** confirmar ou rejeitar os pagamentos informados pelas empresas, ou registar um pagamento recebido directamente.
- **Suporte:** responder e fechar os pedidos de ajuda.
- **Cobrança e preços:** número central (876164747), WhatsApp, M-Pesa, e-Mola, conta bancária, preços dos planos, dias grátis e tolerância.
- **Administradores da plataforma**, **Auditoria** e **A minha conta** (mudar a senha).

Com `REGISTO_PUBLICO=false`, só o painel cria empresas e o botão "Criar acesso de empresa" desaparece do ecrã de entrada.

## 6. Módulos

| Módulo | O que faz |
|---|---|
| **Início** | Ganho **diário, mensal, trimestral e anual**: faturação, lucro, margem, nº de vendas e ticket. Compara com o período anterior **até à mesma altura**. Mostra também KPIs, **vendido por unidade** (kg, sacos, comprimidos, caixas, fardos…) e gráficos. |
| **Vender** | Cartões de produto e carrinho. Venda por unidade ou embalagem, desconto e várias formas de pagamento: numerário, M-Pesa, e-Mola, cartão, transferência e **crédito**. Mostra o troco e imprime o recibo. Os botões **Simular cotação** (imprime o carrinho sem gravar), **Guardar cotação** e **Reservar** usam o que está no carrinho. Se o caixa estiver fechado, abre-o ali mesmo. O leitor de código de barras escreve o código e carrega Enter: o produto entra logo no carrinho. |
| **Cotações** | O preço fica garantido durante a validade. Passam para venda com um clique. Imprimem no papel escolhido (talão, A5 ou A4, também no modelo do livro de VD). Na farmácia chamam-se "Proforma". No ecrã Vender, **Simular cotação** imprime os preços antes de vender, com a marca "SIMULAÇÃO", sem gravar nem mexer no stock. |
| **Reservas** | O cliente paga um **sinal** (entra no caixa) e os produtos saem do stock disponível. **Levantar** faz a venda com o sinal descontado. Ao passar o prazo, expiram e o stock volta. Têm comprovativo A4 e WhatsApp. |
| **Caixa** | Abertura com fundo, sangria e suprimento. **Fecho com contagem** por forma de pagamento e **quebra/sobra**. Talão de fecho e histórico. |
| **Vendas feitas** | Histórico, detalhe, reimpressão e cancelamento pelo gerente. O cancelamento devolve o stock aos mesmos lotes e acerta o caixa. |
| **Produtos / Stock / Validades** | Unidade base + embalagem, preço de grosso, custo médio, entradas, contagens, perdas. Na farmácia, lotes com validade e abate dos expirados. |
| **Compras** | Encomenda ao fornecedor com **"O que falta"**. **Receber** dá entrada no stock (com lote e validade na farmácia) e cria a conta a pagar se for a prazo. Nota de encomenda em A4. |
| **Clientes** | Validações completas. **Cada pessoa regista-se uma vez em cada negócio** (telefone, NUIT, email e documento únicos por empresa), com aviso enquanto se escreve. O gerente define o **limite de crédito**. |
| **Financeiro** | **Contas a receber** (crédito, receber por partes, lembrete por WhatsApp), **contas a pagar** e despesas por categoria, **fluxo de caixa**. |
| **Relatórios** | 19 relatórios em vendas, stock, balcão e financeiro. Todos com período, gráfico e totais, e todos se imprimem em A4 / PDF e exportam para CSV (abre no Excel). |
| **Configurações** | Empresa e licença, **cores**, **recibo e impressão** (58 mm / 80 mm / A5 / A4, modelo **livro de VD** ou factura moderna, logótipo, forma jurídica, actividade, telemóveis, cidade, títulos da venda e da cotação, ícones dos produtos, IVA, cópias, impressão automática, pré-visualização da venda e da cotação), regras de venda, utilizadores e categorias (com **categorias prontas com ícones**: peças de viaturas, ferragem, farmácia, comércio). |

**Recibo adaptado a cada negócio:**

- **Farmácia:** "Venda a dinheiro", lote e validade de cada medicamento, número da receita, aviso de não devolução.
- **Ferragem:** quantidades em kg, m, sacos…
- **Comércio:** unidades, caixas, fardos.
- Em **A4** sai uma factura-recibo com IVA incluído.
- **Modelo "Livro de VD"** (A5 ou A4): igual ao talão de Venda a Dinheiro em papel. Tem o logótipo, o nome, a forma jurídica (ex.: *Sociedade Unipessoal, Lda*), a actividade (ex.: *Venda de todo tipo de peças de viaturas*), o endereço, os telemóveis, o NUIT, a cidade e a data, o "Exmo(a) Sr(a)", o quadro **Quant. / Designação / P.Unit / P.Total** com linhas em branco e o **TOTAL**. Com 2 cópias sai *Original* e *Duplicado*.
- **Ícones:** o logótipo pode ser um ícone do ramo (🚗 🛞 🔧 🔨 💊 🛒…) ou a foto do logótipo. Se ligar "Mostrar o ícone de cada produto", cada linha leva o ícone do produto ou, se o produto não tiver, o da categoria.

## 6-A. Restaurante

**Contas de acesso** (cada uma com o seu código `RES-…`):

| Conta | O que pode fazer |
|---|---|
| **Dono** | Tudo, incluindo configurações, contas, cores e pedidos online. |
| **Gestor** | Cardápio, **preços**, **menu do dia**, stock, compras, fornecedores, relatórios. |
| **Trabalhador(a)** | Pedidos, cozinha, cobrar, caixa, marcar um prato como **esgotado**. |
| **Cliente** | Cria a conta na página do restaurante (telefone + palavra-passe, **uma vez por restaurante**), faz pedidos e acompanha o estado. |

**Menu:** Início · **Sala e balcão** (Pedidos, Cozinha, Venda rápida, Caixa, Vendas feitas) · **Cardápio** (Menu do dia, Cardápio, Stock, Compras, Fornecedores) · **Gestão** (Clientes, Financeiro, Relatórios, Configurações, Ajuda).

- **Cardápio:** cada prato/bebida tem **ícone** (emoji, escolhido numa grelha), **descrição** e preço. O preço muda-se **clicando nele** na tabela. "Esgotado" tira o prato dos pedidos só nesse dia. As categorias também têm ícone.
- **Menu do dia:** os pratos de hoje, com **preço especial** opcional e destaque ⭐. Botão "copiar do dia anterior".
- **Pedidos:** quadro Novos → Em preparação → Prontos → Entregues. Mesa, para levar ou entrega, notas por prato ("sem cebola"). Actualiza sozinho e **toca quando chega um pedido online**. Imprime o talão da cozinha.
- **Cozinha:** ecrã em letra grande (tablet/TV, ecrã inteiro) com "Começar" e "Pronto".
- **Cobrar** um pedido faz uma **venda normal**: caixa, troco, M-Pesa/e-Mola/cartão, crédito, recibo, relatórios e saída de stock das bebidas.
- **Página dos clientes** `/r/<nome-do-restaurante>` (link e **código QR** em *Configurações → Pedidos online*, com cartaz para imprimir): menu do dia, cardápio por categoria, carrinho, conta, pedido e acompanhamento (Novo → Em preparação → Pronto → Entregue). O cliente pode cancelar enquanto a cozinha não começou. O dono pode desligar os pedidos online ou as entregas.
- **Início:** pedidos de hoje, feitos online, valor médio, novos/em preparação/prontos/por cobrar, tempo médio até ficar pronto e pratos mais pedidos.

Demonstração (`npm run demo`): `RES-DEMO-DONO`, `RES-DEMO-GEST`, `RES-DEMO-TRAB` (senha `demo1234`); cliente em `/r/restaurante-sabor-da-terra` com o telefone `84 999 0000` / `demo1234`.

## 7. Estrutura

```
gestao-web/
├─ .env.example                 configuração (copiar para .env)
├─ server/                      API — Express + TypeScript + Sequelize + PostgreSQL
│  ├─ src/
│  │  ├─ index.ts               arranque: verifica o utilizador da BD (RLS), migrações, 1º admin da plataforma
│  │  ├─ app.ts                 Express: helmet/CSP, CORS, cookies, endereços antigos, /api, interface compilada
│  │  ├─ config/
│  │  │  ├─ env.ts              lê e valida o .env
│  │  │  └─ database.ts         instância Sequelize (PostgreSQL) + CLS + conversores de tipos
│  │  ├─ routes/
│  │  │  ├─ index.ts            TODAS as rotas da API: em que endereço fica cada módulo (públicas / sessão de empresa)
│  │  │  └─ rotas-antigas.ts    endereços antigos em português → novos
│  │  ├─ modules/<nome>/        um módulo por área de negócio:
│  │  │                         <nome>.routes.ts  (endereços Express + validação)
│  │  │                         <nome>.service.ts (regras de negócio e acesso à BD)
│  │  │                         <nome>.schema.ts  (esquemas zod do corpo dos pedidos)
│  │  │                         auth, plataforma, empresa, utilizadores, clientes, produtos, fornecedores, stock,
│  │  │                         vendas, orcamentos, reservas, caixa, compras, financeiro, relatorios, notificacoes,
│  │  │                         painel, assinatura, restaurante, publico, ficheiros, acessos, armazenamento
│  │  ├─ models/                um ficheiro por modelo Sequelize (Empresa, Utilizador, Cliente, Produto…),
│  │  │                         colunas.ts (tipos de coluna reutilizados), index.ts (exporta todos)
│  │  ├─ db/
│  │  │  ├─ conexao.ts          isolamento por empresa: comEmpresa / comPlataforma (SET LOCAL), transacções, SQL directo
│  │  │  ├─ criar-bd.ts         prepara o PostgreSQL sem Docker
│  │  │  ├─ migrar.ts           aplica migracoes/*.sql
│  │  │  └─ migracoes/          001 inicial · 002 módulos + RLS · … · 008 acessos
│  │  ├─ middleware/            auth.ts (sessões), tenant.ts (router da empresa), erros.ts (resposta JSON central),
│  │  │                         validar.ts, registo.ts (log dos pedidos)
│  │  └─ shared/
│  │     ├─ errors/             ErroApp + pedidoInvalido (400), naoAutenticado (401), pagamentoNecessario (402),
│  │     │                      proibido (403), naoEncontrado (404), conflito (409) — códigos de http-status-codes
│  │     └─ utils/              validacoes.ts (zod), codigos.ts (FAR/FER/COM/RES), tentativas.ts (bloqueio de login)
│  └─ scripts/                  teste.ts (verificações ponta a ponta), demo.ts
└─ client/                      interface — React + Vite + axios
   └─ src/
      ├─ main.tsx               arranque: provedores (idioma, router, avisos, sessão)
      ├─ App.tsx                estrutura da aplicação da empresa (menu, barra de topo) / plataforma / página pública
      ├─ routes/
      │  ├─ index.tsx           rotas (ecrãs) da empresa
      │  ├─ menus.ts            menu lateral de cada tipo de negócio e perfil
      │  └─ rotas-antigas.ts    endereços antigos → novos
      ├─ pages/                 um ficheiro por ecrã, agrupados como no menu:
      │  ├─ auth/               Entrar
      │  ├─ painel/             Painel (Início)
      │  ├─ balcao/             Vender, Orcamentos, Reservas, Caixa, Vendas
      │  ├─ armazem/            Produtos, Stock, Validades, Compras, Fornecedores
      │  ├─ gestao/             Clientes, Financeiro, Relatorios, Configuracoes, Acessos, Suporte
      │  ├─ restaurante/        Pedidos, Cozinha, MenuDia
      │  ├─ plataforma/         painel da plataforma (/platform)
      │  └─ publico/            página do restaurante para os clientes (/r/…)
      └─ shared/
         ├─ services/api/       axios: ApiConfig.ts (instância, /api, cookie, interceptores),
         │                      ErroException.ts (ErroApi: estado HTTP + campos), index.ts (api.get/post/put/patch/del, qs)
         ├─ services/pwa.ts     aplicação instalável, som e notificações
         ├─ components/         ui.tsx (campos, janelas, vazio…), Estrutura, Calculadora, SeletorIdioma, Notificacoes…
         ├─ contexts/           SessaoContext.tsx (sessão, empresa, termos), AvisosContext.tsx (toasts, useAviso, useErro)
         ├─ hooks/              useDados (carregar da API), useFormulario (formulário + erros por campo)
         ├─ i18n/               idiomas (PT/EN): index.tsx (t(), ProvedorIdioma, useIdioma), en.ts (dicionário)
         ├─ themes/             tema.ts (cores/paletas), app.css
         └─ utils/              formatar.ts (dinheiro, datas…), imprimir.ts (recibos, relatórios, CSV),
                                validacoes.ts, precos.ts, aparelho.ts, inatividade.ts
```

No cliente os imports partem de `src` com o atalho `@/` (tsconfig `paths` + `resolve.alias` do Vite):
`import { useDados } from '@/shared/hooks'` em vez de `'../../shared/hooks'`.

### Acrescentar um ecrã / um módulo

- **Ecrã:** criar `client/src/pages/<area>/NovoEcra.tsx`, juntar uma linha em `routes/index.tsx` e o item em `routes/menus.ts`.
- **Módulo da API:** criar `server/src/modules/<nome>/` com `<nome>.routes.ts`, `<nome>.service.ts` (e `<nome>.schema.ts`), e montar o router em `server/src/routes/index.ts`.

### Pedidos à API no cliente (axios)

```ts
import { api, ErroApi } from '@/shared/services/api';

const produtos = await api.get<Produto[]>('/products');
await api.post('/sales', venda);
try { await api.put(`/customers/${id}`, dados); }
catch (e) { if (e instanceof ErroApi && e.estado === 409) mostrar(e.campos); }
```

Todos os pedidos passam pela instância de `ApiConfig.ts`: o cookie de sessão vai sempre, e os erros chegam sempre como `ErroApi`. Os eventos (`sessao-expirada`, `licenca-bloqueio`, `servidor-offline`) são disparados num único sítio. Para usar outro servidor, defina `VITE_API_URL` (por omissão `/api`).

## 8. Testes

```bash
DATABASE_ADMIN_URL=postgres://postgres:SENHA@localhost:5432/postgres \
DATABASE_URL=postgres://gestao_teste_app:teste123@localhost:5432/gestao_teste \
PLATAFORMA_EMAIL=dono@plataforma.co.mz PLATAFORMA_SENHA=DonoSeguro2026 \
JWT_SEGREDO=uma-frase-de-teste-com-mais-de-32-caracteres npm test
```

A base `gestao_teste` é **apagada e criada de novo** em cada execução. São **65 verificações** ponta a ponta:

- registo, login e validações;
- **RLS**;
- caixa: sem caixa não vende, abertura e fecho com diferença;
- vendas por caixa/comprimido (FEFO), kg/saco (grosso) e loja comercial;
- receita, crédito com limite, recebimentos, despesas;
- reservas: sinal, levantar, cancelar;
- compras com lote, relatórios e avisos;
- cliente único por empresa, permissões do operador;
- códigos de utilizador: formato, 1000 gerados sem repetição, login com minúsculas;
- **empresas repetidas**: mesmo email, telefone ou NUIT recusados; 4 registos iguais ao mesmo tempo criam só 1; o painel também não cria nem altera para dados repetidos, e apaga com confirmação do nome; relações entre empresas recusadas; limite de disco; fotos isoladas por empresa;
- **restaurante**: código `RES`, contas dono/gestor/trabalhadora, cardápio com ícone, preço (só gestor) e esgotado, menu do dia com preço especial, conta de cliente (uma por telefone), pedido online, cozinha, cobrar → venda com troco e stock, cancelar, isolamento entre empresas;
- licença: 2 meses grátis, tolerância (bloqueia relatórios mas deixa vender), bloqueio total, pagamento M-Pesa informado → confirmado → licença prolongada, código de transacção repetido recusado;
- suporte: pedido e resposta;
- painel da plataforma: activar/desactivar com um clique, reposição de senha que termina as sessões, bloqueio após 5 senhas erradas.

## 9. Cópias de segurança

```bash
pg_dump -U postgres -Fc gestao > gestao_AAAA-MM-DD.backup     # cópia
pg_restore -U postgres -d gestao --clean gestao_AAAA-MM-DD.backup   # restauro
```

No Windows, programe o `pg_dump` no **Agendador de Tarefas** para correr todos os dias.
