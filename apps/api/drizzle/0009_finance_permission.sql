INSERT INTO permissions (id, key, description)
VALUES ('10000000-0000-4000-8000-000000000015', 'finance.manage', 'Record and review store financial transactions and expenses');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE p.key = 'finance.manage' AND r.key IN ('owner', 'admin', 'manager');
