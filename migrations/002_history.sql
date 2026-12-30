-- One row for each change someone asked for, besides what was there already.
ALTER TABLE audit_log
  ADD COLUMN operation_id uuid UNIQUE,  -- the change's id, the same on the server
  ADD COLUMN actor_email text,          -- as it was then
  ADD COLUMN target text,               -- the email of the person changed
  ADD COLUMN result text,               -- done, unconfirmed, or why it was refused; null: still waiting
  ADD COLUMN finished_at timestamptz;
CREATE INDEX audit_log_at ON audit_log (at);
ALTER TABLE join_codes ADD COLUMN created_by_email text;
