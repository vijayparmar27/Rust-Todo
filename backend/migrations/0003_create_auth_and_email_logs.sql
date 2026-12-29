CREATE TABLE IF NOT EXISTS two_factor_challenges (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_user_id ON two_factor_challenges (user_id);
CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_expires_at ON two_factor_challenges (expires_at);

CREATE TABLE IF NOT EXISTS email_logs (
    id UUID PRIMARY KEY,
    recipient_email TEXT NOT NULL CHECK (recipient_email = LOWER(recipient_email)),
    subject TEXT NOT NULL,
    challenge_id UUID REFERENCES two_factor_challenges (id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK (status IN ('logged', 'sent', 'failed')),
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_logs_recipient_sent_at ON email_logs (recipient_email, sent_at DESC);
