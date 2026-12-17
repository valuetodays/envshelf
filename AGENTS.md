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

P04.01–P04.06 are formally accepted; P04.06 application code merged in PR #6 at `67692db85d239b52be34d673e60863df422517fc` and post-merge main CI 49980480703 passed 4/4. See PROGRESS.md and docs/testing/phase-04-p04.06-report.md. The owner authorized P04.07 on 2026-12-17, after formal P04.06 acceptance; PR #7 merged at `fb73065f0c89df81c5ef19c349fbbf914fd3555b` after green push and PR CI. P04.08 and Phase 05 remain unauthorized. Keep D01–D10, RES-04.03, RES-04.04, RES-04.05, approved Phase 04 task and acceptance matrix unchanged. Preserve migrations 001–004 and original data/master key. Defer global UX optimization to Phase 06.

## Current execution gate

Follow docs/tasks/p04.07-ip-whitelist-kickoff.md and section 9 of docs/tasks/phase-04-dotenv-tokens-security.md. PR #7 is merged and its main baseline is incorporated. Implement P04.07 only, with IP01–IP18 evidence and independent EXP-04.07. Stop for technical review, green hosted CI and owner verification/acceptance; no P04.08 work or production deployment. Phase 04 / AC04 remains open.

## Handoff

Provide change summary, files, tests run/not run, expected owner verification, open decisions and next recommended action. Never overwrite unrelated changes or force-push.
