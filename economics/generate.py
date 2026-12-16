"""Build stable offline policy views. Run with --check in CI to detect drift."""
import argparse
import json
from .accounting import P, ROOT, POLICY_HASH, allocations, display, genesis_component

LABELS = {
    "en": {"title": "Proposed TLV economics",
           "summary": "Fixed genesis supply. Fees apply to retained network fees only, never the transferred principal. Company fee destination: Neuronix LTD (development role only, no production address).",
           "security": "Security and staking reserve", "ecosystem": "Ecosystem treasury",
           "company": "Neuronix LTD", "founder": "Founder", "community": "Community programs",
           "rewards": "Validator and delegator pool", "burn": "Protocol burn"},

}


def public():
    return {locale: {"title": labels["title"], "summary": labels["summary"],
                     "allocations": [{"id": k, "label": labels[k], "tlv": display(value),
                                      "bps": P["allocations_bps"][k]} for k, value in allocations().items()],
                     "fees": [{"id": k, "label": labels[k], "bps": bps} for k, bps in P["fee_bps"].items()],
                     "company_destination": "dev-only:company-revenue", "policy_sha256": POLICY_HASH}
            for locale, labels in LABELS.items()}


def generate():
    recipients = {k: "dev-only:" + k.replace("_", "-") for k in [*allocations(), "company_revenue"]}
    dev = genesis_component("2028-02-29T00:00:00Z", recipients)
    views = public()
    table = ["# Proposed TLV policy • generated", "", f"Policy SHA-256: `{POLICY_HASH}`.",
             "", "Development-only company fee destination: `" + recipients["company_revenue"] + "`.",
             "These are role labels, not chain addresses or a production genesis.", ""]
    for locale, view in views.items():
        table.extend([f"## {view['title']}", "", view["summary"], "",
                      "Allocation | TLV | %", "---|---:|---:"])
        table.extend(f"{r['label']} | {int(r['tlv']):,} | {display(r['bps'], 2)}" for r in view["allocations"])
        table.extend(["", "Net fee destination | %", "---|---:"])
        table.extend(f"{r['label']} | {display(r['bps'], 2)}" for r in view["fees"])
        table.append("")
    return {"public.json": json_text(views), "genesis.dev.json": json_text(dev),
            "POLICY.md": "\n".join(table)}


def json_text(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    for name, expected in generate().items():
        file = ROOT / "policy" / name
        if args.check:
            if not file.exists() or file.read_bytes() != expected.encode():
                raise SystemExit(f"{file.name} is stale. Run python3 -m economics.generate")
        else:
            file.write_bytes(expected.encode())
    print("TLV policy SHA-256 (canonical JSON):", POLICY_HASH)


if __name__ == "__main__":
    main()
