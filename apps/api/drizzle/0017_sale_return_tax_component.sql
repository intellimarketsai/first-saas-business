-- Add the tax component retained from original sale lines so refunds can reverse output GST proportionately.
ALTER TABLE sale_return_items ADD COLUMN tax_minor INTEGER NOT NULL DEFAULT 0 CHECK (tax_minor >= 0);
