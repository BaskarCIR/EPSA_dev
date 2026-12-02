"""Print a Markdown summary of a scanner's JSON report for $GITHUB_STEP_SUMMARY.

Usage: summarize.py <semgrep|pip-audit|npm-audit|trivy> <report.json> [label]
Never fails the step: a missing or unreadable report is reported as such.
"""
import collections
import json
import sys

MAX_ROWS = 50


def semgrep(data, _label):
    results = data.get("results", [])
    by_sev = collections.Counter(r["extra"]["severity"] for r in results)
    yield f"### Semgrep: {len(results)} finding(s) {dict(by_sev)}"
    order = {"ERROR": 0, "WARNING": 1, "INFO": 2}
    for r in sorted(results, key=lambda r: order.get(r["extra"]["severity"], 3))[:MAX_ROWS]:
        rule = r["check_id"].rsplit(".", 1)[-1]
        yield f"- **{r['extra']['severity']}** `{rule}` `{r['path']}:{r['start']['line']}`"


def _version_key(version):
    return [int(p) if p.isdigit() else 0 for p in version.split(".")]


def pip_audit(data, _label):
    deps = [d for d in data.get("dependencies", []) if d.get("vulns")]
    total = sum(len(d["vulns"]) for d in deps)
    yield f"### pip-audit: {total} vulnerability(ies) in {len(deps)} package(s)"
    if deps:
        yield "| Package | Installed | Vulns | Fixed in |"
        yield "|---|---|---|---|"
    for d in deps[:MAX_ROWS]:
        fixes = sorted({f for v in d["vulns"] for f in v.get("fix_versions", [])}, key=_version_key)
        yield f"| {d['name']} | {d['version']} | {len(d['vulns'])} | {', '.join(fixes[-1:]) or 'no fix'} |"


def npm_audit(data, label):
    counts = data.get("metadata", {}).get("vulnerabilities", {})
    yield f"### npm audit ({label}, production deps): {counts.get('total', 0)} {counts}"
    vulns = data.get("vulnerabilities", {})
    rows = [(v["severity"], n, v.get("isDirect")) for n, v in vulns.items() if v["severity"] in ("critical", "high")]
    for sev, name, direct in sorted(rows)[:MAX_ROWS]:
        yield f"- **{sev}** `{name}` ({'direct' if direct else 'transitive'})"


def trivy(data, label):
    rows = []
    for res in data.get("Results", []) or []:
        for v in res.get("Vulnerabilities", []) or []:
            rows.append((v["Severity"], v["PkgName"], v["VulnerabilityID"], v.get("FixedVersion", "")))
        for m in res.get("Misconfigurations", []) or []:
            rows.append((m["Severity"], res.get("Target", ""), m["ID"], m.get("Title", "")))
    yield f"### Trivy ({label}): {len(rows)} HIGH/CRITICAL finding(s)"
    for sev, what, ident, extra in sorted(rows)[:MAX_ROWS]:
        yield f"- **{sev}** `{what}` {ident} {extra}"


TOOLS = {"semgrep": semgrep, "pip-audit": pip_audit, "npm-audit": npm_audit, "trivy": trivy}


def main():
    tool, path = sys.argv[1], sys.argv[2]
    label = sys.argv[3] if len(sys.argv) > 3 else tool
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError) as exc:
        print(f"### {tool} ({label}): no report ({exc.__class__.__name__})")
        return
    for line in TOOLS[tool](data, label):
        print(line)
    print()


if __name__ == "__main__":
    main()
