// server/src/db/schema.ts — MySQL 8 / MariaDB 10.4+ database structure (same model as the desktop SQLite version).
// Each new version is appended to MIGRATIONS (a list of statements); the "migrations" table keeps
// the versions already applied and the server runs the missing ones on start.
//
// Notes:
//   - dates/times in DATETIME(3), always UTC (the connection uses time_zone '+00:00'); plain dates in DATE
//   - booleans in TINYINT 0/1 (converted to true/false on read: see COLUMNS_BOOLEANS in database.ts)
//   - JSON stored as text (converted on read: see COLUMNS_JSON in database.ts)
//   - "unique only when filled in" (SQLite partial indexes): generated column, NULL when empty, + unique index
//   - company_id is on every table so queries match the desktop version

const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
const NOW = 'DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)';
const ID = 'id INT NOT NULL AUTO_INCREMENT PRIMARY KEY';
const COMPANY = 'company_id INT NOT NULL';
const FK_COMPANY = 'FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE';

export const MIGRATIONS: string[][] = [
    // ------------------------------------------------------------------ 1: initial structure
    [
        `CREATE TABLE companies (
            ${ID},
            name        VARCHAR(160) NOT NULL,
            type        VARCHAR(20)  NOT NULL DEFAULT 'retail',
            tax_id        VARCHAR(20)  NOT NULL DEFAULT '',
            phone    VARCHAR(40)  NOT NULL DEFAULT '',
            email       VARCHAR(160) NOT NULL DEFAULT '',
            address    VARCHAR(255) NOT NULL DEFAULT '',
            currency       VARCHAR(8)   NOT NULL DEFAULT 'MZN',
            colors       TEXT NOT NULL,
            config      MEDIUMTEXT NOT NULL,
            active       TINYINT NOT NULL DEFAULT 1,
            created_at   ${NOW},
            CONSTRAINT ck_companies_type CHECK (type = 'retail')
        ) ${TABLE}`,

        `CREATE TABLE users (
            ${ID},
            ${COMPANY},
            username      VARCHAR(20)  NOT NULL,
            name            VARCHAR(120) NOT NULL,
            email           VARCHAR(160) NOT NULL DEFAULT '',
            password_hash      VARCHAR(100) NOT NULL,
            role          VARCHAR(10)  NOT NULL,
            active           TINYINT NOT NULL DEFAULT 1,
            photo            VARCHAR(40)  NOT NULL DEFAULT '',
            session_version   INT NOT NULL DEFAULT 1,
            last_login_at    DATETIME(3) NULL,
            created_at       ${NOW},
            email_unique         VARCHAR(160) GENERATED ALWAYS AS (NULLIF(LOWER(email), '')) STORED,
            UNIQUE KEY ux_users_code (username),
            UNIQUE KEY ux_users_email_company (company_id, email_unique),
            CONSTRAINT ck_users_code CHECK (username REGEXP '^COM-[A-Z2-9]{4}-[A-Z2-9]{4}$'),
            CONSTRAINT ck_users_role CHECK (role IN ('admin', 'manager', 'operator')),
            CONSTRAINT fk_users_company ${FK_COMPANY}
        ) ${TABLE}`,

        `CREATE TABLE sessions (
            id              CHAR(64) NOT NULL PRIMARY KEY,
            user_id   INT NOT NULL,
            ${COMPANY},
            version          INT NOT NULL,
            last_seen_at       DATETIME(3) NOT NULL,
            ip              VARCHAR(64)  NOT NULL DEFAULT '',
            device        VARCHAR(255) NOT NULL DEFAULT '',
            created_at       ${NOW},
            KEY ix_sessions_last_seen (last_seen_at),
            CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
            CONSTRAINT fk_sessions_company ${FK_COMPANY}
        ) ${TABLE}`,

        `CREATE TABLE counters (
            ${COMPANY},
            type        VARCHAR(30) NOT NULL,
            last_number      INT NOT NULL DEFAULT 0,
            PRIMARY KEY (company_id, type),
            CONSTRAINT fk_counters_company ${FK_COMPANY}
        ) ${TABLE}`,

        `CREATE TABLE files (
            ${ID},
            ${COMPANY},
            name            VARCHAR(160) NOT NULL DEFAULT '',
            mime            VARCHAR(20)  NOT NULL,
            size         INT NOT NULL,
            data           MEDIUMBLOB NOT NULL,
            user_id   INT NULL,
            created_at       ${NOW},
            CONSTRAINT ck_files_mime CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
            CONSTRAINT ck_files_size CHECK (size > 0),
            CONSTRAINT fk_files_company ${FK_COMPANY},
            CONSTRAINT fk_files_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        ) ${TABLE}`,

        `CREATE TABLE categories (
            ${ID},
            ${COMPANY},
            name        VARCHAR(60) NOT NULL,
            color         VARCHAR(9)  NOT NULL DEFAULT '#64748b',
            icon       VARCHAR(40) NOT NULL DEFAULT '',
            sort_order       INT NOT NULL DEFAULT 0,
            UNIQUE KEY ux_categories_name (company_id, name),
            CONSTRAINT fk_categories_company ${FK_COMPANY}
        ) ${TABLE}`,

        `CREATE TABLE suppliers (
            ${ID},
            ${COMPANY},
            name        VARCHAR(120) NOT NULL,
            tax_id        VARCHAR(20)  NOT NULL DEFAULT '',
            phone    VARCHAR(40)  NOT NULL DEFAULT '',
            email       VARCHAR(160) NOT NULL DEFAULT '',
            address    VARCHAR(255) NOT NULL DEFAULT '',
            active       TINYINT NOT NULL DEFAULT 1,
            created_at   ${NOW},
            UNIQUE KEY ux_suppliers_name (company_id, name),
            CONSTRAINT fk_suppliers_company ${FK_COMPANY}
        ) ${TABLE}`,

        // stock and sale price are always in the BASE UNIT (kg, m, un…); the pack (box, bale) is optional
        `CREATE TABLE products (
            ${ID},
            ${COMPANY},
            code              VARCHAR(40)  NOT NULL DEFAULT '',
            barcode       VARCHAR(40)  NOT NULL DEFAULT '',
            name                VARCHAR(150) NOT NULL,
            category_id        INT NULL,
            supplier_id       INT NULL,
            unit             VARCHAR(20)  NOT NULL DEFAULT 'un',
            allows_fraction      TINYINT NOT NULL DEFAULT 0,
            pack           VARCHAR(20)  NOT NULL DEFAULT '',
            units_per_pack  DOUBLE NOT NULL DEFAULT 0,
            pack_price     DOUBLE NOT NULL DEFAULT 0,
            sale_price         DOUBLE NOT NULL DEFAULT 0,
            cost_price         DOUBLE NOT NULL DEFAULT 0,
            wholesale_price        DOUBLE NOT NULL DEFAULT 0,
            wholesale_min_qty          DOUBLE NOT NULL DEFAULT 0,
            stock             DOUBLE NOT NULL DEFAULT 0,
            min_stock      DOUBLE NOT NULL DEFAULT 0,
            tracks_stock    TINYINT NOT NULL DEFAULT 1,
            active_ingredient     VARCHAR(120) NOT NULL DEFAULT '',
            dosage             VARCHAR(60)  NOT NULL DEFAULT '',
            dosage_form          VARCHAR(40)  NOT NULL DEFAULT '',
            requires_prescription       TINYINT NOT NULL DEFAULT 0,
            tracks_batches       TINYINT NOT NULL DEFAULT 0,
            brand               VARCHAR(80)  NOT NULL DEFAULT '',
            location         VARCHAR(60)  NOT NULL DEFAULT '',
            icon               VARCHAR(40)  NOT NULL DEFAULT '',
            description           VARCHAR(300) NOT NULL DEFAULT '',
            available          TINYINT NOT NULL DEFAULT 1,
            active               TINYINT NOT NULL DEFAULT 1,
            created_at           ${NOW},
            updated_at       DATETIME(3) NULL,
            barcode_unique            VARCHAR(40) GENERATED ALWAYS AS (NULLIF(barcode, '')) STORED,
            code_unique            VARCHAR(40) GENERATED ALWAYS AS (NULLIF(LOWER(code), '')) STORED,
            KEY ix_products_company (company_id, active),
            UNIQUE KEY ux_products_barcode (company_id, barcode_unique),
            UNIQUE KEY ux_products_code (company_id, code_unique),
            CONSTRAINT ck_products_icon CHECK (icon = '' OR icon NOT LIKE 'img:%' OR icon REGEXP '^img:[0-9]'),
            CONSTRAINT fk_products_company ${FK_COMPANY},
            CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
            CONSTRAINT fk_products_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
        ) ${TABLE}`,

        `CREATE TABLE customers (
            ${ID},
            ${COMPANY},
            name            VARCHAR(120) NOT NULL,
            type            VARCHAR(12)  NOT NULL DEFAULT 'individual',
            phone        VARCHAR(40)  NOT NULL DEFAULT '',
            email           VARCHAR(160) NOT NULL DEFAULT '',
            tax_id            VARCHAR(20)  NOT NULL DEFAULT '',
            document       VARCHAR(40)  NOT NULL DEFAULT '',
            birth_date DATE NULL,
            address        VARCHAR(255) NOT NULL DEFAULT '',
            notes             VARCHAR(500) NOT NULL DEFAULT '',
            credit_limit  DOUBLE NOT NULL DEFAULT 0,
            active           TINYINT NOT NULL DEFAULT 1,
            created_at       ${NOW},
            phone_unique      VARCHAR(40)  GENERATED ALWAYS AS (NULLIF(phone, '')) STORED,
            tax_id_unique          VARCHAR(20)  GENERATED ALWAYS AS (NULLIF(tax_id, '')) STORED,
            email_unique         VARCHAR(160) GENERATED ALWAYS AS (NULLIF(email, '')) STORED,
            document_unique     VARCHAR(40)  GENERATED ALWAYS AS (NULLIF(document, '')) STORED,
            UNIQUE KEY ux_customers_phone  (company_id, phone_unique),
            UNIQUE KEY ux_customers_tax_id      (company_id, tax_id_unique),
            UNIQUE KEY ux_customers_email     (company_id, email_unique),
            UNIQUE KEY ux_customers_document (company_id, document_unique),
            CONSTRAINT ck_customers_type CHECK (type IN ('individual', 'company')),
            CONSTRAINT fk_customers_company ${FK_COMPANY}
        ) ${TABLE}`,

        `CREATE TABLE cash_registers (
            ${ID},
            ${COMPANY},
            user_id   INT NOT NULL,
            opened_at       ${NOW},
            closed_at      DATETIME(3) NULL,
            opening_float   DOUBLE NOT NULL DEFAULT 0,
            status          VARCHAR(10) NOT NULL DEFAULT 'open',
            expected        TEXT NULL,
            counted         TEXT NULL,
            difference       DOUBLE NULL,
            notes             VARCHAR(300) NOT NULL DEFAULT '',
            open_unique        TINYINT GENERATED ALWAYS AS (IF(status = 'open', 1, NULL)) STORED,
            UNIQUE KEY ux_cash_registers_open (company_id, user_id, open_unique),
            CONSTRAINT ck_cash_registers_status CHECK (status IN ('open', 'closed')),
            CONSTRAINT fk_cash_registers_company ${FK_COMPANY},
            CONSTRAINT fk_cash_registers_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE cash_movements (
            ${ID},
            ${COMPANY},
            cash_register_id        INT NOT NULL,
            type            VARCHAR(20) NOT NULL,
            method           VARCHAR(20) NOT NULL DEFAULT 'cash',
            amount           DOUBLE NOT NULL,
            reason          VARCHAR(200) NOT NULL DEFAULT '',
            reference      VARCHAR(400) NOT NULL DEFAULT '',
            user_id   INT NULL,
            created_at       ${NOW},
            KEY ix_cash_movements_register (cash_register_id),
            KEY ix_cash_movements_reference (reference(60)),
            CONSTRAINT ck_cash_movements_type CHECK (type IN ('sale', 'cash_out', 'cash_in', 'collection', 'down_payment', 'cancellation', 'payment')),
            CONSTRAINT fk_cash_movements_company ${FK_COMPANY},
            CONSTRAINT fk_cash_movements_register FOREIGN KEY (cash_register_id) REFERENCES cash_registers(id) ON DELETE CASCADE,
            CONSTRAINT fk_cash_movements_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE quotes (
            ${ID},
            ${COMPANY},
            number          INT NOT NULL,
            customer_id      INT NULL,
            customer_name    VARCHAR(120) NOT NULL DEFAULT '',
            valid_until        DATE NOT NULL,
            status          VARCHAR(12) NOT NULL DEFAULT 'open',
            subtotal        DOUBLE NOT NULL DEFAULT 0,
            discount        DOUBLE NOT NULL DEFAULT 0,
            total           DOUBLE NOT NULL DEFAULT 0,
            buyer_type     VARCHAR(12) NOT NULL DEFAULT 'individual',
            vat_rate        DOUBLE NULL,
            vat_amount       DOUBLE NOT NULL DEFAULT 0,
            vat_added   TINYINT NOT NULL DEFAULT 0,
            notes             VARCHAR(500) NOT NULL DEFAULT '',
            sale_id        INT NULL,
            user_id   INT NULL,
            created_at       ${NOW},
            UNIQUE KEY ux_quotes_number (company_id, number),
            KEY ix_quotes_sale (sale_id),
            CONSTRAINT ck_quotes_status CHECK (status IN ('open', 'converted', 'cancelled')),
            CONSTRAINT ck_quotes_buyer_type CHECK (buyer_type IN ('individual', 'company')),
            CONSTRAINT fk_quotes_company ${FK_COMPANY},
            CONSTRAINT fk_quotes_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
            CONSTRAINT fk_quotes_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE quote_items (
            ${ID},
            ${COMPANY},
            quote_id    INT NOT NULL,
            product_id      INT NOT NULL,
            name            VARCHAR(150) NOT NULL,
            mode            VARCHAR(10) NOT NULL DEFAULT 'unit',
            sale_unit   VARCHAR(20) NOT NULL,
            sale_qty       DOUBLE NOT NULL,
            quantity      DOUBLE NOT NULL,
            unit_price      DOUBLE NOT NULL,
            total           DOUBLE NOT NULL,
            CONSTRAINT ck_quote_items_mode CHECK (mode IN ('unit', 'pack')),
            CONSTRAINT fk_quote_items_company ${FK_COMPANY},
            CONSTRAINT fk_quote_items_quote FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE,
            CONSTRAINT fk_quote_items_product FOREIGN KEY (product_id) REFERENCES products(id)
        ) ${TABLE}`,

        `CREATE TABLE reservations (
            ${ID},
            ${COMPANY},
            number          INT NOT NULL,
            customer_id      INT NULL,
            customer_name    VARCHAR(120) NOT NULL,
            phone        VARCHAR(40) NOT NULL DEFAULT '',
            valid_until        DATE NOT NULL,
            status          VARCHAR(12) NOT NULL DEFAULT 'active',
            total           DOUBLE NOT NULL DEFAULT 0,
            down_payment           DOUBLE NOT NULL DEFAULT 0,
            down_payment_method     VARCHAR(20) NULL,
            notes             VARCHAR(300) NOT NULL DEFAULT '',
            sale_id        INT NULL,
            user_id   INT NULL,
            created_at       ${NOW},
            UNIQUE KEY ux_reservations_number (company_id, number),
            KEY ix_reservations_status (company_id, status, valid_until),
            CONSTRAINT ck_reservations_status CHECK (status IN ('active', 'picked_up', 'cancelled', 'expired')),
            CONSTRAINT fk_reservations_company ${FK_COMPANY},
            CONSTRAINT fk_reservations_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
            CONSTRAINT fk_reservations_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE reservation_items (
            ${ID},
            ${COMPANY},
            reservation_id      INT NOT NULL,
            product_id      INT NOT NULL,
            name            VARCHAR(150) NOT NULL,
            mode            VARCHAR(10) NOT NULL DEFAULT 'unit',
            sale_unit   VARCHAR(20) NOT NULL,
            sale_qty       DOUBLE NOT NULL,
            quantity      DOUBLE NOT NULL,
            unit_price      DOUBLE NOT NULL,
            total           DOUBLE NOT NULL,
            unit_cost      DOUBLE NOT NULL DEFAULT 0,
            batches           VARCHAR(2000) NOT NULL DEFAULT '[]',
            CONSTRAINT fk_reservation_items_company ${FK_COMPANY},
            CONSTRAINT fk_reservation_items_reservation FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE CASCADE,
            CONSTRAINT fk_reservation_items_product FOREIGN KEY (product_id) REFERENCES products(id)
        ) ${TABLE}`,

        `CREATE TABLE sales (
            ${ID},
            ${COMPANY},
            number          INT NOT NULL,
            user_id   INT NOT NULL,
            customer_id      INT NULL,
            cash_register_id        INT NULL,
            reservation_id      INT NULL,
            quote_id    INT NULL,
            subtotal        DOUBLE NOT NULL DEFAULT 0,
            discount        DOUBLE NOT NULL DEFAULT 0,
            total           DOUBLE NOT NULL DEFAULT 0,
            total_cost     DOUBLE NOT NULL DEFAULT 0,
            received        DOUBLE NOT NULL DEFAULT 0,
            change_due           DOUBLE NOT NULL DEFAULT 0,
            buyer_type     VARCHAR(12) NOT NULL DEFAULT 'individual',
            vat_rate        DOUBLE NULL,
            vat_amount       DOUBLE NOT NULL DEFAULT 0,
            vat_added   TINYINT NOT NULL DEFAULT 0,
            status          VARCHAR(12) NOT NULL DEFAULT 'completed',
            prescription_number  VARCHAR(60)  NOT NULL DEFAULT '',
            prescription_doctor  VARCHAR(120) NOT NULL DEFAULT '',
            notes             VARCHAR(300) NOT NULL DEFAULT '',
            cancel_reason   VARCHAR(300) NULL,
            cancelled_by      INT NULL,
            cancelled_at       DATETIME(3) NULL,
            created_at       ${NOW},
            UNIQUE KEY ux_sales_number (company_id, number),
            KEY ix_sales_date (company_id, created_at),
            KEY ix_sales_customer (customer_id),
            CONSTRAINT ck_sales_buyer_type CHECK (buyer_type IN ('individual', 'company')),
            CONSTRAINT ck_sales_status CHECK (status IN ('completed', 'cancelled')),
            CONSTRAINT fk_sales_company ${FK_COMPANY},
            CONSTRAINT fk_sales_user FOREIGN KEY (user_id) REFERENCES users(id),
            CONSTRAINT fk_sales_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
            CONSTRAINT fk_sales_cash_register FOREIGN KEY (cash_register_id) REFERENCES cash_registers(id),
            CONSTRAINT fk_sales_reservation FOREIGN KEY (reservation_id) REFERENCES reservations(id),
            CONSTRAINT fk_sales_quote FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE SET NULL,
            CONSTRAINT fk_sales_cancelled_by FOREIGN KEY (cancelled_by) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE sale_items (
            ${ID},
            ${COMPANY},
            sale_id        INT NOT NULL,
            product_id      INT NOT NULL,
            name            VARCHAR(150) NOT NULL,
            mode            VARCHAR(10) NOT NULL DEFAULT 'unit',
            sale_unit   VARCHAR(20) NOT NULL,
            sale_qty       DOUBLE NOT NULL,
            quantity      DOUBLE NOT NULL,
            unit_price      DOUBLE NOT NULL,
            total           DOUBLE NOT NULL,
            unit_cost      DOUBLE NOT NULL DEFAULT 0,
            batches           VARCHAR(2000) NOT NULL DEFAULT '[]',
            from_reservation      TINYINT NOT NULL DEFAULT 0,
            KEY ix_sale_items_sale (sale_id),
            KEY ix_sale_items_product (product_id),
            CONSTRAINT ck_sale_items_mode CHECK (mode IN ('unit', 'pack')),
            CONSTRAINT fk_sale_items_company ${FK_COMPANY},
            CONSTRAINT fk_sale_items_sale FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
            CONSTRAINT fk_sale_items_product FOREIGN KEY (product_id) REFERENCES products(id)
        ) ${TABLE}`,

        `CREATE TABLE sale_payments (
            ${ID},
            ${COMPANY},
            sale_id    INT NOT NULL,
            method       VARCHAR(20) NOT NULL,
            amount       DOUBLE NOT NULL,
            KEY ix_sale_payments_sale (sale_id),
            CONSTRAINT fk_sale_payments_company ${FK_COMPANY},
            CONSTRAINT fk_sale_payments_sale FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
        ) ${TABLE}`,

        `CREATE TABLE stock_movements (
            ${ID},
            ${COMPANY},
            product_id      INT NOT NULL,
            batch_id         INT NULL,
            type            VARCHAR(20) NOT NULL,
            quantity      DOUBLE NOT NULL,
            balance_after      DOUBLE NOT NULL,
            unit_cost      DOUBLE NULL,
            document       VARCHAR(160) NOT NULL DEFAULT '',
            reason          VARCHAR(200) NOT NULL DEFAULT '',
            user_id   INT NULL,
            created_at       ${NOW},
            KEY ix_stock_movements_product (company_id, product_id, created_at),
            KEY ix_stock_movements_date (company_id, created_at),
            CONSTRAINT ck_stock_movements_type CHECK (type IN ('entry', 'adjustment', 'sale', 'cancellation', 'loss', 'reservation', 'reservation_return', 'purchase')),
            CONSTRAINT fk_stock_movements_company ${FK_COMPANY},
            CONSTRAINT fk_stock_movements_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
            CONSTRAINT fk_stock_movements_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE purchases (
            ${ID},
            ${COMPANY},
            number          INT NOT NULL,
            supplier_id   INT NOT NULL,
            status          VARCHAR(12) NOT NULL DEFAULT 'ordered',
            document       VARCHAR(60) NOT NULL DEFAULT '',
            total           DOUBLE NOT NULL DEFAULT 0,
            payment       VARCHAR(10) NULL,
            notes             VARCHAR(300) NOT NULL DEFAULT '',
            user_id   INT NULL,
            created_at       ${NOW},
            received_at     DATETIME(3) NULL,
            UNIQUE KEY ux_purchases_number (company_id, number),
            CONSTRAINT ck_purchases_status CHECK (status IN ('ordered', 'received', 'cancelled')),
            CONSTRAINT fk_purchases_company ${FK_COMPANY},
            CONSTRAINT fk_purchases_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
            CONSTRAINT fk_purchases_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE purchase_items (
            ${ID},
            ${COMPANY},
            purchase_id       INT NOT NULL,
            product_id      INT NOT NULL,
            name            VARCHAR(150) NOT NULL,
            quantity      DOUBLE NOT NULL,
            unit_cost      DOUBLE NOT NULL DEFAULT 0,
            batch            VARCHAR(40) NOT NULL DEFAULT '',
            valid_until        DATE NULL,
            KEY ix_purchase_items_purchase (purchase_id),
            CONSTRAINT fk_purchase_items_company ${FK_COMPANY},
            CONSTRAINT fk_purchase_items_purchase FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
            CONSTRAINT fk_purchase_items_product FOREIGN KEY (product_id) REFERENCES products(id)
        ) ${TABLE}`,

        `CREATE TABLE receivables (
            ${ID},
            ${COMPANY},
            customer_id      INT NOT NULL,
            sale_id        INT NULL,
            description       VARCHAR(200) NOT NULL,
            amount           DOUBLE NOT NULL,
            amount_paid      DOUBLE NOT NULL DEFAULT 0,
            due_date      DATE NOT NULL,
            status          VARCHAR(10) NOT NULL DEFAULT 'open',
            created_at       ${NOW},
            KEY ix_receivables_status (company_id, status, due_date),
            CONSTRAINT ck_receivables_status CHECK (status IN ('open', 'paid', 'voided')),
            CONSTRAINT fk_receivables_company ${FK_COMPANY},
            CONSTRAINT fk_receivables_customer FOREIGN KEY (customer_id) REFERENCES customers(id),
            CONSTRAINT fk_receivables_sale FOREIGN KEY (sale_id) REFERENCES sales(id)
        ) ${TABLE}`,

        `CREATE TABLE receivable_payments (
            ${ID},
            ${COMPANY},
            receivable_id        INT NOT NULL,
            amount           DOUBLE NOT NULL,
            method           VARCHAR(20) NOT NULL,
            cash_register_id        INT NULL,
            user_id   INT NULL,
            created_at       ${NOW},
            CONSTRAINT fk_receivable_payments_company ${FK_COMPANY},
            CONSTRAINT fk_receivable_payments_receivable FOREIGN KEY (receivable_id) REFERENCES receivables(id) ON DELETE CASCADE,
            CONSTRAINT fk_receivable_payments_cash_register FOREIGN KEY (cash_register_id) REFERENCES cash_registers(id),
            CONSTRAINT fk_receivable_payments_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE payables (
            ${ID},
            ${COMPANY},
            supplier_id   INT NULL,
            purchase_id       INT NULL,
            description       VARCHAR(200) NOT NULL,
            category       VARCHAR(60) NOT NULL DEFAULT 'Fornecedores',
            amount           DOUBLE NOT NULL,
            due_date      DATE NOT NULL,
            status          VARCHAR(10) NOT NULL DEFAULT 'open',
            paid_at         DATETIME(3) NULL,
            method           VARCHAR(20) NULL,
            created_at       ${NOW},
            KEY ix_payables_status (company_id, status, due_date),
            CONSTRAINT ck_payables_status CHECK (status IN ('open', 'paid', 'voided')),
            CONSTRAINT fk_payables_company ${FK_COMPANY},
            CONSTRAINT fk_payables_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
            CONSTRAINT fk_payables_purchase FOREIGN KEY (purchase_id) REFERENCES purchases(id)
        ) ${TABLE}`,

        `CREATE TABLE audit_logs (
            ${ID},
            company_id      INT NULL,
            user_id   INT NULL,
            action            VARCHAR(60) NOT NULL,
            details         TEXT NOT NULL,
            created_at       ${NOW},
            KEY ix_audit_logs_company (company_id, created_at),
            CONSTRAINT fk_audit_logs_company FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
        ) ${TABLE}`,
    ],

    // ------------------------------------------------------------------ 2: returns (exchange / refund) and offline sales
    // (CHECK constraints are replaced with DROP CONSTRAINT: MySQL 8.0.19+ / MariaDB 10.4+)
    [
        // returns: products come back to stock; "exchange" leaves a voucher to spend on a new sale, "refund" gives the money back
        `CREATE TABLE returns (
            ${ID},
            ${COMPANY},
            number          INT NOT NULL,
            sale_id         INT NOT NULL,
            type            VARCHAR(10) NOT NULL,
            reason          VARCHAR(300) NOT NULL,
            total           DOUBLE NOT NULL,
            refund_method   VARCHAR(20) NULL,
            credit_used     DOUBLE NOT NULL DEFAULT 0,
            cash_register_id INT NULL,
            user_id         INT NOT NULL,
            created_at      ${NOW},
            UNIQUE KEY ux_returns_number (company_id, number),
            KEY ix_returns_sale (sale_id),
            KEY ix_returns_date (company_id, created_at),
            CONSTRAINT ck_returns_type CHECK (type IN ('exchange', 'refund')),
            CONSTRAINT fk_returns_company ${FK_COMPANY},
            CONSTRAINT fk_returns_sale FOREIGN KEY (sale_id) REFERENCES sales(id),
            CONSTRAINT fk_returns_cash_register FOREIGN KEY (cash_register_id) REFERENCES cash_registers(id),
            CONSTRAINT fk_returns_user FOREIGN KEY (user_id) REFERENCES users(id)
        ) ${TABLE}`,

        `CREATE TABLE return_items (
            ${ID},
            ${COMPANY},
            return_id       INT NOT NULL,
            sale_item_id    INT NOT NULL,
            product_id      INT NOT NULL,
            name            VARCHAR(150) NOT NULL,
            sale_unit       VARCHAR(20) NOT NULL,
            sale_qty        DOUBLE NOT NULL,
            quantity        DOUBLE NOT NULL,
            unit_price      DOUBLE NOT NULL,
            total           DOUBLE NOT NULL,
            KEY ix_return_items_return (return_id),
            KEY ix_return_items_sale_item (sale_item_id),
            CONSTRAINT fk_return_items_company ${FK_COMPANY},
            CONSTRAINT fk_return_items_return FOREIGN KEY (return_id) REFERENCES returns(id) ON DELETE CASCADE,
            CONSTRAINT fk_return_items_sale_item FOREIGN KEY (sale_item_id) REFERENCES sale_items(id),
            CONSTRAINT fk_return_items_product FOREIGN KEY (product_id) REFERENCES products(id)
        ) ${TABLE}`,

        // sale paid with an exchange voucher: which return it came from
        `ALTER TABLE sale_payments ADD COLUMN return_id INT NULL,
            ADD CONSTRAINT fk_sale_payments_return FOREIGN KEY (return_id) REFERENCES returns(id)`,

        // sale made without connection: the browser's id, so sending it twice never records it twice
        `ALTER TABLE sales ADD COLUMN client_uuid VARCHAR(36) NULL, ADD UNIQUE KEY ux_sales_client_uuid (company_id, client_uuid)`,

        `ALTER TABLE stock_movements DROP CONSTRAINT ck_stock_movements_type`,
        `ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_type
            CHECK (type IN ('entry', 'adjustment', 'sale', 'cancellation', 'loss', 'reservation', 'reservation_return', 'purchase', 'return'))`,
        `ALTER TABLE cash_movements DROP CONSTRAINT ck_cash_movements_type`,
        `ALTER TABLE cash_movements ADD CONSTRAINT ck_cash_movements_type
            CHECK (type IN ('sale', 'cash_out', 'cash_in', 'collection', 'down_payment', 'cancellation', 'payment', 'refund'))`,
    ],

    // ------------------------------------------------------------------ 3: snack bar / takeaway (orders)
    [
        `ALTER TABLE companies DROP CONSTRAINT ck_companies_type`,
        `ALTER TABLE companies ADD CONSTRAINT ck_companies_type CHECK (type IN ('retail', 'snackbar'))`,
        // each sale of a snack bar is an order: number of the day (called at the counter), eat in / take away, name, status
        `ALTER TABLE sales
            ADD COLUMN order_number  INT NULL,
            ADD COLUMN order_type    VARCHAR(10) NULL,
            ADD COLUMN order_name    VARCHAR(60) NOT NULL DEFAULT '',
            ADD COLUMN order_status  VARCHAR(12) NULL,
            ADD COLUMN ready_at      DATETIME(3) NULL,
            ADD COLUMN delivered_at  DATETIME(3) NULL,
            ADD KEY ix_sales_order_status (company_id, order_status),
            ADD CONSTRAINT ck_sales_order_type CHECK (order_type IS NULL OR order_type IN ('eat_in', 'takeaway')),
            ADD CONSTRAINT ck_sales_order_status CHECK (order_status IS NULL OR order_status IN ('preparing', 'ready', 'delivered'))`,
    ],
];
