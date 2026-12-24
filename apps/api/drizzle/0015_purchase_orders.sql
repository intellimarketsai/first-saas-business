CREATE TABLE purchase_orders (
 id TEXT PRIMARY KEY NOT NULL,business_id TEXT NOT NULL,store_id TEXT NOT NULL,supplier_id TEXT NOT NULL,order_number TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','partially_received','received','cancelled')),expected_delivery_date TEXT,notes TEXT,total_cost_minor INTEGER NOT NULL CHECK(total_cost_minor>=0),
 idempotency_key TEXT NOT NULL,request_fingerprint TEXT NOT NULL,created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,created_at INTEGER NOT NULL DEFAULT(unixepoch()*1000),approved_at INTEGER,
 CONSTRAINT purchase_orders_business_id_unique UNIQUE(business_id,id),CONSTRAINT purchase_orders_business_store_id_unique UNIQUE(business_id,store_id,id),
 CONSTRAINT purchase_orders_store_fk FOREIGN KEY(business_id,store_id) REFERENCES stores(business_id,id) ON DELETE RESTRICT,
 CONSTRAINT purchase_orders_supplier_fk FOREIGN KEY(business_id,supplier_id) REFERENCES suppliers(business_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX purchase_orders_number_unique ON purchase_orders(business_id,store_id,order_number);
CREATE UNIQUE INDEX purchase_orders_idempotency_unique ON purchase_orders(business_id,idempotency_key);
CREATE INDEX purchase_orders_store_status_idx ON purchase_orders(business_id,store_id,status,created_at);
CREATE TABLE purchase_order_items (
 id TEXT PRIMARY KEY NOT NULL,business_id TEXT NOT NULL,store_id TEXT NOT NULL,purchase_order_id TEXT NOT NULL,product_id TEXT NOT NULL,product_sku_snapshot TEXT NOT NULL,product_name_snapshot TEXT NOT NULL,
 ordered_quantity_micros INTEGER NOT NULL CHECK(ordered_quantity_micros>0),received_quantity_micros INTEGER NOT NULL DEFAULT 0 CHECK(received_quantity_micros>=0 AND received_quantity_micros<=ordered_quantity_micros),
 unit_cost_minor INTEGER NOT NULL CHECK(unit_cost_minor>=0),line_cost_minor INTEGER NOT NULL CHECK(line_cost_minor>=0),created_at INTEGER NOT NULL DEFAULT(unixepoch()*1000),
 CONSTRAINT purchase_order_items_order_fk FOREIGN KEY(business_id,store_id,purchase_order_id) REFERENCES purchase_orders(business_id,store_id,id) ON DELETE RESTRICT,
 CONSTRAINT purchase_order_items_product_fk FOREIGN KEY(business_id,product_id) REFERENCES products(business_id,id) ON DELETE RESTRICT,
 CONSTRAINT purchase_order_items_order_product_unique UNIQUE(business_id,store_id,purchase_order_id,product_id)
);
CREATE INDEX purchase_order_items_order_idx ON purchase_order_items(business_id,store_id,purchase_order_id);
ALTER TABLE goods_receipts ADD COLUMN purchase_order_id TEXT REFERENCES purchase_orders(id);
