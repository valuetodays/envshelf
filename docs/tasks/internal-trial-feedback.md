# Internal trial feedback — 2026-12-18

Baseline: PR #19 merged into main, push and PR CI 8/8, [main CI](https://github.com/valuetodays/envshelf/actions/runs/50220714906) 4/4. Owner began a fresh isolated Docker trial; formal AC06/AC04 acceptance is still open.

| ID | Owner feedback | Priority | Disposition |
| --- | --- | --- | --- |
| UI-001 | Token detail status beside the name; top-right close, visible while scrolling. | P2 | Authorized in follow-up |
| SEC-001 | Owner expected IP restrictions per Access Token rather than only global. | P1 | Owner approved independent per-token policy; see [SEC-001 #22](https://github.com/valuetodays/envshelf/issues/22). Pending implementation after integration. |
| FEAT-001 | Compare exact Key/Value differences across environments. | P0 | Authorized with UI-002 |
| UI-002 | Projects on left, environments on right; multiple environments side by side. | P0 | Authorized with FEAT-001 |
| SAFE-001 | Explicit confirmation before plaintext Web export and destructive deletion. | P1 | Authorized in follow-up |

## First increment: Project and environment comparison

Keep physical Folder -> Collection -> Variable, single level, schema 004, stable IDs, current APIs, token grants and export contract. UI terminology Project / Environment; arbitrary names. Single-environment mode retains all existing mutations/import/export. Multi-environment mode is read-only, supports selected environments of one project, union of exact case-sensitive keys, missing versus empty, exact value differences (including whitespace and line endings), and a differences-only filter. Compare on server within one authenticated transaction; return IDs, keys and equality flags, never plaintext, lengths, ciphertext or hashes. Only explicit per-cell reveal/copy uses existing audited endpoint. Clear revealed values and stale responses on project/environment selection, refresh, sign-out, session expiry and unmount. Bound comparison to 2–8 selected environments per request; more environments remain manageable in single mode. This initial bound is an engineering choice, not a limit on stored environments. No automatic synchronization or multi-environment mutations.

Regression: distinct/missing/empty/equal keys and exact comparison; unauthorized, invalid or cross-project requests; ciphertext integrity failure; audit without plaintext; existing CRUD, token grants, dotenv, security tests; both themes and narrow viewport. No production release or resource gate closure.

Next: Token IP whitelist design scope confirmed separately in #22 (default off; global AND token when both enabled). No change of existing global IP policy in this increment. Token detail UI polish and export confirmation are in the follow-up below.

## Follow-up: UI-001 and SAFE-001

Sticky Token detail header: status next to name, accessible top-right close button; preserve existing bottom actions, one-time secret behavior and keyboard close. Require confirmation after choosing Download dotenv or Copy All, before any export request; name the target and warn that output is plaintext. Cancel performs no export. Existing destructive user/project/environment/variable and token deletion confirmation stays mandatory; do not stack duplicate prompts. Existing import replacement and revoke confirmation remain intact. Machine curl/API export stays noninteractive, and copying a token or command (not actual dotenv export) is unchanged. Tests cover cancellation, actual download/copy, and sticky close. No backend or schema change.

## Integration evidence

PR #20 merged; [main CI 50260140072](https://github.com/valuetodays/envshelf/actions/runs/50260140072) passed 4/4. PR #21 stacked [push CI 50256144756](https://github.com/valuetodays/envshelf/actions/runs/50256144756) and [PR CI 50256151745](https://github.com/valuetodays/envshelf/actions/runs/50256151745) passed 4/4 each. Browser interaction regressions passed; dedicated token-detail/confirmation screenshots are not present. PR #21 retargeted to main; new-base CI and post-merge main CI remain required. Owner acceptance remains pending.

## Second trial update (2026-12-18)

PR #21 and #23 are merged; latest main CI [50277092466](https://github.com/valuetodays/envshelf/actions/runs/50277092466) passed. Owner approved UI-003–UI-019 as one implementation batch; see [second trial task](phase-06-trial-polish.md). Its two-environment limit supersedes the earlier 2–8 bound, without limiting the number of stored environments. No formal owner acceptance yet.

## Second trial acceptance (2026-12-18)

PR #24 merged; post-merge [main CI 50298996367](https://github.com/valuetodays/envshelf/actions/runs/50298996367) passed 4/4. Owner explicitly accepted UI-003–UI-019 as a batch. [Formal trial acceptance record](../testing/phase-06-trial-polish-acceptance.md). Earlier pending statements about this batch are superseded; AC06 evidence consolidation and deferred AC04 remain open.

## 2026-12-20 — Table consistency (UI-020)

Owner confirmed Access Token functionality and approved fixing Users and Access Tokens column alignment and sharing table styles with the other five existing tables. See [UI-020 scope and evidence](ui-020-table-layout-consistency.md). No functional changes, new image or broader acceptance closure.
