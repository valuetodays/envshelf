# UI-021 — Compact project sidebar (2026-12-26 CST)

## Owner-confirmed scope

The owner requested two presentation refinements after observing the deployed trial:

- Place the icon-only New project action beside Refresh in the Projects heading, using equal 28 × 28 CSS-pixel controls. Preserve the English accessible names, native title tooltips, keyboard access and existing handlers.
- Replace the repeated folder icon with a Layers icon at the original 16 × 16 size to represent a flat project containing environments. Preserve the original row height, icon/name alignment, padding, gap, visible project name, selected state, search, first-environment selection and contextual actions. The owner clarified that the existing sidebar styling and alignment are already satisfactory; only substitute the icon glyph, not the layout.

No API, data model, hierarchy, dependency, authentication, business behavior, workload, release, deployed-instance or CI-policy change. This is an independent UI-only owner request; CI-004 work continues separately under its existing scope. The current CI Gate remains mandatory.

## Candidate verification

- Pinned Node 24.24.0 / npm 11.21.3 installation, Vue TypeScript check, Vite production build, JavaScript syntax checks and Git whitespace check: PASS.
- Focused actual Chromium 158.0.8127.0 browser check of the built application using intercepted synthetic HTTP responses: empty state, keyboard creation, one creation request per project, refresh, toolbar geometry, original icon size and icon/name alignment across four synthetic projects (selected and unselected) at 390/1280/1440/1920 CSS widths in both themes: PASS. At a 1280 CSS-pixel viewport, all four rows measured 30 px high, icon left edge 17 px, name left edge 38 px, icon width 16 px and a vertical center difference of approximately 0.008 px. Local system Chromium was missing its executable; the temporary test-only Chromium binary was installed outside the repository. This is mocked transport evidence, not a real-service or deployed-trial acceptance.
- Extended existing real-service browser checks with same-row toolbar geometry, accessible labels/tooltips, icon-only creation and original Layers icon size, project-row height and horizontal/vertical alignment assertions in the empty/populated workspace and both themes. Existing functional tests and driver selectors retained. Hosted full CI and real-service verification pending; no owner visual acceptance or publication claimed.


## Hosted verification (2026-12-27 CST)

[PR #129 CI #597](https://github.com/valuetodays/envshelf/actions/runs/51989576931) at `4c122874a6b386709e36c04b00e26070e1efff43` passed UI build, actual Chrome functional regression on Ubuntu and Windows and CI Gate, 3m55s overall. Go-check, driver-check and unrelated integrations/measurements skipped as selected. Original three frontend file blobs were unchanged during branch synchronization. Squash merged at actual main `347a07d83b44172042a251e439c3fed9bcaaa471`; [Main #598](https://github.com/valuetodays/envshelf/actions/runs/52066384378) pending at recording. Engineering gate passed; no new independent owner visual deployment observation claimed.
