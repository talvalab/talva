"""Generate a deterministic 365-day sensitivity report. No live data or transactions."""
import argparse
import csv
import json
from pathlib import Path
from . import DEFAULT, POLICY_HASH, scenarios, simulate


def export(source, out):
    inputs = scenarios(source)
    rows = [{"scenario": name, **simulate(case)} for name, case in inputs.items()]
    report = [
        "# Talva • illustrative 365-day sensitivities", "",
        "Not a forecast, ledger, investment recommendation or promise of income. No live prices or payments.",
        "TLV quantities are exact under the model. USD marks are hypothetical and rounded to cents.",
        "The marked operating result is before tax; it is not cash. Sale proceeds are a separate sensitivity,",
        "not additional income. Actual founder distributions and realized proceeds were not observed.", "",
        f"Policy SHA-256: `{POLICY_HASH}`", "",
        "Scenario | Annual fees TLV | Reserve released TLV | Gross company fee USD | Operating result USD | Net sale USD | Affiliated voting power (bps, floor) | Below target?",
        "---|---:|---:|---:|---:|---:|---:|---:"
    ]
    for row in rows:
        report.append(" | ".join(str(row[k]) for k in (
            "scenario", "protocol_fees_tlv", "reserve_released_tlv",
            "company_fee_receipts_mark_usd", "illustrative_operating_result_before_tax_usd",
            "illustrative_net_sale_proceeds_usd", "affiliated_power_bps_floor", "below_concentration_target")))
    report.extend(["", "## Reading the report", "",
                   "The reference rate is not a market quote. Counterfactual scenarios do not alter protocol policy.",
                   "Low participation can breach the voting concentration target even when allocations are unchanged.",
                   "The no-fees-after-reserve case exposes a zero validator budget, not a sustainable security guarantee.",
                   "The full split, staking rewards, costs and hypothetical sale accounting are in scenarios.csv.",
                   "Use assumptions.json for the full inputs including the time origin; consult economics/README.md for methodology.", ""])
    out.mkdir(parents=True, exist_ok=True)
    (out / "report.md").write_bytes("\n".join(report).encode())
    (out / "assumptions.json").write_bytes((json.dumps(
        {"format": "talva-scenario-v1", "base": next(iter(inputs.values())), "scenarios": inputs},
        indent=2, sort_keys=True) + "\n").encode())
    with (out / "scenarios.csv").open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return len(rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=DEFAULT)
    parser.add_argument("--out", type=Path, default=Path("artifacts/economics"))
    args = parser.parse_args()
    try:
        count = export(args.input, args.out)
    except (ValueError, OSError, OverflowError, TypeError) as e:
        parser.error(str(e))
    print(f"Generated {count} illustrative scenarios in {args.out}; not a forecast.")
