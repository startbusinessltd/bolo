-- Smart Camera Vision (PRD 9A): one row per blocked photo. Who, which type, when. Never the photo or anything seen in it.
-- down: DROP TABLE vision_blocks;
CREATE TABLE vision_blocks (
  id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  mobile   VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  category VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,      -- adult | child | violence | person | document
  at       DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY ix_vblock_mobile (mobile, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
