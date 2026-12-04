-- FEAT-002 M4 (brought forward): the saved learner document, one per account (replaces userdata.json in mysql mode).
-- A save is ONE atomic statement: UPDATE user_data SET ... WHERE mobile = ? AND rev = ?; 0 rows changed = conflict (409).
-- The first save is an INSERT; a duplicate key there is a conflict too.
-- Keyed by the mobile number for now (as userdata.json is). When the users table arrives (M3) a later migration adds
-- user_id with a foreign key; this file is never edited.
-- The 600 KB cap is checked by the app (MAX_BYTES on the JSON text), not by SQL. max_allowed_packet must be >= 16 MB.
-- data holds the document's JSON text exactly as the app wrote it (MEDIUMTEXT, up to 16 MB): the MySQL JSON type (and a
-- JSON_VALID check) would re-order object keys and refuse text holding half an emoji (a lone surrogate, which a cut at a
-- length limit can leave), and the phone must get back exactly what the JSON file gives today. Only the app writes it,
-- always with JSON.stringify. We never search inside it; if we need to later, add a generated column and index that.
-- data_bytes = size of that text (for the admin and for size checks without reading the document).
-- down: DROP TABLE user_data;
CREATE TABLE user_data (
  mobile     VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  rev        INT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  data       MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  data_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (mobile)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
