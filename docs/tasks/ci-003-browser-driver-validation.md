# CI-003 — independent browser driver validation (2026-12-20)

Owner approved a driver-specific CI selection before PERF-01.05. See [CI strategy](../design/ci-strategy.md#ci-003--standalone-browser-workload-driver-2026-12-20).

- Keep the current CI Gate, PR-only merge and real main HEAD verification.
- Only `tools/perf-browser/` is newly scoped; combine other changes by union, unknown/high-risk files select full.
- Keep the cumulative driver tests; use pinned Node and Chrome on both supported runners. Use a previously published exact Trial image with fresh disposable data on Ubuntu for driver-only real-service coverage. Current native builds continue to be tested when selected.
- No server/frontend business code change, no Docker build on driver-only CI, no tag, no owner deployment or workload.
- Local tests cover classifier, required step outcomes, mock fixture startup failure and exact-ID cleanup. Migration PR requires full CI; first driver-only PR/main run must demonstrate the real image fixture and expected skips. Do not claim remote evidence before it is observed.
- Record later owner-authorized individual driver increments in the task plan and PROGRESS.md rather than editing AGENTS.md each time, when no engineering policy changes. This is not authorization to implement an unapproved increment.
