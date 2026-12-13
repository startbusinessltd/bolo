-- Human Language Exchange (contract 3.5): the history of one case (opened, notes, actions, appeal, status changes).
-- down: DROP TABLE exchange_case_events;
CREATE TABLE exchange_case_events (
  id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_id  BIGINT UNSIGNED NOT NULL,
  at       DATETIME(3) NOT NULL,
  kind     VARCHAR(14) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                             -- opened | note | action | appeal | status | warning_sent
  actor    VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,                             -- system | admin | learner
  detail   JSON NULL,
  PRIMARY KEY (id),
  KEY ix_cevent_case (case_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
