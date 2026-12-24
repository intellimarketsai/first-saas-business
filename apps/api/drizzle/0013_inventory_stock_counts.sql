CREATE TABLE inventory_counts (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  count_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed', 'cancelled')),
  note TEXT,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  completed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  started_at INTEGER NOT NULL,
  completed_at INTEGER,
  CONSTRAINT inventory_counts_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT inventory_counts_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT inventory_counts_number_unique UNIQUE (business_id, store_id, count_number),
  CONSTRAINT inventory_counts_store_fk FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id) ON DELETE RESTRICT
);
CREATE INDEX inventory_counts_store_started_idx ON inventory_counts (business_id, store_id, started_at);
CREATE TABLE inventory_count_items (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  count_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  expected_quantity_micros INTEGER NOT NULL,
  counted_quantity_micros INTEGER,
  variance_micros INTEGER,
  counted_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT inventory_count_items_count_product_unique UNIQUE (business_id, store_id, count_id, product_id),
  CONSTRAINT inventory_count_items_count_fk FOREIGN KEY (business_id, store_id, count_id) REFERENCES inventory_counts (business_id, store_id, id) ON DELETE RESTRICT,
  CONSTRAINT inventory_count_items_product_fk FOREIGN KEY (business_id, product_id) REFERENCES products (business_id, id) ON DELETE RESTRICT
);
CREATE INDEX inventory_count_items_count_idx ON inventory_count_items (business_id, store_id, count_id);
