"""Exercise the saved verification path using a completed isolated rehearsal."""
from pathlib import Path
import argparse
import hashlib
import json
import shutil
import tempfile

from verify_labs import verify


def regression(folder, pin):
    if verify(folder, pin) != 20:
        raise RuntimeError("Baseline incomplete")
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch)
        for file in folder.glob("*.json"):
            shutil.copyfile(file, root/file.name)

        def reject(expected=pin):
            try:
                verify(root, expected)
            except (KeyError, ValueError, FileNotFoundError):
                return
            raise RuntimeError("Accepted invalid evidence")

        def change(name, keys, value, update_digest=True):
            path = root/name
            data = json.loads(path.read_bytes())
            obj = data
            for key in keys[:-1]:
                obj = obj[key]
            obj[keys[-1]] = value
            path.write_bytes(json.dumps(data).encode())
            if name != "report.json" and update_digest:
                index = root/"report.json"
                record = json.loads(index.read_bytes())
                record["sha256"][name] = hashlib.sha256(path.read_bytes()).hexdigest()
                index.write_bytes(json.dumps(record).encode())
            reject()
            for item in {name, "report.json"}:
                shutil.copyfile(folder/item, root/item)

        reject(("1" if pin[0] == "0" else "0")+pin[1:])
        (root/"wallet.json").unlink()
        reject()
        shutil.copyfile(folder/"wallet.json", root/"wallet.json")
        change("wallet.json", ["cancelled"], False, False)
        change("checks.json", ["node_tests"], 0)
        change("checks.json", ["native_wallet_included"], False)
        change("network.json", ["replay_http"], 200)
        change("mobile.json", ["matchingNodes"], 3)
        change("work.json", ["checked", 0, "accepted"], 0)
        change("finance.json", ["ids", "repayment"], "not-a-transaction")
        change("bridge.json", ["executionAvailable"], True)
        change("proof-offline.json", ["included"], False)
        change("inclusion.json", ["transactionHashes", 0], "AA==")
        change("bench.json", ["concurrent", "matchingReceipts"], 127)
        change("report.json", ["productionReady"], True)
        change("report.json", ["local"], [])
        if verify(root, pin) != 20:
            raise RuntimeError("Restored evidence failed")
    print("Passed baseline, 15 negative checks and restored evidence")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--pin", required=True)
    args = parser.parse_args()
    regression(args.folder, args.pin)
