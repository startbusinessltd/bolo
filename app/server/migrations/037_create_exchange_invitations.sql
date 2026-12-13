-- Human Language Exchange (contract 3.5): invitations. The generated column open_pair + its unique key allow ONE open (pending or ready) invitation per pair.
-- down: DROP TABLE exchange_invitations;
CREATE TABLE exchange_invitations (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  a_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                        -- the person who invites
  b_mobile      VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status        VARCHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'pending',      -- pending | ready | declined | expired | cancelled | started | completed | failed
  a_accepted_at DATETIME(3) NULL,                               -- set when created (inviting = accepting)
  b_accepted_at DATETIME(3) NULL,
  a_joined_at   DATETIME(3) NULL,
  b_joined_at   DATETIME(3) NULL,
  topic_code    VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  lang_pair     JSON NOT NULL,                                  -- { aTeaches, bTeaches } snapshot
  match_reasons JSON NOT NULL,                                  -- reason codes shown to both
  call_id       VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  expires_at    DATETIME(3) NOT NULL,                           -- pending: 24 h; ready: join window 10 min (set when both accepted)
  created_at    DATETIME(3) NOT NULL,
  updated_at    DATETIME(3) NOT NULL,
  open_pair     VARCHAR(70) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status IN ('pending','ready'), CONCAT(LEAST(a_mobile,b_mobile),'-',GREATEST(a_mobile,b_mobile)), NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY ux_open_pair (open_pair),
  KEY ix_inv_b (b_mobile, status, expires_at),
  KEY ix_inv_a (a_mobile, status, created_at),
  KEY ix_inv_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
