# Confirmed product decisions

These decisions were approved in the product discussion on 2026-12-14. Subsequent implementation details may be proposed separately; do not silently change these decisions.

| ID | Decision |
| --- | --- |
| D01 | Fixed Folder -> Collection -> Variable model; folders never nest; use names such as backend-dev and backend-test rather than deeper levels. |
| D02 | Internal user creation, no public registration or Setup page/API. First account initialization at startup uses ENVSHELF_USERNAME and ENVSHELF_PASSWORD to create ID 1 atomically; later startups ignore them and preserve database credentials. All users may change their own username/password. ID 1 protected from deletion, disable, rename and password reset by others. Equal business permissions; CLI password recovery. |
| D03 | Access Token is independent of user lifecycle; explicit many-to-many grants to collections; one collection per export; read-only; named, revocable, optional expiry; one-time plaintext; hashed storage; global Settings management. |
| D04 | Reversible authenticated AES-256-GCM encryption of values; deployment must supply master key on startup. No default or automatic key. Key/remark plaintext, password/token hashed. Validate key at startup; never log secrets. |
| D05 | Paste/upload dotenv; preview; Merge & Overwrite default, Merge & Skip, Replace All; transactional import; duplicate input keys rejected; no automatic remark conversion or command execution. |
| D06 | Dotenv-only browser download, copy all and curl; one stable collection ID; shared serialization; test Docker Compose, Node.js and npm dotenv; UTF-8/no BOM/LF, sorted keys, no remarks; no cache; fail rather than alter values. |
| D07 | Preserve logical values; no interpolation, inheritance, cross-collection references or evaluation. |
| D08 | Activity log and CLI SQLite backup/offline restore in v1; no version history, trash or scheduled/remote backups. |
| D09 | Go + Vue 3 + TypeScript + SQLite, embedded frontend, standard-library-first, direct SQL/no ORM, Docker and native binaries; tests and resource measurements; AGENTS.md. |
| D10 | EnvShelf / envshelf, MIT license, English initial UI with i18n extensibility. |

## Clarifications

D02 revised with owner approval on 2026-12-14: startup environment initialization supersedes the earlier browser Setup flow. `ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account. Leaving the initial variables configured is allowed; no forced password change, deletion of configuration or automatic cleanup. Protect deployment secrets.

The product-level requirement is literal value round-trip; a single universal dotenv syntax is not assumed. If common serialization cannot preserve a value across supported parsers, report the incompatibility or propose a tool-specific export profile for owner review.

On 2026-12-15, the owner confirmed all seven [RES-04.03 dotenv decisions](04-dotenv-decisions.md), binding clarifications of D05–D07: independent storage/export contracts, one Compatible Dotenv profile, whole-export rejection, deferred specialized profiles, strict import grammar and validation, and exact logical/byte round-trip. D01–D10 remain in force. No Phase 04 implementation is authorized by these decisions alone.

On 2026-12-15, the owner confirmed all nine [RES-04.05 decisions](../design/09-access-token-and-ip-whitelist-design.md), including explicit approval to expand Phase 04 with global IP whitelist Web configuration, durable runtime policy, trusted proxies and offline recovery. These are binding clarifications/additions to D03, D04, D06 and D08; the original decisions otherwise remain in force. Implementation is not yet authorized.

Collection grants are many-to-many (supersedes the earlier single-collection token proposal). The protected account rule supersedes the earlier last-active-user-only guard. Master key is mandatory (supersedes automatic generation).

Resource targets are provisional until measurement methodology is approved. Product naming does not establish trademark availability.
