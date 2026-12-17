-- 004_licencas_suporte.sql — período grátis, cobranças, pagamentos de licença e pedidos de suporte.

-- Definições da plataforma (contactos de cobrança/suporte, preços, dias grátis…), editáveis no painel
CREATE TABLE plataforma_config (
    chave   TEXT PRIMARY KEY,
    valor   JSONB NOT NULL
);
INSERT INTO plataforma_config (chave, valor) VALUES
    ('contactos', '{"telefone": "876164747", "whatsapp": "876164747", "email": "", "horario": "Segunda a sábado, 8h às 18h", "mpesa": "876164747", "emola": "", "conta_bancaria": "", "titular": ""}'),
    ('licencas', '{"dias_teste": 60, "dias_tolerancia": 15, "aviso_dias": 10}'),
    ('precos', '{"basico": 1500, "profissional": 2500, "empresarial": 4500}');

ALTER TABLE plataforma_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE plataforma_config FORCE ROW LEVEL SECURITY;
CREATE POLICY so_plataforma ON plataforma_config USING (app_plataforma()) WITH CHECK (app_plataforma());

-- Pagamentos de licença: a empresa informa (referência M-Pesa…) e a plataforma confirma → licença prolongada
CREATE TABLE pagamentos_licenca (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    plano           TEXT NOT NULL DEFAULT 'basico' CHECK (plano IN ('basico', 'profissional', 'empresarial')),
    meses           INTEGER NOT NULL CHECK (meses BETWEEN 1 AND 36),
    valor           NUMERIC(14,2) NOT NULL CHECK (valor > 0),
    metodo          TEXT NOT NULL CHECK (metodo IN ('mpesa', 'emola', 'transferencia', 'numerario')),
    referencia      TEXT NOT NULL DEFAULT '',     -- ID da transacção M-Pesa / e-Mola / talão
    telefone        TEXT NOT NULL DEFAULT '',     -- número que pagou
    estado          TEXT NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'confirmado', 'rejeitado')),
    observacao      TEXT NOT NULL DEFAULT '',
    utilizador_id   INTEGER REFERENCES utilizadores(id) ON DELETE SET NULL,
    admin_id        INTEGER REFERENCES plataforma_admins(id) ON DELETE SET NULL,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    decidido_em     TIMESTAMPTZ
);
CREATE INDEX ix_pagamentos_estado ON pagamentos_licenca (estado, criado_em);
CREATE UNIQUE INDEX ux_pagamentos_referencia ON pagamentos_licenca (metodo, upper(referencia)) WHERE referencia <> '' AND estado <> 'rejeitado';

-- Pedidos de ajuda ao suporte
CREATE TABLE pedidos_suporte (
    id              SERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    utilizador_id   INTEGER REFERENCES utilizadores(id) ON DELETE SET NULL,
    assunto         TEXT NOT NULL,
    mensagem        TEXT NOT NULL,
    estado          TEXT NOT NULL DEFAULT 'aberto' CHECK (estado IN ('aberto', 'respondido', 'fechado')),
    resposta        TEXT NOT NULL DEFAULT '',
    respondido_em   TIMESTAMPTZ,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_suporte_estado ON pedidos_suporte (estado, criado_em);

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['pagamentos_licenca', 'pedidos_suporte'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY isolamento_empresa ON %I USING (app_plataforma() OR empresa_id = app_empresa())
                        WITH CHECK (app_plataforma() OR empresa_id = app_empresa())', t);
    END LOOP;
END $$;
