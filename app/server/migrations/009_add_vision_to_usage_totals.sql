-- down: ALTER TABLE usage_totals DROP COLUMN vision;
ALTER TABLE usage_totals ADD COLUMN vision INT UNSIGNED NOT NULL DEFAULT 0 AFTER other;
