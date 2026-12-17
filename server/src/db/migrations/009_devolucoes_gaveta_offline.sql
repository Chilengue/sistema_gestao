-- 009_devolucoes_gaveta_offline.sql
--   1) DEVOLUÇÕES E TROCAS: o cliente devolve produtos de uma venda. O valor volta-lhe (sai do caixa, ou abate
--      o crédito em aberto) ou fica como crédito para levar outro produto (troca), usado numa venda nova.
--   2) GAVETA DO DINHEIRO: cada abertura (automática ao imprimir em numerário ou manual) fica registada.
--   3) VENDAS OFFLINE: a venda feita sem internet chega mais tarde com um identificador criado no aparelho;
--      o mesmo identificador nunca grava duas vendas (reenvios seguros).

-- ===================================================================== 1) devoluções
ALTER TABLE venda_itens ADD COLUMN IF NOT EXISTS qtd_devolvida NUMERIC(14,3) NOT NULL DEFAULT 0;   -- na unidade de venda

CREATE TABLE devolucoes (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    numero          INTEGER NOT NULL,
    venda_id        INTEGER NOT NULL REFERENCES vendas(id),
    tipo            TEXT NOT NULL CHECK (tipo IN ('reembolso', 'troca')),
    motivo          TEXT NOT NULL,
    valor           NUMERIC(14,2) NOT NULL,                 -- valor dos produtos devolvidos (já com o desconto da venda repartido)
    abatido_credito NUMERIC(14,2) NOT NULL DEFAULT 0,       -- parte que abateu a dívida da venda a crédito
    reembolsado     NUMERIC(14,2) NOT NULL DEFAULT 0,       -- parte entregue ao cliente (saiu do caixa)
    forma           TEXT,                                   -- como se devolveu o dinheiro
    credito         NUMERIC(14,2) NOT NULL DEFAULT 0,       -- troca: crédito para levar outro produto
    credito_usado   NUMERIC(14,2) NOT NULL DEFAULT 0,
    troca_venda_id  INTEGER REFERENCES vendas(id),          -- troca: a venda nova onde o crédito foi usado
    caixa_id        INTEGER REFERENCES caixas(id),
    utilizador_id   INTEGER NOT NULL REFERENCES utilizadores(id),
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (empresa_id, numero),
    CHECK (valor > 0 AND credito_usado <= credito + 0.001)
);
CREATE INDEX ix_devolucoes_venda ON devolucoes (venda_id);
CREATE INDEX ix_devolucoes_data ON devolucoes (empresa_id, criado_em);

CREATE TABLE devolucao_itens (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    devolucao_id    INTEGER NOT NULL REFERENCES devolucoes(id) ON DELETE CASCADE,
    venda_item_id   INTEGER NOT NULL REFERENCES venda_itens(id),
    produto_id      INTEGER NOT NULL REFERENCES produtos(id),
    nome            TEXT NOT NULL,
    unidade_venda   TEXT NOT NULL,
    qtd_venda       NUMERIC(14,3) NOT NULL CHECK (qtd_venda > 0),   -- na unidade de venda (1 caixa, 2,5 kg)
    quantidade      NUMERIC(14,3) NOT NULL,                         -- na unidade base (volta ao stock)
    valor           NUMERIC(14,2) NOT NULL,
    repor_stock     BOOLEAN NOT NULL DEFAULT TRUE                   -- FALSE = estragado: entra como perda
);
CREATE INDEX ix_devolucao_itens ON devolucao_itens (devolucao_id);

-- a troca: a venda nova paga com o crédito da devolução
ALTER TABLE vendas ADD COLUMN IF NOT EXISTS devolucao_id INTEGER REFERENCES devolucoes(id);

-- movimentos de stock e de caixa das devoluções
ALTER TABLE estoque_movimentos DROP CONSTRAINT IF EXISTS estoque_movimentos_tipo_check;
ALTER TABLE estoque_movimentos ADD CONSTRAINT estoque_movimentos_tipo_check
    CHECK (tipo IN ('entrada', 'ajuste', 'venda', 'cancelamento', 'perda', 'reserva', 'reserva_devolvida', 'compra', 'devolucao'));
ALTER TABLE caixa_movimentos DROP CONSTRAINT IF EXISTS caixa_movimentos_tipo_check;
ALTER TABLE caixa_movimentos ADD CONSTRAINT caixa_movimentos_tipo_check
    CHECK (tipo IN ('venda', 'sangria', 'suprimento', 'recebimento', 'sinal', 'cancelamento', 'pagamento', 'devolucao'));

-- ===================================================================== 2) gaveta do dinheiro
CREATE TABLE gaveta_aberturas (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    caixa_id        INTEGER REFERENCES caixas(id),
    utilizador_id   INTEGER NOT NULL REFERENCES utilizadores(id),
    venda_id        INTEGER REFERENCES vendas(id),
    manual          BOOLEAN NOT NULL,                       -- TRUE = botão «Abrir gaveta» (sem venda)
    motivo          TEXT NOT NULL DEFAULT '',
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_gaveta_data ON gaveta_aberturas (empresa_id, criado_em);

-- ===================================================================== 3) vendas offline
ALTER TABLE vendas ADD COLUMN IF NOT EXISTS uuid_cliente TEXT;          -- identificador criado no aparelho
ALTER TABLE vendas ADD COLUMN IF NOT EXISTS feita_offline_em TIMESTAMPTZ; -- hora em que foi feita sem internet
CREATE UNIQUE INDEX IF NOT EXISTS ux_vendas_uuid ON vendas (empresa_id, uuid_cliente) WHERE uuid_cliente IS NOT NULL;

-- ===================================================================== isolamento por empresa (como nas outras tabelas)
DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['devolucoes', 'devolucao_itens', 'gaveta_aberturas'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY isolamento_empresa ON %I USING (app_plataforma() OR empresa_id = app_empresa())
                        WITH CHECK (app_plataforma() OR empresa_id = app_empresa())', t);
    END LOOP;
END $$;

CREATE TRIGGER tg_mesma_empresa BEFORE INSERT OR UPDATE OF venda_id, caixa_id, utilizador_id, troca_venda_id, empresa_id ON devolucoes
    FOR EACH ROW EXECUTE FUNCTION verificar_mesma_empresa('venda_id', 'vendas', 'caixa_id', 'caixas', 'utilizador_id', 'utilizadores', 'troca_venda_id', 'vendas');
CREATE TRIGGER tg_mesma_empresa BEFORE INSERT OR UPDATE OF devolucao_id, venda_item_id, produto_id, empresa_id ON devolucao_itens
    FOR EACH ROW EXECUTE FUNCTION verificar_mesma_empresa('devolucao_id', 'devolucoes', 'venda_item_id', 'venda_itens', 'produto_id', 'produtos');
CREATE TRIGGER tg_mesma_empresa BEFORE INSERT OR UPDATE OF caixa_id, utilizador_id, venda_id, empresa_id ON gaveta_aberturas
    FOR EACH ROW EXECUTE FUNCTION verificar_mesma_empresa('caixa_id', 'caixas', 'utilizador_id', 'utilizadores', 'venda_id', 'vendas');
