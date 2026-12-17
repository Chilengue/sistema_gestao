-- 005_restaurante.sql — tipo de negócio RESTAURANTE e protecção contra empresas duplicadas.
--   • cardápio: produtos com ícone, descrição e "disponível/esgotado"; categorias com ícone
--   • menu do dia (pratos escolhidos para cada dia, com preço especial opcional)
--   • pedidos (mesa / levar / entrega) feitos pelos trabalhadores ou pelo próprio cliente na página online
--   • contas de cliente: o cliente cria conta (telefone + palavra-passe) uma vez em cada restaurante
--   • endereço curto da empresa (slug) para a página de pedidos: /r/<slug>

-- ===================================================================== tipo de negócio
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_tipo_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_tipo_check CHECK (tipo IN ('farmacia', 'ferragem', 'comercio', 'restaurante'));

ALTER TABLE utilizadores DROP CONSTRAINT IF EXISTS ck_utilizador_formato;
ALTER TABLE utilizadores ADD CONSTRAINT ck_utilizador_formato CHECK (utilizador ~ '^(FAR|FER|COM|RES)-[A-Z2-9]{4}-[A-Z2-9]{4}$');

-- ===================================================================== empresas duplicadas
-- Pesquisa rápida por email/telefone ao registar (a verificação é feita no servidor, com bloqueio,
-- para não falhar em bases que já tenham duplicados antigos).
CREATE INDEX IF NOT EXISTS ix_empresas_email ON empresas (lower(email)) WHERE email <> '';
CREATE INDEX IF NOT EXISTS ix_empresas_telefone ON empresas (telefone) WHERE telefone <> '';

-- endereço curto da página pública (/r/<slug>)
ALTER TABLE empresas ADD COLUMN slug TEXT NOT NULL DEFAULT '';
UPDATE empresas SET slug = 'emp' || id WHERE slug = '';
CREATE UNIQUE INDEX ux_empresas_slug ON empresas (slug) WHERE slug <> '';

-- ===================================================================== cardápio
ALTER TABLE produtos ADD COLUMN icone TEXT NOT NULL DEFAULT '';
ALTER TABLE produtos ADD COLUMN descricao TEXT NOT NULL DEFAULT '';
ALTER TABLE produtos ADD COLUMN disponivel BOOLEAN NOT NULL DEFAULT TRUE;   -- "esgotado" hoje
ALTER TABLE categorias ADD COLUMN icone TEXT NOT NULL DEFAULT '';
ALTER TABLE categorias ADD COLUMN ordem INTEGER NOT NULL DEFAULT 0;

-- ===================================================================== menu do dia
CREATE TABLE menu_dia (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    data            DATE NOT NULL,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
    preco_especial  NUMERIC(14,2),              -- vazio = preço normal do cardápio
    destaque        BOOLEAN NOT NULL DEFAULT FALSE,
    ordem           INTEGER NOT NULL DEFAULT 0,
    UNIQUE (empresa_id, data, produto_id)
);
CREATE INDEX ix_menu_dia ON menu_dia (empresa_id, data);

-- ===================================================================== contas de cliente
ALTER TABLE clientes ADD COLUMN senha_hash TEXT;
ALTER TABLE clientes ADD COLUMN sessao_versao INTEGER NOT NULL DEFAULT 1;
ALTER TABLE clientes ADD COLUMN ultimo_login TIMESTAMPTZ;

-- ===================================================================== pedidos
CREATE TABLE pedidos (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    numero          INTEGER NOT NULL,
    origem          TEXT NOT NULL DEFAULT 'balcao' CHECK (origem IN ('balcao', 'online')),
    tipo            TEXT NOT NULL DEFAULT 'mesa' CHECK (tipo IN ('mesa', 'levar', 'entrega')),
    mesa            TEXT NOT NULL DEFAULT '',
    cliente_id      INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    cliente_nome    TEXT NOT NULL DEFAULT '',
    telefone        TEXT NOT NULL DEFAULT '',
    endereco        TEXT NOT NULL DEFAULT '',
    estado          TEXT NOT NULL DEFAULT 'novo'
                    CHECK (estado IN ('novo', 'preparacao', 'pronto', 'entregue', 'pago', 'cancelado')),
    obs             TEXT NOT NULL DEFAULT '',
    total           NUMERIC(14,2) NOT NULL DEFAULT 0,
    venda_id        INTEGER REFERENCES vendas(id),
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    cancel_motivo   TEXT NOT NULL DEFAULT '',
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero)
);
CREATE INDEX ix_pedidos_estado ON pedidos (empresa_id, estado, criado_em);
CREATE INDEX ix_pedidos_cliente ON pedidos (cliente_id);

CREATE TABLE pedido_itens (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    pedido_id       INTEGER NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id),
    nome            TEXT NOT NULL,
    icone           TEXT NOT NULL DEFAULT '',
    qtd             NUMERIC(14,3) NOT NULL CHECK (qtd > 0),
    preco_unit      NUMERIC(14,2) NOT NULL,
    total           NUMERIC(14,2) NOT NULL,
    obs             TEXT NOT NULL DEFAULT ''   -- "sem cebola", "bem passado"…
);
CREATE INDEX ix_pedido_itens ON pedido_itens (pedido_id);

ALTER TABLE vendas ADD COLUMN pedido_id INTEGER REFERENCES pedidos(id);

-- ===================================================================== isolamento por empresa
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['menu_dia', 'pedidos', 'pedido_itens'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY isolamento_empresa ON %I USING (app_plataforma() OR empresa_id = app_empresa())
                        WITH CHECK (app_plataforma() OR empresa_id = app_empresa())', t);
    END LOOP;
END $$;
