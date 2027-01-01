-- A code that only a server of this name can use. Null: any server.
ALTER TABLE join_codes ADD COLUMN environment text;
