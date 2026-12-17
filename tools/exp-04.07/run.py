"""Run only a clean committed checkout. Never mount the working tree or host data."""
import datetime
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import time
import uuid


def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


start = time.monotonic()
run_id = "exp407-" + uuid.uuid4().hex
out = Path("local-reports") / run_id
out.mkdir(parents=True)
result = {"start": utc(), "status": "FAILED", "commands": []}
manifest = {"fixtures": {}, "images": {}, "source": None}
print("START", result["start"], out, flush=True)
browser = "mcr.microsoft.com/playwright:v1.66.0-noble@sha256:34fd38488e4367bb217f88795119f8f07eb2822ee8684d7f24d3430945319bbe"
built = []
containers = []
nginx = "nginx:1.28.0-alpine-slim@sha256:eb8c00e3f75d52947cbfe3cc352671e70bcb78f850be8b64e6bf9652ee8853de"
secret_markers = []


def call(*cmd, cwd=None):
    proc = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=1200)
    record = {"command": list(cmd), "exit": proc.returncode}
    result["commands"].append(record)
    # Only retain allowlisted output. Browser and transport exceptions may carry cookies.
    lines = []
    for line in proc.stdout.splitlines():
        if "TOK_SECRET " in line:
            secret_markers.append(line.split("TOK_SECRET ", 1)[1].strip())
            continue
        if re.match(r"^(IP407 |BenchmarkMatch1000Rules|nginx version: |TOK |Chrome version |Chrome account|Chrome Access Token|ok\s+github.com/valuetodays/|--- (PASS|FAIL): Test\w+ |go version go|v\d+\.\d+\.\d+$)", line):
            lines.append(line)
        if line.startswith("Chrome version "):
            manifest["chrome"] = line.split()[-1]
        if line.startswith("IP407 "):
            result["ipProbe"] = json.loads(line.removeprefix("IP407 "))
    with (out / "commands.log").open("a") as log:
        print(json.dumps(record), *lines, sep="\n", file=log)
    for line in lines:
        if line.startswith(("IP407 ", "TOK ", "Chrome ", "--- FAIL")):
            print(line, flush=True)
    if proc.returncode:
        safe_output = proc.stdout
        for secret in secret_markers:
            safe_output = safe_output.replace(secret, "[REDACTED]")
        failure_lines = [line[:400] for line in safe_output.splitlines() if not line.startswith("TOK_SECRET ")]
        result["failure"] = {"command": list(cmd), "lines": failure_lines[-100:]}
        with (out / "commands.log").open("a") as log:
            print("FAILURE OUTPUT", json.dumps(list(cmd)), *failure_lines[-100:], sep="\n", file=log)
        for line in failure_lines[-100:]:
            print(line, flush=True)
        raise RuntimeError("command failed")
    return proc.stdout.strip()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def experiment(src):
    manifest["python"] = sys.version.split()[0]
    if sys.version_info < (3, 12):
        raise RuntimeError("requires Python 3.12+")
    manifest["git"] = call("git", "--version")
    manifest["source"] = call("git", "rev-parse", "HEAD")
    if call("git", "status", "--porcelain", "--untracked-files=no"):
        raise RuntimeError("tracked changes")
    manifest["engine"] = call("docker", "version", "--format", "{{.Server.Version}} {{.Server.Os}}/{{.Server.Arch}}")
    if not manifest["engine"].endswith("linux/amd64"):
        raise RuntimeError("requires linux/amd64")
    archive = src / "tree.tar"
    call("git", "archive", "--format=tar", "-o", str(archive), "HEAD")
    with tarfile.open(archive) as tree:
        tree.extractall(src, filter="data")
    for pattern in ["backend/internal/**/*test.go", "frontend/test/*.mjs", "tools/exp-04.07/*", "docs/design/import.openapi.json", "docs/design/core.openapi.yaml", "frontend/package-lock.json", "go.sum"]:
        for path in src.glob(pattern):
            manifest["fixtures"][str(path.relative_to(src))] = digest(path)
    base = (src / "deploy/Dockerfile").read_text()
    manifest["bases"] = re.findall(r"^FROM (\S+)", base, re.M) + [browser, nginx]
    with (src / ".dockerignore").open("a") as ignore:
        print("\n!frontend/test/\n!frontend/test/*.mjs\n!tools/exp-04.07/probe.mjs\n!docs/design/import.openapi.json\n!docs/design/core.openapi.yaml", file=ignore)
    # Build the production runtime stage without tagging a deployment image.
    base = re.sub(r"^FROM (alpine:\S+)$", r"FROM \1 AS runtime", base, flags=re.M)
    (src / "Dockerfile").write_text(base + """
FROM build AS checks
COPY docs/design/import.openapi.json docs/design/\nCOPY docs/design/core.openapi.yaml docs/design/
FROM """ + browser + """ AS lab
WORKDIR /lab/frontend
COPY frontend/package*.json ./
RUN npm ci && npx playwright-core install chrome
COPY frontend/test/ test/
COPY tools/exp-04.07/probe.mjs /lab/frontend/probe.mjs
COPY --from=build /envshelf /lab/bin/envshelf
ENV ENVSHELF_EXP_SECRET_SCAN=1
""")
    for target in ["runtime", "checks", "lab"]:
        tag = run_id + "-" + target
        call("docker", "build", "--target", target, "-t", tag, ".", cwd=src)
        built.append(tag)
        manifest["images"][target] = call("docker", "image", "inspect", "--format", "{{.Id}} {{.Size}}", tag)
        if target == "runtime":
            print("Runtime image", manifest["images"][target], flush=True)
            continue
        run = ["docker", "run", "--rm", "--network=none", "--shm-size=512m", "--cpus=2", "--memory=4g", tag]
        if target == "checks":
            manifest["go"] = call(*run, "go", "version")
            call(*run, "go", "test", "-v", "-count=1", "./...")
            call(*run, "go", "test", "-run", "^$", "-bench", "^BenchmarkMatch1000Rules$", "-benchmem", "-count=3", "./backend/internal/ippolicy")
        else:
            manifest["node"] = call(*run, "node", "--version")
            manifest["npm"] = call(*run, "npm", "--version")
            # Both containers share an otherwise disconnected network namespace.
            # Only disposable loopback addresses and no host ports are used.
            lab = run_id + "-client"
            proxy = run_id + "-nginx"
            call("docker", "pull", "--platform", "linux/amd64", nginx)
            manifest["images"]["nginx"] = call("docker", "image", "inspect", "--format", "{{.Id}} {{.Size}}", nginx)
            containers.append(lab)
            call("docker", "run", "-d", "--name", lab, "--network=none", "--shm-size=512m", "--cpus=2", "--memory=4g", tag, "sleep", "infinity")
            containers.append(proxy)
            call("docker", "run", "-d", "--name", proxy, "--network=container:" + lab,
                 "--cpus=1", "--memory=128m", "--mount",
                 "type=bind,source=" + str(src / "tools/exp-04.07/nginx.conf") + ",target=/etc/nginx/nginx.conf,readonly",
                 nginx)
            manifest["nginx"] = call("docker", "exec", proxy, "nginx", "-v")
            call("docker", "exec", lab, "node", "/lab/frontend/probe.mjs")
            if "ipProbe" not in result:
                raise RuntimeError("missing whitelist probe result")


try:
    with tempfile.TemporaryDirectory(prefix=run_id) as tmp:
        experiment(Path(tmp))
    result["status"] = "SUCCESS"
except Exception as exc:
    result["error"] = type(exc).__name__
finally:
    for container in reversed(containers):
        try:
            call("docker", "rm", "-f", container)
        except Exception:
            result["status"] = "FAILED"
    for image in reversed(built):
        try:
            call("docker", "image", "rm", image)
        except Exception:
            result["status"] = "FAILED"
    result.update(end=utc(), seconds=round(time.monotonic() - start, 3))
    for name, obj in [("manifest", manifest), ("result", result)]:
        (out / (name + ".json")).write_text(json.dumps(obj, indent=2) + "\n")
    (out / "report.md").write_text("# EXP-04.07 " + result["status"] + "\n\nSource " + str(manifest["source"]) +
        "\n\n" + result["start"] + " to " + result["end"] + " UTC, " + str(result["seconds"]) +
        " seconds through cleanup.\n\nSee commands.log for individual runs. P04.07 verifies runtime policy and records IPv6 availability. Resource acceptance remains P04.08.\n\n~~~json\n" +
        json.dumps(result, indent=2) + "\n~~~\n")
    leaked = False
    for artifact in out.iterdir():
        if not artifact.is_file():
            continue
        raw = artifact.read_bytes()
        sanitized = raw
        for secret in secret_markers:
            sanitized = sanitized.replace(secret.encode(), b"[REDACTED]")
        if sanitized != raw:
            leaked = True
            artifact.write_bytes(sanitized)
    if leaked:
        result["status"] = "FAILED"
        result["error"] = "SecretLeak"
        (out / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        (out / "report.md").write_text("# EXP-04.07 FAILED\n\nSecret material was found and redacted from the artifact.\n\n" +
            json.dumps(result, indent=2) + "\n")
    (out / "sha256.txt").write_text("".join(digest(p) + "  " + p.name + "\n" for p in sorted(out.iterdir())))
    archive = out.with_suffix(".tar.gz")
    with tarfile.open(archive, "w:gz") as tar:
        tar.add(out, arcname=run_id)
    print("SHA256", digest(archive))
    print(result["status"], result["end"], result["seconds"], archive)
sys.exit(0 if result["status"] == "SUCCESS" else 1)
