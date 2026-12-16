#!/usr/bin/env python3
"""The development tree cannot authorize a production launch."""
import json
from pathlib import Path

source = Path(__file__).resolve().parents[1] / "docs" / "launch-gates.json"
gates = json.loads(source.read_text())
for gate in gates:
    print(gate["id"] + ": " + gate["status"] + " — " + gate["evidence_required"])
print("REFUSED: This development repository has no configured production launch authority.")
raise SystemExit(2)
