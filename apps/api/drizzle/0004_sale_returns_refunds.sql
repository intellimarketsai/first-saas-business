CREATE UNIQUE INDEX sale_items_business_store_id_unique ON sale_items (business_id, store_id, id);

CREATE TABLE sale_returns (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  return_number TEXT NOT NULL,
  processed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  refund_total_minor INTEGER NOT NULL CHECK (refund_total_minor >= 0),
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT sale_returns_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT sale_returns_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT sale_returns_sale_fk FOREIGN KEY (business_id, store_id, sale_id)
    REFERENCES sales (business_id, store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX sale_returns_number_unique ON sale_returns (business_id, store_id, return_number);
CREATE UNIQUE INDEX sale_returns_idempotency_unique ON sale_returns (business_id, idempotency_key);
CREATE INDEX sale_returns_sale_created_idx ON sale_returns (business_id, store_id, sale_id, created_at);

CREATE TABLE sale_return_items (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  return_id TEXT NOT NULL,
  sale_item_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_micros INTEGER NOT NULL CHECK (quantity_micros > 0),
  refund_minor INTEGER NOT NULL CHECK (refund_minor >= 0),
  restock INTEGER NOT NULL CHECK (restock IN (0,1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT sale_return_items_return_fk FOREIGN KEY (business_id, store_id, return_id)
    REFERENCES sale_returns (business_id, store_id, id) ON DELETE RESTRICT,
  CONSTRAINT sale_return_items_sale_item_fk FOREIGN KEY (business_id, store_id, sale_item_id)
    REFERENCES sale_items (business_id, store_id, id) ON DELETE RESTRICT,
  CONSTRAINT sale_return_items_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT
);
CREATE INDEX sale_return_items_sale_item_idx ON sale_return_items (business_id, store_id, sale_item_id);

CREATE TABLE sale_refunds (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  return_id TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','upi','card','bank_transfer','other')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reference TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT sale_refunds_return_fk FOREIGN KEY (business_id, store_id, return_id)
    REFERENCES sale_returns (business_id, store_id, id) ON DELETE RESTRICT
);
CREATE INDEX sale_refunds_return_idx ON sale_refunds (business_id, store_id, return_id);

CREATE TRIGGER sale_returns_no_update
BEFORE UPDATE ON sale_returns
BEGIN
  SELECT RAISE(ABORT, 'sale returns are immutable');
END;
CREATE TRIGGER sale_returns_no_delete
BEFORE DELETE ON sale_returns
BEGIN
  SELECT RAISE(ABORT, 'sale returns are immutable');
END;
CREATE TRIGGER sale_return_items_no_update
BEFORE UPDATE ON sale_return_items
BEGIN
  SELECT RAISE(ABORT, 'sale return items are immutable');
END;
CREATE TRIGGER sale_return_items_no_delete
BEFORE DELETE ON sale_return_items
BEGIN
  SELECT RAISE(ABORT, 'sale return items are immutable');
END;
CREATE TRIGGER sale_refunds_no_update
BEFORE UPDATE ON sale_refunds
BEGIN
  SELECT RAISE(ABORT, 'sale refunds are immutable');
END;
CREATE TRIGGER sale_refunds_no_delete
BEFORE DELETE ON sale_refunds
BEGIN
  SELECT RAISE(ABORT, 'sale refunds are immutable');
END;
