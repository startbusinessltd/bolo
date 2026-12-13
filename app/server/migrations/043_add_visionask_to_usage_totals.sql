-- down: ALTER TABLE usage_totals DROP COLUMN visionask;
ALTER TABLE usage_totals ADD COLUMN visionask INT UNSIGNED NOT NULL DEFAULT 0 AFTER lesson;
