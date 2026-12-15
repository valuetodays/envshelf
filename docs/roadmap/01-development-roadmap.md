# Development roadmap

| Phase | Deliverable | Gate |
| --- | --- | --- |
| 00 | Product decisions, design proposals, tests, AGENTS.md | AC00 |
| 01 | [Go/Vue foundation, config, SQLite migrations, crypto/key verifier, embedded UI and build](../tasks/phase-01-infrastructure.md) | AC01 |
| 02 | [Startup account initialization, auth, users and recovery](../tasks/phase-02-user-management.md) | AC02 |
| 03 | [Folder/collection/variable workflows, encryption and UI](../tasks/phase-03-core-collections.md) | AC03 |
| 04 | [Import/export, access token grants, global IP whitelist and parser compatibility](../tasks/phase-04-dotenv-tokens-security.md) | AC04 |
| 05 | Audit, CLI backup/restore and operational tests | AC05 |
| 06 | UI accessibility, i18n and interaction polish | AC06 |
| 07 | Security, regression, resource and platform acceptance | AC07 |
| 08 | Documentation and v0.1.0 release packaging | AC08 |

Phase 00 is documentation only. Design details remain proposals unless confirmed or explicitly delegated. Before each phase, resolve blockers relevant to that phase, pin versions, and record task scope and acceptance criteria in docs/tasks/phase-XX-*.md. The approved task document is the implementation and review baseline; changes require owner approval. Implement, run tests, report results and commit; owner verifies. Stop before next phase until authorized.

Audit hooks should be designed and included alongside earlier mutations rather than retrofitted after sensitive actions exist; Phase 05 completes log UI, coverage and backup/restore.

First release focuses on core use, not enterprise extensions. Avoid adding dependencies or features solely to anticipate future growth.
