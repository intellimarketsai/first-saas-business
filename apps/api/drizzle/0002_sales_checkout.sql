CREATE TABLE store_counters (
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  counter_key TEXT NOT NULL,
  current_value INTEGER NOT NULL DEFAULT 0 CHECK (current_value >= 0),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (store_id, counter_key),
  CONSTRAINT store_counters_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE CASCADE
);

CREATE TABLE sales (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  receipt_number TEXT NOT NULL,
  cashier_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor INTEGER NOT NULL CHECK (discount_minor >= 0),
  tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0),
  total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT sales_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT sales_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT sales_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX sales_receipt_number_unique ON sales (business_id, store_id, receipt_number);
CREATE UNIQUE INDEX sales_idempotency_unique ON sales (business_id, idempotency_key);
CREATE INDEX sales_store_created_idx ON sales (business_id, store_id, created_at);

CREATE TABLE sale_items (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  quantity_micros INTEGER NOT NULL CHECK (quantity_micros > 0),
  unit_price_minor INTEGER NOT NULL CHECK (unit_price_minor >= 0),
  discount_minor INTEGER NOT NULL CHECK (discount_minor >= 0),
  tax_rate_bps INTEGER NOT NULL CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  tax_minor INTEGER NOT NULL CHECK (tax_minor >= 0),
  line_total_minor INTEGER NOT NULL CHECK (line_total_minor >= 0),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT sale_items_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT sale_items_sale_fk FOREIGN KEY (business_id, store_id, sale_id)
    REFERENCES sales (business_id, store_id, id) ON DELETE RESTRICT,
  CONSTRAINT sale_items_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT
);
CREATE INDEX sale_items_sale_idx ON sale_items (business_id, sale_id);
CREATE INDEX sale_items_product_idx ON sale_items (business_id, product_id);

CREATE TABLE sale_payments (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','upi','card','bank_transfer','other')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reference TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT sale_payments_sale_fk FOREIGN KEY (business_id, store_id, sale_id)
    REFERENCES sales (business_id, store_id, id) ON DELETE RESTRICT
);
CREATE INDEX sale_payments_sale_idx ON sale_payments (business_id, sale_id);

CREATE TRIGGER sales_no_update
BEFORE UPDATE ON sales
BEGIN
  SELECT RAISE(ABORT, 'completed sales are immutable; use a reversal workflow');
END;
CREATE TRIGGER sales_no_delete
BEFORE DELETE ON sales
BEGIN
  SELECT RAISE(ABORT, 'completed sales are immutable; use a reversal workflow');
END;
CREATE TRIGGER sale_items_no_update
BEFORE UPDATE ON sale_items
BEGIN
  SELECT RAISE(ABORT, 'sale items are immutable');
END;
CREATE TRIGGER sale_items_no_delete
BEFORE DELETE ON sale_items
BEGIN
  SELECT RAISE(ABORT, 'sale items are immutable');
END;
CREATE TRIGGER sale_payments_no_update
BEFORE UPDATE ON sale_payments
BEGIN
  SELECT RAISE(ABORT, 'sale payments are immutable');
END;
CREATE TRIGGER sale_payments_no_delete
BEFORE DELETE ON sale_payments
BEGIN
  SELECT RAISE(ABORT, 'sale payments are immutable');
END;

INSERT INTO permissions (id, key, description)
VALUES ('10000000-0000-4000-8000-000000000013', 'sales.read', 'View sales history and receipts');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE p.key = 'sales.read' AND r.key IN ('owner', 'admin', 'manager', 'cashier');
