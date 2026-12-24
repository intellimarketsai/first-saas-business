ALTER TABLE sale_returns ADD COLUMN return_type TEXT NOT NULL DEFAULT 'return' CHECK (return_type IN ('return', 'void'));

CREATE UNIQUE INDEX sale_returns_one_void_per_sale ON sale_returns (business_id, store_id, sale_id) WHERE return_type = 'void';

INSERT INTO permissions (id, key, description) VALUES ('10000000-0000-4000-8000-000000000016', 'pos.void', 'Void a complete sale and reverse its stock and payments');

INSERT INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE p.key = 'pos.void' AND r.key IN ('owner', 'admin', 'manager');
