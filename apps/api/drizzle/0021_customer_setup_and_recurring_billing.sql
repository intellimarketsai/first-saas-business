ALTER TABLE businesses ADD COLUMN business_type TEXT;
ALTER TABLE businesses ADD COLUMN legal_name TEXT;
ALTER TABLE businesses ADD COLUMN phone TEXT;
ALTER TABLE businesses ADD COLUMN email TEXT;
ALTER TABLE businesses ADD COLUMN gstin TEXT;

CREATE TABLE business_setup_progress (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  completed_at INTEGER,
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (business_id, step_key)
);
CREATE INDEX business_setup_progress_business_idx ON business_setup_progress(business_id, updated_at);

ALTER TABLE business_subscriptions ADD COLUMN provider TEXT;
ALTER TABLE business_subscriptions ADD COLUMN provider_subscription_id TEXT;
ALTER TABLE business_subscriptions ADD COLUMN provider_plan_id TEXT;
ALTER TABLE business_subscriptions ADD COLUMN provider_plan_code TEXT;
ALTER TABLE business_subscriptions ADD COLUMN grace_period_ends_at INTEGER;
CREATE UNIQUE INDEX business_subscriptions_provider_subscription_unique
  ON business_subscriptions(provider, provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;

CREATE TABLE subscription_webhook_events (
  id TEXT PRIMARY KEY NOT NULL,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received','processed','failed')),
  processing_error TEXT,
  received_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  processed_at INTEGER,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX subscription_webhook_events_status_idx
  ON subscription_webhook_events(processing_status, received_at);
ALTER TABLE business_subscriptions ADD COLUMN provider_status TEXT;
