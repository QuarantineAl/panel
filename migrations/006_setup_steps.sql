-- A new server's mail server goes to git too.
ALTER TABLE component_changes DROP CONSTRAINT component_changes_action_check;
ALTER TABLE component_changes ADD CONSTRAINT component_changes_action_check
  CHECK (action IN ('on', 'off', 'version', 'set', 'secret', 'secret-undo', 'machine-add', 'first-save', 'email'));

-- Steps of a first setup that someone put off.
CREATE TABLE setup_steps (
  server_id uuid NOT NULL REFERENCES servers (id) ON DELETE CASCADE,
  step text NOT NULL CHECK (step IN ('email', 'backups', 'apps', 'server')),
  set_aside_by text NOT NULL,
  at timestamptz NOT NULL,
  PRIMARY KEY (server_id, step)
);
