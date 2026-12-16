"""Recheck a saved Labs report against local rules, all original JSON and a separately retained pin."""
from argparse import ArgumentParser
from pathlib import Path
import hashlib
import json

from labs_report import ROOT, collect

INPUTS = {"automation", "automation-clock", "bench", "bridge", "checks", "earn",
          "finance", "inclusion", "mobile", "network", "proof", "proof-offline",
          "usd", "vault", "wallet", "work", "work-status"}


def verify(out, pin):
    expected = {name + ".json" for name in INPUTS}
    if {f.name for f in out.glob("*.json")} != expected | {"report.json"}:
        raise ValueError("Missing or unexpected evidence")
    report = json.loads((out / "report.json").read_text(encoding="utf8"))
    digests = {name: hashlib.sha256((out/name).read_bytes()).hexdigest() for name in expected}
    if digests != report["sha256"]:
        raise ValueError("Evidence digest mismatch")
    checks, rows = collect(out, pin)
    gates = json.loads((ROOT / "docs/launch-gates.json").read_text(encoding="utf8"))
    blocked = [gate["id"] for gate in gates if gate["status"] != "approved"]
    if (report["productionReady"] is not False or report["unapproved"] != blocked
            or report["network"] != "talva-devnet-1" or report["genesis"] != pin
            or report["nodeTests"] != checks["node_tests"] or report["local"] != rows):
        raise ValueError("Report does not match the evidence and local release policy")
    return len(rows)


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--pin", required=True, help="Expected digest from the original private initializer")
    args = parser.parse_args()
    count = verify(args.folder, args.pin)
    print(f"Rechecked {count} local scenarios. No release authority or external assurance.")
