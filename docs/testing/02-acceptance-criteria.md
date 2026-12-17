# Acceptance criteria

For AC01 use every [Phase 01 task criterion](../tasks/phase-01-infrastructure.md) and the [verification matrix](phase-01-report.md). The owner accepted Phase 01 and authorized Phase 02. For AC02, review all 14 [Phase 02 criteria](../tasks/phase-02-user-management.md) against the [verification report](phase-02-report.md). The owner accepted Phase 02 on 2026-12-15. For AC03, use all 14 [Phase 03 task criteria](../tasks/phase-03-core-collections.md) and the [verification report](phase-03-report.md). The owner accepted Phase 03 on 2026-12-15 based on engineering and independent verification evidence. P04.01–07 are accepted; P04.08 dedicated resource work is deferred to Phase 07 by owner decision. AC04 uses the [Phase 04 task](../tasks/phase-04-dotenv-tokens-security.md) and [120 specialist + 7 RT verification matrix](phase-04-acceptance-matrix.md); IP01–IP18 and prior increment evidence are accepted; AC04 remains open pending final evidence and resource judgment. The owner approved feature-first sequencing, not a waiver.

| ID | Gate |
| --- | --- |
| AC00 | D01–D10 accurately documented, design/test/roadmap linked, owner reviews draft and approves next phase; no business code. |
| AC01 | Single process runs with embedded UI and SQLite; startup key checks and migrations verified; no external services. |
| AC02 | Startup account initialization, login/session and ordinary user lifecycle work; all protected user rules and recovery tested. |
| AC03 | Flat folders/collections and variable CRUD work; masked list has no plaintext; copy/reveal and encryption round-trip tested. |
| AC04 | Three transactional import modes and preview; stable ID single export; token scope/lifecycle and global runtime IP whitelist tests; real consumer compatibility corpus with explicit failures; independent owner acceptance. |
| AC05 | Activity logs omit sensitive data; consistent backup and offline restore tested including failure cases. |
| AC06 | English UI, i18n keys, keyboard-accessible controls, usable loading/error/empty states. |
| AC07 | Security/regression, packaging and performance evidence reviewed; provisional goals measured or variance documented and approved. |
| AC08 | Reproducible release artifacts, deployment/upgrade/backup/recovery documentation and MIT license. |

No phase is accepted merely because code was written. Record commit, actual test outputs, known limitations and owner approval in PROGRESS.md. Do not claim unsupported platforms or parsers. For release, no known unresolved critical security flaw, no silent data corruption, and any unsupported compatibility cases clearly documented.
