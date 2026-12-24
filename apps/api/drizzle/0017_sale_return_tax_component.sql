-- Add the tax component retained from original sale lines so refunds can reverse output GST proportionately.
ALTER TABLE sale_return_items ADD COLUMN tax_minor INTEGER NOT NULL DEFAULT 0 CHECK (tax_minor >= 0);
DROP TRIGGER sale_return_items_no_update;

-- Backfill historical partial returns proportionately, with the final return receiving the remaining tax pennies.
WITH ordered AS (
  SELECT
    sri.id,
    si.tax_minor AS original_tax,
    si.quantity_micros AS original_quantity,
    SUM(sri.quantity_micros) OVER (
      PARTITION BY sri.sale_item_id ORDER BY sri.created_at, sri.id
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS cumulative_quantity,
    COALESCE(SUM(sri.quantity_micros) OVER (
      PARTITION BY sri.sale_item_id ORDER BY sri.created_at, sri.id
      ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    ), 0) AS previous_quantity
  FROM sale_return_items sri
  INNER JOIN sale_items si
    ON si.business_id = sri.business_id
   AND si.store_id = sri.store_id
   AND si.id = sri.sale_item_id
),
allocated AS (
  SELECT id,
    CASE
      WHEN cumulative_quantity >= original_quantity THEN
        original_tax - CAST((original_tax * previous_quantity + original_quantity / 2) / original_quantity AS INTEGER)
      ELSE
        CAST((original_tax * cumulative_quantity + original_quantity / 2) / original_quantity AS INTEGER)
        - CAST((original_tax * previous_quantity + original_quantity / 2) / original_quantity AS INTEGER)
    END AS tax_minor
  FROM ordered
)
UPDATE sale_return_items
SET tax_minor = (SELECT allocated.tax_minor FROM allocated WHERE allocated.id = sale_return_items.id);

CREATE TRIGGER sale_return_items_no_update BEFORE UPDATE ON sale_return_items BEGIN SELECT RAISE(ABORT,'sale return items are immutable'); END;
