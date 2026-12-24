CREATE TABLE supplier_invoices (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  goods_receipt_id TEXT,
  invoice_number TEXT NOT NULL,
  total_minor INTEGER NOT NULL CHECK (total_minor > 0),
  due_date TEXT,
  recorded_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT supplier_invoices_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT supplier_invoices_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT supplier_invoices_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_invoices_supplier_fk FOREIGN KEY (business_id, supplier_id)
    REFERENCES suppliers (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT supplier_invoices_receipt_fk FOREIGN KEY (business_id, store_id, goods_receipt_id)
    REFERENCES goods_receipts (business_id, store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX supplier_invoices_supplier_number_unique
  ON supplier_invoices (business_id, store_id, supplier_id, invoice_number);
CREATE UNIQUE INDEX supplier_invoices_idempotency_unique
  ON supplier_invoices (business_id, idempotency_key);
CREATE UNIQUE INDEX supplier_invoices_receipt_unique
  ON supplier_invoices (business_id, store_id, goods_receipt_id);
CREATE INDEX supplier_invoices_due_idx
  ON supplier_invoices (business_id, store_id, due_date);

CREATE TRIGGER supplier_invoices_receipt_supplier_guard
BEFORE INSERT ON supplier_invoices
WHEN NEW.goods_receipt_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM goods_receipts
  WHERE goods_receipts.id = NEW.goods_receipt_id
    AND goods_receipts.business_id = NEW.business_id
    AND goods_receipts.store_id = NEW.store_id
    AND goods_receipts.supplier_id = NEW.supplier_id
)
BEGIN
  SELECT RAISE(ABORT, 'supplier invoice receipt must belong to the same supplier, business and store');
END;
CREATE TRIGGER supplier_invoices_no_update
BEFORE UPDATE ON supplier_invoices
BEGIN
  SELECT RAISE(ABORT, 'supplier invoices are immutable');
END;
CREATE TRIGGER supplier_invoices_no_delete
BEFORE DELETE ON supplier_invoices
BEGIN
  SELECT RAISE(ABORT, 'supplier invoices are immutable');
END;

CREATE TABLE supplier_invoice_payments (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  supplier_invoice_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer','other')),
  reference TEXT,
  recorded_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT supplier_invoice_payments_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT supplier_invoice_payments_invoice_fk FOREIGN KEY (business_id, store_id, supplier_invoice_id)
    REFERENCES supplier_invoices (business_id, store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX supplier_invoice_payments_idempotency_unique
  ON supplier_invoice_payments (business_id, idempotency_key);
CREATE INDEX supplier_invoice_payments_invoice_idx
  ON supplier_invoice_payments (business_id, store_id, supplier_invoice_id);

CREATE TRIGGER supplier_invoice_payments_no_update
BEFORE UPDATE ON supplier_invoice_payments
BEGIN
  SELECT RAISE(ABORT, 'supplier invoice payments are immutable');
END;
CREATE TRIGGER supplier_invoice_payments_no_delete
BEFORE DELETE ON supplier_invoice_payments
BEGIN
  SELECT RAISE(ABORT, 'supplier invoice payments are immutable');
END;
