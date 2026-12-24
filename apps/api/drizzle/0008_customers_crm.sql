CREATE TABLE customers (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT customers_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT customers_business_fk FOREIGN KEY (business_id)
    REFERENCES businesses (id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX customers_idempotency_unique ON customers (business_id, idempotency_key);
CREATE INDEX customers_business_phone_idx ON customers (business_id, phone);
CREATE INDEX customers_business_name_idx ON customers (business_id, name);

ALTER TABLE sales ADD COLUMN customer_id TEXT;
CREATE INDEX sales_customer_idx ON sales (business_id, customer_id);

CREATE TRIGGER sales_customer_business_guard
BEFORE INSERT ON sales
WHEN NEW.customer_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM customers
  WHERE customers.id = NEW.customer_id AND customers.business_id = NEW.business_id
)
BEGIN
  SELECT RAISE(ABORT, 'sale customer must belong to the same business');
END;
CREATE TRIGGER customers_business_immutable
BEFORE UPDATE OF business_id ON customers
WHEN NEW.business_id <> OLD.business_id
BEGIN
  SELECT RAISE(ABORT, 'customer business ownership is immutable');
END;
CREATE TRIGGER customers_referenced_no_delete
BEFORE DELETE ON customers
WHEN EXISTS (SELECT 1 FROM sales WHERE sales.customer_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'customers referenced by sales cannot be deleted');
END;

INSERT INTO permissions (id, key, description)
VALUES ('10000000-0000-4000-8000-000000000014', 'customers.write', 'Create and manage business customer records');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE p.key = 'customers.write' AND r.key IN ('owner', 'admin', 'manager', 'cashier');
