"""EXP-04.03. Run from run.sh on a Linux Docker host."""
import hashlib
from datetime import datetime, timezone
import time
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import uuid

from fixtures import examples

ROOT = Path(__file__).resolve().parents[2]
NODE = "node:24.24.0-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4"
GO = "golang@sha256:d8fb4fff81351d1107e8cf6e1e542e556dcb78bb55e70631c65813e4a4e685dd"
BIN = "/usr/local/bin/node"
DOCKER = shutil.which("docker")
PROJECT = "exp403" + uuid.uuid4().hex[:12]
OUT = ROOT / "local-reports" / PROJECT
STATE = dict(status="FAILED", versions={}, commands=[], checks=[])
RESULTS = {}
MANIFEST = dict(provenance="Reconstructed + synthetic", historical={}, fixtures={})


def digest(data):
    return hashlib.sha256(data).hexdigest()


def save(path, obj):
    path.write_text(json.dumps(obj, indent=2, sort_keys=True)+"\n", encoding="utf8")


def call(*args, cwd=None, log=None):
    cmd = list(map(str, args))
    record = dict(command=cmd)
    STATE["commands"].append(record)
    result = subprocess.run(cmd, cwd=cwd, capture_output=True, timeout=600,
                            env={"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": os.environ["HOME"]})
    record["exit"] = result.returncode
    if log:
        (OUT/log).write_bytes(result.stdout + result.stderr)
        print(result.stdout.decode(errors="replace"), flush=True)
    if result.returncode:
        print(result.stderr.decode(errors="replace")[-1500:], file=sys.stderr)
        raise RuntimeError(f"command {len(STATE['commands'])} failed")
    return result.stdout.decode().strip()


def version(name, expected, *args):
    actual = call(*args)
    STATE["versions"][name] = actual
    if actual != expected and not (name == "Compose" and actual == "v"+expected):
        raise RuntimeError(f"{name} expected {expected}, observed {actual}")


def prepare(lab):
    if not DOCKER:
        raise RuntimeError("Docker executable unavailable")
    version("Engine", "29.10.1", DOCKER, "version", "--format", "{{.Server.Version}}")
    version("Compose", "5.8.1", DOCKER, "compose", "version", "--short")
    for image in (NODE, GO):
        call(DOCKER, "pull", image)
        refs = json.loads(call(DOCKER, "image", "inspect", "--format", "{{json .RepoDigests}}", image))
        if not any(ref.endswith("@"+image.split("@")[1]) for ref in refs):
            raise RuntimeError("unexpected digest")
        STATE["versions"][image] = refs
    for file in ("package.json", "package-lock.json", "probe.cjs"):
        shutil.copy(file, lab)
    user = f"{os.getuid()}:{os.getgid()}"
    run = [DOCKER, "run", "--rm", "--user", user, "-e", "HOME=/tmp", "-w", "/lab"]
    mount = ["-v", f"{lab}:/lab"]
    offline = [*run, "--network", "none", "-v", f"{lab}:/lab:ro", NODE]
    version("Node", "v24.24.0", *offline, BIN, "-v")
    version("npm", "11.21.3", *offline, "/usr/local/bin/npm", "-v")
    call(*run, *mount, NODE, "/usr/local/bin/npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund")
    version("dotenv", "18.0.10", *offline, BIN, "-p", "require('./node_modules/dotenv/package.json').version")
    go = [*run, *mount, "--network", "none", "-e", "GOCACHE=/lab/cache", GO, "/usr/local/go/bin/go"]
    version("Go", "go version go1.26.12 linux/amd64", *go, "version")
    STATE["checks"].append("Pinned runtimes")
    return go, offline


def inventory():
    for folder in sorted(Path("/tmp").glob("envshelf-res04020[1-5].*")):
        if folder.is_symlink() or not folder.is_dir():
            continue
        files = {}
        for path in folder.rglob("*"):
            if not path.is_symlink() and path.is_file():
                with path.open("rb") as stream:
                    files[str(path.relative_to(folder))] = hashlib.file_digest(stream, "sha256").hexdigest()
        MANIFEST["historical"][str(folder)] = files
        for name in ("sha256.txt", "SHA256SUMS"):
            if name not in files:
                continue
            for line in (folder/name).read_text(encoding="utf8").splitlines():
                match = re.fullmatch(r"([0-9a-fA-F]{64}) [ *](.+)", line)
                if match:
                    relative = match[2].removeprefix("./")
                    if files.get(relative) != match[1].lower():
                        raise ValueError("historical checksum mismatch or unavailable file")


def cases(lab):
    positive, negative = examples()
    # Restrict additional synthetic keys to inert namespaces. External paths
    # cannot introduce arbitrary runtime options or Compose settings.
    for index, filename in enumerate(sys.argv[1:]):
        data = Path(filename).read_bytes()
        values = json.loads(data)
        if not isinstance(values, dict) or not all(isinstance(v, str) for v in values.values()):
            raise ValueError("expected a synthetic JSON string map")
        if values not in positive.values() and not all(
                re.fullmatch(r"(?:ES_PROBE_[A-Za-z0-9_]+|V[0-9]+|A|B|BASE)", k)
                and k != "ES_PROBE_EXTRA" for k in values):
            raise ValueError("external fixture has unreviewed runtime keys")
        name = f"Provided{index}"
        positive[name] = values
        MANIFEST[name] = dict(source_sha256=digest(data), source="user-supplied")
    inputs = {}
    for reject, group in enumerate((positive, negative)):
        for name, values in group.items():
            encoded = json.dumps(values, sort_keys=True, ensure_ascii=False).encode()
            MANIFEST["fixtures"][name] = dict(expected_sha256=digest(encoded), reject=bool(reject))
            inputs[name] = dict(Expected=values, Reject=bool(reject))
    save(lab/"cases.json", inputs)
    return positive, negative


def engineering(lab, go):
    for src in (ROOT/"backend/internal/dotenv").glob("*.go"):
        shutil.copy(src, lab)
    shutil.copy("export_test.go.in", lab/"export_test.go")
    shutil.copy(ROOT/"go.mod", lab)
    positive, negative = cases(lab)
    call(*go, "test", "-v", "-count=1", ".", log="go.txt")
    STATE["checks"].append("Go tests and rejection")
    for name in negative:
        if (lab/(name+".env")).exists():
            raise RuntimeError("unexpected negative output")
    for name in positive:
        data = (lab/(name+".env")).read_bytes()
        MANIFEST["fixtures"][name]["dotenv_sha256"] = digest(data)
    fixed = json.loads(Path("reconstructed.json").read_text(encoding="utf8"))
    builtins = {k: v for k, v in MANIFEST["fixtures"].items() if not k.startswith("Provided")}
    if builtins != fixed["fixtures"]:
        raise ValueError("fixture or serializer bytes changed against reviewed manifest")
    for target in ("FuzzSerialize", "FuzzParse"):
        try:
            call(*go, "test", "-run=^$", "-parallel=2", "-fuzz=^"+target+"$", "-fuzztime=30s",
                 ".", log=target+".txt")
        finally:
            if (lab/"testdata").exists():
                shutil.copytree(lab/"testdata", OUT/"testdata", dirs_exist_ok=True)
        STATE["checks"].append(target)
    return positive


def compose(lab, extra, cli=False):
    service = dict(image=NODE, network_mode="none", hostname="probe",
                   entrypoint=[BIN, "-p", "JSON.stringify(process.env)"], **extra)
    save(lab/"compose.json", dict(services=dict(probe=service)))
    args = [DOCKER, "compose", "-p", PROJECT, "-f", "compose.json"]
    if cli:
        args += ["--env-file", "input.env"]
    return json.loads(call(*args, "run", "--rm", "--no-deps", "-T", "probe", cwd=lab))


def compare(expected, actual):
    shared = expected.keys() & actual.keys()
    return dict(missing=sorted(expected.keys()-actual.keys()), extra=sorted(actual.keys()-expected.keys()),
                changed=sorted(k for k in shared if expected[k].encode() != actual[k].encode()),
                observed_sha256=digest(json.dumps(actual, sort_keys=True, ensure_ascii=False).encode()),
                exact=actual == expected)


def consumers(lab, offline, positive):
    baseline = compose(lab, {})
    for name, expected in positive.items():
        shutil.copyfile(lab/(name+".env"), lab/"input.env")
        mappings = {k: "$"+"{"+k+"}" for k in expected}
        mappings["ES_PROBE_EXTRA"] = "$"+"{ES_PROBE_EXTRA-absent}"
        actual = {}
        for label, extra in [("CON01", dict(environment=mappings)), ("CON02", dict(env_file=["input.env"]))]:
            env = compose(lab, extra, label == "CON01")
            actual[label] = {k: v for k, v in env.items() if k in expected or baseline.get(k) != v}
        actual.update(json.loads(call(*offline, "/usr/bin/env", "-i", BIN, "/lab/probe.cjs")))
        results = RESULTS[name] = {}
        for label in ("CON01", "CON02", "CON03", "CON04", "CON05", "CON06", "CON06env"):
            want = dict(expected)
            if label == "CON01":
                want["ES_PROBE_EXTRA"] = "absent"
            results[label] = compare(want, actual[label])
            if not results[label]["exact"]:
                print(name, label, results[label], flush=True)
        print(name, "checked", flush=True)
    if not all(r["exact"] for case in RESULTS.values() for r in case.values()):
        raise RuntimeError("consumer mismatch")
    STATE["checks"].append("CON01–06")


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def main():
    started = time.monotonic()
    STATE["started_at"] = utc_now()
    print(f"START EXP-04.03 {STATE['started_at']}", flush=True)
    OUT.mkdir(parents=True)
    print(OUT, flush=True)
    try:
        STATE["commit"] = call(shutil.which("git"), "rev-parse", "HEAD")
        inventory()
        with tempfile.TemporaryDirectory(prefix=PROJECT) as tmp:
            lab = Path(tmp)
            go, offline = prepare(lab)
            consumers(lab, offline, engineering(lab, go))
        STATE["status"] = "PASS"
    except Exception as error:
        STATE["reason"] = str(error)
        raise
    finally:
        STATE["ended_at"] = utc_now()
        STATE["duration_seconds"] = round(time.monotonic() - started, 3)
        outcome = "SUCCESS" if STATE["status"] == "PASS" else "FAILED"
        STATE["events"] = ["START", outcome]
        summary = f"{outcome} EXP-04.03 {STATE['ended_at']} ({STATE['duration_seconds']:.3f} s)"
        save(OUT/"manifest.json", MANIFEST)
        save(OUT/"consumer-results.json", RESULTS)
        save(OUT/"result.json", STATE)
        missing = [s for s in ("Pinned runtimes", "Go tests and rejection", "FuzzSerialize",
                               "FuzzParse", "CON01–06") if s not in STATE["checks"]]
        (OUT/"report.md").write_text(
            f"# EXP-04.03 {STATE['status']}\n\nCommit {STATE.get('commit')}\n\n"
            f"START EXP-04.03 {STATE['started_at']}\n\n{summary}\n\n"
            f"Completed checks — {', '.join(STATE['checks']) or 'none'}\n\n"
            f"Failed or not reached — {', '.join(missing) or 'none'}\n\n"
            f"{len(RESULTS)} consumer groups observed. Reconstructed and synthetic fixtures. "
            "Historical inventory is read-only. CON01 only sees mapped keys.\n\n"
            + STATE.get("reason", "") + "\n", encoding="utf8")
        files = sorted(p for p in OUT.rglob("*") if p.is_file())
        (OUT/"sha256.txt").write_text("".join(f"{digest(p.read_bytes())}  {p.relative_to(OUT)}\n" for p in files))
        print(summary, flush=True)


if __name__ == "__main__":
    main()
