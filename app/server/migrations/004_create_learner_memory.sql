-- FEAT-022 Part 4: what Kai remembers about each learner (replaces memory.json in mysql mode; store name "memory").
-- One row per account: the facts as the app's JSON text (the same "exact text" rule as user_data, see 003). A few KB at most:
-- up to 60 facts of up to 200 characters. Never read by anything but server/memory.js. Erased with the account.
-- down: DROP TABLE learner_memory;
CREATE TABLE learner_memory (
  mobile     VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  data       MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  PRIMARY KEY (mobile)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
