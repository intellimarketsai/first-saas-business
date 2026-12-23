CREATE TABLE expenses (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  expense_number TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','upi','card','bank_transfer','other')),
  reference TEXT,
  recorded_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  incurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT expenses_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT expenses_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT expenses_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX expenses_number_unique ON expenses (business_id, store_id, expense_number);
CREATE UNIQUE INDEX expenses_idempotency_unique ON expenses (business_id, idempotency_key);
CREATE INDEX expenses_store_created_idx ON expenses (business_id, store_id, created_at);

CREATE TRIGGER expenses_no_update
BEFORE UPDATE ON expenses
BEGIN
  SELECT RAISE(ABORT, 'expenses are immutable');
END;
CREATE TRIGGER expenses_no_delete
BEFORE DELETE ON expenses
BEGIN
  SELECT RAISE(ABORT, 'expenses are immutable');
END;
