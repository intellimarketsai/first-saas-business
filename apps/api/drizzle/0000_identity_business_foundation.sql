PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email_verified_at INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email));

CREATE TABLE businesses (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  currency_code TEXT NOT NULL DEFAULT 'INR',
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX businesses_slug_unique ON businesses (slug);

CREATE TABLE stores (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  country_code TEXT NOT NULL DEFAULT 'IN',
  time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT stores_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT stores_business_code_unique UNIQUE (business_id, code)
);
CREATE INDEX stores_business_active_idx ON stores (business_id, is_active);

CREATE TABLE roles (
  id TEXT PRIMARY KEY NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX roles_key_unique ON roles (key);

CREATE TABLE permissions (
  id TEXT PRIMARY KEY NOT NULL,
  key TEXT NOT NULL,
  description TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX permissions_key_unique ON permissions (key);

CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX role_permissions_permission_idx ON role_permissions (permission_id);

CREATE TABLE memberships (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'suspended', 'removed')),
  store_access_mode TEXT NOT NULL DEFAULT 'selected_stores' CHECK (store_access_mode IN ('all_stores', 'selected_stores')),
  invited_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  joined_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT memberships_business_user_unique UNIQUE (business_id, user_id),
  CONSTRAINT memberships_business_id_unique UNIQUE (business_id, id)
);
CREATE INDEX memberships_user_status_idx ON memberships (user_id, status);
CREATE INDEX memberships_business_status_idx ON memberships (business_id, status);

CREATE TABLE membership_store_access (
  business_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  PRIMARY KEY (membership_id, store_id),
  CONSTRAINT membership_store_access_membership_fk
    FOREIGN KEY (business_id, membership_id) REFERENCES memberships (business_id, id) ON DELETE CASCADE,
  CONSTRAINT membership_store_access_store_fk
    FOREIGN KEY (business_id, store_id) REFERENCES stores (business_id, id) ON DELETE CASCADE
);
CREATE INDEX membership_store_access_business_idx ON membership_store_access (business_id);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  request_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX audit_events_business_created_idx ON audit_events (business_id, created_at);
CREATE INDEX audit_events_actor_created_idx ON audit_events (actor_user_id, created_at);

INSERT INTO roles (id, key, name, description) VALUES
  ('00000000-0000-4000-8000-000000000001', 'owner', 'Owner', 'Full business ownership and billing authority'),
  ('00000000-0000-4000-8000-000000000002', 'admin', 'Business admin', 'Business administration within granted permissions'),
  ('00000000-0000-4000-8000-000000000003', 'manager', 'Store manager', 'Operational management for assigned stores'),
  ('00000000-0000-4000-8000-000000000004', 'cashier', 'Cashier', 'Point-of-sale operations'),
  ('00000000-0000-4000-8000-000000000005', 'inventory', 'Inventory staff', 'Stock and purchasing operations');

INSERT INTO permissions (id, key, description) VALUES
  ('10000000-0000-4000-8000-000000000001', 'business.manage', 'Manage business profile and settings'),
  ('10000000-0000-4000-8000-000000000002', 'stores.manage', 'Create and manage business stores'),
  ('10000000-0000-4000-8000-000000000003', 'members.manage', 'Invite members and manage roles and store access'),
  ('10000000-0000-4000-8000-000000000004', 'billing.manage', 'Manage subscription and billing settings'),
  ('10000000-0000-4000-8000-000000000005', 'products.read', 'View the product catalogue'),
  ('10000000-0000-4000-8000-000000000006', 'products.write', 'Create and update products'),
  ('10000000-0000-4000-8000-000000000007', 'pos.sell', 'Create point-of-sale transactions'),
  ('10000000-0000-4000-8000-000000000008', 'pos.refund', 'Process returns and refunds'),
  ('10000000-0000-4000-8000-000000000009', 'inventory.read', 'View stock levels and movements'),
  ('10000000-0000-4000-8000-000000000010', 'inventory.write', 'Record stock adjustments and receipts'),
  ('10000000-0000-4000-8000-000000000011', 'purchasing.manage', 'Manage suppliers and purchase orders'),
  ('10000000-0000-4000-8000-000000000012', 'reports.read', 'View business and store reports');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.key = 'owner'
  OR (r.key = 'admin' AND p.key <> 'billing.manage')
  OR (r.key = 'manager' AND p.key IN ('products.read','products.write','pos.sell','pos.refund','inventory.read','inventory.write','purchasing.manage','reports.read'))
  OR (r.key = 'cashier' AND p.key IN ('products.read','pos.sell'))
  OR (r.key = 'inventory' AND p.key IN ('products.read','inventory.read','inventory.write','purchasing.manage'));
