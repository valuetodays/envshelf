# Phase 01 configuration and recovery

| Variable | Behavior |
| --- | --- |
| `ENVSHELF_MASTER_KEY` | Canonical standard Base64 with padding, decoding to exactly 32 bytes. No whitespace. Use independent cryptographically random bytes. |
| `ENVSHELF_MASTER_KEY_FILE` | Alternative path to the same encoding, optionally ending in one LF or CRLF. No BOM or other whitespace. Prefer a private file or mounted secret. |
| `ENVSHELF_DATA_DIR` | Defaults to `data` under the working directory. Creates missing directories. Database filename is `envshelf.db`. |
| `ENVSHELF_LISTEN_ADDR` | Defaults to `127.0.0.1:8080`. Use a TCP host and numeric port 1–65535, e.g. `[::1]:8080`. Empty host and wildcard IP expose network interfaces. |

Only the process environment supplies settings. No implicit dotenv loading. Exactly one key variable must be present. Even an empty second variable conflicts. No source takes priority and there is no generated fallback. Unset the unused variable. Explicit empty values are invalid. The CLI reads settings only for `serve`. Environment credentials can be visible to process or container inspection. Never pass a key as a command argument or print it. Restrict the file and its parent directory to the service account.

Paths use native OS syntax relative to the working directory or absolute paths such as `C:\EnvShelf\data` and `/var/lib/envshelf`. Use absolute paths for services. Changing directories can select a different, empty database. Keep the key separate from the database and protect both with OS permissions or Windows ACLs. Use a dedicated local directory with one service instance. Do not let untrusted users replace files, directories or links.

## Planned Phase 02 account initialization

These settings are not implemented in Phase 01. Phase 02 will accept the following process environment variables, which Docker Compose may pass from its `.env` file:

```dotenv
ENVSHELF_USERNAME=admin
ENVSHELF_PASSWORD=<choose-a-strong-initial-password>
```

`ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account.

Both values must be valid on first account initialization; no defaults. After initialization both may remain configured or be absent, and are ignored on every subsequent startup. No automatic configuration edits or cleanup. Protect the deployment configuration, do not commit actual credentials, and never print them. Master key requirements are unchanged. If login credentials are lost, use the documented local CLI recovery procedure rather than editing initialization variables.

## Deployment

The [Dockerfile](../../deploy/Dockerfile) sets `/data` and `0.0.0.0:8080` inside the container. The [Compose example](../../deploy/compose.yaml) publishes only `127.0.0.1:8080` and mounts the required host key file at `/run/secrets/master_key`. Compose uses the host variable for the source path. It passes only the container path to the application. Grant UID/GID 10001 read access to the key and read/write/search access to the data directory. A new named volume inherits the image directory permissions. Check existing volumes and bind mounts separately. Do not mount the key in the data volume or copy it into the image.

Restrict direct HTTP access to a trusted network. Terminate HTTPS at a reverse proxy forwarding the original paths to the loopback port. No forwarded identity or scheme headers are trusted. No public origin is needed for the status page. Allow at least 15 seconds for termination. See the [run commands](../../README.md).

## Build-time network configuration

The Dockerfile accepts the optional GOPROXY build argument (default https://proxy.golang.org,direct). Compose forwards the host GOPROXY variable with the same default, including during container smoke tests. This is not an EnvShelf runtime setting; it applies only in the Go build stage. Dependency download traces are enabled and checksum verification remains enabled. Do not put secrets in build arguments. See the README for network troubleshooting.

## Failure handling

1. Stop all instances. Confirm the intended directory, volume, file permissions and original key source without displaying its contents. An occupied port can fail after database initialization. Retry with the same key.
2. Keep a failed database and any SQLite sidecars together under their original names. Never delete a journal, edit the verifier, or try a new key to repair a database. If read-only authentication requires journal recovery, preserve the original and have an operator perform SQLite recovery and integrity checks on an offline copy before retrying with the original key. See [SQLite recovery](https://www.sqlite.org/atomiccommit.html).
3. For a confirmed interrupted **first** initialization with no prior data, preserve the failed directory and point the service at a new empty directory. Otherwise restore a known-good consistent database with its original key. Corruption or loss of the key has no application bypass. No restore command is implemented in this phase.
