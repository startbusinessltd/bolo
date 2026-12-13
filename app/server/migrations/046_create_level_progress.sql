-- Level plans (docs/features/level-progression-CONTRACT.md): where an enrollment stands, one row per level (5 lesson days). Written on the first read
-- of the levels when LEVELS_ON=1. No learner text. Deleted with the enrollment / account like the other learner tables.
-- down: DROP TABLE level_progress;
CREATE TABLE level_progress (
  enrollment_id BIGINT UNSIGNED NOT NULL,
  level_no      TINYINT UNSIGNED NOT NULL,
  status        ENUM('locked','current','passed') CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'locked',
  attempts      TINYINT UNSIGNED NOT NULL DEFAULT 0,            -- scored checkpoint attempts
  best_score    TINYINT UNSIGNED NULL,                          -- best overall of the checkpoint; NULL = none (also for a migrated level)
  last_scores   JSON NULL,
  revision      JSON NULL,                                      -- after a failed checkpoint: weak units and skills, review items, tutor talk
  source        ENUM('earned','migrated') CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'earned',
  passed_at     DATETIME(3) NULL,
  updated_at    DATETIME(3) NOT NULL,
  PRIMARY KEY (enrollment_id, level_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
