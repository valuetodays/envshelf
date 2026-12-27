"""Fail-closed CI selection. No third-party dependencies."""
import json
import os
import re
import subprocess


FLAGS = (
    "linux", "windows", "browser", "race", "native", "phase05",
    "docker", "consumers", "import", "grafana", "release_policy", "perf_browser", "ui", "driver_standard",
)
METRICS = {
    "backend/internal/httpapi/metrics.go",
    "backend/internal/httpapi/metrics_linux.go",
    "backend/internal/httpapi/metrics_other.go",
    "backend/internal/httpapi/metrics_test.go",
}
PRESENTATION = {
    "frontend/src/style.css", "frontend/src/theme.ts", "frontend/src/time.ts",
    "frontend/src/Workspace.vue",
    "frontend/test/browser.mjs", "frontend/test/workspace.mjs",
    "frontend/test/shell-theme.mjs", "frontend/test/table-layout.mjs",
    "frontend/test/access-tokens.mjs", "frontend/test/import.mjs",
    "frontend/test/ui-baseline.mjs",
}
PUBLIC_DOC_ASSETS = {
    "README.zh-CN.md",
    "docs/screenshots/collections-dark.png",
    "docs/screenshots/collections-light.png",
    "docs/screenshots/comparison-light.png",
    "docs/screenshots/import-preview-light-1440.png",
    "docs/screenshots/settings-tokens-light-1440.png",
}
GROUPS = {
    "docs": set(),
    "perf_browser": {"perf_browser", "driver_standard"},
    "grafana": {"grafana"},
    "metrics": {"linux", "windows", "grafana"},
    "presentation": {"ui"},
    "deploy": {"linux", "native", "docker"},
}
BASELINE = {"linux", "native", "grafana", "release_policy"}
# Broad rapid correctness fallback, not a release / extended regression claim.
ROUTINE = set(FLAGS) - {"race", "phase05", "consumers", "import", "driver_standard"}


def classify(path):
    if path.startswith("tools/perf-browser/"):
        return "perf_browser"
    if path in ("README.md", "PROGRESS.md") or path in PUBLIC_DOC_ASSETS:
        return "docs"
    if re.fullmatch(r"docs/.+\.md", path):
        return "docs"
    if path in ("deploy/grafana/envshelf-dashboard.json", "tools/grafana/check-dashboard.py"):
        return "grafana"
    if path in METRICS:
        return "metrics"
    if path in PRESENTATION:
        return "presentation"
    if path == "deploy/compose.yaml":
        return "deploy"
    return "full"


def from_paths(paths):
    if not paths:
        return set(ROUTINE), "empty comparison: broad routine"
    groups = {classify(path) for path in paths}
    if "full" in groups:
        flags = set(ROUTINE)
        if "perf_browser" in groups:
            flags.add("driver_standard")
        return flags, "unknown or high-risk path: broad routine; review extended evidence"
    return set().union(*(GROUPS[g] for g in groups)), ", ".join(sorted(groups))


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL)


def diff_paths(base, head, three_dot):
    for commit in (base, head):
        if not re.fullmatch(r"[0-9a-f]{40}", commit) or set(commit) == {"0"}:
            raise ValueError("missing or invalid commit")
        git("cat-file", "-e", commit + "^{commit}")
    if three_dot:
        base = git("merge-base", base, head).decode("ascii").strip()
    # --no-renames reports both former and new paths, so moving a risky file
    # into docs cannot downgrade the selected checks.
    raw = git("diff", "--name-only", "-z", "--no-renames", base, head, "--")
    paths = raw.decode("utf-8").split("\x00")
    if paths[-1] != "":
        raise ValueError("incomplete diff")
    return [path for path in paths[:-1] if path]


def select(env, diff=diff_paths):
    mode = env.get("CI_PROFILE") or "auto"
    event = env.get("CI_EVENT")
    ref = env.get("CI_REF")
    if explicit_regression(env):
        return set(FLAGS), "explicit full/extended regression"
    if mode == "full" or mode == "regression":
        return set(ROUTINE), "invalid explicit profile context: broad routine"
    if mode == "release-verified":
        if event == "push" and formal_tag_ref(ref):
            return set(BASELINE), "exact formal tag with verified extended correctness evidence"
        return set(ROUTINE), "invalid verified release context"
    if mode == "trial":
        if event == "push" and ref and ref.startswith("refs/tags/v-trial-"):
            return set(BASELINE), "trial exact tagged commit baseline"
        return set(ROUTINE), "invalid trial context"
    if mode == "quick":
        if event == "workflow_dispatch" and ref == "refs/heads/main":
            return set(BASELINE), "manual main baseline"
        return set(ROUTINE), "quick not allowed in this context"
    if mode != "auto":
        return set(ROUTINE), "unknown profile"
    try:
        if event == "pull_request":
            return from_paths(diff(env.get("CI_BASE", ""), env.get("CI_HEAD", ""), True))
        if event == "push" and ref == "refs/heads/main":
            return from_paths(diff(env.get("CI_BEFORE", ""), env.get("CI_SHA", ""), False))
    except (ValueError, OSError, subprocess.SubprocessError, UnicodeError):
        return set(ROUTINE), "unavailable comparison: broad routine"
    return set(ROUTINE), "no trusted comparison: broad routine"


def formal_tag_ref(ref):
    return bool(re.fullmatch(r"refs/tags/v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)", ref or ""))


def release_tag_ref(ref):
    return formal_tag_ref(ref) or bool(re.fullmatch(r"refs/tags/v-trial-[0-9]{8}-(0[1-9]|[1-9][0-9])", ref or ""))


def explicit_regression(env):
    if env.get("CI_PROFILE") not in ("regression", "full"):
        return False
    event = env.get("CI_EVENT")
    return event == "workflow_dispatch" or (event == "push" and release_tag_ref(env.get("CI_REF")))


def explicit_measurements(env):
    # Long performance experiments are exclusively an explicit manual request.
    # A release caller, even one passing the legacy full profile, runs correctness only.
    return env.get("CI_PROFILE") == "full" and env.get("CI_EVENT") == "workflow_dispatch"


def main():
    flags, reason = select(os.environ)
    measurements = explicit_measurements(os.environ)
    regression = explicit_regression(os.environ)
    print(json.dumps({"reason": reason, "checks": sorted(flags), "measurements": measurements, "regression": regression}, sort_keys=True))
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        for key in FLAGS:
            output.write(f"{key}={'true' if key in flags else 'false'}\n")
        output.write(f"measurements={str(measurements).lower()}\n")
        output.write(f"regression={str(regression).lower()}\n")
        output.write(f"reason={reason}\n")


if __name__ == "__main__":
    main()
