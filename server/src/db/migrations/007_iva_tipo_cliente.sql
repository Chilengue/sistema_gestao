-- 007_iva_tipo_cliente.sql
--   1) TIPO DE CLIENTE: individual (pessoa) ou empresa
--   2) TIPO DE COMPRA em cada venda e cotação (individual ou empresa), impresso no recibo
--   3) IVA EM CADA DOCUMENTO: cada venda e cotação guarda se levou IVA, a taxa, o valor e se o IVA
--      foi acrescentado ao total (a empresa cobra o IVA por cima do preço) ou já estava incluído no preço.
--      iva_taxa NULL = documento antigo (feito antes desta versão): o recibo usa as definições da empresa.

ALTER TABLE clientes ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'individual'
    CHECK (tipo IN ('individual', 'empresa'));

ALTER TABLE vendas
    ADD COLUMN IF NOT EXISTS tipo_compra   TEXT NOT NULL DEFAULT 'individual' CHECK (tipo_compra IN ('individual', 'empresa')),
    ADD COLUMN IF NOT EXISTS iva_taxa      NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS iva_valor     NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS iva_acrescido BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE orcamentos
    ADD COLUMN IF NOT EXISTS tipo_compra   TEXT NOT NULL DEFAULT 'individual' CHECK (tipo_compra IN ('individual', 'empresa')),
    ADD COLUMN IF NOT EXISTS iva_taxa      NUMERIC(5,2),
    ADD COLUMN IF NOT EXISTS iva_valor     NUMERIC(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS iva_acrescido BOOLEAN NOT NULL DEFAULT FALSE;
