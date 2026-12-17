-- 002_modulos_multitenant.sql
--   1) tipo de negócio "comercio" (vendas comerciais / loja), licenças e bloqueio de empresas
--   2) módulos da versão desktop: caixa, reservas, compras, crédito/financeiro
--   3) painel da plataforma (administradores e auditoria)
--   4) ISOLAMENTO POR EMPRESA NA BASE DE DADOS: Row-Level Security em todas as tabelas de negócio

-- ===================================================================== funções de contexto
CREATE OR REPLACE FUNCTION app_empresa() RETURNS integer LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.empresa_id', true), '')::integer $$;

CREATE OR REPLACE FUNCTION app_plataforma() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT COALESCE(current_setting('app.plataforma', true), '') = 'on' $$;

-- ===================================================================== empresas
ALTER TABLE empresas DROP CONSTRAINT IF EXISTS empresas_tipo_check;
ALTER TABLE empresas ADD CONSTRAINT empresas_tipo_check CHECK (tipo IN ('farmacia', 'ferragem', 'comercio'));
ALTER TABLE empresas
    ADD COLUMN plano           TEXT NOT NULL DEFAULT 'basico' CHECK (plano IN ('teste', 'basico', 'profissional', 'empresarial')),
    ADD COLUMN licenca_ate     DATE,
    ADD COLUMN bloqueio_motivo TEXT NOT NULL DEFAULT '',
    ADD COLUMN ultimo_acesso   TIMESTAMPTZ;

-- versão da sessão: muda quando a senha é reposta ou o utilizador desactivado → sessões antigas deixam de valer
ALTER TABLE utilizadores ADD COLUMN sessao_versao INTEGER NOT NULL DEFAULT 1;

-- ===================================================================== tabelas "filhas" ganham empresa_id
ALTER TABLE venda_itens      ADD COLUMN empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE;
ALTER TABLE venda_pagamentos ADD COLUMN empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE;
ALTER TABLE orcamento_itens  ADD COLUMN empresa_id INTEGER REFERENCES empresas(id) ON DELETE CASCADE;
UPDATE venda_itens i      SET empresa_id = v.empresa_id FROM vendas v     WHERE v.id = i.venda_id;
UPDATE venda_pagamentos p SET empresa_id = v.empresa_id FROM vendas v     WHERE v.id = p.venda_id;
UPDATE orcamento_itens i  SET empresa_id = o.empresa_id FROM orcamentos o WHERE o.id = i.orcamento_id;
ALTER TABLE venda_itens      ALTER COLUMN empresa_id SET NOT NULL;
ALTER TABLE venda_pagamentos ALTER COLUMN empresa_id SET NOT NULL;
ALTER TABLE orcamento_itens  ALTER COLUMN empresa_id SET NOT NULL;

-- ===================================================================== ajustes a tabelas existentes
ALTER TABLE clientes ADD COLUMN limite_credito NUMERIC(14,2) NOT NULL DEFAULT 0;
ALTER TABLE venda_itens ADD COLUMN de_reserva BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE estoque_movimentos DROP CONSTRAINT IF EXISTS estoque_movimentos_tipo_check;
ALTER TABLE estoque_movimentos ADD CONSTRAINT estoque_movimentos_tipo_check
    CHECK (tipo IN ('entrada', 'ajuste', 'venda', 'cancelamento', 'perda', 'reserva', 'reserva_devolvida', 'compra'));

-- ===================================================================== caixa
CREATE TABLE caixas (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    utilizador_id   INTEGER NOT NULL REFERENCES utilizadores(id),
    aberto_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    fechado_em      TIMESTAMPTZ,
    fundo_inicial   NUMERIC(14,2) NOT NULL DEFAULT 0,
    estado          TEXT NOT NULL DEFAULT 'aberto' CHECK (estado IN ('aberto', 'fechado')),
    esperado        JSONB,          -- { numerario: 1500, mpesa: 300, ... } no fecho
    contado         JSONB,
    diferenca       NUMERIC(14,2),
    obs             TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX ux_caixa_aberto ON caixas (empresa_id, utilizador_id) WHERE estado = 'aberto';

CREATE TABLE caixa_movimentos (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    caixa_id        INTEGER NOT NULL REFERENCES caixas(id) ON DELETE CASCADE,
    tipo            TEXT NOT NULL CHECK (tipo IN ('venda', 'sangria', 'suprimento', 'recebimento', 'sinal', 'cancelamento', 'pagamento')),
    forma           TEXT NOT NULL DEFAULT 'numerario',
    valor           NUMERIC(14,2) NOT NULL,       -- positivo entra, negativo sai
    motivo          TEXT NOT NULL DEFAULT '',
    referencia      TEXT NOT NULL DEFAULT '',
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_caixa_mov ON caixa_movimentos (caixa_id);

ALTER TABLE vendas ADD COLUMN caixa_id INTEGER REFERENCES caixas(id);

-- ===================================================================== reservas
CREATE TABLE reservas (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    numero          INTEGER NOT NULL,
    cliente_id      INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    cliente_nome    TEXT NOT NULL,
    telefone        TEXT NOT NULL DEFAULT '',
    validade        DATE NOT NULL,
    estado          TEXT NOT NULL DEFAULT 'ativa' CHECK (estado IN ('ativa', 'levantada', 'cancelada', 'expirada')),
    total           NUMERIC(14,2) NOT NULL DEFAULT 0,
    sinal           NUMERIC(14,2) NOT NULL DEFAULT 0,
    sinal_forma     TEXT,
    obs             TEXT NOT NULL DEFAULT '',
    venda_id        INTEGER REFERENCES vendas(id),
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero)
);
CREATE INDEX ix_reservas_estado ON reservas (empresa_id, estado, validade);

CREATE TABLE reserva_itens (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    reserva_id      INTEGER NOT NULL REFERENCES reservas(id) ON DELETE CASCADE,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id),
    nome            TEXT NOT NULL,
    modo            TEXT NOT NULL DEFAULT 'unidade',
    unidade_venda   TEXT NOT NULL,
    qtd_venda       NUMERIC(14,3) NOT NULL,
    quantidade      NUMERIC(14,3) NOT NULL,
    preco_unit      NUMERIC(14,2) NOT NULL,
    total           NUMERIC(14,2) NOT NULL,
    custo_unit      NUMERIC(14,2) NOT NULL DEFAULT 0,
    lotes           JSONB NOT NULL DEFAULT '[]'::jsonb
);
ALTER TABLE vendas ADD COLUMN reserva_id INTEGER REFERENCES reservas(id);

-- ===================================================================== compras a fornecedores
CREATE TABLE compras (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    numero          INTEGER NOT NULL,
    fornecedor_id   INTEGER NOT NULL REFERENCES fornecedores(id),
    estado          TEXT NOT NULL DEFAULT 'encomendada' CHECK (estado IN ('encomendada', 'recebida', 'cancelada')),
    documento       TEXT NOT NULL DEFAULT '',
    total           NUMERIC(14,2) NOT NULL DEFAULT 0,
    pagamento       TEXT,                         -- 'pago' | 'prazo'
    obs             TEXT NOT NULL DEFAULT '',
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    recebida_em     TIMESTAMPTZ,
    UNIQUE (empresa_id, numero)
);

CREATE TABLE compra_itens (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    compra_id       INTEGER NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id),
    nome            TEXT NOT NULL,
    quantidade      NUMERIC(14,3) NOT NULL,       -- unidade base
    custo_unit      NUMERIC(14,2) NOT NULL DEFAULT 0,
    lote            TEXT NOT NULL DEFAULT '',
    validade        DATE
);

-- ===================================================================== financeiro
CREATE TABLE contas_receber (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    cliente_id      INTEGER NOT NULL REFERENCES clientes(id),
    venda_id        INTEGER REFERENCES vendas(id),
    descricao       TEXT NOT NULL,
    valor           NUMERIC(14,2) NOT NULL,
    valor_pago      NUMERIC(14,2) NOT NULL DEFAULT 0,
    vencimento      DATE NOT NULL,
    estado          TEXT NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'paga', 'anulada')),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_receber ON contas_receber (empresa_id, estado, vencimento);

CREATE TABLE recebimentos (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    conta_id        INTEGER NOT NULL REFERENCES contas_receber(id) ON DELETE CASCADE,
    valor           NUMERIC(14,2) NOT NULL,
    forma           TEXT NOT NULL,
    caixa_id        INTEGER REFERENCES caixas(id),
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE contas_pagar (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    fornecedor_id   INTEGER REFERENCES fornecedores(id) ON DELETE SET NULL,
    compra_id       INTEGER REFERENCES compras(id),
    descricao       TEXT NOT NULL,
    categoria       TEXT NOT NULL DEFAULT 'Fornecedores',  -- Renda, Salários, Energia, Água, Transporte…
    valor           NUMERIC(14,2) NOT NULL,
    vencimento      DATE NOT NULL,
    estado          TEXT NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'paga', 'anulada')),
    pago_em         TIMESTAMPTZ,
    forma           TEXT,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_pagar ON contas_pagar (empresa_id, estado, vencimento);

-- ===================================================================== plataforma (dono do sistema)
CREATE TABLE plataforma_admins (
    id              SERIAL PRIMARY KEY,
    nome            TEXT NOT NULL,
    email           TEXT NOT NULL,
    senha_hash      TEXT NOT NULL,
    ativo           BOOLEAN NOT NULL DEFAULT TRUE,
    sessao_versao   INTEGER NOT NULL DEFAULT 1,
    ultimo_login    TIMESTAMPTZ,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_plataforma_admins_email ON plataforma_admins (lower(email));

CREATE TABLE plataforma_auditoria (
    id              SERIAL PRIMARY KEY,
    admin_id        INTEGER REFERENCES plataforma_admins(id) ON DELETE SET NULL,
    empresa_id      INTEGER REFERENCES empresas(id) ON DELETE SET NULL,
    acao            TEXT NOT NULL,
    detalhe         TEXT NOT NULL DEFAULT '',
    ip              TEXT NOT NULL DEFAULT '',
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===================================================================== ROW-LEVEL SECURITY
-- empresa_id passa a vir por omissão do contexto; RLS FORCE aplica-se também ao dono das tabelas.
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'utilizadores', 'contadores', 'categorias', 'fornecedores', 'produtos', 'lotes', 'clientes',
        'orcamentos', 'orcamento_itens', 'vendas', 'venda_itens', 'venda_pagamentos', 'estoque_movimentos', 'auditoria',
        'caixas', 'caixa_movimentos', 'reservas', 'reserva_itens', 'compras', 'compra_itens',
        'contas_receber', 'recebimentos', 'contas_pagar'
    ] LOOP
        EXECUTE format('ALTER TABLE %I ALTER COLUMN empresa_id SET DEFAULT app_empresa()', t);
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY isolamento_empresa ON %I USING (app_plataforma() OR empresa_id = app_empresa())
                        WITH CHECK (app_plataforma() OR empresa_id = app_empresa())', t);
    END LOOP;
END $$;

ALTER TABLE empresas ENABLE ROW LEVEL SECURITY;
ALTER TABLE empresas FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento_empresa ON empresas USING (app_plataforma() OR id = app_empresa())
    WITH CHECK (app_plataforma() OR id = app_empresa());

ALTER TABLE plataforma_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE plataforma_admins FORCE ROW LEVEL SECURITY;
CREATE POLICY so_plataforma ON plataforma_admins USING (app_plataforma()) WITH CHECK (app_plataforma());
ALTER TABLE plataforma_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE plataforma_auditoria FORCE ROW LEVEL SECURITY;
CREATE POLICY so_plataforma ON plataforma_auditoria USING (app_plataforma()) WITH CHECK (app_plataforma());
