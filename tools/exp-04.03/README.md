# EXP-04.03

Run from a clean checkout on Linux amd64 with Python 3.11+, Git, a local Docker Engine 29.10.1 and Compose v5.8.1. Use a normal account with Docker access and a local default socket. Allow image pulls and registry.npmjs.org for preparation. The runner checks the server, plugin, image digests, Go, Node, npm and dotenv versions. It never installs host tools.

```sh
./tools/exp-04.03/run.sh
```

Console output and report.md show START and SUCCESS or FAILED. result.json records events, started_at and ended_at (UTC RFC 3339 with milliseconds), and duration_seconds measured on a monotonic clock from startup through experiment cleanup, before report writing. The console prints SUCCESS only after evidence files are written.

Keep the printed local-reports/exp403… directory. Check the exit code and report.md, then run `sha256sum -c sha256.txt` inside that directory. result.json records versions, commit, commands, exits and completed checks. manifest.json hashes each expected map as sorted Python JSON (UTF-8, ensure_ascii=False, default separators) and each successful file as emitted. consumer-results.json has observed hashes, extra/missing keys and byte mismatches, including both config observations. CON01 includes an explicit absent sentinel. go.txt and Fuzz*.txt give assertion and fuzz details. A failure stops the run with a nonzero exit. Any minimized inputs go under testdata. Do not treat incomplete groups as passes.

The built-in C01–C10 and N01 are **Reconstructed** from RES-04.02 descriptions. Additional synthetic inputs include seed 403, normalization, control and whitespace probes. C09 and all negative cases stay inside Go. The runner inventories and hashes regular files under /tmp/envshelf-res04020[1-5].* without executing historical scripts. These are observations, not authentication of old hashes or claims of original replay. Compare with historical manifests before attributing original provenance.

Optional positional arguments are JSON files containing independent positive synthetic string maps. Only reviewed maps or inert keys A, B, BASE, V followed by digits and ES_PROBE_ identifiers (except reserved ES_PROBE_EXTRA) are accepted. Never supply real data. For example, `./tools/exp-04.03/run.sh /tmp/synthetic-map.json`. Unrecognized historical formats need review before conversion.

Go runs on a temporary package copy with the test adapter, no network and no application data. The only npm dependency is dotenv 18.0.10 (BSD-2-Clause), locked by integrity for CON05/06. Revalidate the corpus and lock when changing consumer versions. Installation disables scripts. Consumption uses isolated networkless containers, no shell sourcing and absolute probe paths. Node subprocesses start with an empty environment. Compose has a minimal host environment and fixed container hostname. Service observations subtract unchanged baseline keys outside the expected map. CLI interpolation only observes explicitly mapped keys and the injection sentinel. Runtime-sensitive names are represented by safe constants. Conflicting inherited settings or arbitrary startup flags are outside the result.

CI uses the same entrypoint on a disposable Ubuntu VM and uploads the evidence as exp-04.03. This does not replace independent owner verification.
