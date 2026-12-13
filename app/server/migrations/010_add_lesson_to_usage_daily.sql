-- down: ALTER TABLE usage_daily DROP COLUMN lesson;
ALTER TABLE usage_daily ADD COLUMN lesson INT UNSIGNED NOT NULL DEFAULT 0 AFTER vision;
