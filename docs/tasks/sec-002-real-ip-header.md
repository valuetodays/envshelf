# SEC-002 — Configurable real IP header (2026-12-19)

Owner observed Docker gateway IP in trial-04 Activity Log. Container inspection confirmed ENVSHELF_TRUSTED_PROXIES unset; existing Nginx overwrites X-Real-IP. Owner requires simple opt-in header configuration with optional trusted proxy list; explicit implementation authorization received. HTTPS alone does not protect forwarding headers.

| Header name | Trusted proxies | Behavior |
| --- | --- | --- |
| Empty/unset | Empty/unset | TCP peer only; ignore forwarded headers |
| Empty/unset | Nonempty | Existing strict X-Real-IP behavior |
| Explicit | Empty/unset | Accept exactly one valid bare IP from configured header; absent header uses TCP peer (direct health/Prometheus still work) |
| Explicit | Nonempty | Only trusted peers may supply selected header; trusted peer must supply exactly one valid IP; untrusted peers use TCP peer |

Validate header names at startup (ASCII letters, digits, hyphen; maximum 128 bytes), case-insensitive. Reject present empty, duplicate, list, malformed or zoned IP values in trusted/header-only paths. Normalize mapped IPv4, never process forwarded chains. No automatic trust from HTTPS or header presence alone. Existing strict/default behavior unchanged. Use one effective IP for source audit, global, access token and metrics admission; preserve Host/Origin, cookies, data and migrations.

Header-only mode delegates trust to deployment. Nginx must overwrite, never preserve the selected header, and the administrator must prevent untrusted clients from directly reaching a listener with arbitrary headers; otherwise audit and all IP restrictions can be spoofed. HTTPS does not prevent this. Emit one startup warning; explain simple and strict deployment options in README, including direct Prometheus and health probes. Do not silently weaken existing deployments.

Verify resolver matrix, invalid config, real HTTP handlers with audit, global and token checks, direct metrics and health, and existing cumulative full CI. No new tag or release authorized.

## Related observed performance evidence

Owner's trial-04 Activity Log shows sign-ins at 13:04:27.019 and 13:54:04.304 UTC. Second sign-in reproduced the RSS increase to 79.21 MiB at 13:54:45 UTC, returning to 14.58 MiB, with eight goroutines and heap approximately 64 MiB. The existing Argon2id KDF uses 64 MiB per derivation; evidence supports transient login allocation, not a demonstrated leak or restart-only issue. Preserve password security parameters. Record for future S02, not formal performance acceptance. Uptime panel observed increasing in deployed trial; full restart-reset verification remains pending.
