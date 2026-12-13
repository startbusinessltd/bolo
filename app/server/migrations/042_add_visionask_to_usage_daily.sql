-- down: ALTER TABLE usage_daily DROP COLUMN visionask;
ALTER TABLE usage_daily ADD COLUMN visionask INT UNSIGNED NOT NULL DEFAULT 0 AFTER lesson;
