# UI design

## Phase 01

The single status page displays the product name, description, development version, backend connectivity and development notice. It checks `/healthz` on mount and on an accessible refresh action. A five-second timeout, bad response or network failure shows Unavailable. Strings come from English Vue I18n keys. No setup or business screens exist.

## Phase 02

The English Vue application checks the current session on mount. Signed-out visitors see Sign in with a backend health indicator. Signed-in visitors see Overview with version and health, Settings → Users and My account. The user list marks protected, current and disabled accounts. Controls for other ordinary users open native modal dialogs, including confirmations for reset, disable and delete. Escape cancels while idle. Password fields use current-password or new-password autocomplete. The application clears password state after requests and on dismissal. Credentials never go into web storage or URLs. An invalid session returns the user to sign-in. Password changes also sign the user out. No onboarding step is required.

Change username displays the signed-in username in a read-only field. Reopening the dialog reflects a successful rename. Add user, Change password and Reset password share a live checklist for [mandatory requirements](05-security-design.md#new-and-existing-passwords) and a separate optional symbol recommendation. Each item has a labeled status icon. Local checks help correct the entry before submission. Server validation remains authoritative. Password fields accept native paste and reject pasted control characters with a message before single-line inputs can discard line breaks. Sign-in and current-password fields have no new-password checklist.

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
- Settings -> Access Tokens: name/expiry, folder-grouped collection checkboxes, one-time token display, edit grants, revoke.
- Settings -> Activity Log: paginated records with filters.
- Account: change own username/password and logout. No forced first-login password change or dedicated onboarding screen.

Use Naive UI and Lucide; do not add decorative complexity. Test keyboard navigation, loading/empty/error states, narrow layout, masking and secret state cleanup.
