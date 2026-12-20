# UI-020 — Consistent table layouts (2026-12-20)

## Owner feedback and scope

The owner confirmed Access Token functionality works in the deployed trial, including creating tokens and exporting dotenv with a token (Activity Log showed a successful export). This is scoped owner functional acceptance, not independent evidence for every token security/boundary case. The owner identified inconsistent row column positioning in Access Tokens and Users, requested a review of all other pages, and approved the following UI-only change. Activity Log is the reference for aligned columns. Do not include any real user name, token, source IP or screenshot in the repository.

| Surface | Disposition |
| --- | --- |
| Users | Semantic table: username, status, protection, actions. Preserve self marker and existing action visibility. |
| Access Tokens | Semantic table: name, status, environment count, revision, expiration UTC, token IP whitelist state, actions. Preserve existing filter, pagination, details and operations. List expiration is displayed to seconds; detail retains full precision. |
| Activity Log | Shared table styling, status tag sizing and focusable horizontal scrolling; retain multiline details and UTC precision. |
| Environment variables and comparison | Shared table color/border/header styles; retain compact row dimensions, column sizing, sticky headers, selection and reveal/copy geometry. |
| Import preview and diagnostics | Shared table styles; retain compact padding, top alignment, sticky headers and bounded dialog scroll. |
| Security, My account, token dialogs, project navigation and sign-in | No layout changes; these are forms, key/value details or navigation, not equivalent tables. |

Use theme-aware CSS inherited by the existing Vue components. Keep existing framework, dependency lock, API, schema, authentication, token authorization, IP policy, confirmation flows and persisted data unchanged. No new tag, Docker publication, Phase 07 execution or broad AC04/AC06 closure.

## Verification

- Keep existing browser assertions for account protection, rename/reset/enable/disable/delete, token filtering/pagination/details/lifecycle and all existing import/export, reveal, clipboard, theme and security flows; update selectors from article lists to table body rows.
- Add tests for header/body bounds, explicit column scopes, different-length names, dated and never-expiring tokens, protected user with no mutation controls, independent narrow-screen horizontal scroll, and both themes; retain 1920/1440/1280/390 viewport coverage and capture Users/Tokens mobile screenshots.
- Local: pinned npm installation, TypeScript check, production Vite build, JS syntax checks and Git whitespace check passed. Local actual browser run unavailable: system Chromium executable is missing and Playwright CDN download returned HTTP 403. Full browser integration and hosted CI pending. No visual owner acceptance claimed.

## Owner acceptance (2026-12-20)

- [PR #38](https://github.com/valuetodays/envshelf/pull/38) merged at `619effcab21268028ecf46bbf54ceb638cdd6a97`. [PR CI 50594525568](https://github.com/valuetodays/envshelf/actions/runs/50594525568) and [main CI 50595939415](https://github.com/valuetodays/envshelf/actions/runs/50595939415) passed all six jobs, including Ubuntu/Windows Chrome flows. The PR Ubuntu logs confirm loopback and simulated LAN token CRUD/pagination, both themes and responsive geometry, import preview and diagnostics checks. Existing regression tests remained enabled.
- Tag `v-trial-20261220-02` resolves to the merge commit; [Docker Hub publication 50603159720](https://github.com/valuetodays/envshelf/actions/runs/50603159720) succeeded.
- Owner explicitly accepted UI-020 and supplied an Access Tokens screenshot showing aligned columns, numeric fields, UTC expiration to seconds, IP whitelist state and right-aligned actions. Screenshot is not committed to avoid exposing account metadata. Specific visual checks for every other screen were not individually reported by the owner; hosted browser evidence covers the implemented batch.
- UI-020 closed as owner-accepted. No backend change, new tag for this documentation, broad AC04/AC06 closure or Phase 07 implementation authorized.
