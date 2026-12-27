"""Selection and real Git diff regression tests."""
import importlib.util
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("detect_changes", Path(__file__).with_name("detect-changes.py"))
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)


class SelectionTest(unittest.TestCase):
    def test_paths(self):
        cases = [
            (["README.md", "docs/design/a.md"], set()),
            (["tools/perf-browser/src/variables.mjs", "PROGRESS.md"], {"perf_browser", "driver_standard"}),
            (["tools/perf-browser/package-lock.json"], {"perf_browser", "driver_standard"}),
            (["tools/perf-browser/test/envshelf.test.mjs", "frontend/src/style.css"],
             {"perf_browser", "ui", "driver_standard"}),
            (["tools/perf-browser/README.md", "backend/internal/auth/auth.go"], set(ci.ROUTINE) | {"driver_standard"}),
            (["tools/perf-browser-other/src/a.mjs"], set(ci.ROUTINE)),
            (["tools/perf-browser/src/a.mjs", "AGENTS.md"], set(ci.ROUTINE) | {"driver_standard"}),
            (["deploy/grafana/envshelf-dashboard.json"], {"grafana"}),
            (["backend/internal/httpapi/metrics.go"], {"linux", "windows", "grafana"}),
            (["frontend/src/style.css"], {"ui"}),
            (["frontend/src/Workspace.vue", "frontend/test/workspace.mjs", "frontend/test/shell-theme.mjs", "PROGRESS.md"], {"ui"}),
            (["frontend/src/Workspace.vue", "backend/internal/auth/auth.go"], set(ci.ROUTINE)),
            (["frontend/src/Workspace.vue", "backend/internal/httpapi/metrics.go"], {"ui", "linux", "windows", "grafana"}),
            (["frontend/src/Workspace.vue", "tools/perf-browser/test/envshelf.test.mjs"], {"ui", "perf_browser", "driver_standard"}),
            (["frontend/src/Workspace.vue", "frontend/src/api.ts"], set(ci.ROUTINE)),
            (["frontend/test/unknown.mjs"], set(ci.ROUTINE)),
            (["README.zh-CN.md", "docs/screenshots/collections-dark.png"], set()),
            (["docs/screenshots/unknown.png"], set(ci.ROUTINE)),
            (["deploy/compose.yaml"], {"linux", "native", "docker"}),
            (["frontend/src/theme.ts", "deploy/grafana/envshelf-dashboard.json"],
             {"ui", "grafana"}),
            (["README.md", "backend/internal/auth/auth.go"], set(ci.ROUTINE)),
            (["frontend/src/api.ts"], set(ci.ROUTINE)),
            (["backend/internal/httpapi/accounts.go"], set(ci.ROUTINE)),
            (["backend/internal/httpapi/metrics_new.go"], set(ci.ROUTINE)),
            (["go.mod"], set(ci.ROUTINE)),
            (["frontend/package-lock.json"], set(ci.ROUTINE)),
            (["deploy/Dockerfile"], set(ci.ROUTINE)),
            ([".github/workflows/ci.yml"], set(ci.ROUTINE)),
            (["tools/ci/detect-changes.py"], set(ci.ROUTINE)),
            (["AGENTS.md"], set(ci.ROUTINE)),
            (["unknown"], set(ci.ROUTINE)),
            ([], set(ci.ROUTINE)),
        ]
        for paths, expected in cases:
            with self.subTest(paths=paths):
                self.assertEqual(ci.from_paths(paths)[0], expected)

    def test_profiles(self):
        routine = set(ci.ROUTINE)
        full = set(ci.FLAGS)
        cases = [
            ({"CI_PROFILE": "trial", "CI_EVENT": "push", "CI_REF": "refs/tags/v-trial-20261219-05"}, ci.BASELINE),
            ({"CI_PROFILE": "trial", "CI_EVENT": "pull_request"}, routine),
            ({"CI_PROFILE": "quick", "CI_EVENT": "workflow_dispatch", "CI_REF": "refs/heads/main"}, ci.BASELINE),
            ({"CI_PROFILE": "quick", "CI_EVENT": "workflow_dispatch", "CI_REF": "refs/heads/topic"}, routine),
            ({"CI_PROFILE": "quick", "CI_EVENT": "pull_request"}, routine),
            ({"CI_PROFILE": "full"}, routine),
            ({"CI_PROFILE": "full", "CI_EVENT": "workflow_dispatch"}, full),
            ({"CI_PROFILE": "regression", "CI_EVENT": "workflow_dispatch"}, full),
            ({"CI_PROFILE": "full", "CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.1"}, full),
            ({"CI_PROFILE": "regression", "CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.2"}, full),
            ({"CI_PROFILE": "regression", "CI_EVENT": "push", "CI_REF": "refs/tags/v-trial-20261227-01"}, full),
            ({"CI_PROFILE": "release-verified", "CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.2"}, ci.BASELINE),
            ({"CI_PROFILE": "release-verified", "CI_EVENT": "push", "CI_REF": "refs/tags/v-trial-20261227-01"}, routine),
            ({"CI_PROFILE": "release-verified", "CI_EVENT": "push", "CI_REF": "refs/heads/main"}, routine),
            ({"CI_PROFILE": "release-verified", "CI_EVENT": "workflow_dispatch", "CI_REF": "refs/heads/main"}, routine),
            ({"CI_PROFILE": "release-verified", "CI_EVENT": "pull_request", "CI_REF": "refs/tags/v0.0.2"}, routine),
            ({"CI_PROFILE": "release-verified", "CI_EVENT": "push", "CI_REF": "refs/tags/v01.0.2"}, routine),
            ({"CI_PROFILE": "regression", "CI_EVENT": "pull_request"}, routine),
            ({"CI_PROFILE": "bogus"}, routine),
            ({"CI_EVENT": "workflow_dispatch"}, routine),
            ({"CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.1"}, routine),
        ]
        for env, expected in cases:
            with self.subTest(env=env):
                self.assertEqual(ci.select(env)[0], expected)

    def test_measurements_are_explicit(self):
        for event, ref, profile, expected in [
            ("pull_request", "refs/pull/1/merge", "auto", False),
            ("pull_request", "refs/pull/1/merge", "full", False),
            ("push", "refs/heads/main", "full", False),
            ("push", "refs/heads/main", "auto", False),
            ("workflow_dispatch", "refs/heads/main", "auto", False),
            ("workflow_dispatch", "refs/heads/main", "quick", False),
            ("workflow_dispatch", "refs/heads/main", "full", True),
            ("push", "refs/tags/v0.1.0", "full", False),
            ("push", "refs/tags/v-trial-20261226-01", "full", False),
            ("push", "refs/tags/v0.1.0", "regression", False),
            ("push", "refs/tags/v0.1.0", "release-verified", False),
            ("push", "refs/tags/v-trial-20261226-01", "trial", False),
            ("schedule", "refs/heads/main", "full", False),
        ]:
            with self.subTest(event=event, ref=ref, profile=profile):
                self.assertEqual(ci.explicit_measurements({"CI_EVENT": event, "CI_REF": ref, "CI_PROFILE": profile}), expected)
        self.assertFalse(ci.explicit_measurements({}))

    def test_regression_is_explicit(self):
        for mode in ("auto", "quick", "full", "regression", "bogus"):
            for event in ("pull_request", "push", "workflow_dispatch"):
                with self.subTest(mode=mode, event=event):
                    env = {"CI_PROFILE": mode, "CI_EVENT": event, "CI_REF": "refs/heads/main"}
                    self.assertEqual(ci.explicit_regression(env), event == "workflow_dispatch" and mode in ("regression", "full"))
                    if event != "workflow_dispatch":
                        self.assertFalse({"race", "phase05", "consumers", "import"} & ci.select(env)[0])
        self.assertTrue(ci.explicit_regression({"CI_PROFILE": "full", "CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.1"}))
        self.assertTrue(ci.explicit_regression({"CI_PROFILE": "regression", "CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.2"}))
        self.assertFalse(ci.explicit_regression({"CI_PROFILE": "release-verified", "CI_EVENT": "push", "CI_REF": "refs/tags/v0.0.2"}))
        self.assertFalse(ci.explicit_measurements({"CI_PROFILE": "regression", "CI_EVENT": "workflow_dispatch"}))

    def test_event_diffs(self):
        calls = []
        def fake(base, head, three_dot):
            calls.append((base, head, three_dot))
            return ["README.md"]
        self.assertEqual(ci.select({"CI_EVENT": "pull_request", "CI_BASE": "a", "CI_HEAD": "b"}, fake)[0], set())
        self.assertEqual(ci.select({"CI_EVENT": "push", "CI_REF": "refs/heads/main", "CI_BEFORE": "c", "CI_SHA": "d"}, fake)[0], set())
        self.assertEqual(calls, [("a", "b", True), ("c", "d", False)])
        def missing(*args):
            raise subprocess.CalledProcessError(1, "git")
        self.assertEqual(ci.select({"CI_EVENT": "pull_request"}, missing)[0], set(ci.ROUTINE))

    def test_real_git_rename_delete_and_three_dot(self):
        def git(*args):
            return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL).decode().strip()
        cwd = Path.cwd()
        with tempfile.TemporaryDirectory() as directory:
            try:
                os.chdir(directory)
                git("init", "-q", "-b", "main")
                git("config", "user.name", "CI test")
                git("config", "user.email", "ci@example.invalid")
                Path("security.go").write_text("synthetic")
                Path("README.md").write_text("a")
                git("add", ".")
                git("commit", "-qm", "base")
                base = git("rev-parse", "HEAD")
                git("switch", "-qc", "topic")
                Path("docs").mkdir()
                git("mv", "security.go", "docs/renamed.md")
                git("rm", "README.md")
                git("commit", "-qm", "rename and delete")
                head = git("rev-parse", "HEAD")
                git("switch", "-q", "main")
                Path("other.md").write_text("main only")
                git("add", ".")
                git("commit", "-qm", "advance main")
                main = git("rev-parse", "HEAD")
                paths = ci.diff_paths(main, head, True)
                self.assertEqual(set(paths), {"security.go", "docs/renamed.md", "README.md"})
                self.assertEqual(ci.from_paths(paths)[0], set(ci.ROUTINE))
                self.assertIn("other.md", ci.diff_paths(base, main, False))
                with self.assertRaises(ValueError):
                    ci.diff_paths("0" * 40, head, False)
            finally:
                os.chdir(cwd)


if __name__ == "__main__":
    unittest.main()
