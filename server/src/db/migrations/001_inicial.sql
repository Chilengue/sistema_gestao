-- 001_inicial.sql — estrutura multi-empresa (farmácias e ferragens).
-- Cada tabela de negócio tem empresa_id: os dados de uma empresa nunca se misturam com os de outra.

CREATE TABLE empresas (
    id          SERIAL PRIMARY KEY,
    nome        TEXT NOT NULL,
    tipo        TEXT NOT NULL CHECK (tipo IN ('farmacia', 'ferragem')),
    nuit        TEXT NOT NULL DEFAULT '',
    telefone    TEXT NOT NULL DEFAULT '',
    email       TEXT NOT NULL DEFAULT '',
    endereco    TEXT NOT NULL DEFAULT '',
    moeda       TEXT NOT NULL DEFAULT 'MZN',
    cores       JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { primaria, menu, destaque, fundo }
    config      JSONB NOT NULL DEFAULT '{}'::jsonb,   -- { validade_orcamento, desconto_max_operador, alerta_validade_dias }
    ativo       BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_empresas_nuit ON empresas (nuit) WHERE nuit <> '';

CREATE TABLE utilizadores (
    id          SERIAL PRIMARY KEY,
    empresa_id  INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    nome        TEXT NOT NULL,
    email       TEXT NOT NULL,
    senha_hash  TEXT NOT NULL,
    perfil      TEXT NOT NULL CHECK (perfil IN ('admin', 'gerente', 'operador')),
    ativo       BOOLEAN NOT NULL DEFAULT TRUE,
    ultimo_login TIMESTAMPTZ,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_utilizadores_email ON utilizadores (lower(email));
CREATE INDEX ix_utilizadores_empresa ON utilizadores (empresa_id);

CREATE TABLE contadores (
    empresa_id  INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    tipo        TEXT NOT NULL,
    ultimo      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (empresa_id, tipo)
);

CREATE TABLE categorias (
    id          SERIAL PRIMARY KEY,
    empresa_id  INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    nome        TEXT NOT NULL,
    cor         TEXT NOT NULL DEFAULT '#64748b'
);
CREATE UNIQUE INDEX ux_categorias_nome ON categorias (empresa_id, lower(nome));

CREATE TABLE fornecedores (
    id          SERIAL PRIMARY KEY,
    empresa_id  INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    nome        TEXT NOT NULL,
    nuit        TEXT NOT NULL DEFAULT '',
    telefone    TEXT NOT NULL DEFAULT '',
    email       TEXT NOT NULL DEFAULT '',
    endereco    TEXT NOT NULL DEFAULT '',
    ativo       BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_fornecedores_nome ON fornecedores (empresa_id, lower(nome));

-- Produtos: o stock e o preço de venda estão sempre na UNIDADE BASE (kg, m, comprimido, un…).
-- A embalagem é opcional (caixa de 20 comprimidos, saco de 50 kg) e permite vender das duas formas.
CREATE TABLE produtos (
    id                  SERIAL PRIMARY KEY,
    empresa_id          INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    codigo              TEXT NOT NULL DEFAULT '',
    codigo_barras       TEXT NOT NULL DEFAULT '',
    nome                TEXT NOT NULL,
    categoria_id        INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
    fornecedor_id       INTEGER REFERENCES fornecedores(id) ON DELETE SET NULL,
    unidade             TEXT NOT NULL DEFAULT 'un',
    permite_fracao      BOOLEAN NOT NULL DEFAULT FALSE,       -- 2,5 kg / 1,75 m
    embalagem           TEXT NOT NULL DEFAULT '',             -- 'caixa', 'saco', 'rolo'
    unidades_embalagem  NUMERIC(14,3) NOT NULL DEFAULT 0,     -- 20 comprimidos por caixa, 50 kg por saco
    preco_embalagem     NUMERIC(14,2) NOT NULL DEFAULT 0,
    preco_venda         NUMERIC(14,2) NOT NULL DEFAULT 0,     -- por unidade base
    preco_custo         NUMERIC(14,2) NOT NULL DEFAULT 0,     -- custo médio por unidade base
    preco_grosso        NUMERIC(14,2) NOT NULL DEFAULT 0,
    qtd_grosso          NUMERIC(14,3) NOT NULL DEFAULT 0,
    estoque             NUMERIC(14,3) NOT NULL DEFAULT 0,
    estoque_minimo      NUMERIC(14,3) NOT NULL DEFAULT 0,
    controla_estoque    BOOLEAN NOT NULL DEFAULT TRUE,
    -- farmácia
    principio_ativo     TEXT NOT NULL DEFAULT '',
    dosagem             TEXT NOT NULL DEFAULT '',
    forma               TEXT NOT NULL DEFAULT '',             -- comprimido, xarope, pomada…
    exige_receita       BOOLEAN NOT NULL DEFAULT FALSE,
    controla_lote       BOOLEAN NOT NULL DEFAULT FALSE,       -- lote + validade (FEFO)
    -- ferragem
    marca               TEXT NOT NULL DEFAULT '',
    localizacao         TEXT NOT NULL DEFAULT '',
    ativo               BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em           TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em       TIMESTAMPTZ
);
CREATE INDEX ix_produtos_empresa ON produtos (empresa_id, ativo);
CREATE UNIQUE INDEX ux_produtos_barras ON produtos (empresa_id, codigo_barras) WHERE codigo_barras <> '';
CREATE UNIQUE INDEX ux_produtos_codigo ON produtos (empresa_id, lower(codigo)) WHERE codigo <> '';

CREATE TABLE lotes (
    id          SERIAL PRIMARY KEY,
    empresa_id  INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    produto_id  INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
    numero      TEXT NOT NULL,
    validade    DATE NOT NULL,
    quantidade  NUMERIC(14,3) NOT NULL DEFAULT 0,
    criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (produto_id, numero)
);
CREATE INDEX ix_lotes_validade ON lotes (empresa_id, validade) WHERE quantidade > 0;

-- Clientes: cada pessoa regista-se UMA vez em cada empresa (telefone, NUIT, email e documento únicos por empresa).
CREATE TABLE clientes (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    nome            TEXT NOT NULL,
    telefone        TEXT NOT NULL DEFAULT '',     -- só dígitos, normalizado
    email           TEXT NOT NULL DEFAULT '',     -- minúsculas
    nuit            TEXT NOT NULL DEFAULT '',
    documento       TEXT NOT NULL DEFAULT '',     -- BI / passaporte, maiúsculas sem espaços
    data_nascimento DATE,
    endereco        TEXT NOT NULL DEFAULT '',
    obs             TEXT NOT NULL DEFAULT '',
    ativo           BOOLEAN NOT NULL DEFAULT TRUE,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ux_clientes_telefone  ON clientes (empresa_id, telefone)  WHERE telefone  <> '';
CREATE UNIQUE INDEX ux_clientes_nuit      ON clientes (empresa_id, nuit)      WHERE nuit      <> '';
CREATE UNIQUE INDEX ux_clientes_email     ON clientes (empresa_id, email)     WHERE email     <> '';
CREATE UNIQUE INDEX ux_clientes_documento ON clientes (empresa_id, documento) WHERE documento <> '';
CREATE INDEX ix_clientes_nome ON clientes (empresa_id, lower(nome));

CREATE TABLE orcamentos (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    numero          INTEGER NOT NULL,
    cliente_id      INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    cliente_nome    TEXT NOT NULL DEFAULT '',
    validade        DATE NOT NULL,
    estado          TEXT NOT NULL DEFAULT 'aberto' CHECK (estado IN ('aberto', 'convertido', 'cancelado')),
    subtotal        NUMERIC(14,2) NOT NULL DEFAULT 0,
    desconto        NUMERIC(14,2) NOT NULL DEFAULT 0,
    total           NUMERIC(14,2) NOT NULL DEFAULT 0,
    obs             TEXT NOT NULL DEFAULT '',
    venda_id        INTEGER,
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero)
);

CREATE TABLE orcamento_itens (
    id              SERIAL PRIMARY KEY,
    orcamento_id    INTEGER NOT NULL REFERENCES orcamentos(id) ON DELETE CASCADE,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id),
    nome            TEXT NOT NULL,
    modo            TEXT NOT NULL DEFAULT 'unidade' CHECK (modo IN ('unidade', 'embalagem')),
    unidade_venda   TEXT NOT NULL,
    qtd_venda       NUMERIC(14,3) NOT NULL,
    quantidade      NUMERIC(14,3) NOT NULL,
    preco_unit      NUMERIC(14,2) NOT NULL,
    total           NUMERIC(14,2) NOT NULL
);

CREATE TABLE vendas (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    numero          INTEGER NOT NULL,
    utilizador_id   INTEGER NOT NULL REFERENCES utilizadores(id),
    cliente_id      INTEGER REFERENCES clientes(id) ON DELETE SET NULL,
    subtotal        NUMERIC(14,2) NOT NULL DEFAULT 0,
    desconto        NUMERIC(14,2) NOT NULL DEFAULT 0,
    total           NUMERIC(14,2) NOT NULL DEFAULT 0,
    custo_total     NUMERIC(14,2) NOT NULL DEFAULT 0,
    recebido        NUMERIC(14,2) NOT NULL DEFAULT 0,
    troco           NUMERIC(14,2) NOT NULL DEFAULT 0,
    estado          TEXT NOT NULL DEFAULT 'concluida' CHECK (estado IN ('concluida', 'cancelada')),
    receita_numero  TEXT NOT NULL DEFAULT '',
    receita_medico  TEXT NOT NULL DEFAULT '',
    orcamento_id    INTEGER REFERENCES orcamentos(id) ON DELETE SET NULL,
    obs             TEXT NOT NULL DEFAULT '',
    cancel_motivo   TEXT,
    cancel_por      INTEGER REFERENCES utilizadores(id),
    cancel_em       TIMESTAMPTZ,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero)
);
CREATE INDEX ix_vendas_data ON vendas (empresa_id, criado_em) WHERE estado = 'concluida';
CREATE INDEX ix_vendas_cliente ON vendas (cliente_id);

CREATE TABLE venda_itens (
    id              SERIAL PRIMARY KEY,
    venda_id        INTEGER NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id),
    nome            TEXT NOT NULL,
    modo            TEXT NOT NULL DEFAULT 'unidade' CHECK (modo IN ('unidade', 'embalagem')),
    unidade_venda   TEXT NOT NULL,                 -- 'kg', 'comprimido', 'caixa', 'saco'
    qtd_venda       NUMERIC(14,3) NOT NULL,        -- quantidade na unidade de venda
    quantidade      NUMERIC(14,3) NOT NULL,        -- quantidade na unidade base (sai do stock)
    preco_unit      NUMERIC(14,2) NOT NULL,        -- preço por unidade de venda
    total           NUMERIC(14,2) NOT NULL,
    custo_unit      NUMERIC(14,2) NOT NULL DEFAULT 0, -- custo por unidade base
    lotes           JSONB NOT NULL DEFAULT '[]'::jsonb -- [{ lote_id, numero, validade, quantidade }]
);
CREATE INDEX ix_venda_itens_venda ON venda_itens (venda_id);
CREATE INDEX ix_venda_itens_produto ON venda_itens (produto_id);

CREATE TABLE venda_pagamentos (
    id          SERIAL PRIMARY KEY,
    venda_id    INTEGER NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
    forma       TEXT NOT NULL,
    valor       NUMERIC(14,2) NOT NULL
);
CREATE INDEX ix_venda_pag_venda ON venda_pagamentos (venda_id);

CREATE TABLE estoque_movimentos (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
    produto_id      INTEGER NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
    lote_id         INTEGER REFERENCES lotes(id) ON DELETE SET NULL,
    tipo            TEXT NOT NULL CHECK (tipo IN ('entrada', 'ajuste', 'venda', 'cancelamento', 'perda')),
    quantidade      NUMERIC(14,3) NOT NULL,        -- positivo entra, negativo sai
    saldo_apos      NUMERIC(14,3) NOT NULL,
    custo_unit      NUMERIC(14,2),
    documento       TEXT NOT NULL DEFAULT '',
    motivo          TEXT NOT NULL DEFAULT '',
    utilizador_id   INTEGER REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_mov_produto ON estoque_movimentos (empresa_id, produto_id, criado_em);

CREATE TABLE auditoria (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER REFERENCES empresas(id) ON DELETE CASCADE,
    utilizador_id   INTEGER,
    acao            TEXT NOT NULL,
    detalhe         TEXT NOT NULL DEFAULT '',
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_auditoria_empresa ON auditoria (empresa_id, criado_em);
