-- down: ALTER TABLE usage_daily DROP COLUMN vision;
ALTER TABLE usage_daily ADD COLUMN vision INT UNSIGNED NOT NULL DEFAULT 0 AFTER other;
