-- Hardware registry and external integration connection catalogue.
CREATE TABLE hardware_devices (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  store_id TEXT NOT NULL,
  device_type TEXT NOT NULL CHECK (device_type IN ('barcode_scanner','receipt_printer','cash_drawer','weighing_scale','customer_display','payment_terminal','label_printer')),
  name TEXT NOT NULL,
  manufacturer TEXT,
  model TEXT,
  connection_mode TEXT NOT NULL CHECK (connection_mode IN ('keyboard_wedge','browser_print','local_bridge','serial','usb','network','vendor_sdk')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','retired')),
  connection_state TEXT NOT NULL DEFAULT 'unknown' CHECK (connection_state IN ('unknown','online')),
  pairing_token_hash TEXT NOT NULL,
  last_seen_at INTEGER,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT hardware_devices_store_fk FOREIGN KEY (business_id,store_id) REFERENCES stores(business_id,id) ON DELETE CASCADE
);
CREATE INDEX hardware_devices_store_idx ON hardware_devices(business_id,store_id,created_at);
CREATE INDEX hardware_devices_status_idx ON hardware_devices(status,last_seen_at);
CREATE TABLE integration_connections (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  provider_key TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('payments','accounting','ecommerce','logistics','messaging','other')),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'configuration_required' CHECK (status IN ('configuration_required','disabled')),
  external_account_ref TEXT,
  settings TEXT NOT NULL DEFAULT '{}',
  last_sync_at INTEGER,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CONSTRAINT integration_connections_provider_unique UNIQUE (business_id,provider_key)
);
CREATE INDEX integration_connections_business_category_idx ON integration_connections(business_id,category,status);
INSERT INTO permissions (id,key,description) VALUES ('10000000-0000-4000-8000-000000000013','integrations.manage','Register store hardware and manage external integration configuration');
INSERT INTO role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE p.key='integrations.manage' AND r.key IN ('owner','admin','manager');
