CREATE TABLE store_operating_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  is_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_closed IN (0,1)),
  opens_at TEXT,
  closes_at TEXT,
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT store_operating_schedules_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE CASCADE,
  CONSTRAINT store_operating_schedules_hours_check CHECK (
    (is_closed = 1 AND opens_at IS NULL AND closes_at IS NULL) OR
    (is_closed = 0 AND opens_at IS NOT NULL AND closes_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX store_operating_schedules_business_store_day_unique
  ON store_operating_schedules (business_id, store_id, day_of_week);
