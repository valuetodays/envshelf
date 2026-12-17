# EXP-04.06 independent collection export experiment

Run once on Linux amd64 from the reviewed clean committed source with Git, Python 3.12+, Docker/BuildKit:

```sh
./tools/exp-04.06/run.sh
```

The isolated runtime/checks/lab builds use the existing pinned Docker bases and locked Go/npm dependencies, installing branded Google Chrome in the lab. No host Go, Node, npm, Chrome or curl is required. The lab's curl must be available. The runner executes the complete Go suite, real Chrome workspace/Access Token flows on loopback and simulated LAN, then a separate real HTTP/curl probe. No owner volumes, data, master key or ports are used. Test containers have no external network and use 2 CPUs and 4 GiB memory.

The probe compares session and Bearer bytes, zero-byte exports, exact success/error headers and no-store policy, grant isolation, mixed credentials, non-export denial, actual import/re-export including SHA-256, unchanged data after rejected export, curl temporary-file replacement, preserved destination on 401/403/422/revocation and truncated transport, and bootstrap-password, token and incompatible-value marker absence from observed database files/logs. Go tests cover additional consistency, maximum capacity, failure-audit behavior and decryption failure. Browser tests check actual download bytes and clipboard behavior. The pinned six-consumer corpus is cross-covered by the accepted P04.03 experiment: P04.06 does not change the serializer, and CI runs P04.03 and P04.06 on the same commit.

UTC START, SUCCESS/FAILED and monotonic elapsed time through cleanup are printed. Keep local-reports/exp406-*.tar.gz with commands.log, manifest.json, report.md, result.json and sha256.txt. No production data or resource threshold is exercised; P04.08 remains separate.
