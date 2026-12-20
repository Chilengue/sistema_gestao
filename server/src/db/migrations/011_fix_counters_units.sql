-- 011_fix_counters_units.sql — corrige dois efeitos da passagem para inglês (010):
--  1) os números das cotações e dos pedidos passaram a contar com outro nome ('quote'/'order') e recomeçavam do 1;
--  2) as sugestões de unidade/embalagem ficaram em inglês ('cash_register', 'bag', 'dish', 'bar') e podiam ser gravadas nos produtos.

INSERT INTO counters (company_id, type, last)
    SELECT company_id, 'orcamento', MAX(number) FROM quotes GROUP BY company_id
    ON CONFLICT (company_id, type) DO UPDATE SET last = GREATEST(counters.last, EXCLUDED.last);
INSERT INTO counters (company_id, type, last)
    SELECT company_id, 'pedido', MAX(number) FROM orders GROUP BY company_id
    ON CONFLICT (company_id, type) DO UPDATE SET last = GREATEST(counters.last, EXCLUDED.last);
DELETE FROM counters WHERE type IN ('quote', 'order');

UPDATE products SET embalagem = CASE embalagem WHEN 'cash_register' THEN 'caixa' WHEN 'bag' THEN 'saco' WHEN 'bar' THEN 'barra' END
    WHERE embalagem IN ('cash_register', 'bag', 'bar');
UPDATE products SET unidade = CASE unidade WHEN 'dish' THEN 'prato' WHEN 'bag' THEN 'saco' WHEN 'bar' THEN 'barra' END
    WHERE unidade IN ('dish', 'bag', 'bar');
