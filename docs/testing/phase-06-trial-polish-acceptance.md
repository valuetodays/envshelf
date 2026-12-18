# Phase 06 — second internal trial acceptance (2026-12-18)

## Disposition

The owner confirmed “已验收” (accepted) on 2026-12-18 after being given the fresh isolated Ubuntu Docker deployment instructions for the completed UI-003–UI-019 batch, and repeated acceptance after asking for cleanup instructions. This is explicit consolidated acceptance of the second trial UI batch, not an independently observed individual manual test log. The application baseline is main merge `153fea266777840b102b6e71d1d4677a91d1285b` ([PR #24](https://github.com/valuetodays/envshelf/pull/24)). The planned trial instance was `envshelf-ui24` on port 18085 with fresh image and volume, and randomly generated trial credentials. No credential material, actual LAN access, screenshot or individual manual results were supplied or independently inspected.

## Automated evidence

| Run | Scope | Observed outcome |
| --- | --- | --- |
| [50295230126](https://github.com/valuetodays/envshelf/actions/runs/50295230126) | Candidate push | 4/4 successful |
| [50295259846](https://github.com/valuetodays/envshelf/actions/runs/50295259846) | Candidate PR | 4/4 successful |
| [50298996367](https://github.com/valuetodays/envshelf/actions/runs/50298996367) | Main merge, exact tested revision | 4/4 successful |

The main run was rechecked after owner acceptance: Ubuntu and Windows both passed UI install/build, Go checks and Chrome account flows; Ubuntu additionally passed race detection and Docker build/recreation (Windows skipped these two by design). Import and consumers passed. Local JavaScript syntax and static contrast checks on all 12 palettes passed during development; the local environment could not install offline dependencies or run Go checks, so the actual build/regression evidence is hosted CI. No new test execution is attributed to this documentation-only record.

## Accepted scope

All 17 items UI-003–UI-019 in [the approved second trial task](../tasks/phase-06-trial-polish.md) are implemented, merged, covered by cumulative CI and owner-accepted as a batch. No dependency or schema change in PR #24; schema 005 from SEC-001 remains. Comparison intentionally requires exactly two environments in the same project at both UI and API. UTC display is explicit, and the per-user selection is tab-session scoped. Prior functionality is retained.

## Remaining gates

This record is not a blanket claim that every prior AC06 evidence row was independently measured or individually accepted, nor a release certification. A final AC06 evidence consolidation must map the prior reports, actual runs, screenshot coverage and remaining limitations, especially manual 200% zoom/high-DPI evidence and accessibility review, before closing AC06 formally. AC04/P04.08 resource, load, stability and optimization obligations remain deferred to Phase 07. Do not start Phase 07 or publish a release automatically; owner authorization and approved task scope are required. No application files were changed in this acceptance record.
