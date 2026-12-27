-- 012_lanchonete.sql — 5.º tipo de negócio: LANCHONETE / takeaway (hambúrgueres, sandes, pizzas, frango, sumos).
--   Usa os mesmos módulos do restaurante (pedidos, cozinha, página de pedidos online), com um menu mais curto
--   e códigos de entrada LAN-XXXX-XXXX.
ALTER TABLE companies DROP CONSTRAINT IF EXISTS companies_type_check;
ALTER TABLE companies ADD CONSTRAINT companies_type_check
    CHECK (type IN ('farmacia', 'ferragem', 'comercio', 'restaurante', 'lanchonete'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS ck_user_format;
ALTER TABLE users ADD CONSTRAINT ck_user_format CHECK ("user" ~ '^(FAR|FER|COM|RES|LAN)-[A-Z2-9]{4}-[A-Z2-9]{4}$');
