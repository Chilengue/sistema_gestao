-- 003_codigo_utilizador.sql — cada utilizador entra com um CÓDIGO aleatório e único, conforme o tipo de empresa:
--   farmácia FAR-XXXX-XXXX · ferragem FER-XXXX-XXXX · comércio COM-XXXX-XXXX
-- Sem letras/números que se confundem (sem I, O, 0, 1). O email passa a ser opcional e só tem de ser
-- único DENTRO da empresa (a mesma pessoa pode estar em várias empresas com o mesmo email).

CREATE OR REPLACE FUNCTION gerar_codigo_utilizador(prefixo TEXT) RETURNS TEXT LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    alfabeto TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    r TEXT := '';
BEGIN
    FOR i IN 1..8 LOOP
        r := r || substr(alfabeto, 1 + floor(random() * 32)::int, 1);
        IF i = 4 THEN r := r || '-'; END IF;
    END LOOP;
    RETURN prefixo || '-' || r;
END $$;

ALTER TABLE utilizadores ADD COLUMN utilizador TEXT;

-- utilizadores que já existiam recebem o seu código
DO $$
DECLARE u RECORD; c TEXT;
BEGIN
    FOR u IN SELECT ut.id, e.tipo FROM utilizadores ut JOIN empresas e ON e.id = ut.empresa_id LOOP
        LOOP
            c := gerar_codigo_utilizador(CASE u.tipo WHEN 'farmacia' THEN 'FAR' WHEN 'ferragem' THEN 'FER' ELSE 'COM' END);
            EXIT WHEN NOT EXISTS (SELECT 1 FROM utilizadores WHERE utilizador = c);
        END LOOP;
        UPDATE utilizadores SET utilizador = c WHERE id = u.id;
    END LOOP;
END $$;

ALTER TABLE utilizadores ALTER COLUMN utilizador SET NOT NULL;
ALTER TABLE utilizadores ADD CONSTRAINT ck_utilizador_formato CHECK (utilizador ~ '^(FAR|FER|COM)-[A-Z2-9]{4}-[A-Z2-9]{4}$');
CREATE UNIQUE INDEX ux_utilizadores_codigo ON utilizadores (utilizador);

-- email: opcional e único só dentro da empresa
DROP INDEX IF EXISTS ux_utilizadores_email;
ALTER TABLE utilizadores ALTER COLUMN email SET DEFAULT '';
CREATE UNIQUE INDEX ux_utilizadores_email_empresa ON utilizadores (empresa_id, lower(email)) WHERE email <> '';
CREATE INDEX ix_utilizadores_email ON utilizadores (lower(email)) WHERE email <> '';
