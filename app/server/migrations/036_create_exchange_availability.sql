-- Human Language Exchange (contract 3.5): weekly time slots (India time) in which a person is usually free.
-- down: DROP TABLE exchange_availability;
CREATE TABLE exchange_availability (
  mobile    VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  dow       TINYINT UNSIGNED NOT NULL,                          -- 0 = Monday .. 6 = Sunday (IST)
  start_min SMALLINT UNSIGNED NOT NULL,                         -- minutes after midnight IST, multiple of 30
  end_min   SMALLINT UNSIGNED NOT NULL,                         -- > start_min, <= 1440
  PRIMARY KEY (mobile, dow, start_min),
  KEY ix_xavail (dow, start_min, end_min)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
