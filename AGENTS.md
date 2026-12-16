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

The owner accepted Phase 03 on 2026-12-15; see docs/testing/phase-03-report.md and PROGRESS.md. P04.01 engineering and EXP-04.01 are complete. RES-04.01 and RES-04.02 research is archived under docs/research. All seven RES-04.03 decisions in docs/product/04-dotenv-decisions.md are owner-confirmed and binding clarifications of D05–D07. Read them before Phase 04 design or implementation. All seven RES-04.04 import design decisions are owner-confirmed in docs/design/08-import-preview-design.md; read them before Phase 04 work. All nine RES-04.05 decisions, including owner-approved global Web-managed IP whitelist scope, are recorded in docs/design/09-access-token-and-ip-whitelist-design.md. RES-04.06 task specification and acceptance matrix are prepared in docs/tasks/phase-04-dotenv-tokens-security.md and docs/testing/phase-04-acceptance-matrix.md. The owner delegated routine engineering and test-design decisions; the approved product boundaries and verification requirements remain binding. On 2026-12-15 the owner explicitly authorized P04.01. The owner has since completed EXP-04.01 on an independent Docker volume copy and confirmed the browser/restart checks. The STRICT finding was a review error. Keep published migrations 001–004 unchanged. The original EXP-04.01 stands. On 2026-12-15 the owner authorized and subsequently accepted P04.02. P04.02 implementation, final technical review, PAR01–PAR16 evidence and owner-run EXP-04.02 are complete. Final hosted CI run 49522115629 passed on Ubuntu 24.04 and Windows 2025; Linux race detection and Docker build/recreation passed on Ubuntu. See docs/testing/phase-04-p04.02-report.md. P04.02 is closed, but Phase 04 as a whole is not accepted. The owner explicitly authorized P04.03 on 2026-12-16; its implementation is governed by docs/tasks/p04.03-serializer-kickoff.md. P04.04 implementation, technical review and hosted CI are complete; owner-run independent EXP-04.04 passed on 2026-12-16. Formal owner acceptance remains pending. P04.05 and later increments remain unauthorized. Defer UI optimization to Phase 06; do not alter D01–D10.

## Current execution gate

P04.01–P04.03 are accepted; PR #2 merged at `00a98e490e8793286cbb1cae42acde7575c3fd22`, and main CI 49720989694 passed. The owner explicitly authorized P04.04 on 2026-12-16. Follow docs/tasks/p04.04-import-kickoff.md and the unchanged Phase 04 task section 6. P04.04 is implemented with automated verification. See docs/testing/phase-04-p04.04-report.md. ChatGPT technical review and owner-run independent EXP-04.04 are complete. Explicit owner acceptance remains required. P04.05 and later increments remain unauthorized. Preserve migrations 001–004 and confirmed decisions. Phase 04 / AC04 remains open.

## Handoff

Provide change summary, files, tests run/not run, expected owner verification, open decisions and next recommended action. Never overwrite unrelated changes or force-push.
