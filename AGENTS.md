# EnvShelf engineering instructions

These rules apply to human and AI contributions throughout the repository.

## Authority and workflow

- Read README.md, PROGRESS.md, docs/product/03-product-decisions.md and the relevant design/test documents before changing files.
- D01–D10 are confirmed product decisions. Do not change them or expand scope without owner approval. Design proposals are not confirmed product decisions.
- Work on one approved phase at a time. Read the applicable docs/tasks/phase-XX-*.md task specification before implementation; it defines phase scope, deliverables and acceptance evidence. If it conflicts with confirmed product decisions or engineering rules, stop the conflicting work and request clarification.
- Task specifications are maintained in Git. Do not silently edit their scope or acceptance criteria to accommodate implementation; changes require owner approval and a traceable commit.
- Do not start the next phase without acceptance or explicit owner approval.
- Keep changes small, reviewable and traceable. Prefer standard libraries, direct SQL and simple modular boundaries. No ORM, unnecessary abstraction or external runtime services.
- Use English for UI text, code identifiers and public documentation; use translation keys for user-facing text. English is the only required initial locale.
- Never use single-line if statements in any language. Use a full, multiline braced block wherever the language supports braces; in Go, follow gofmt and keep the body on separate lines. Do not omit braces in TypeScript.
- Use UTC for persistent instants, explicit time zones when formatting, and a consistent documented time format. Do not rely on host local timezone.
- Never include real secrets in source, fixtures, screenshots, logs or reports. Use synthetic values.
- Do not invent API behaviors, claim tests ran when they did not, or remove tests / weaken assertions to make a build pass.
- Update relevant docs and PROGRESS.md in the same change. Distinguish implemented, verified and owner-accepted.
- Do not introduce a dependency without explaining its purpose, license and maintenance implications. Pin dependencies and commit lockfiles.
- All data access must use bound SQL parameters. Mutations requiring multiple writes use transactions.
- No plaintext secrets in persistent storage except deliberately user-exported dotenv files. Never log request/response bodies containing credentials.
- Test security boundaries and error paths as well as successful behavior. Run applicable formatting, lint, tests and builds. Report commands, actual outcomes, commit SHA and remaining risks.

## Current phase boundary

The owner accepted Phase 03 on 2026-12-15; see docs/testing/phase-03-report.md and PROGRESS.md. P04.01–P04.04 are formally accepted. RES-04.01 and RES-04.02 research is archived under docs/research. All seven RES-04.03 decisions in docs/product/04-dotenv-decisions.md are owner-confirmed and binding clarifications of D05–D07. Read them before Phase 04 work. All seven RES-04.04 import design decisions are owner-confirmed in docs/design/08-import-preview-design.md. All nine RES-04.05 decisions, including owner-approved global Web-managed IP whitelist scope, are recorded in docs/design/09-access-token-and-ip-whitelist-design.md. RES-04.06 task specification and acceptance matrix remain in docs/tasks/phase-04-dotenv-tokens-security.md and docs/testing/phase-04-acceptance-matrix.md. The owner delegated routine engineering and test-design decisions; approved product boundaries and verification requirements remain binding. Keep published migrations 001–004 unchanged. P04.04 was accepted and merged in PR #3 at 6836f10a54c290d73620971322e05d0f3c39087d; post-merge main CI 49766102908 passed all four jobs. P04.05 Access Token management was explicitly authorized on 2026-12-16 and is governed by docs/tasks/p04.05-token-kickoff.md and section 7 of the Phase 04 task. P04.05 was formally accepted and merged on 2026-12-17. P04.06 is owner-authorized; P04.07–P04.08 are not authorized. Defer global UX optimization to Phase 06; do not alter D01–D10.

## Current execution gate

P04.01–P04.04 are accepted. PR #3 merged at `6836f10a54c290d73620971322e05d0f3c39087d`; main CI 49766102908 passed all four jobs. The owner explicitly authorized P04.05 on 2026-12-16. Follow docs/tasks/p04.05-token-kickoff.md and the unchanged Phase 04 task section 7 plus docs/design/09-access-token-and-ip-whitelist-design.md. P04.05 is accepted and merged. Implement P04.06 only under docs/tasks/p04.06-export-kickoff.md and section 8 of the approved Phase 04 task. Migration 004 already contains token and grant tables; do not modify migrations 001–004 or add a migration without stopping for review. P04.06 must pass technical review, hosted CI and owner-run EXP-04.06 before P04.07. Preserve confirmed decisions and existing data. Phase 04 / AC04 remains open.

## Handoff

Provide change summary, files, tests run/not run, expected owner verification, open decisions and next recommended action. Never overwrite unrelated changes or force-push.
