-- 006_isolamento_disco_fotos.sql
--   1) RELAÇÕES ENTRE TABELAS SEMPRE DENTRO DA MESMA EMPRESA
--      As chaves estrangeiras do PostgreSQL não passam pelo Row-Level Security: era possível gravar um produto
--      com a categoria de OUTRA empresa, uma venda com o cliente de outra, etc. Um gatilho em cada tabela
--      confirma agora que o registo referido pertence à mesma empresa.
--   2) EMPRESAS ÚNICAS: o nome pode repetir-se, mas NUIT, email e telefone identificam a empresa
--   3) FOTOS (ficheiros) para produtos e categorias
--   4) LIMITE DE DISCO por plano (e por empresa)

-- ===================================================================== 1) relações na mesma empresa
CREATE OR REPLACE FUNCTION verificar_mesma_empresa() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    i       INTEGER := 0;
    coluna  TEXT;
    tabela  TEXT;
    ref_id  BIGINT;
    ref_emp INTEGER;
    novo    JSONB := to_jsonb(NEW);
    antigo  JSONB;
BEGIN
    IF TG_OP = 'UPDATE' THEN antigo := to_jsonb(OLD); END IF;
    WHILE i < TG_NARGS LOOP
        coluna := TG_ARGV[i];
        tabela := TG_ARGV[i + 1];
        i := i + 2;
        ref_id := (novo ->> coluna)::BIGINT;
        CONTINUE WHEN ref_id IS NULL;
        -- numa alteração, só verifica o que mudou
        CONTINUE WHEN TG_OP = 'UPDATE' AND (antigo ->> coluna) IS NOT DISTINCT FROM (novo ->> coluna)
                                       AND (antigo ->> 'empresa_id') IS NOT DISTINCT FROM (novo ->> 'empresa_id');
        EXECUTE format('SELECT empresa_id FROM %I WHERE id = $1', tabela) INTO ref_emp USING ref_id;
        IF ref_emp IS NULL OR ref_emp IS DISTINCT FROM NEW.empresa_id THEN
            RAISE EXCEPTION 'O registo %.% = % não pertence a esta empresa.', TG_TABLE_NAME, coluna, ref_id
                USING ERRCODE = '23503', CONSTRAINT = 'mesma_empresa', HINT = coluna;
        END IF;
    END LOOP;
    RETURN NEW;
END $$;

-- Limpa ligações antigas entre empresas diferentes (colunas opcionais ficam vazias) e cria os gatilhos.
DO $$
DECLARE
    r RECORD;
    pares TEXT[];
    cols TEXT[];
    j INTEGER;
    nulo BOOLEAN;
BEGIN
    FOR r IN SELECT * FROM (VALUES
        ('produtos',          ARRAY['categoria_id','categorias', 'fornecedor_id','fornecedores']),
        ('lotes',             ARRAY['produto_id','produtos']),
        ('orcamentos',        ARRAY['cliente_id','clientes', 'utilizador_id','utilizadores', 'venda_id','vendas']),
        ('orcamento_itens',   ARRAY['orcamento_id','orcamentos', 'produto_id','produtos']),
        ('vendas',            ARRAY['utilizador_id','utilizadores', 'cliente_id','clientes', 'orcamento_id','orcamentos', 'cancel_por','utilizadores',
                                    'caixa_id','caixas', 'reserva_id','reservas', 'pedido_id','pedidos']),
        ('venda_itens',       ARRAY['venda_id','vendas', 'produto_id','produtos']),
        ('venda_pagamentos',  ARRAY['venda_id','vendas']),
        ('estoque_movimentos',ARRAY['produto_id','produtos', 'lote_id','lotes', 'utilizador_id','utilizadores']),
        ('caixas',            ARRAY['utilizador_id','utilizadores']),
        ('caixa_movimentos',  ARRAY['caixa_id','caixas', 'utilizador_id','utilizadores']),
        ('reservas',          ARRAY['cliente_id','clientes', 'venda_id','vendas', 'utilizador_id','utilizadores']),
        ('reserva_itens',     ARRAY['reserva_id','reservas', 'produto_id','produtos']),
        ('compras',           ARRAY['fornecedor_id','fornecedores', 'utilizador_id','utilizadores']),
        ('compra_itens',      ARRAY['compra_id','compras', 'produto_id','produtos']),
        ('contas_receber',    ARRAY['cliente_id','clientes', 'venda_id','vendas']),
        ('recebimentos',      ARRAY['conta_id','contas_receber', 'caixa_id','caixas', 'utilizador_id','utilizadores']),
        ('contas_pagar',      ARRAY['fornecedor_id','fornecedores', 'compra_id','compras']),
        ('menu_dia',          ARRAY['produto_id','produtos']),
        ('pedidos',           ARRAY['cliente_id','clientes', 'venda_id','vendas', 'utilizador_id','utilizadores']),
        ('pedido_itens',      ARRAY['pedido_id','pedidos', 'produto_id','produtos']),
        ('pagamentos_licenca',ARRAY['utilizador_id','utilizadores']),
        ('pedidos_suporte',   ARRAY['utilizador_id','utilizadores']),
        ('auditoria',         ARRAY['utilizador_id','utilizadores'])
    ) AS t(tabela, pares) LOOP
        pares := r.pares;
        cols := ARRAY[]::TEXT[];
        j := 1;
        WHILE j < array_length(pares, 1) LOOP
            cols := cols || pares[j];
            SELECT is_nullable = 'YES' INTO nulo FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = r.tabela AND column_name = pares[j];
            IF nulo THEN
                EXECUTE format('UPDATE %I c SET %I = NULL FROM %I p WHERE p.id = c.%I AND p.empresa_id <> c.empresa_id',
                               r.tabela, pares[j], pares[j + 1], pares[j]);
            END IF;
            j := j + 2;
        END LOOP;
        EXECUTE format('DROP TRIGGER IF EXISTS tg_mesma_empresa ON %I', r.tabela);
        EXECUTE format('CREATE TRIGGER tg_mesma_empresa BEFORE INSERT OR UPDATE OF %s ON %I FOR EACH ROW EXECUTE FUNCTION verificar_mesma_empresa(%s)',
                       (SELECT string_agg(quote_ident(c), ', ') FROM unnest(cols || 'empresa_id'::TEXT) c),
                       r.tabela,
                       (SELECT string_agg(quote_literal(p), ', ') FROM unnest(pares) p));
    END LOOP;
END $$;

-- ===================================================================== 2) empresas únicas por NUIT, email e telefone
-- (o NUIT já era único). Se já houver empresas repetidas, o índice não é criado e o painel da plataforma mostra-as
-- como "possíveis duplicadas" para serem corrigidas; o servidor impede novas repetições de qualquer forma.
DO $$
BEGIN
    IF NOT EXISTS (SELECT lower(email) FROM empresas WHERE email <> '' GROUP BY lower(email) HAVING COUNT(*) > 1) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS ux_empresas_email ON empresas (lower(email)) WHERE email <> '';
    ELSE
        RAISE WARNING 'Há empresas com o mesmo email: corrija-as no painel da plataforma.';
    END IF;
    IF NOT EXISTS (SELECT telefone FROM empresas WHERE telefone <> '' GROUP BY telefone HAVING COUNT(*) > 1) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS ux_empresas_telefone ON empresas (telefone) WHERE telefone <> '';
    ELSE
        RAISE WARNING 'Há empresas com o mesmo telefone: corrija-as no painel da plataforma.';
    END IF;
END $$;

-- ===================================================================== 3) fotos
CREATE TABLE ficheiros (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    nome            TEXT NOT NULL DEFAULT '',
    mime            TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    tamanho         INTEGER NOT NULL CHECK (tamanho > 0),
    dados           BYTEA NOT NULL,
    utilizador_id   INTEGER REFERENCES utilizadores(id) ON DELETE SET NULL,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_ficheiros_empresa ON ficheiros (empresa_id, criado_em);
ALTER TABLE ficheiros ENABLE ROW LEVEL SECURITY;
ALTER TABLE ficheiros FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento_empresa ON ficheiros USING (app_plataforma() OR empresa_id = app_empresa())
    WITH CHECK (app_plataforma() OR empresa_id = app_empresa());
CREATE TRIGGER tg_mesma_empresa BEFORE INSERT OR UPDATE OF utilizador_id, empresa_id ON ficheiros
    FOR EACH ROW EXECUTE FUNCTION verificar_mesma_empresa('utilizador_id', 'utilizadores');

-- o ícone pode ser um emoji ou uma foto ("img:123"); o tamanho máximo continua curto
ALTER TABLE produtos   ADD CONSTRAINT ck_produtos_icone   CHECK (icone = '' OR icone !~ '^img:' OR icone ~ '^img:[0-9]{1,10}$');
ALTER TABLE categorias ADD CONSTRAINT ck_categorias_icone CHECK (icone = '' OR icone !~ '^img:' OR icone ~ '^img:[0-9]{1,10}$');

-- ===================================================================== 4) disco
ALTER TABLE empresas
    ADD COLUMN limite_disco_mb  INTEGER CHECK (limite_disco_mb IS NULL OR limite_disco_mb > 0),   -- vazio = o do plano
    ADD COLUMN uso_disco_bytes  BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN uso_calculado_em TIMESTAMPTZ;

INSERT INTO plataforma_config (chave, valor) VALUES
    ('armazenamento', '{"teste": 200, "basico": 500, "profissional": 2048, "empresarial": 10240}')
ON CONFLICT (chave) DO NOTHING;

-- Espaço ocupado por uma empresa: soma do tamanho das linhas dela em todas as tabelas com empresa_id
-- (inclui as fotos). Corre com os direitos de quem chama: dentro de uma empresa só conta as linhas dela.
CREATE OR REPLACE FUNCTION uso_disco_empresa(eid INTEGER) RETURNS BIGINT LANGUAGE plpgsql STABLE AS $$
DECLARE t TEXT; parcial BIGINT; total BIGINT := 0;
BEGIN
    FOR t IN SELECT c.table_name FROM information_schema.columns c
             JOIN information_schema.tables tb ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name AND tb.table_type = 'BASE TABLE'
             WHERE c.table_schema = 'public' AND c.column_name = 'empresa_id' LOOP
        EXECUTE format('SELECT COALESCE(SUM(pg_column_size(x.*)), 0) FROM %I x WHERE x.empresa_id = $1', t) INTO parcial USING eid;
        total := total + parcial;
    END LOOP;
    RETURN total + COALESCE((SELECT pg_column_size(e.*) FROM empresas e WHERE e.id = eid), 0);
END $$;
