# Product requirements

## Users and initialization
- On first account initialization at service startup, create protected user ID 1 from `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD`. Both must be valid; no default credentials, Setup page, Setup API or public registration. Persist initialization state atomically with the account. On later starts ignore both variables, including changed or missing values. If initialized but ID 1 is absent, fail closed.
- `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account. No forced first-login change or configuration cleanup.
- Username/password login; all users share business permissions. Users can create, disable, delete and reset passwords of ordinary users.
- User 1 cannot be deleted, disabled, renamed or have credentials reset by another user. All users may change their own username and password. Local CLI password recovery is supported.
- No role, organization, workspace or invitation system.

## Collections
- Exactly two levels: Folder -> Collection. No nested folders. A collection is a dotenv document.
- Folder names unique globally; collection names unique within their folder; variable keys unique within collection. Names are user-defined.
- Create, rename, delete folders and collections; move and copy collections across folders. No automatic token access to new/copied collections.
- Variable fields: Key, Value, Remark. Add, edit, search by key, select rows, select all, bulk delete. Empty value is valid.
- UI lists keys and remarks, with fixed-length masked values. Reveal individual/all; copy key/value. Hover reveals copy control; keyboard access required.
- Values are encrypted and reversible; the metadata list must not return plaintext. Fetch plaintext only through explicit actions.

## Import and export
- Paste or upload dotenv text. Preview changes and counts, then confirm; reject duplicate keys within input with line numbers; atomic import.
- Modes: Merge & Overwrite (default), Merge & Skip, Replace All. Do not map comments to remarks automatically or execute commands.
- Download, Copy All and curl API use common server serialization. One collection per request; stable collection ID for automation.
- UTF-8 no BOM, LF, key ascending, no remarks. Do not expand references or evaluate expressions. Preserve logical value exactly or fail without partial output.
- Official compatibility targets: Docker Compose, Node.js --env-file, npm dotenv. Verify actual parser results rather than trusting file appearance.

## Tokens
- Any authenticated user can manage named tokens. One token may authorize multiple explicit collection IDs. Read-only export of one collection per request.
- Reveal random token once; store hash only. Optional expiry, revocation, last use and creator audit metadata. Creation user deletion/disable does not revoke token.
- Allow editing grants. Rename/move does not change grants. Deleting a collection removes its grants. New collections are not automatically granted.

## Operations
- Activity log for important auth, user, folder, collection, variable, import/export, reveal and token actions, without plaintext secrets. A copy-triggered fetch can be audited; clipboard completion itself is not a server-verifiable event.
- CLI safe SQLite backup and offline restore with original master key.
- Required startup master key; reject absent, malformed or wrong key. No auto-generated default key.
- Initial UI English; i18n infrastructure for future locales.
