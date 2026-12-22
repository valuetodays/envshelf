# Phase 06 — UI, accessibility and interaction polish

Status: owner confirmed D06-01–06 on 2026-12-17; kickoff documentation, implementation not yet started. Baseline: Phase 05 application revision d86cca2e45c684b8cc13327593ac836ce4616b4b; Phase 05 closure merged in PR #12 at a54a632f7d7bf0a0483732a5a8cc0aacf19ec81a after both hosted runs passed 4/4. [Design](../design/06-ui-design.md#phase-06--owner-confirmed-design-2026-12-17), [Phase 05 evidence](../testing/phase-05-report.md#final-acceptance-2026-12-17), [product decisions](../product/03-product-decisions.md).

## Scope and workflow

Direct ChatGPT implementation, no Codex. The owner approved the overall design, compact density and two themes, and delegates routine implementation details. Work in reviewable increments; no repeated intermediate manual owner acceptance. Start application changes only after the kickoff document is established and Phase 05 closure is verified. Record changes, actual evidence, limitations and exact revisions in GitHub. One final owner product/UI acceptance after cumulative automation succeeds. Do not enter Phase 07 or release automatically.

| Task | Deliverable |
| --- | --- |
| P06.01 | Inventory every view, modal and interaction; run baseline using synthetic fixtures; capture representative pre-change screenshots; record defects and test map. Source audit already observed centered shell, stacked settings and conditional reveal layout; actual browser reproduction is still required. |
| P06.02 | Shared full-window application shell, independently scrolling navigation/content, compact CSS tokens, Light/Dark integration, accessible common components and status bar. |
| P06.03 | Collections tree, menus, table, selection, value masking/reveal/hide, stable row geometry, clipboard and exact-value editing. |
| P06.04 | Responsive import/export experience, preview and diagnostics, download/Copy All and command copy, retain exact text handling. |
| P06.05 | Independent Users, Access Tokens, Security, Activity Log and My account pages; consistent controls, details and dialogs. |
| P06.06 | Common loading/error/empty states, keyboard/focus, accessible contrast and labels, i18n review, responsive behavior and both themes. |
| P06.07 | Cumulative unit/integration/Chrome regression, screenshot evidence, isolated comparison deployment and consolidated owner acceptance. |

## Guardrails

No new business features, nested folders, dashboard, Web backup/restore, additional language pack, new density options, framework replacement or schema migration. Keep schema 004, APIs, D01–D10, existing authentication and authorization, exact-value/byte contracts, data and master key compatibility, token scope and audit semantics. Keep the existing pinned stack unless an independently justified dependency change is approved. Do not weaken prior tests. Test routine correctness and security now; defer dedicated resource/RSS/image-size/startup/load/stability work to Phase 07. AC04/P04.08 remain open; this timing exception is not a waiver.

## Proposed AC06 evidence matrix

Each row needs actual evidence and explicit disposition, not merely a checked box. Use the existing Playwright Core/Chrome infrastructure and cumulative CI on Ubuntu and Windows. Unit tests cover pure functions and state where applicable; integration checks verify actual API/data behavior. Browser tests exercise real interaction and assert meaningful outcomes. Use a deterministic synthetic fixture, fixed viewport/font/browser conditions and before/after screenshots. Never archive real secrets.

| ID | Acceptance requirement |
| --- | --- |
| UI01 | All existing screens, navigation, dialogs and actions inventoried; no functionality removed; direct Collections landing and independent settings views. |
| UI02 | Compact full-window layout; independent scroll; usable at 1920x1080, 1440x900, 1280x720 and 390x844 CSS viewports; no unintended page-wide overflow or unreachable controls. |
| UI03 | Both themes cover sign-in, collections, settings, all dialogs and feedback; initial OS preference, explicit persistence across reload/sign-out, storage failure resilience; no business remount/re-fetch or lost draft on switch. Verify representative screens in both themes. |
| UI04 | Keyboard navigation, visible focus, dialog focus containment/restoration, Escape, Enter and accessible control names; hover-only controls reachable by focus and touch. Evaluate 200% browser zoom and high DPI separately; document exact tested configuration. |
| UI05 | Text and critical control/focus contrast checked in both themes (aim for WCAG 2.2 AA applicable contrast thresholds); semantic headings, labels, statuses and errors; do not claim full WCAG certification from limited tests. |
| UI06 | Reveal/hide including empty, long and multiline values preserves row/column/action geometry and focus; no plaintext fetch until explicit action; stale reads and navigation do not restore cleared secrets. |
| UI07 | Direct Copy Key/Value/All/Token/Command returns exact contents where browser permits; no ordinary manual-copy dialog; test secure context, loopback and trusted-LAN HTTP, async fetch and denied clipboard; only actual success shows Copied; failure is explicit and no additional secret display. Record browser/OS/permissions and limitations rather than claim universal HTTP support. |
| UI08 | All import modes, source text, CR/LF/CRLF, BOM/Unicode, preview/expiry/conflict/destructive confirmation and export round-trip regressions preserved; exact editor is not silently replaced by a lossy control. |
| UI09 | Users, token lifecycle/grants, one-time token secret, IP policy and protected-account operations pass success/failure tests. Existing session expiry and invalidation semantics remain intact. |
| UI10 | Activity Log retains all filters, columns or accessible details, UTC timestamps, pagination, actor/target/affected/source/outcome fields and no secret disclosure. |
| UI11 | Consistent loading, empty/no-match, success and error states; pending mutation guards, no false success, no lost form data on recoverable errors, existing destructive confirmations retained. All user-visible strings use English i18n keys. |
| UI12 | Full cumulative Phase 01–05 checks and Phase 06 checks green at exact candidate SHA; schema 004 and API/data compatibility demonstrated; report commands, runs, screenshots, expected and observed outcomes, known limitations, start/end/elapsed where applicable. |
| UI13 | Isolated Phase 06 Ubuntu deployment with equivalent synthetic comparison data; original instances remain operational; owner completes one consolidated product review in both themes and explicitly accepts AC06. |

## Comparison environment

Owner VM: Ubuntu 24.04.4 LTS, Docker 29.5.2. Preserve Phase 05 on 192.168.180.200:18080 and :18081. Suggested new port 18082 subject to availability; use a separate container and volume and safe synthetic fixture or backup/restore copy of the synthetic acceptance dataset with the matching key. Never directly mount or alter original volumes. Do not expose secrets in commands or logs. Compare representative signed-in pages, sign-in, both themes, responsive behavior and common tasks. Automated evidence precedes the owner's single final review. No actual access to the owner's LAN is assumed.

## Completion

Publish a Phase 06 report with the matrix, exact revision, CI evidence, browser/platform coverage, before/after screenshots and limitations. AC06 remains open until owner approval. No Phase 07 work or AC04 closure in this phase.

## Approved second trial refinements (2026-12-18)

The [second trial task](phase-06-trial-polish.md) records the owner's approved UI-003–UI-019 refinements. It supersedes the earlier two-theme-only scope for accent choices (six palettes in each light/dark mode) and the initial comparison bound (exactly two). Schema 005 from SEC-001 remains unchanged. The original Phase 06 acceptance requirements otherwise stand.

## Second trial disposition (2026-12-18)

The owner accepted the completed UI-003–UI-019 batch after PR #24 merged and cumulative hosted checks passed. See [trial acceptance record](../testing/phase-06-trial-polish-acceptance.md). Do not infer individual manual outcomes or close the full AC06 matrix from the batch acceptance alone. Next gate: consolidate evidence and outstanding limitations, then seek explicit authorization for Phase 07; AC04 remains open.

## Consolidated evidence disposition (2026-12-18)

See [Phase 06 evidence report](../testing/phase-06-report.md): seven scoped PASS rows, six partial; final archive verified and main job evidence rechecked. Owner trial acceptance remains unchanged. No automatic waiver or AC06 closure. [Phase 07 proposed plan](phase-07-resource-proposal.md) is discussion only.

## Owner follow-up, 2026-12-22

[Issue #61](https://github.com/valuetodays/envshelf/issues/61) applies to explicit sidebar project clicks. Open the first environment in displayed order with masked variable metadata. Preserve the empty state for projects without environments. Keep remembered selection on reload, explicit tab choices and mutation reconciliation separate. Check empty, single and multiple environments and stale responses. No API or data model change.
