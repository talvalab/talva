#!/usr/bin/env python3
import argparse
import datetime
import sys
import json
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SKIP = {".git", ".build", ".data", ".local", "node_modules", "__pycache__", "target", ".cache", "dist"}
SOURCE_SUFFIX = {".js", ".mjs", ".ts", ".go", ".py", ".rs", ".cpp", ".sol", ".toml", ".xml", ".json", ".yaml", ".yml", ".sh", ".md", ".html", ".css"}
PRIVATE = re.compile(r"-----BEGIN (?:ENCRYPTED |RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{30,}")


def files():
    for directory, subdirs, names in os.walk(ROOT):
        subdirs[:] = [sub for sub in subdirs if sub not in SKIP]
        for name in names:
            yield Path(directory) / name


def source_check():
    problems = []
    for p in files():
        if p.is_symlink():
            problems.append(f"{p.relative_to(ROOT)}: symlink requires review")
            continue
        if p.suffix in SOURCE_SUFFIX and p.stat().st_size < 2_100_000:
            data = p.read_text(encoding="utf-8")
            if PRIVATE.search(data):
                problems.append(f"{p.relative_to(ROOT)}: possible secret")
    if problems:
        raise SystemExit("\n".join(problems))
    print("Source sanity checks passed. Not an independent security audit.", flush=True)


def run(*command):
    print("+", *command, flush=True)
    subprocess.run(command, cwd=ROOT, check=True)


def node_checks(paths):
    expected = {Path(p).as_posix() for p in paths}
    print("+ node scripts/test-suites.mjs", *paths, flush=True)
    result = subprocess.run(["node", "scripts/test-suites.mjs", *paths], cwd=ROOT,
                            stdout=subprocess.PIPE, text=True, check=True)
    passed = json.loads(result.stdout)
    if not expected or set(passed) != expected or not all(type(n) is int and n > 0 for n in passed.values()):
        raise SystemExit("Incomplete Node test report")
    print(f"Passed {sum(passed.values())} tests across {len(expected)} files", flush=True)
    return passed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-only", action="store_true")
    parser.add_argument("--without-native", action="store_true", help="Explicit non-Windows CI subset; excludes native wallet build.")
    parser.add_argument("--report", action="store_true", help="Write private local verification evidence for Talva Labs.")
    args = parser.parse_args()
    if args.report and args.source_only:
        parser.error("--report requires actual tests")
    report = ROOT / ".local" / "checks.json"
    if args.report:
        report.parent.mkdir(exist_ok=True, mode=0o700)
        if report.parent.is_symlink():
            raise SystemExit("Refusing a redirected report directory")
        report.unlink(missing_ok=True)
    passed = {}
    source_check()
    run(sys.executable, "scripts/check_release_language.py")
    if args.source_only:
        return
    required = set(json.loads((ROOT / "scripts/required-suites.json").read_text(encoding="utf8")))
    if not required or not all((ROOT / path).is_file() for path in required):
        raise SystemExit("One or more required test suites are missing")
    run(sys.executable, "scripts/test_check.py")
    for sub in ("examples/exchange", "services/indexer", "services/network-observer", "services/market", "apps/market", "services/liquidity-policy", "services/control-plane", "services/payments", "services/paymaster", "packages/connector", "packages/crypto-policy", "packages/dapp-release", "apps/wallet-extension", "apps/wallet-mobile", "apps/site"):
        paths = sorted(str(p.relative_to(ROOT)) for p in (ROOT / sub).rglob("*.test.mjs") if not (set(p.relative_to(ROOT).parts) & SKIP))
        if not paths:
            raise SystemExit("Expected test suite missing for " + sub)
        passed.update(node_checks(paths))
    passed.update(node_checks(["packages/sdk/test.ts"]))
    run(sys.executable, "scripts/package_chrome.py", "--check")
    run(sys.executable, "-m", "unittest", "discover", "-s", "economics", "-p", "test_*.py")
    run("bash", "scripts/go.sh", "test", "-count=1", "./...")
    contracts = sorted(path.relative_to(ROOT).as_posix() for path in (ROOT / "contracts/tests").glob("*.test.mjs"))
    passed.update(node_checks(contracts))
    missing = required - passed.keys()
    if missing:
        raise SystemExit("Required tests did not run: " + ", ".join(sorted(missing)))
    if not args.without_native:
        run("bash", "apps/wallet-desktop/build.sh")
        if os.name == "posix":
            run(sys.executable, "apps/wallet-desktop/tests/recovery_drill.py")
    summary = {"checks": "passed", "node_tests": sum(passed.values()),
               "native_wallet_included": not args.without_native, "production_ready": False,
               "note": "See docs/verification.md for live and platform checks."}
    if args.report:
        data = {**summary, "files": passed,
                "finished": datetime.datetime.now(datetime.timezone.utc).isoformat()}
        with report.open("x", encoding="utf8") as stream:
            json.dump(data, stream, sort_keys=True, indent=2)
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
