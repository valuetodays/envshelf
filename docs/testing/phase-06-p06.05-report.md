# P06.05 — independent settings and clipboard

## Entry gate
P06.04 PR #18 merged at `22e1493084df1f9f71cb53dbf2d3dca58ca2bb9c`. [Post-merge main CI 50202625862](https://github.com/valuetodays/envshelf/actions/runs/50202625862): import, Ubuntu, Windows and consumers all completed successfully, including EXP-04.07. No application changes before this gate.

## Candidate scope
- Settings opens Users; Access Tokens, Security, Activity Log and My account are independent sidebar views. Narrow screens wrap the navigation above the independently scrolling content. Inactive settings do not mount or fetch their business data.
- Preserve all user, token, IP policy and Activity Log actions and API contracts. No new dependency, backend or schema change. Account management remains available in Settings.
- One-time token and shell command copy use the existing shared clipboard helper; the temporary blank focus anchor lives inside an open native dialog when needed. Actual write completion controls feedback; rejected writes show explicit failure. No plaintext added to DOM or storage by the fallback. Existing one-time token display is unchanged.
- Candidate tests cover all settings in both themes at four viewport sizes, request isolation, real clipboard content when permitted, deliberate denial, one-time secret cleanup, and retained browser/consumer checks (including IP policy navigation). CRLF normalization is only for pasted multiline commands. LAN HTTP support remains browser-dependent.

## Evidence status
Node syntax checks are the local preflight; actual build, cumulative hosted CI and synthetic screenshot review are required before merge. Owner requested priority on a usable internal trial rather than completing every polish item first. P06.06/07 remaining UI work and dedicated Phase 07/08 work are deferred, not accepted or waived. AC04 and AC06 remain open; no production release or owner acceptance is claimed.
