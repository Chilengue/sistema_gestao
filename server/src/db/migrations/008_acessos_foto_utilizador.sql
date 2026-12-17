-- 008_acessos_foto_utilizador.sql
--   1) FOTO (ou emoji) de cada utilizador: "img:<id>" da tabela ficheiros
--   2) ACESSOS: cada entrada no sistema fica registada com o IP, o dispositivo (sistema, navegador, modelo),
--      a localização (só se a pessoa autorizar no navegador) e a última actividade.
--      Serve para o administrador saber quem está a usar o sistema agora, de onde e em que aparelho.

ALTER TABLE utilizadores ADD COLUMN IF NOT EXISTS foto TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS acessos (
    id              BIGSERIAL PRIMARY KEY,
    empresa_id      INTEGER NOT NULL DEFAULT app_empresa() REFERENCES empresas(id) ON DELETE CASCADE,
    utilizador_id   INTEGER NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
    ip              TEXT NOT NULL DEFAULT '',
    agente          TEXT NOT NULL DEFAULT '',     -- User-Agent completo
    dispositivo_id  TEXT NOT NULL DEFAULT '',     -- identificador aleatório guardado no navegador
    dispositivo     TEXT NOT NULL DEFAULT '',     -- nome dado no próprio aparelho ("Caixa 1") ou o modelo
    sistema         TEXT NOT NULL DEFAULT '',     -- "Windows 10", "Android 14"
    navegador       TEXT NOT NULL DEFAULT '',     -- "Chrome 131"
    tipo_aparelho   TEXT NOT NULL DEFAULT '',     -- computador / telemóvel / tablet
    detalhes        JSONB NOT NULL DEFAULT '{}',  -- ecrã, idioma, fuso horário, app instalada…
    latitude        NUMERIC(9,6),
    longitude       NUMERIC(9,6),
    precisao_m      INTEGER,
    entrada_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultimo_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
    terminado_em    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ix_acessos_empresa ON acessos (empresa_id, ultimo_em DESC);
CREATE INDEX IF NOT EXISTS ix_acessos_utilizador ON acessos (utilizador_id, ultimo_em DESC);

ALTER TABLE acessos ENABLE ROW LEVEL SECURITY;
ALTER TABLE acessos FORCE ROW LEVEL SECURITY;
CREATE POLICY isolamento_empresa ON acessos USING (app_plataforma() OR empresa_id = app_empresa())
    WITH CHECK (app_plataforma() OR empresa_id = app_empresa());
CREATE TRIGGER tg_mesma_empresa BEFORE INSERT OR UPDATE OF utilizador_id, empresa_id ON acessos
    FOR EACH ROW EXECUTE FUNCTION verificar_mesma_empresa('utilizador_id', 'utilizadores');
