CREATE TABLE product_categories (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_category_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT product_categories_business_id_unique UNIQUE (business_id, id)
);
CREATE UNIQUE INDEX product_categories_business_name_unique ON product_categories (business_id, lower(name));

CREATE TABLE products (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  category_id TEXT,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  base_unit TEXT NOT NULL,
  quantity_scale INTEGER NOT NULL DEFAULT 1000000 CHECK (quantity_scale = 1000000),
  selling_price_minor INTEGER NOT NULL CHECK (selling_price_minor >= 0),
  cost_price_minor INTEGER NOT NULL DEFAULT 0 CHECK (cost_price_minor >= 0),
  tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT products_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT products_category_fk FOREIGN KEY (business_id, category_id)
    REFERENCES product_categories (business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX products_business_sku_unique ON products (business_id, lower(sku));
CREATE INDEX products_business_active_idx ON products (business_id, is_active);
CREATE INDEX products_business_name_idx ON products (business_id, name);

CREATE TABLE product_barcodes (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  barcode TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT product_barcodes_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX product_barcodes_business_barcode_unique ON product_barcodes (business_id, barcode);
CREATE INDEX product_barcodes_product_idx ON product_barcodes (business_id, product_id);

CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (movement_type IN ('opening','purchase_receipt','sale','customer_return','supplier_return','adjustment','damage','transfer_in','transfer_out')),
  quantity_delta_micros INTEGER NOT NULL CHECK (quantity_delta_micros <> 0),
  unit_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_minor >= 0),
  reference_type TEXT,
  reference_id TEXT,
  idempotency_key TEXT NOT NULL,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT inventory_movements_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT inventory_movements_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_movements_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX inventory_movements_idempotency_unique ON inventory_movements (business_id, idempotency_key);
CREATE INDEX inventory_movements_store_product_created_idx ON inventory_movements (business_id, store_id, product_id, created_at);

CREATE TABLE inventory_balances (
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity_micros INTEGER NOT NULL DEFAULT 0 CHECK (quantity_micros >= 0),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (store_id, product_id),
  CONSTRAINT inventory_balances_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE CASCADE,
  CONSTRAINT inventory_balances_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE CASCADE
);
CREATE INDEX inventory_balances_business_product_idx ON inventory_balances (business_id, product_id);

CREATE TRIGGER inventory_movements_no_update
BEFORE UPDATE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'inventory movements are immutable; record a reversal movement');
END;

CREATE TRIGGER inventory_movements_no_delete
BEFORE DELETE ON inventory_movements
BEGIN
  SELECT RAISE(ABORT, 'inventory movements are immutable; record a reversal movement');
END;
