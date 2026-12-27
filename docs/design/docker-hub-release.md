# Docker Hub publication standard

Owner-confirmed 2026-12-19. Implementation task: [CI-001](../tasks/ci-001-dockerhub-release.md). Registry: [193002818/envshelf](https://hub.docker.com/r/193002818/envshelf), public, Linux AMD64 initially.

## Naming

Only a pushed Git tag triggers publication. Branch pushes and pull requests do not publish.

| Channel | Git tag / fixed image tag | UTC timestamp image tag | Rolling image tag |
| --- | --- | --- | --- |
| Trial | `v-trial-20261219-01` | `v-trial-20261219-01-2026-12-19T01_30_25` | `trial` |
| Release | `v0.0.1` | `v0.0.1-2026-12-19T01_30_25` | `latest` |

Trial format: `v-trial-YYYYMMDD-NN`; calendar date chosen by the publisher, sequence 01–99. Release format: `vMAJOR.MINOR.PATCH` with canonical nonnegative integers (no leading zeros). Both fixed tags reference the same image as the channel alias at publication. The build timestamp is UTC, derived with `date -u '+%Y-%m-%dT%H_%M_%S'` (CertChecker's format with explicit UTC). It records build start, not a guaranteed registry publication time. Git tags and fixed image tags must not be repointed or reused. Trial publication never changes latest.

## One-time owner setup

1. Create public Docker Hub repository `193002818/envshelf`.
2. In Docker Hub repository Settings / General, choose **Specific tags are immutable**, regex `^v.*$`; leave `trial` and `latest` mutable. See [Docker Hub immutable tags](https://docs.docker.com/docker-hub/repos/manage/hub-images/immutable-tags/). This is required for server-side enforcement; workflow preflight alone does not prevent a concurrent external writer.
3. In GitHub repository Settings / Secrets and variables / Actions, create `DOCKER_HUB_USERNAME` (your lowercase Docker Hub login/namespace) and `DOCKER_HUB_TOKEN` (a repository-authorized write token). Do not commit the token or reuse it in plain text. Use the least privileges available; the workflow does not require registry delete permissions.
   The workflow derives the image as `$DOCKER_HUB_USERNAME/envshelf`; for this project the configured target remains `193002818/envshelf`. The account is not hardcoded in scripts. Missing or malformed values produce named diagnostics without displaying credentials. Docker login, registry preflight, and pushes are separately identifiable.
4. The owner explicitly authorizes formal publication by pushing the accepted release tag. No additional repository Actions variable is required. On 2026-12-27 the owner removed the former `ENVSHELF_ENABLE_RELEASE` switch to simplify publishing and forks; valid tag syntax, main ancestry, full exact-revision validation and registry immutability/credentials remain mandatory. This workflow does not itself certify any acceptance gate.

## Publish

From a clean local checkout, update main and confirm the intended accepted revision before creating a new tag. The examples below are instructions, not previously published tags.

```bash
git switch main && git pull --ff-only origin main
git tag v-trial-20261219-01
git push origin v-trial-20261219-01
```

After formal release authorization, the equivalent release example is:

```bash
git tag v0.0.1
git push origin v0.0.1
```

The independent [publication workflow](../../.github/workflows/release.yml) validates the tag and requires its commit to be on main, then selects validation according to [CI-002](ci-strategy.md): Trial uses the baseline only if the same tagged commit has a successful main CI Gate, otherwise full; formal Release always runs full Foundation (Ubuntu, Windows, consumers, imports, race/browser/Docker coverage). Every selected job and CI Gate must succeed before publication. It writes the exact Git tag into the build workspace's version.txt (without modifying Git), builds the same pinned multi-stage Dockerfile once, checks the resulting CLI version, applies the three local tags, and smoke-tests the exact versioned image before registry access. Web, CLI and the runtime-info endpoint use the source version file. The publication workflow also passes the same full commit SHA used by the OCI revision label to the Docker build, which embeds it into the binary. The exact-image smoke test checks /info against the CLI version and expected commit before registry access. OCI version, source and revision labels identify the image. Registry preflight requires both fixed tags to be absent, rejects ambiguous registry errors, and pushes both fixed tags before updating the rolling channel. Credentials are passed via stdin and are not available to earlier test/build jobs. No actual tag or image is produced by a PR.

The initial trial `v-trial-20261219-01` passed the full Foundation CI and built the versioned image, but failed before authentication or push ([run 50430111229](https://github.com/valuetodays/envshelf/actions/runs/50430111229)). The exact failed command was not identified. Keep the Git tag unchanged as failure evidence. A changed workflow requires a new trial tag after main CI succeeds.

Publish one tag at a time and wait for it to finish. Channel publishing jobs are serialized, but GitHub concurrency does not guarantee queued order. Never publish an older tag simply to roll back a rolling alias. If a partial push succeeds before a later failure, do not delete or overwrite a fixed tag or blindly rerun: inspect the registry, then either repair the remaining alias from the verified published image with explicit owner approval or create a new publication tag. Different channels are independent.

## Install and update

Pin an exact image tag for reproducible deployments:

```yaml
image: 193002818/envshelf:v-trial-20261219-01
```

For a disposable test environment, use `193002818/envshelf:trial`. With existing compose credentials and data mapping:

```bash
docker compose pull && docker compose up -d
```

For deployment use `image:` rather than the local `build:` configuration. Use the versioned tag for production rather than an unpinned alias. Back up the database and preserve the original master key before upgrading; downgrading an image does not automatically reverse schema migrations. Do not discard the data volume when updating persistent installations.

## Verification

CI runs the tag policy and mocked registry preflight tests, then the selected baseline or full integration matrix and exact-image smoke. An actual publication is separately verified by the owner with the expected three registry tags, a successful pull, and matching CLI/UI versions. No publication or formal release is implied by the introduction of this workflow.
