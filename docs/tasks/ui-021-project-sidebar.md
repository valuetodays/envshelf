# UI-021 — Compact project sidebar (2026-12-26 CST)

## Owner-confirmed scope

The owner requested two presentation refinements after observing the deployed trial:

- Place the icon-only New project action beside Refresh in the Projects heading, using equal 28 × 28 CSS-pixel controls. Preserve the English accessible names, native title tooltips, keyboard access and existing handlers.
- Replace the repeated folder icon with a compact 14 × 14 Layers icon to represent a flat project containing environments. Keep the visible project name, selected state, search, first-environment selection and contextual actions.

No API, data model, hierarchy, dependency, authentication, business behavior, workload, release, deployed-instance or CI-policy change. This is an independent UI-only owner request; CI-004 work continues separately under its existing scope. The current CI Gate remains mandatory.

## Candidate verification

- Pinned Node 24.24.0 / npm 11.21.3 installation, Vue TypeScript check, Vite production build, JavaScript syntax checks and Git whitespace check: PASS.
- Focused actual Chromium 158.0.8127.0 browser check of the built application using intercepted synthetic HTTP responses: empty state, keyboard creation, exactly one creation request, refresh, compact icon and toolbar geometry at 390/1280/1440/1920 CSS widths in both themes: PASS. Local system Chromium was missing its executable; the temporary test-only Chromium binary was installed outside the repository. This is mocked transport evidence, not a real-service or deployed-trial acceptance.
- Extended existing real-service browser checks with same-row toolbar geometry, accessible labels/tooltips, icon-only creation and Layers icon assertions in the empty/populated workspace and both themes. Existing functional tests and driver selectors retained. Hosted full CI and real-service verification pending; no owner visual acceptance or publication claimed.
