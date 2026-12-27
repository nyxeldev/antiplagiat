-- super_admin oversight: per-login IP/device visibility and a general
-- admin-action audit trail, both surfaced only to super_admin (see
-- docs/decisions.md for the section documenting this pass).
--
-- sessions gains ip_address/user_agent so backend/auth.py's login() can
-- record where a session was created from; both nullable since existing
-- sessions (and any row inserted by test code not passing them) have
-- neither. No CHECK on user_agent's length -- the Python caller truncates
-- before INSERT, matching the existing style elsewhere in this codebase
-- (e.g. admin_api.py's _read_json_body body-size cap) rather than letting
-- a write fail at the DB layer.
ALTER TABLE antiplagiat.sessions ADD COLUMN ip_address text;
ALTER TABLE antiplagiat.sessions ADD COLUMN user_agent text;

-- admin_audit: every admin-panel mutation (role/kafedra/enabled/password-
-- reset/account-creation), who did it, to whom, and when. Append-only,
-- same shape as corpus_excerpt_audit (007_corpus_excerpt_defenses.sql) --
-- the runtime role gets SELECT+INSERT, never UPDATE/DELETE (see
-- backend/manage.py's migrate()). target_id is nullable: account-creation
-- has no pre-existing target to reference.
CREATE TABLE antiplagiat.admin_audit (
    id uuid PRIMARY KEY,
    actor_id uuid NOT NULL REFERENCES antiplagiat.users(id),
    target_id uuid REFERENCES antiplagiat.users(id),
    action text NOT NULL CHECK (btrim(action) <> '' AND length(action) <= 64),
    detail jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_listing ON antiplagiat.admin_audit(created_at DESC, id DESC);
