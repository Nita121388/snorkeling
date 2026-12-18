-- Human approval gate for agent-created Common Text cards (INBOX #18).
--
-- pendingreview: 0 (default/NULL) = a formal card; 1 = created by `wsh data create` and awaiting
-- human approval in the UI. The agent patch schema (common_text.update) cannot touch this
-- column, so an external agent can never turn its own pending card into a formal one: only the
-- renderer's whole-array settings write (the user's own session) can flip it to 0.
-- Nullable-not-DEFAULT keeps the upgrade write-free like 000013; the read path treats NULL as 0.
ALTER TABLE db_common_text ADD COLUMN pendingreview int;
