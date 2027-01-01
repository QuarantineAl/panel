-- A server gets an app of its own on GitHub too. Its key goes to that server.
-- Null: the panel's app.
ALTER TABLE github_states ADD COLUMN server_id uuid REFERENCES servers (id) ON DELETE CASCADE;

-- A new server's own files go to git once.
ALTER TABLE component_changes DROP CONSTRAINT component_changes_action_check;
ALTER TABLE component_changes ADD CONSTRAINT component_changes_action_check
  CHECK (action IN ('on', 'off', 'version', 'set', 'secret', 'secret-undo', 'machine-add', 'first-save'));
