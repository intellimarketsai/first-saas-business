-- SaaS subscription catalogue, lifecycle, plan requests and billing records.
CREATE TABLE saas_plans (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  billing_mode TEXT NOT NULL CHECK (billing_mode IN ('free','contact_sales')),
  monthly_price_minor INTEGER CHECK (monthly_price_minor IS NULL OR monthly_price_minor >= 0),
  currency_code TEXT NOT NULL DEFAULT 'INR',
  trial_days INTEGER NOT NULL DEFAULT 0 CHECK (trial_days >= 0),
  max_stores INTEGER CHECK (max_stores IS NULL OR max_stores >= 0),
  max_users INTEGER CHECK (max_users IS NULL OR max_users >= 0),
  max_products INTEGER CHECK (max_products IS NULL OR max_products >= 0),
  feature_flags TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE TABLE business_subscriptions (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES saas_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('trialing','active','past_due','canceled','expired')),
  starts_at INTEGER NOT NULL,
  current_period_start INTEGER,
  current_period_end INTEGER,
  trial_started_at INTEGER,
  trial_ends_at INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0,1)),
  canceled_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (business_id,id)
);
CREATE INDEX business_subscriptions_status_idx ON business_subscriptions(status,current_period_end);
CREATE TABLE subscription_plan_requests (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  requested_plan_id TEXT NOT NULL REFERENCES saas_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled')) DEFAULT 'pending',
  message TEXT,
  requested_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX subscription_plan_requests_business_status_idx ON subscription_plan_requests(business_id,status,created_at);
CREATE TABLE subscription_invoices (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  subscription_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','open','paid','void','uncollectible')) DEFAULT 'draft',
  currency_code TEXT NOT NULL DEFAULT 'INR',
  subtotal_minor INTEGER NOT NULL CHECK (subtotal_minor >= 0),
  tax_minor INTEGER NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  total_minor INTEGER NOT NULL CHECK (total_minor >= 0),
  amount_paid_minor INTEGER NOT NULL DEFAULT 0 CHECK (amount_paid_minor >= 0 AND amount_paid_minor <= total_minor),
  period_start INTEGER,
  period_end INTEGER,
  due_at INTEGER,
  paid_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (business_id,invoice_number),
  FOREIGN KEY (business_id,subscription_id) REFERENCES business_subscriptions(business_id,id) ON DELETE RESTRICT
);
CREATE INDEX subscription_invoices_business_created_idx ON subscription_invoices(business_id,created_at);
CREATE TABLE subscription_payments (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_payment_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','succeeded','failed','refunded')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency_code TEXT NOT NULL DEFAULT 'INR',
  idempotency_key TEXT NOT NULL,
  reference TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  UNIQUE (business_id,id),
  UNIQUE (business_id,idempotency_key),
  UNIQUE (provider,provider_payment_id),
  FOREIGN KEY (business_id,invoice_id) REFERENCES subscription_invoices(business_id,id) ON DELETE RESTRICT
);
CREATE INDEX subscription_payments_invoice_idx ON subscription_payments(business_id,invoice_id,created_at);

INSERT INTO saas_plans (id,code,name,description,billing_mode,monthly_price_minor,currency_code,trial_days,max_stores,max_users,max_products,feature_flags,sort_order)
VALUES
('plan_starter','starter','Starter','Core retail operations for a single-store business.','free',0,'INR',0,1,5,2000,'["pos","inventory","purchasing","sales","reports"]',10),
('plan_growth','growth','Growth','Multi-store operations, advanced team capacity and AI business intelligence.','contact_sales',NULL,'INR',14,5,25,20000,'["pos","inventory","purchasing","sales","reports","accounting","ai_agents","multi_store"]',20),
('plan_scale','scale','Scale','Higher-volume operations with expanded limits and platform support.','contact_sales',NULL,'INR',14,NULL,NULL,NULL,'["pos","inventory","purchasing","sales","reports","accounting","ai_agents","multi_store","priority_support"]',30);

INSERT INTO business_subscriptions (id,business_id,plan_id,status,starts_at)
SELECT 'sub_' || lower(hex(randomblob(16))), b.id, 'plan_starter','active',unixepoch() * 1000 FROM businesses b
WHERE NOT EXISTS (SELECT 1 FROM business_subscriptions s WHERE s.business_id=b.id);

INSERT INTO permissions (id,key,description)
VALUES ('permission_billing_manage','billing.manage','View and manage the business subscription and billing requests.')
ON CONFLICT(key) DO NOTHING;
INSERT INTO role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM roles r JOIN permissions p ON p.key='billing.manage'
WHERE r.key IN ('owner','admin')
ON CONFLICT(role_id,permission_id) DO NOTHING;
