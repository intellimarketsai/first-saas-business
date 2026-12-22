CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE membership_status AS ENUM ('invited', 'active', 'suspended', 'removed');
CREATE TYPE store_access_mode AS ENUM ('all_stores', 'selected_stores');

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email varchar(320) NOT NULL,
  password_hash text NOT NULL,
  display_name varchar(160) NOT NULL,
  email_verified_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email));

CREATE TABLE businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(180) NOT NULL,
  slug varchar(80) NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  currency_code char(3) NOT NULL DEFAULT 'INR',
  time_zone varchar(80) NOT NULL DEFAULT 'Asia/Kolkata',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT businesses_id_created_by_unique UNIQUE (id, created_by_user_id)
);
CREATE UNIQUE INDEX businesses_slug_unique ON businesses (slug);

CREATE TABLE stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  code varchar(40) NOT NULL,
  name varchar(180) NOT NULL,
  address_line_1 varchar(180),
  address_line_2 varchar(180),
  city varchar(100),
  state varchar(100),
  postal_code varchar(20),
  country_code char(2) NOT NULL DEFAULT 'IN',
  time_zone varchar(80) NOT NULL DEFAULT 'Asia/Kolkata',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stores_business_id_unique UNIQUE (business_id, id),
  CONSTRAINT stores_business_code_unique UNIQUE (business_id, code)
);
CREATE INDEX stores_business_active_idx ON stores (business_id, is_active);

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key varchar(80) NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  description text,
  is_system boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key varchar(100) NOT NULL UNIQUE,
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE role_permissions (
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE INDEX role_permissions_permission_idx ON role_permissions (permission_id);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  status membership_status NOT NULL DEFAULT 'invited',
  store_access_mode store_access_mode NOT NULL DEFAULT 'selected_stores',
  invited_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT memberships_business_user_unique UNIQUE (business_id, user_id),
  CONSTRAINT memberships_business_id_unique UNIQUE (business_id, id)
);
CREATE INDEX memberships_user_status_idx ON memberships (user_id, status);
CREATE INDEX memberships_business_status_idx ON memberships (business_id, status);

CREATE TABLE membership_store_access (
  business_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  store_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (membership_id, store_id),
  CONSTRAINT membership_store_access_membership_fk
    FOREIGN KEY (business_id, membership_id)
    REFERENCES memberships (business_id, id) ON DELETE CASCADE,
  CONSTRAINT membership_store_access_store_fk
    FOREIGN KEY (business_id, store_id)
    REFERENCES stores (business_id, id) ON DELETE CASCADE
);
CREATE INDEX membership_store_access_business_idx ON membership_store_access (business_id);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action varchar(120) NOT NULL,
  entity_type varchar(100) NOT NULL,
  entity_id varchar(120),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id varchar(120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_business_created_idx ON audit_events (business_id, created_at);
CREATE INDEX audit_events_actor_created_idx ON audit_events (actor_user_id, created_at);

INSERT INTO roles (key, name, description) VALUES
  ('owner', 'Owner', 'Full business ownership and billing authority'),
  ('admin', 'Business admin', 'Business administration within granted permissions'),
  ('manager', 'Store manager', 'Operational management for assigned stores'),
  ('cashier', 'Cashier', 'Point-of-sale operations'),
  ('inventory', 'Inventory staff', 'Stock and purchasing operations')
ON CONFLICT (key) DO NOTHING;

INSERT INTO permissions (key, description) VALUES
  ('business.manage', 'Manage business profile and settings'),
  ('stores.manage', 'Create and manage business stores'),
  ('members.manage', 'Invite members and manage roles and store access'),
  ('billing.manage', 'Manage subscription and billing settings'),
  ('products.read', 'View the product catalogue'),
  ('products.write', 'Create and update products'),
  ('pos.sell', 'Create point-of-sale transactions'),
  ('pos.refund', 'Process returns and refunds'),
  ('inventory.read', 'View stock levels and movements'),
  ('inventory.write', 'Record stock adjustments and receipts'),
  ('purchasing.manage', 'Manage suppliers and purchase orders'),
  ('reports.read', 'View business and store reports')
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE
  r.key = 'owner'
  OR (r.key = 'admin' AND p.key <> 'billing.manage')
  OR (r.key = 'manager' AND p.key IN (
    'products.read', 'products.write', 'pos.sell', 'pos.refund',
    'inventory.read', 'inventory.write', 'purchasing.manage', 'reports.read'
  ))
  OR (r.key = 'cashier' AND p.key IN ('products.read', 'pos.sell'))
  OR (r.key = 'inventory' AND p.key IN (
    'products.read', 'inventory.read', 'inventory.write', 'purchasing.manage'
  ))
ON CONFLICT DO NOTHING;
