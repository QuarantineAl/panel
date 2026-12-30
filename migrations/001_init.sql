CREATE TABLE servers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  environment text NOT NULL,
  domain text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  joined_at timestamptz NOT NULL,
  last_seen_at timestamptz,      -- the agent last called, whatever it said
  reported_at timestamptz,       -- last_report arrived
  last_report jsonb,
  runner_last_up jsonb NOT NULL DEFAULT '{}', -- container: when it was last up
  problem text CHECK (problem IN ('unreadable', 'unavailable')),
  revoked_at timestamptz,
  UNIQUE (environment, domain)
);

CREATE TABLE join_codes (
  code_hash text PRIMARY KEY,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE component_states (
  server_id uuid NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  component text NOT NULL,
  state text NOT NULL,
  since timestamptz,             -- null: we did not see it change
  PRIMARY KEY (server_id, component)
);

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL,
  actor text NOT NULL,
  action text NOT NULL,
  server_id uuid,
  detail jsonb NOT NULL DEFAULT '{}'
);
