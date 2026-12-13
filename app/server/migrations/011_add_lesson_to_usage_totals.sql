-- down: ALTER TABLE usage_totals DROP COLUMN lesson;
ALTER TABLE usage_totals ADD COLUMN lesson INT UNSIGNED NOT NULL DEFAULT 0 AFTER vision;
