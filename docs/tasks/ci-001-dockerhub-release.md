# CI-001 — Docker Hub publishing (2026-12-19)

Owner approved release automation only, modeled on cert-checker. No tag creation, actual registry upload, production release, AC04/AC06 closure, or expansion of Phase 07 work is authorized by this task.

- Docker Hub repository: `193002818/envshelf`, public, linux/amd64 initially.
- Only pushed Git tags trigger publishing: `v-trial-YYYYMMDD-NN` (valid calendar date, sequence 01–99), or canonical `vMAJOR.MINOR.PATCH` (e.g. `v0.0.1`). No automatic build publication from branch pushes or PRs.
- Each successful publication uses three tags for one image: exact Git tag, Git tag suffixed by UTC build time `YYYY-MM-DDTHH_MM_SS` matching cert-checker, and channel alias `trial` or `latest` respectively. Fixed tags must never be overwritten. A trial never modifies latest.
- Run complete existing Foundation CI against tagged commit before registry publishing. Build from exact tagged source and embed the tag in both CLI and Web version. Never package real credentials or data.
- Validate tag syntax, main ancestry, version, fixed-tag absence and registry credentials. Configure Docker Hub immutable tags for `^v.*$` to enforce immutability server-side. Explicit owner approval of the accepted formal tag is required before production release, respecting the existing Phase 08 gate. On 2026-12-27 the owner removed the extra repository release-enable switch; the rest of the release validation is unchanged.
- Add reproducible automated tag-policy tests and CI coverage; actual publishing remains a separately authorized owner action after repository setup.

## Follow-up — owner instruction (2026-12-19)

Do not hardcode the Docker Hub account in scripts or the workflow. Derive the image namespace from `DOCKER_HUB_USERNAME`, validate credentials without logging their values, and retain immutable fixed-tag preflight and the existing release gate. First trial publication failed before login/push; the precise cause was not determined. Keep the failed Git tag intact and use a new tag for the corrected workflow.


## Owner-approved CI-002 scheduling amendment (2026-12-19)

The owner approved [CI-002](ci-002-scoped-validation.md), superseding only the requirement that every Trial tag rerun the full Foundation suite. Trial baseline is allowed only when the exact tagged commit has a successful scoped main CI Gate; otherwise full is mandatory. Formal release still requires full validation and explicit owner authorization. Both channels smoke-test the exact versioned image before registry push. All other publication constraints and immutable-tag rules remain.
