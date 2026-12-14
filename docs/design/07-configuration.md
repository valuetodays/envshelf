# Configuration and recovery

| Variable | Behavior |
| --- | --- |
| `ENVSHELF_MASTER_KEY` | Canonical standard Base64 with padding, decoding to exactly 32 bytes. No whitespace. Use independent cryptographically random bytes. |
| `ENVSHELF_MASTER_KEY_FILE` | Alternative path to the same encoding, optionally ending in one LF or CRLF. No BOM or other whitespace. Prefer a private file or mounted secret. |
| `ENVSHELF_DATA_DIR` | Defaults to `data` under the working directory. Creates missing directories. Database filename is `envshelf.db`. |
| `ENVSHELF_LISTEN_ADDR` | Defaults to `127.0.0.1:8080`. Use a TCP host and numeric port 1–65535, e.g. `[::1]:8080`. Empty host and wildcard IP expose network interfaces. |
| `ENVSHELF_ORIGIN` | Optional exact public HTTPS origin without trailing slash, path, credentials, query or fragment. Empty or absent selects loopback HTTP. |
| `ENVSHELF_USERNAME`, `ENVSHELF_PASSWORD` | Required only on first account initialization. |

Only the process environment supplies settings. No implicit dotenv loading. Exactly one key variable must be present. Even an empty second variable conflicts. No source takes priority and there is no generated fallback. Unset the unused variable. Explicit empty key, data directory and listen address settings are invalid. Both `serve` and offline password recovery load these settings. Environment credentials can be visible to process or container inspection. Never pass a key as a command argument or print it. Restrict the file and its parent directory to the service account.

Paths use native OS syntax relative to the working directory or absolute paths such as `C:\EnvShelf\data` and `/var/lib/envshelf`. Use absolute paths for services. Changing directories can select a different, empty database. Keep the key separate from the database and protect both with OS permissions or Windows ACLs. Use a dedicated local directory with one service instance. Do not let untrusted users replace files, directories or links.

## Initial account

Pass these variables to the process. Compose may also source them from a private `.env` file. Replace both placeholders.

```dotenv
ENVSHELF_USERNAME=<your-username>
ENVSHELF_PASSWORD=<choose-a-strong-initial-password>
```

`ENVSHELF_USERNAME` and `ENVSHELF_PASSWORD` are used for initial account creation only. After your first login, please change your username and password and securely save your updated credentials. Subsequent changes to these environment variables will not affect the existing account.

Both values must be valid on first account initialization; no defaults. After initialization both may remain configured or be absent, and are ignored on every subsequent startup. No automatic configuration edits or cleanup. Protect the deployment configuration, do not commit actual credentials, and never print them. Master key requirements are unchanged. If login credentials are lost, use the documented local CLI recovery procedure rather than editing initialization variables.

The first startup or Phase 01 upgrade may commit the verifier and migration before rejecting missing or invalid account inputs. Correct the inputs and retry with the same directory and key. Username rules are case-sensitive ASCII letters, digits, dot, underscore and hyphen, 3–32 characters with a letter or digit first. Passwords require 12–128 Unicode code points within 256 UTF-8 bytes, without control characters or all-whitespace input. No forced change. Missing or inconsistent initialized account state blocks startup and requires investigation or a known-good offline copy.

## Offline password recovery

1. Stop EnvShelf. Ensure exclusive operator access to the original data directory and original master key. Reuse the same configuration and working directory. Keep the same volume and Compose project for containers.
2. Run `./bin/envshelf user reset-password --id 1` (Windows uses `.\bin\envshelf.exe`). With Compose, use `docker compose -f deploy/compose.yaml stop` followed by `docker compose -f deploy/compose.yaml run --rm --no-deps envshelf user reset-password --id 1` from an interactive terminal.
3. Enter the same new password twice without echo. No password arguments, pipes or redirected input. Success revokes every session of ID 1 and preserves the username. Restart normally, sign in with the current username and new password, and store them securely.
4. A missing database, incorrect key, incomplete upgrade, invalid account state, non-terminal input, invalid password or mismatch fails recovery. The command never initializes or migrates the database. Verify configuration and permissions before retrying. A lost master key cannot be reset this way.

## Deployment

The [Dockerfile](../../deploy/Dockerfile) sets `/data` and `0.0.0.0:8080` inside the container. The [Compose example](../../deploy/compose.yaml) publishes only `127.0.0.1:8080` and mounts the required host key file at `/run/secrets/master_key`. Compose uses the host variable for the source path. It passes only the container path to the application. Grant UID/GID 10001 read access to the key and read/write/search access to the data directory. A new named volume inherits the image directory permissions. Check existing volumes and bind mounts separately. Do not mount the key in the data volume or copy it into the image.

For development, use HTTP on 127.0.0.1, localhost or [::1] only. For production set `ENVSHELF_ORIGIN=https://env.example.com` using the exact browser origin, including any non-default port. Terminate HTTPS at a trusted reverse proxy, preserve Host, Origin and paths, and restrict backend access to the proxy. Use HTTPS exclusively. The setting enables Secure cookies and origin checks, and does not provide TLS itself. Forwarded headers are ignored. Suppress credentials, cookies and bodies in proxy logs. The public health check needs no Origin. Allow at least 15 seconds for termination. See the [run commands](../../README.md).

## Build-time network configuration

The Dockerfile accepts the optional GOPROXY build argument (default https://proxy.golang.org,direct). Compose forwards the host GOPROXY variable with the same default, including during container smoke tests. This is not an EnvShelf runtime setting; it applies only in the Go build stage. Dependency download traces are enabled and checksum verification remains enabled. Do not put secrets in build arguments. See the README for network troubleshooting.

## Failure handling

1. Stop all instances. Confirm the intended directory, volume, file permissions and original key source without displaying its contents. An occupied port can fail after database initialization. Retry with the same key.
2. Keep a failed database and any SQLite sidecars together under their original names. Never delete a journal, edit the verifier, or try a new key to repair a database. If read-only authentication requires journal recovery, preserve the original and have an operator perform SQLite recovery and integrity checks on an offline copy before retrying with the original key. See [SQLite recovery](https://www.sqlite.org/atomiccommit.html).
3. For a confirmed interrupted **first** initialization with no prior data, preserve the failed directory and point the service at a new empty directory. Otherwise restore a known-good consistent database with its original key. Corruption or loss of the key has no application bypass. No restore command is implemented in this phase.
