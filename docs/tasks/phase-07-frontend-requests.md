# PERF-F — frontend request reduction

On 2026-12-21 the owner approved recording the [timing baseline](../testing/phase-07-perf-02-04-owner-timing.md) and implementing F01–F03 following PR #59 and successful [main CI](https://github.com/valuetodays/envshelf/actions/runs/50819627763). Scope is the existing Vue application and automated tests.

- F01. Scope refresh after variable create, metadata/value edits and bulk deletion to the active project. Keep authoritative revision, counts, masking, stale-response protection and deletion safeguards. Do not replay mutations.
- F02. Avoid a project listing on same-project environment switches and redundant reads on idle repeated selection. Preserve comparison exit, manual refresh, invalidation and navigation after concurrent changes.
- F03. Load token grant resources on demand, avoid overlapping duplicate loads and preserve fresh names, exact IDs, conflict handling and one-time secret protection. No persistent cache.
- Test affected request counts and observable UI state, including failure paths. Run typecheck/build and cumulative browser CI. Compare the same owner plan after deployment, normalizing by completed cycles.

Deferred: F04 session checks, F05 aggregated endpoint, F06 owner comparison, PERF-02.05 and later work. No API, schema, release, tag or resource gate changes.

## Candidate implementation and validation

Workspace retains full refresh for mount, manual refresh, project navigation, structural changes and imports. Scoped reads page through the current project's environments and check membership before reading variable metadata. Recompute aggregate counts, never increment revision locally. Missing membership or a not-found race triggers one full reconciliation with no replacement selected. Other project names and concurrent project renames may remain stale until full refresh. Re-selecting the active idle tab resets selection, search and reveals without a request. Comparison exit still reloads.

Tokens defer resource reads to grant dialogs and skip them for zero-grant detail. Concurrent access shares pending work. Later opens fetch fresh names. On resource failure, editors stay closed and detail can fall back to grant IDs for revocation. No credential or resource persistence. The per-project fan-out for grant dialogs remains until separately scoped work.

Local Node 24.24.0 checks passed: npm run typecheck, npm run build, node --check on both updated tests, and a temporary Vue setup harness using synthetic API responses (counts, revision changes, masking, switching, missing membership, duplicate clicks, errors, retry and zero grants). The installed Chromium launcher had no executable, so the local browser run could not start. Added assertions to the cumulative browser tests for variable mutations, tab reselection, exiting comparison, token list, grant loading and zero-grant detail. Hosted checks and owner acceptance remain separate. Compare requests per completed cycle on the same plan. No measured reduction claimed.

## F06 follow-up, 2026-12-22

[Two owner repeats](../testing/phase-07-perf-02-04-owner-timing.md) measured 142 requests per completed cycle against 172 before F01–F03. Investigate the six interrupted reads first in the external driver. Frontend session changes and F05 remain deferred.

## F05 owner approval, 2026-12-22

Replace the per-project grant lookup with one session-only GET /api/v1/tokens/grant-resources. One ordered LEFT JOIN in the existing authorization transaction returns all projects (including empty ones) and their environments. Only identifiers, names and parent relationships are exposed. The catalog is independent of the 200-row list pages and 1000-grant write limit. Memory and response size still grow with the number of projects and environments.

Keep F03 lazy loading and in-flight sharing. Require one grant lookup per create, granted detail or edit opening and zero for list and zero-grant detail. Reject unsafe or duplicate IDs and mismatched parents before editing. On resource failure keep detail ID fallback for revocation. Revalidate on later openings. No permission, write validation, storage or migration changes.

Verify session and Bearer-only handling, query rejection, exact response shape, ordering, empty results, 1001 choices, browser request counts and invalid catalog recovery. The existing external tool groups the new request under tokens. Compare per-cycle counts on the same deployment before making performance claims.

## F05 owner observation

PR #64 and main CI passed; the owner ran the deployed trial-02 service. See [run evidence](../testing/phase-07-perf-02-04-owner-timing.md#f05-deployed-observation-2026-12-22-0727-utc). All 584 actions and eight cycles passed with no browser request failures. Exact version tag confirmed by the owner. The changed workload and bounded request classes preclude isolating F05 savings in this run; retain the matched-plan comparison as open evidence.
