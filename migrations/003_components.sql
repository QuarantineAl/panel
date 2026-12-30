-- The panel's own app on GitHub. It may start workflows, and cannot write.
CREATE TABLE github (
  only_one boolean PRIMARY KEY DEFAULT true CHECK (only_one),
  organization text NOT NULL,
  app_id bigint NOT NULL,
  slug text NOT NULL,
  private_key text NOT NULL,     -- sealed by lib/vault.ts
  installation_id bigint,        -- null: created, and not installed yet
  repository text                -- owner/name
);
CREATE TABLE github_states (
  state_hash text PRIMARY KEY,
  admin text NOT NULL,
  organization text NOT NULL,
  expires_at timestamptz NOT NULL
);

-- One row for each change of a component. How it goes is on GitHub; here is
-- what the panel needs to find it again.
CREATE TABLE component_changes (
  id uuid PRIMARY KEY,
  server_id uuid NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  app text NOT NULL,
  action text NOT NULL CHECK (action IN ('on', 'off', 'version')),
  version text NOT NULL,
  was_on boolean NOT NULL,       -- to undo it
  was_version text NOT NULL,
  asked_at timestamptz NOT NULL,
  run_id bigint,
  attempt integer NOT NULL DEFAULT 1, -- GitHub counts them too
  result text,                   -- null: still going; done, or why not
  failed_step text,
  finished_at timestamptz
);
CREATE UNIQUE INDEX component_changes_one_at_a_time ON component_changes (server_id) WHERE result IS NULL;
CREATE INDEX component_changes_newest ON component_changes (server_id, asked_at DESC);
