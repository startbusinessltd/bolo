# Decision Records (ADRs)

One short file per important decision: the question, the options, the pick, why, and how to undo it. Template: `docs/templates/DECISION-RECORD.md`. Name files `ADR-NNN-short-name.md` and never delete one; if a decision changes, add a new record and mark the old one "Replaced".

| ID | Decision | Date | Status | Feature |
|---|---|---|---|---|
| [ADR-001](ADR-001-database-mysql.md) | The real database is MySQL 8 (InnoDB, utf8mb4), MariaDB 10.6+ kept as a compatible fallback | 2026-12-03 | Accepted (owner decision) | [FEAT-002](../features/FEAT-002-mysql-database.md) |
