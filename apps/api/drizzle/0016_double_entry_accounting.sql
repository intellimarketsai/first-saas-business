-- Double-entry general ledger. Amounts are integer paise; entries and lines are append-only.
CREATE TABLE ledger_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset','liability','equity','revenue','expense')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit','credit')),
  is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT ledger_accounts_business_id_unique UNIQUE (business_id,id),
  CONSTRAINT ledger_accounts_business_fk FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX ledger_accounts_business_code_unique ON ledger_accounts(business_id,code);

CREATE TABLE journal_entries (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  entry_number TEXT NOT NULL,
  entry_date TEXT NOT NULL CHECK (length(entry_date)=10 AND entry_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  description TEXT NOT NULL,
  source_type TEXT,
  source_id TEXT,
  reversal_of_id TEXT,
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT journal_entries_business_id_unique UNIQUE (business_id,id),
  CONSTRAINT journal_entries_business_store_id_unique UNIQUE (business_id,store_id,id),
  CONSTRAINT journal_entries_store_fk FOREIGN KEY (business_id,store_id) REFERENCES stores(business_id,id) ON DELETE RESTRICT,
  CONSTRAINT journal_entries_reversal_fk FOREIGN KEY (business_id,store_id,reversal_of_id) REFERENCES journal_entries(business_id,store_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX journal_entries_number_unique ON journal_entries(business_id,store_id,entry_number);
CREATE UNIQUE INDEX journal_entries_idempotency_unique ON journal_entries(business_id,idempotency_key);
CREATE UNIQUE INDEX journal_entries_reversal_unique ON journal_entries(business_id,reversal_of_id);
CREATE INDEX journal_entries_business_date_idx ON journal_entries(business_id,store_id,entry_date);

CREATE TABLE journal_lines (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  journal_entry_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  description TEXT,
  debit_minor INTEGER NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor INTEGER NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT journal_lines_business_id_unique UNIQUE (business_id,id),
  CONSTRAINT journal_lines_entry_fk FOREIGN KEY (business_id,store_id,journal_entry_id) REFERENCES journal_entries(business_id,store_id,id) ON DELETE RESTRICT,
  CONSTRAINT journal_lines_account_fk FOREIGN KEY (business_id,account_id) REFERENCES ledger_accounts(business_id,id) ON DELETE RESTRICT,
  CHECK ((debit_minor > 0 AND credit_minor = 0) OR (credit_minor > 0 AND debit_minor = 0))
);
CREATE INDEX journal_lines_entry_idx ON journal_lines(business_id,store_id,journal_entry_id);
CREATE INDEX journal_lines_account_idx ON journal_lines(business_id,account_id);

CREATE TRIGGER journal_entries_no_update BEFORE UPDATE ON journal_entries BEGIN SELECT RAISE(ABORT,'journal entries are immutable; post a reversal instead'); END;
CREATE TRIGGER journal_entries_no_delete BEFORE DELETE ON journal_entries BEGIN SELECT RAISE(ABORT,'journal entries cannot be deleted'); END;
CREATE TRIGGER journal_lines_no_update BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT,'journal lines are immutable'); END;
CREATE TRIGGER journal_lines_no_delete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT,'journal lines cannot be deleted'); END;
