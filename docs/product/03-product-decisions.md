# Confirmed product decisions

These decisions were approved in the product discussion on 2026-12-14. Subsequent implementation details may be proposed separately; do not silently change these decisions.

| ID | Decision |
| --- | --- |
| D01 | Fixed Folder -> Collection -> Variable model; folders never nest; use names such as backend-dev and backend-test rather than deeper levels. |
| D02 | Internal user creation, no public registration; first setup creates ID 1, protected from deletion, disable and password reset by others. Equal business permissions; CLI password recovery. |
| D03 | Access Token is independent of user lifecycle; explicit many-to-many grants to collections; one collection per export; read-only; named, revocable, optional expiry; one-time plaintext; hashed storage; global Settings management. |
| D04 | Reversible authenticated AES-256-GCM encryption of values; deployment must supply master key on startup. No default or automatic key. Key/remark plaintext, password/token hashed. Validate key at startup; never log secrets. |
| D05 | Paste/upload dotenv; preview; Merge & Overwrite default, Merge & Skip, Replace All; transactional import; duplicate input keys rejected; no automatic remark conversion or command execution. |
| D06 | Dotenv-only browser download, copy all and curl; one stable collection ID; shared serialization; test Docker Compose, Node.js and npm dotenv; UTF-8/no BOM/LF, sorted keys, no remarks; no cache; fail rather than alter values. |
| D07 | Preserve logical values; no interpolation, inheritance, cross-collection references or evaluation. |
| D08 | Activity log and CLI SQLite backup/offline restore in v1; no version history, trash or scheduled/remote backups. |
| D09 | Go + Vue 3 + TypeScript + SQLite, embedded frontend, standard-library-first, direct SQL/no ORM, Docker and native binaries; tests and resource measurements; AGENTS.md. |
| D10 | EnvShelf / envshelf, MIT license, English initial UI with i18n extensibility. |

## Clarifications

The product-level requirement is literal value round-trip; a single universal dotenv syntax is not assumed. If common serialization cannot preserve a value across supported parsers, report the incompatibility or propose a tool-specific export profile for owner review.

Collection grants are many-to-many (supersedes the earlier single-collection token proposal). The protected account rule supersedes the earlier last-active-user-only guard. Master key is mandatory (supersedes automatic generation).

Resource targets are provisional until measurement methodology is approved. Product naming does not establish trademark availability.
