# Development roadmap

| Phase | Deliverable | Gate |
| --- | --- | --- |
| 00 | Product decisions, design proposals, tests, AGENTS.md | AC00 |
| 01 | [Go/Vue foundation, config, SQLite migrations, crypto/key verifier, embedded UI and build](../tasks/phase-01-infrastructure.md) | AC01 |
| 02 | [Startup account initialization, auth, users and recovery](../tasks/phase-02-user-management.md) | AC02 |
| 03 | [Folder/collection/variable workflows, encryption and UI](../tasks/phase-03-core-collections.md) | AC03 |
| 04 | [Import/export, access token grants, global IP whitelist and parser compatibility](../tasks/phase-04-dotenv-tokens-security.md) | AC04 |
| 05 | Audit, CLI backup/restore and operational tests | AC05 |
| 06 | [Compact UI, Light/Dark themes, accessibility, i18n and interaction polish](../tasks/phase-06-ui-polish.md) | AC06 |
| 07 | Security, regression, resource and platform acceptance | AC07 |
| 08 | Documentation and v0.1.0 release packaging | AC08 |

Phase 00 is documentation only. Design details remain proposals unless confirmed or explicitly delegated. Before each phase, resolve blockers relevant to that phase, pin versions, and record task scope and acceptance criteria in docs/tasks/phase-XX-*.md. The approved task document is the implementation and review baseline; changes require owner approval. Implement, run tests, report results and commit; owner verifies. Stop before next phase until authorized.

Audit hooks should be designed and included alongside earlier mutations rather than retrofitted after sensitive actions exist; Phase 05 completes log UI, coverage and backup/restore.

First release focuses on core use, not enterprise extensions. Avoid adding dependencies or features solely to anticipate future growth.

## Owner scheduling clarification (2026-12-17)

P04.01–07 accepted. Finish remaining functional scope first (Phase 05, then Phase 06 as separately approved). Defer P04.08 dedicated resource/load/stability work to Phase 07; [confirmed targets](../product/03-product-decisions.md#2026-12-17--feature-first-sequencing-and-provisional-resource-targets). AC04 remains open until evidence and owner acceptance are complete; timing exception only, not a waiver. Routine correctness/security tests continue. No Phase 05 implementation until its task is approved; no release with outstanding gates.

## Phase 05 closure (2026-12-17)

Phase 05 functional and engineering acceptance completed on the merged revision `d86cca2e45c684b8cc13327593ac836ce4616b4b`; [report](../testing/phase-05-report.md#final-acceptance-2026-12-17). Owner deferred page layout/interaction polish to Phase 06. Next gate is Phase 06 scope/task approval, not automatic implementation. AC04 and dedicated Phase 07 resource/stability evidence remain open.

## Phase 06 design approval (2026-12-17)

Owner confirmed D06-01–06, including compact density and Light/Dark themes. See the [design](../design/06-ui-design.md#phase-06--owner-confirmed-design-2026-12-17) and [task](../tasks/phase-06-ui-polish.md). PR #12 merged the Phase 05 acceptance record at `a54a632f7d7bf0a0483732a5a8cc0aacf19ec81a` after both CI runs passed 4/4. Phase 06 kickoff documentation only; no implementation or acceptance claimed. AC04 remains open.
