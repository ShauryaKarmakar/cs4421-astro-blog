-- One-time code that lets a person set a new password without email.
-- Only the SHA-256 hash is stored. NULL means no code has been created yet.
ALTER TABLE users ADD COLUMN recovery_code_hash TEXT;
