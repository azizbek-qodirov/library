-- Passwords and tokens are separate from borrower projections and never appear in catalog JSON.
CREATE TABLE reader_accounts (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email text NOT NULL UNIQUE,
    password_hash text,
    failed_attempts integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    password_set_at timestamptz
);
CREATE TABLE reader_setup_tokens (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES reader_accounts(user_id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE INDEX reader_setup_user_idx ON reader_setup_tokens(user_id);
CREATE TABLE reader_sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES reader_accounts(user_id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL DEFAULT now() + interval '12 hours'
);
CREATE INDEX reader_session_user_idx ON reader_sessions(user_id);

-- Preserve legacy borrower records, including any existing duplicate emails.
-- Prevent new duplicates and revoke access when a librarian changes the email.
CREATE FUNCTION protect_reader_email() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE normalized text := lower(btrim(coalesce(NEW.email, '')));
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF normalized = lower(btrim(coalesce(OLD.email, ''))) THEN RETURN NEW; END IF;
    END IF;
    IF normalized <> '' THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(normalized, 0));
        IF EXISTS (SELECT 1 FROM users WHERE lower(btrim(email)) = normalized AND id <> NEW.id) THEN
            RAISE EXCEPTION 'A borrower with this email already exists' USING ERRCODE = '23505';
        END IF;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        DELETE FROM reader_accounts WHERE user_id = NEW.id;
    END IF;
    NEW.email := normalized;
    RETURN NEW;
END;
$$;
CREATE TRIGGER users_reader_email BEFORE INSERT OR UPDATE OF email ON users
FOR EACH ROW EXECUTE FUNCTION protect_reader_email();
