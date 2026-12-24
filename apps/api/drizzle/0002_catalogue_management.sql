ALTER TABLE product_categories ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));
CREATE INDEX product_categories_business_active_idx ON product_categories (business_id, is_active);
