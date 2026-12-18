# Internal trial feedback — 2026-12-18

Baseline: PR #19 merged into main, push and PR CI 8/8, [main CI](https://github.com/valuetodays/envshelf/actions/runs/50220714906) 4/4. Owner began a fresh isolated Docker trial; formal AC06/AC04 acceptance is still open.

| ID | Owner feedback | Priority | Disposition |
| --- | --- | --- | --- |
| UI-001 | Token detail status beside the name; top-right close, visible while scrolling. | P2 | Queued |
| SEC-001 | Owner expected IP restrictions per Access Token rather than only global. | P1 | Clarify policy before implementation; retain existing global policy. |
| FEAT-001 | Compare exact Key/Value differences across environments. | P0 | Authorized with UI-002 |
| UI-002 | Projects on left, environments on right; multiple environments side by side. | P0 | Authorized with FEAT-001 |

## First increment: Project and environment comparison

Keep physical Folder -> Collection -> Variable, single level, schema 004, stable IDs, current APIs, token grants and export contract. UI terminology Project / Environment; arbitrary names. Single-environment mode retains all existing mutations/import/export. Multi-environment mode is read-only, supports selected environments of one project, union of exact case-sensitive keys, missing versus empty, exact value differences (including whitespace and line endings), and a differences-only filter. Compare on server within one authenticated transaction; return IDs, keys and equality flags, never plaintext, lengths, ciphertext or hashes. Only explicit per-cell reveal/copy uses existing audited endpoint. Clear revealed values and stale responses on project/environment selection, refresh, sign-out, session expiry and unmount. Bound comparison to 2–8 selected environments per request; more environments remain manageable in single mode. This initial bound is an engineering choice, not a limit on stored environments. No automatic synchronization or multi-environment mutations.

Regression: distinct/missing/empty/equal keys and exact comparison; unauthorized, invalid or cross-project requests; ciphertext integrity failure; audit without plaintext; existing CRUD, token grants, dotenv, security tests; both themes and narrow viewport. No production release or resource gate closure.

Next: Token IP whitelist design (requires explicit scope/combination confirmation); token detail UI polish. No change of existing global IP policy in this increment.
