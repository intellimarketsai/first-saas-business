CREATE TABLE suppliers (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  gstin TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT suppliers_business_id_unique UNIQUE (business_id, id)
);
CREATE UNIQUE INDEX suppliers_business_name_unique ON suppliers (business_id, lower(name));
CREATE INDEX suppliers_business_active_idx ON suppliers (business_id, is_active);

CREATE TABLE goods_receipts (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  receipt_number TEXT NOT NULL,
  received_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  total_cost_minor INTEGER NOT NULL CHECK (total_cost_minor >= 0),
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT goods_receipts_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT goods_receipts_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT goods_receipts_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipts_supplier_fk FOREIGN KEY (business_id, supplier_id)
    REFERENCES suppliers (business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX goods_receipts_number_unique ON goods_receipts (business_id, store_id, receipt_number);
CREATE UNIQUE INDEX goods_receipts_idempotency_unique ON goods_receipts (business_id, idempotency_key);
CREATE INDEX goods_receipts_store_received_idx ON goods_receipts (business_id, store_id, received_at);

CREATE TABLE goods_receipt_items (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  goods_receipt_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  quantity_micros INTEGER NOT NULL CHECK (quantity_micros > 0),
  unit_cost_minor INTEGER NOT NULL CHECK (unit_cost_minor >= 0),
  line_cost_minor INTEGER NOT NULL CHECK (line_cost_minor >= 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT goods_receipt_items_receipt_fk FOREIGN KEY (business_id, store_id, goods_receipt_id)
    REFERENCES goods_receipts (business_id, store_id, id) ON DELETE RESTRICT,
  CONSTRAINT goods_receipt_items_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT
);
CREATE INDEX goods_receipt_items_receipt_idx ON goods_receipt_items (business_id, goods_receipt_id);
CREATE INDEX goods_receipt_items_product_idx ON goods_receipt_items (business_id, product_id);

CREATE TRIGGER goods_receipts_no_update
BEFORE UPDATE ON goods_receipts
BEGIN
  SELECT RAISE(ABORT, 'goods receipts are immutable; record a correction');
END;
CREATE TRIGGER goods_receipts_no_delete
BEFORE DELETE ON goods_receipts
BEGIN
  SELECT RAISE(ABORT, 'goods receipts are immutable; record a correction');
END;
CREATE TRIGGER goods_receipt_items_no_update
BEFORE UPDATE ON goods_receipt_items
BEGIN
  SELECT RAISE(ABORT, 'goods receipt items are immutable');
END;
CREATE TRIGGER goods_receipt_items_no_delete
BEFORE DELETE ON goods_receipt_items
BEGIN
  SELECT RAISE(ABORT, 'goods receipt items are immutable');
END;
