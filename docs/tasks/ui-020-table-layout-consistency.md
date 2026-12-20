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
