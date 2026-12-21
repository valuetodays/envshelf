# PERF-F — frontend request reduction

On 2026-12-21 the owner approved recording the [timing baseline](../testing/phase-07-perf-02-04-owner-timing.md) and implementing F01–F03 following PR #59 and successful [main CI](https://github.com/valuetodays/envshelf/actions/runs/50819627763). Scope is the existing Vue application and automated tests.

- F01. Scope refresh after variable create, metadata/value edits and bulk deletion to the active project. Keep authoritative revision, counts, masking, stale-response protection and deletion safeguards. Do not replay mutations.
- F02. Avoid a project listing on same-project environment switches and redundant reads on idle repeated selection. Preserve comparison exit, manual refresh, invalidation and navigation after concurrent changes.
- F03. Load token grant resources on demand, avoid overlapping duplicate loads and preserve fresh names, exact IDs, conflict handling and one-time secret protection. No persistent cache.
- Test affected request counts and observable UI state, including failure paths. Run typecheck/build and cumulative browser CI. Compare the same owner plan after deployment, normalizing by completed cycles.

Deferred: F04 session checks, F05 aggregated endpoint, F06 owner comparison, PERF-02.05 and later work. No API, schema, release, tag or resource gate changes.
