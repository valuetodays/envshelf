# SEC-001 — Token-specific IP whitelist, engineering kickoff

Owner-approved trial increment, 2026-12-18. [Issue #22](https://github.com/valuetodays/envshelf/issues/22). PR #20 and #21 merged; [PR #21 push](https://github.com/valuetodays/envshelf/actions/runs/50262149970), [PR CI](https://github.com/valuetodays/envshelf/actions/runs/50262156344) and [main CI](https://github.com/valuetodays/envshelf/actions/runs/50267538100) passed 4/4 each. All feedback except SEC-001 is integrated; owner acceptance remains open. No production release.

## Approved scope

Each independent Access Token may have its own enabled IP/CIDR allowlist, disabled by default, independently configurable in Access Tokens settings. Retain existing global IP policy: when both are enabled, both must allow the same effective client IP. Token policy only gates the token's authorized dotenv export, never a session or another token. No change to token grants, lifecycle, user permissions, encryption, dotenv format, global policy, trusted-proxy behavior or offline global recovery. The owner approved this narrow feature addition after Phase 06 trial; other Phase 06 guardrails and resource deferral remain. Direct ChatGPT engineering, automated regression, unified final owner acceptance.

## Engineering design

- Add migration 005 only; do not edit 001–004. Proposed storage: two columns on access_tokens, enabled integer constrained to 0/1 default 0 and canonical JSON array default []. Use strict validation on persistent data, including enabled-empty rejection; validate on admission before any plaintext is prepared. Existing token IDs, hashes, grants, lifecycle, revisions and ciphertext stay unchanged. Inspect all schema-specific backup/restore/CLI/experiment references; do not weaken historical checks or silently downgrade. Restore behavior remains the documented stopped-instance/current-schema contract; document the upgrade and migration of a populated 004 database.
- Use existing ippolicy.Parse/Contains and MaxRules/MaxRuleBytes. Canonical IPv4/IPv6/CIDR, duplicate rejection, bounded input; disabled retains entries. Warn on /0 in UI. No token self-lockout rule based on current browser IP, since destination machines can be remote. No new dependency.
- Extend create/patch/detail API with an optional paired policy object, omitted on create defaults disabled, omitted on patch retains existing policy. Reject null/malformed/partial inputs. Include only necessary status in list, entries on detail. Use the existing token optimistic revision and transaction, existing no-op and inactive-token edit behavior; update and audit atomically. Audit status/counts only (never raw credentials, values or request bodies). Maintain existing strict JSON validation and request bounds.
- In existing Bearer export authorization transaction, after credential validation and before grants/decryption/disclosure, check persisted policy using the same effective client IP used by global admission/audit. Fail closed for invalid persisted policy or unresolved IP when enabled. Denial with generic forbidden response and a failure audit for an authenticated token; no response data or policy details. Retain invalid/expired/revoked credential behavior and current global gate ordering. Session export unaffected.
- Settings > Access Tokens create/edit/detail: independent switch, rules list with English i18n labels, clear explanatory status, validation errors, stale-revision recovery; preserve existing one-time secret handling, sticky close, and confirmation workflows. Never present a disabled policy as a permission bypass.

## Acceptance matrix (not yet executed)

| ID | Requirement |
| --- | --- |
| TIP01 | Populated schema 004 upgrade to 005: preserved IDs, token hashes/grants/revisions, key, secrets, disabled defaults; restart and current-schema backup/restore. |
| TIP02 | Canonical IPv4/IPv6/CIDR, mapped addresses, invalid/duplicate/oversize, enabled-empty, disabled-retained rules; strict API and DB validation. |
| TIP03 | Four global/token enabled combinations, allowed/denied addresses; global always wins on denial, token isolation, session behavior unchanged. |
| TIP04 | Same effective IP from trusted proxy resolver; spoofed untrusted headers, invalid proxy input, direct vs actual proxy paths. |
| TIP05 | Valid grant, wrong grant, revoked/expired/invalid credential, missing collection, incompatible dotenv, no partial plaintext or policy disclosure. |
| TIP06 | Revision/no-op/concurrent edit, atomic update and audit rollback, deletion cleanup, denial audit without secrets. |
| TIP07 | Browser create/edit/detail, disabled and enabled workflow, invalid rules, both themes, sticky modal and confirmations retained. |
| TIP08 | Cumulative Go test/race, frontend build/typechecking, browser, native/Docker, existing global whitelist and dotenv consumer experiments; report actual runs and limitations. |

Do not claim owner acceptance or resource gate closure. Existing global policy and schema 004 historical evidence remain valid; add new compatibility evidence rather than replacing it.

Status: kickoff established before application changes. Candidate submitted for hosted CI; local Python SQLite migration/constraint checks and JavaScript browser-test syntax check passed. Go/Vue builds, runtime and browser regression remain pending.
