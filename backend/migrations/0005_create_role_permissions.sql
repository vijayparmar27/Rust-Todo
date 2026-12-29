CREATE TABLE IF NOT EXISTS role_permissions (
    role_id UUID NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
    module TEXT NOT NULL CHECK (module IN ('tasks', 'users', 'roles')),
    can_read BOOLEAN NOT NULL DEFAULT FALSE,
    can_write BOOLEAN NOT NULL DEFAULT FALSE,
    can_delete BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (role_id, module)
);

-- Seed system 'admin' with full read/write/delete across all modules
INSERT INTO role_permissions (role_id, module, can_read, can_write, can_delete)
SELECT r.id, m.module, TRUE, TRUE, TRUE
FROM roles r
CROSS JOIN (VALUES ('tasks'), ('users'), ('roles')) AS m(module)
WHERE r.slug = 'admin'
ON CONFLICT (role_id, module) DO NOTHING;

-- Seed system 'staff' with no admin-module CRUD (still accesses GET /tasks/view-my-tasks)
INSERT INTO role_permissions (role_id, module, can_read, can_write, can_delete)
SELECT r.id, m.module, FALSE, FALSE, FALSE
FROM roles r
CROSS JOIN (VALUES ('tasks'), ('users'), ('roles')) AS m(module)
WHERE r.slug = 'staff'
ON CONFLICT (role_id, module) DO NOTHING;

-- Backfill any existing custom roles created before this migration
INSERT INTO role_permissions (role_id, module, can_read, can_write, can_delete)
SELECT r.id, m.module, r.can_manage_workspace, r.can_manage_workspace, r.can_manage_workspace
FROM roles r
CROSS JOIN (VALUES ('tasks'), ('users'), ('roles')) AS m(module)
ON CONFLICT (role_id, module) DO NOTHING;
