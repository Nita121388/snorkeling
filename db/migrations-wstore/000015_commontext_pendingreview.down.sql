-- Re-adding the column later treats every card as approved, which is the pre-gate status quo.
ALTER TABLE db_common_text DROP COLUMN pendingreview;
