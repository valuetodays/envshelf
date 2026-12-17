# UI design

## Phase 01

The single status page displays the product name, description, development version, backend connectivity and development notice. It checks `/healthz` on mount and on an accessible refresh action. A five-second timeout, bad response or network failure shows Unavailable. Strings come from English Vue I18n keys. No setup or business screens exist.

## Phase 02

The English Vue application checks the current session on mount. Signed-out visitors see Sign in with a backend health indicator. Signed-in visitors see Overview with version and health, Settings → Users and My account. The user list marks protected, current and disabled accounts. Controls for other ordinary users open native modal dialogs, including confirmations for reset, disable and delete. Escape cancels while idle. Password fields use current-password or new-password autocomplete. The application clears password state after requests and on dismissal. Credentials never go into web storage or URLs. An invalid session returns the user to sign-in. Password changes also sign the user out. No onboarding step is required.

Change username displays the signed-in username in a read-only field. Reopening the dialog reflects a successful rename. Add user, Change password and Reset password share a live checklist for [mandatory requirements](05-security-design.md#new-and-existing-passwords) and a separate optional symbol recommendation. Each item has a labeled status icon. Local checks help correct the entry before submission. Server validation remains authoritative. Password fields accept native paste and reject pasted control characters with a message before single-line inputs can discard line breaks. Sign-in and current-password fields have no new-password checklist.

## Phase 03 workspace

Overview keeps the signed-in identity, navigation, account shortcuts and status. Expand one folder at a time to create or select collections. Collection actions appear beside the active title. Search matches key substrings without regard to ASCII case. Select visible rows applies only to matches. Changing the filter or collection clears selection. Confirmation includes selected keys and count or the latest displayed cascade counts. Refresh reloads metadata after conflicts. Empty library, empty folder, empty collection and no matches have separate guidance.

Values show eight dots, including empty values. Reveal and Reveal all show plaintext temporarily. Hide all invalidates pending reads. Opening a dialog clears previous reveals. Copy key uses local metadata. Copy value always requests the real value. Only a resolved clipboard write shows Copied. On failure the manual dialog displays selectable text. Controls stay visible on touch or row hover and keyboard focus. Escape closes the dialog. After saving the refreshed heading gets focus. On small screens the tree stacks above a horizontally scrollable table.

Edit metadata and Edit value are separate. Textarea offsets map back to raw CR, LF and CRLF in memory. Paste uses text/plain directly. Enter inserts LF. A browser or OS may normalize the clipboard before delivery, and the editor warns about this. Drops are blocked. Unchanged value edits send no replacement. Requests carry an in-memory generation number so delayed responses cannot repopulate a different view.

## Future UI proposals

English first; all UI strings use translation keys. Desktop-first responsive layout with accessible keyboard/focus controls. No need for a multi-language selector in first release.

## Main view
Left sidebar: flat folder tree, expand/collapse, create folder/collection, rename/move/copy/delete via menu. Collection selection updates right pane and clears prior revealed values.
Right pane: breadcrumb, search by key, Add Variable, Import, Export, Reveal All / Hide All and Delete Selected. Table: checkbox | Key | Value | Remark. Checkboxes support row/all selection with clear selected count; define filtered select-all scope in UI.
Value displays fixed dots independent of length. Eye toggles reveal. Copy icons appear on hover or keyboard focus for Key and Value. Fetch actual value only on explicit action; never copy masked text. Show success only after clipboard write succeeds; offer safe manual copy fallback.
Add/edit dialog: Key, Value, Remark; empty value allowed; do not overwrite a value when editing remark only. Confirm destructive operations and show affected counts. Errors do not contain secrets.

## Screens
- Login (first page on an unauthenticated visit; no Setup page).
- Collections main view.
- Import: Paste Content / Upload File, mode selector, preview of counts and keys (masked values), confirm.
- Export: Download / Copy All and curl instructions with placeholder token and collection ID.
- Settings -> Users: user management and protected-user indicators.
- Settings -> Access Tokens: name/expiry, folder-grouped collection checkboxes, one-time token display, edit grants, revoke, inactive deletion and export command copy.
- Settings -> Security: Web-managed global IP whitelist switch and entries, current effective client IP and self-lockout prevention. See [confirmed RES-04.05](09-access-token-and-ip-whitelist-design.md).
- Settings -> Activity Log: paginated records with filters.
- Account: change own username/password and logout. No forced first-login password change or dedicated onboarding screen.

Use Naive UI and Lucide; do not add decorative complexity. Test keyboard navigation, loading/empty/error states, narrow layout, masking and secret state cleanup.

## Phase 06 — owner-confirmed design (2026-12-17)

The owner confirmed the overall UX proposal and explicitly required a compact layout and both light and dark themes. These decisions supersede conflicting earlier UI proposals (including the ordinary-copy manual dialog), not D01–D10 or any security/data contract.

| ID | Decision |
| --- | --- |
| D06-01 | Sign in directly to a full-window Collections workspace; no welcome dashboard. Keep the compact centered sign-in screen. |
| D06-02 | Shared application shell: top global navigation, independently scrolling left folder or settings navigation, right content, compact status/version bar. Settings shows one of Users, Access Tokens, Security, Activity Log or My account at a time. |
| D06-03 | Professional developer-tool visual style, existing green identity, system fonts, monospace for keys/values/commands, restrained motion, Naive UI and Lucide. |
| D06-04 | Consistent tables, menus, forms, dialogs, loading/error/empty states and nonmodal feedback; stable reveal/hide layout, direct clipboard copy without an ordinary-copy dialog, and independent Activity Log. |
| D06-05 | Compact high-density layout as the default; no separate density setting. Preserve legibility, keyboard focus and comfortable touch interaction. |
| D06-06 | Both Light and Dark skins on all pages; a one-click theme toggle, initial OS preference, explicit preference stored locally, no server settings or duplicated page implementations. |

### Layout and theme implementation guidance

Suggested desktop dimensions (CSS pixels, adjustable after visual review): top bar 48, sidebar 240, status bar 24, content padding 16, body font 14, secondary font 12, page title 20, table rows 34–36, normal buttons 30–32, directory rows 30, radius 4–6. Responsive layouts may adjust these dimensions and keep full functionality. Tables may scroll within their own region; long names must not obscure controls. Avoid unnecessary cards and repeated headings. Use semantic CSS design tokens and Naive UI theme configuration, not separate page trees. Suggested Light background #F6F8FA, surface #FFFFFF, border #E2E8F0, text #1F2937, accent #166556; Dark background #181A1F, surface #21242B, border #343840, text #E5E7EB, accent #5CC8A1. Validate actual foreground/background contrast in both themes; tune tokens as necessary.

Theme preference is non-sensitive local browser state only. Follow the system until an explicit Light or Dark choice is made; retain the choice on reload and sign-out/sign-in. A storage error must not prevent application use. Apply the theme to native controls, menus, overlays, dialogs, errors and sign-in, without remounting business views, reloading, losing unsaved input, exposing secrets or fetching business data. Minimize first-paint mismatch.

### Interaction rules

- Preserve fixed Folder -> Collection -> Variable hierarchy, filtered selection semantics and all actions. Compact contextual menus, distinct icons, persistent accessible names, focus restoration and touch access.
- Reserve eye/copy action space and keep row geometry stable for masked, empty, long and multiline values. Provide an explicitly requested full-value reading/editing path that preserves exact content. Never prefetch plaintext or use plaintext in tooltips before reveal. Clear disclosed values and invalidate stale requests at the established security boundaries; preserve focus on the reveal control.
- Copy Key, Value, All, Token and Command directly where supported; no manual-copy popup or additional secret disclosure for ordinary copy. Show success only after a real clipboard write succeeds. Verify secure and trusted LAN HTTP cases, including async secret fetch and denied permissions; any constrained fallback must be tested and safe, otherwise show a clear nonmodal failure without exposing secrets or silently changing values. The one-time token presentation and explicit value editor are not ordinary-copy popups and must remain usable. Do not promise that all browsers can write clipboard on insecure origins.
- Keep import modes, exact text editor, preview, destructive count confirmation, expiry and conflict semantics. Use a larger responsive dialog, structured preview, and consistent controls. Preserve export profile, diagnostic keys and placeholder-token curl commands.
- Users and Access Tokens use compact tables with clear status and action menus. Preserve protected-account rules, grant semantics and one-time token display. Security retains current effective IP, health/export warnings, self-lockout prevention and explicit Save. Activity Log retains every existing filter, UTC date/time, actor/action/outcome, target, affected, source IP, detail and pagination; move secondary fields to accessible details only if still easy to inspect. No new audit features.
- Use nonmodal transient success feedback, contextual validation and durable errors, guarded pending mutations, clear destructive confirmations and differentiated loading, empty and no-match states. Preserve keyboard access, focus, labels, semantics and English translation keys. No real secrets in screenshots or reports.

See the [Phase 06 task](../tasks/phase-06-ui-polish.md) for implementation scope and acceptance evidence.
