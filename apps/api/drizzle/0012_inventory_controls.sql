CREATE TABLE inventory_reorder_levels (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  reorder_point_micros INTEGER NOT NULL CHECK (reorder_point_micros >= 0),
  reorder_quantity_micros INTEGER NOT NULL DEFAULT 0 CHECK (reorder_quantity_micros >= 0),
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT inventory_reorder_levels_business_store_product_unique UNIQUE (business_id, store_id, product_id),
  CONSTRAINT inventory_reorder_levels_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE CASCADE,
  CONSTRAINT inventory_reorder_levels_product_fk FOREIGN KEY (business_id, product_id)
    REFERENCES products (business_id, id) ON DELETE CASCADE
);
CREATE INDEX inventory_reorder_levels_store_idx ON inventory_reorder_levels (business_id, store_id);
