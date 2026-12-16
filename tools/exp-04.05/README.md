# EXP-04.05 independent Access Token experiment

Run once from a clean committed checkout on Linux amd64 with Git, Python 3.12+ and Docker Engine with BuildKit. The host does not need Go, Node, npm or Chrome. Docker needs temporary network access to pull the pinned build and Playwright images and dependencies.

Run: ./tools/exp-04.05/run.sh

The runner archives the committed HEAD into a unique temporary directory and refuses tracked modifications. It builds three disposable stages from the pinned deployment Dockerfile: the production runtime image, a checks image that runs the complete Go suite (including TOK01–TOK15 and the OpenAPI contract test), and a digest-pinned Playwright/Chrome lab image. The lab executes the repository's real Chrome account and Access Token flows on loopback and simulated LAN origins, then runs a separate HTTP/API persistence probe. The exact Node/npm/Chrome and Docker versions, source SHA, image IDs/sizes, fixture hashes and commands are recorded.

The probe uses synthetic credentials and a fresh temporary database/master key. It verifies the esat_ format and 32-byte Base64URL payload, cookie-only management, one-time disclosure, overlapping manual rotation, revision/no-op behavior, explicit grant clearing, metadata persistence across a server restart, and absence of plaintext credentials from database files and server logs. SHA-256 storage, detailed transaction failures, concurrency, limits, creator independence, expiry boundaries and browser-storage cleanup are asserted by the Go and Chrome suites. No real keys or owner data are used.

Test containers have no external network, use two CPUs and 4 GiB memory, and publish no ports. The simulated LAN origin is routed through a loopback-only proxy. No owner volume, browser profile, master key or data directory is mounted. Only uniquely tagged images created by this run are removed. Docker base layers and build cache are retained; no prune is performed. No RSS acceptance threshold is applied in P04.05; resource scaling is reserved for P04.08.

The terminal prints UTC START and SUCCESS/FAILED with monotonic elapsed seconds through cleanup. Keep the single local-reports/exp405-*.tar.gz archive. It contains result.json, report.md, manifest.json, commands.log and sha256.txt. From an extracted archive directory run sha256sum -c sha256.txt. The archive contains no credential plaintext. A successful independent run complements hosted CI; it does not itself formally close P04.05.
