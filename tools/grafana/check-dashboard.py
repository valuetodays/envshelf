"""Check the shipped dashboard against the Go metrics contract, without dependencies."""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "deploy/grafana/envshelf-dashboard.json"
sources = "\n".join(
    (ROOT / "backend/internal/httpapi" / name).read_text(encoding="utf-8")
    for name in ("metrics.go", "metrics_linux.go")
)
# The metric helper declares literal names/types. The histogram and summary
# declare their families explicitly and expose the standard suffixes.
types = dict(re.findall(r'metric\(w, "([a-z_0-9]+)", "[^"]+", "([a-z]+)"', sources))
for name, kind in re.findall(r'# TYPE ([a-z_0-9]+) ([a-z]+)', sources):
    if kind in ("histogram", "summary"):
        for suffix in ("_sum", "_count"):
            assert name + suffix in sources, name + suffix
            types[name + suffix] = "counter"
        if kind == "histogram":
            assert name + "_bucket" in sources, name
            types[name + "_bucket"] = "counter"
    else:
        types[name] = kind
types["up"] = "gauge"  # Prometheus-generated scrape health
assert len(types) == 15, types

dashboard = json.loads(DASH.read_text(encoding="utf-8"))
assert dashboard["refresh"] == "30s"
assert dashboard["time"] == {"from": "now-6h", "to": "now"}
assert dashboard["__inputs"][0]["pluginId"] == "prometheus"
variables = dashboard["templating"]["list"]
assert [v["name"] for v in variables] == ["datasource", "job", "instance"]
assert variables[0]["query"] == "prometheus"
assert variables[0]["current"]["value"] == "${DS_PROMETHEUS}"
assert variables[1]["query"] == "label_values(envshelf_http_requests_total, job)"
assert variables[2]["query"] == 'label_values(up{job="$job"}, instance)'
assert not variables[1]["multi"] and not variables[1]["includeAll"]
assert variables[2]["multi"] and variables[2]["includeAll"]
assert variables[2]["allValue"] == ".+"
assert variables[2]["current"]["value"] == "$__all"

occupied = set()
ids = set()
used = set()
queries = []
for panel in dashboard["panels"]:
    assert panel["id"] not in ids
    ids.add(panel["id"])
    pos = panel["gridPos"]
    assert pos["x"] >= 0 and pos["x"] + pos["w"] <= 24 and pos["y"] >= 0
    for x in range(pos["x"], pos["x"] + pos["w"]):
        for y in range(pos["y"], pos["y"] + pos["h"]):
            assert (x, y) not in occupied, panel["title"]
            occupied.add((x, y))
    if panel["type"] == "row":
        continue
    assert panel["type"] in ("stat", "timeseries")
    assert panel["datasource"] == {"type": "prometheus", "uid": "${datasource}"}
    for target in panel["targets"]:
        assert target["datasource"] == panel["datasource"]
        assert target["instant"] != target["range"]
        assert target["instant"] == (panel["type"] == "stat")
        expr = target["expr"]
        queries.append(expr)
        # The Prometheus datasource must own interpolation/escaping. An explicit
        # :regex modifier bypasses it and can emit invalid PromQL \. escapes.
        assert ":regex" not in expr
        assert 'job="$job"' in expr and 'instance=~"$instance"' in expr
        assert target["legendFormat"].startswith("{{instance}}")
        if panel["title"] == "HTTP Status Classes":
            assert "{{status_class}}" in target["legendFormat"]
        if panel["title"] == "Average / P95 Latency":
            assert target["legendFormat"].endswith("Mean" if target["refId"] == "A" else "P95")
        # Model Prometheus datasource interpolation for one/many/All values
        # with synthetic IP and DNS labels; this is not a live Grafana test.
        endpoints = ["192.0.2.20:8080", "node.example.test:8080", "192.0.2.21:8080"]
        for selected in (endpoints[:1], endpoints[1:2], endpoints[:2], endpoints):
            regex = "|".join(re.escape(value) for value in selected)
            encoded = json.dumps(regex)[1:-1]
            rendered = expr.replace("$job", "envshelf").replace("$instance", encoded)
            for literal in re.findall(r'instance=~("(?:\\.|[^"\\])*")', rendered):
                actual = json.loads(literal)
                for value in endpoints:
                    assert bool(re.fullmatch(actual, value)) == (value in selected)
                assert not re.fullmatch(actual, "192x0x2x20:8080")
        rendered_all = expr.replace("$job", "envshelf").replace("$instance", ".+")
        assert 'instance=~".+"' in rendered_all
        # Plain hostnames suffice for the metric contract check below.
        concrete = expr.replace("$job", "envshelf").replace(
            "$instance", "node-a:8080|node-b:8080"
        ).replace("$__rate_interval", "2m")
        selectors = re.findall(r"([a-z_0-9]+)\{([^{}]+)\}", concrete)
        assert selectors, expr
        for metric, labels in selectors:
            assert metric in types, (metric, expr)
            used.add(metric)
            assert 'job="envshelf"' in labels and 'instance=~"node-a:8080|node-b:8080"' in labels
            for label in re.findall(r'([a-z_]+)\s*(?:=~|=)', labels):
                assert label in ("job", "instance", "status_class"), (label, expr)
                if label == "status_class":
                    assert metric == "envshelf_http_requests_total"
                    assert re.search(r'status_class="(?:[1-5]xx|other)"', labels)
            # All counter series must use rate rather than raw counter values.
            for match in re.finditer(r"\b" + metric + r"\{", concrete):
                before = concrete[:match.start()]
                assert before.endswith("rate(") == (types[metric] == "counter"), expr
        assert concrete.count("(") == concrete.count(")"), expr
        assert not re.search(r"\$[a-zA-Z_{]", concrete), expr
        if "histogram_quantile" in concrete:
            assert "sum by (instance, le)" in concrete
            assert "envshelf_http_request_duration_seconds_bucket" in concrete

uptime = next(p for p in dashboard["panels"] if p["title"] == "Uptime")
assert uptime["type"] == "stat" and uptime["fieldConfig"]["defaults"]["unit"] == "dtdurations"
assert uptime["targets"][0]["expr"] == 'envshelf_uptime_seconds{job="$job",instance=~"$instance"}'
assert used == set(types), (used, types)
assert len(queries) == 20
assert len([p for p in dashboard["panels"] if p["type"] != "row"]) == 19
assert not re.search(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", DASH.read_text())
print(f"PASS: {len(queries)} queries, {len(used)} metric series, 19 panels, no grid overlap; simulated IP/DNS/multi/All interpolation")
