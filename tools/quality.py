#!/usr/bin/env python3
"""Quality measures for `make check` and `make ratchet`.

Compares the current values with quality-baseline.json. Old problems are
allowed to stay, new ones are not: a value may only move in its good direction.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / "quality-baseline.json"
BIN = ROOT / ".tools/venv/bin"
NODE_BIN = ROOT / ".tools/node/node_modules/.bin"
LONG_FUNCTION = 50

PRODUCT = [ROOT / "claude-terminal/run.sh", *sorted((ROOT / "claude-terminal/scripts").glob("*.sh"))]
REPO = sorted((ROOT / "scripts").glob("*.sh")) + sorted((ROOT / "tools").glob("*.sh"))

# name -> True when a higher value is better
HIGHER_IS_BETTER = {
    "shellcheck_findings": False,
    "unformatted_shell_files": False,
    "long_shell_functions": False,
    "duplicate_lines": False,
    "workflow_findings": False,
    "shell_lines_exercised": True,
}
SLOW = {"workflow_findings"}


def run(*cmd, ok=(0, 1)):
    result = subprocess.run([str(c) for c in cmd], cwd=ROOT, capture_output=True, text=True)
    if result.returncode not in ok:
        sys.exit(f"quality: {cmd[0]} failed ({result.returncode}):\n{result.stderr.strip()[-2000:]}")
    return result.stdout


def shellcheck_findings():
    out = run(BIN / "shellcheck", "-s", "bash", "-e", "SC1008,SC1091", "-f", "json", *PRODUCT, *REPO)
    return len(json.loads(out))


def unformatted_shell_files():
    return len(run(BIN / "shfmt", "-i", "4", "-ci", "-l", *PRODUCT, *REPO).split())


def long_shell_functions():
    count = 0
    for path in PRODUCT + REPO:
        start = None
        for number, line in enumerate(path.read_text().splitlines(), 1):
            if re.match(r"[A-Za-z_][\w:-]*\(\) *\{", line):
                start = number
            elif line == "}" and start is not None:
                count += number - start + 1 > LONG_FUNCTION
                start = None
    return count


def duplicate_lines():
    with tempfile.TemporaryDirectory() as out:
        run(NODE_BIN / "jscpd", "--min-lines", "5", "--min-tokens", "40", "--reporters", "json",
            "--output", out, "claude-terminal/run.sh", "claude-terminal/scripts", "scripts", "tools")
        report = json.loads((Path(out) / "jscpd-report.json").read_text())
    for clone in report["duplicates"]:
        a, b = clone["firstFile"], clone["secondFile"]
        print(f"  duplicate: {a['name']}:{a['start']}-{a['end']} = {b['name']}:{b['start']}-{b['end']}")
    return report["statistics"]["total"]["duplicatedLines"]


def workflow_findings():
    out = run(BIN / "zizmor", "--offline", "--format", "json", ".github/workflows", ok=range(0, 15))
    return len(json.loads(out))


def shell_lines_exercised():
    """Distinct product lines that `make test` ran (see tests/behavior/sandbox.js)."""
    trace = ROOT / ".tools/coverage/lines"
    if not trace.exists():
        sys.exit("quality: no line record found; run `make test` first")
    return len(set(trace.read_text().split()))


MEASURES = {name: globals()[name] for name in HIGHER_IS_BETTER if name in globals()}


def load():
    return json.loads(BASELINE.read_text()) if BASELINE.exists() else {}


def worse(name, value, base):
    return value < base if HIGHER_IS_BETTER[name] else value > base


def compare(names):
    baseline, failed = load(), False
    for name in names:
        if name not in baseline:
            sys.exit(f"quality: {name} is missing from {BASELINE.name}")
        value, base = MEASURES[name](), baseline[name]
        bad = worse(name, value, base)
        failed |= bad
        note = "WORSE" if bad else "ok" if value == base else "better: run `make ratchet`"
        print(f"quality: {name} {value} (baseline {base}) {note}")
    if failed:
        sys.exit("quality: FAIL. Fix the new problem; do not raise the baseline.")


def ratchet():
    baseline = load()
    values = {name: measure() for name, measure in MEASURES.items()}
    bad = [n for n, v in values.items() if n in baseline and worse(n, v, baseline[n])]
    if bad:
        sys.exit(f"ratchet: refused, worse than the baseline: {', '.join(bad)}")
    BASELINE.write_text(json.dumps(values, indent=2) + "\n")
    print(f"ratchet: {values}")


def dependencies():
    """Known vulnerabilities in what ha-mcp would install today (it is not locked)."""
    setup = (ROOT / "claude-terminal/scripts/setup-ha-mcp.sh").read_text()
    version = re.search(r'^HA_MCP_TESTED="([^"]+)"', setup, re.M).group(1)
    accepted = json.loads((ROOT / "tools/accepted-vulnerabilities.json").read_text())
    with tempfile.NamedTemporaryFile("w", suffix=".txt") as req:
        # Resolved for the Python it runs on in the add-on, not the one here
        req.write(f"ha-mcp=={version}\n")
        req.flush()
        pinned = run(BIN / "uv", "pip", "compile", "-q", "--no-header", "--no-annotate", "--python-version", "3.14",
                     "--python-platform", "x86_64-unknown-linux-musl", "--only-binary", ":all:", req.name)
        Path(req.name).write_text(pinned)
        out = run(BIN / "pip-audit", "--no-deps", "--disable-pip", "-r", req.name, "-f", "json", "--progress-spinner", "off")
    found = {(d["name"], v["id"]) for d in json.loads(out)["dependencies"] for v in d.get("vulns", [])}
    new = sorted(f"{name} {vuln}" for name, vuln in found if vuln not in accepted)
    for name, vuln in sorted(found):
        if vuln in accepted:
            print(f"dependencies: {name} {vuln} accepted: {accepted[vuln]}")
    if new:
        sys.exit("dependencies: FAIL, not yet judged: " + ", ".join(new))
    print(f"dependencies: ha-mcp {version} ok")


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else "check"
    if command == "check":
        compare([n for n in MEASURES if n not in SLOW])
    elif command == "duplicates":
        compare(["duplicate_lines"])
    elif command == "workflows":
        compare(["workflow_findings"])
    elif command == "ratchet":
        ratchet()
    elif command == "dependencies":
        dependencies()
    else:
        sys.exit(__doc__)
