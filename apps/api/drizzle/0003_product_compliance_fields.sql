ALTER TABLE products ADD COLUMN brand TEXT;
ALTER TABLE products ADD COLUMN hsn_code TEXT;
ALTER TABLE products ADD COLUMN mrp_minor INTEGER CHECK (mrp_minor IS NULL OR mrp_minor >= 0);
