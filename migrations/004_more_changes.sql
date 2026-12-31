-- More kinds of changes than on, off and version. What one is about goes into
-- `data`, and what was there before into `before`, to undo it. A secret's
-- value is in neither.
ALTER TABLE component_changes DROP CONSTRAINT component_changes_action_check;
ALTER TABLE component_changes ADD CONSTRAINT component_changes_action_check
  CHECK (action IN ('on', 'off', 'version', 'set', 'secret', 'secret-undo', 'machine-add'));
ALTER TABLE component_changes ADD COLUMN data jsonb NOT NULL DEFAULT '{}';
ALTER TABLE component_changes ADD COLUMN before jsonb NOT NULL DEFAULT '{}';
