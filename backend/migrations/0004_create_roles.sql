CREATE TABLE IF NOT EXISTS roles (
    id UUID PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9_]{1,39}$'),
    name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
    description TEXT NOT NULL DEFAULT '',
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    can_manage_workspace BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO roles (id, slug, name, description, is_system, can_manage_workspace)
VALUES
    (
        '00000000-0000-0000-0000-000000000001',
        'admin',
        'Admin',
        'Full access to create/assign tasks, manage members, and manage roles.',
        TRUE,
        TRUE
    ),
    (
        '00000000-0000-0000-0000-000000000002',
        'staff',
        'Staff',
        'Can view and work on assigned tasks only.',
        TRUE,
        FALSE
    )
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_users_role_slug'
    ) THEN
        ALTER TABLE users
            ADD CONSTRAINT fk_users_role_slug
            FOREIGN KEY (role) REFERENCES roles (slug)
            ON UPDATE CASCADE ON DELETE RESTRICT;
    END IF;
END $$;
