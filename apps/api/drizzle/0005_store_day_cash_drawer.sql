CREATE TABLE store_day_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opened_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  opened_at INTEGER NOT NULL,
  opening_cash_minor INTEGER NOT NULL CHECK (opening_cash_minor >= 0),
  open_idempotency_key TEXT NOT NULL,
  closed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  closed_at INTEGER,
  closing_cash_counted_minor INTEGER CHECK (closing_cash_counted_minor >= 0),
  expected_cash_minor INTEGER CHECK (expected_cash_minor >= 0),
  variance_minor INTEGER,
  close_idempotency_key TEXT,
  note TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT store_day_sessions_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT store_day_sessions_business_store_id_unique UNIQUE (business_id, store_id, id),
  CONSTRAINT store_day_sessions_store_fk FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX store_day_sessions_store_date_unique ON store_day_sessions (business_id, store_id, business_date);
CREATE UNIQUE INDEX store_day_sessions_open_idempotency_unique ON store_day_sessions (business_id, open_idempotency_key);
CREATE UNIQUE INDEX store_day_sessions_close_idempotency_unique ON store_day_sessions (business_id, close_idempotency_key);
CREATE INDEX store_day_sessions_store_status_idx ON store_day_sessions (business_id, store_id, status);

CREATE TABLE cash_drawer_events (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('opening_float','cash_sale','cash_refund','cash_in','cash_out','cash_drop','cash_payout')),
  amount_delta_minor INTEGER NOT NULL CHECK (amount_delta_minor <> 0),
  idempotency_key TEXT NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT cash_drawer_events_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT cash_drawer_events_session_fk FOREIGN KEY (business_id, store_id, session_id)
    REFERENCES store_day_sessions (business_id, store_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX cash_drawer_events_idempotency_unique ON cash_drawer_events (business_id, idempotency_key);
CREATE INDEX cash_drawer_events_session_created_idx ON cash_drawer_events (business_id, store_id, session_id, created_at);

CREATE TRIGGER cash_drawer_events_no_update
BEFORE UPDATE ON cash_drawer_events
BEGIN
  SELECT RAISE(ABORT, 'cash drawer events are immutable');
END;
CREATE TRIGGER cash_drawer_events_no_delete
BEFORE DELETE ON cash_drawer_events
BEGIN
  SELECT RAISE(ABORT, 'cash drawer events are immutable');
END;
CREATE TRIGGER store_day_sessions_no_delete
BEFORE DELETE ON store_day_sessions
BEGIN
  SELECT RAISE(ABORT, 'store day sessions cannot be deleted');
END;
CREATE TRIGGER store_day_sessions_closed_no_update
BEFORE UPDATE ON store_day_sessions
WHEN OLD.status = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'closed store day sessions are immutable');
END;
