"""One opt-in rehearsal against a fresh private four-process devnet. No real funds."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".local"


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def run_lab(out, env, home):
    def demo(name, *cmd, last=False):
        print("Running", name, flush=True)
        result = subprocess.run(cmd, cwd=ROOT, env=env, stdout=subprocess.PIPE,
                                text=True, timeout=300, check=True)
        payload = json.loads(result.stdout.splitlines()[-1] if last else result.stdout)
        require(isinstance(payload, dict) and payload, "Empty evidence for " + name)
        if "genesis" in payload:
            require(payload["genesis"] == env["TALVA_GENESIS"], "Unexpected genesis for " + name)
        (out / (name + ".json")).write_text(json.dumps(payload, sort_keys=True, indent=2)+"\n", encoding="utf8")
        return payload

    network = demo("network", "node", "scripts/live-proof.mjs")
    require(network["canonicalObservations"] == 4 and network["classical_signature_http"] == 400
            and network["replay_http"] == 400, "Signature or replay rejection missing")
    # The proof needs a successor block. Run the native wallet exercises first.
    wallet = demo("wallet", sys.executable, "apps/wallet-desktop/tests/devnet_pay.py", "--disposable")
    require(wallet["cancelled"] and all(wallet[k]["validators"] == 4 and wallet[k]["replayHTTP"] == 400 and
            wallet[k]["scanReceipt"] and wallet[k]["scanBlock"] and wallet[k]["scanBalances"]
            for k in ("direct","detached")), "Native wallet or scanner verification missing")
    require(wallet["offlineBeforeReconnection"] == "signed-unsettled" and
            wallet["afterReconnection"] == "node-observed", "Offline settlement boundary missing")
    proof_command = [str(ROOT / "chain/.build/talva-proof"), "--genesis", str(home / "node0/config/genesis.json"),
                     "--pin", env["TALVA_GENESIS"], "--height", str(network["height"]), "--tx", network["txId"]]
    demo("proof", *proof_command, "--out", str(out / "inclusion.json"))
    demo("proof-offline", *proof_command, "--in", str(out / "inclusion.json"))
    usd = demo("usd", "node", "contracts/demo.mjs", last=True)
    require(usd["supply"] == "99000000" and usd["status"] == "observed", "TTUSD reconciliation missing")
    vault = demo("vault", "node", "contracts/vaults/demo.mjs")
    require(vault["lockedAfterCancel"] == "0", "Unexpected vault balance")
    work = demo("work", "node", "scripts/work-round.mjs", "--disposable")
    status = demo("work-status", "node", "scripts/work-round.mjs", "--status")
    require(work == status and work["verifiedNodes"] == 4 and len(work["checked"]) == 3
            and work["payment"]["principalTLV"] == "9", "Work payout mismatch")
    demo("mobile", "node", "scripts/mobile-read.mjs", work["payment"]["recipients"][0]["address"])
    for feature, expected, rejected in [("finance",39,3),("automation",35,4)]:
        data = demo(feature, "node", f"contracts/{feature}/"+("demo.mjs" if feature == "finance" else "live.mjs"),
                    "--disposable")
        require(data["verifiedNodes"] == 4 and data["receipts"] == expected and data["reverts"] == rejected,
                "Unexpected receipt count for "+feature)
    bridge = demo("bridge", "node", "contracts/bridge-lab/demo.mjs", "--simulation")
    require(bridge["executionAvailable"] is False and bridge["duplicateMintDenied"]
            and bridge["duplicateReleaseDenied"], "Bridge simulation limits violated")
    demo("automation-clock", "node", "contracts/automation/demo.mjs")
    demo("earn", "node", "scripts/earn.mjs", "--disposable")
    bench = demo("bench", "node", "scripts/labs-bench.mjs", "--disposable")
    require(all(bench[k]["verifiedTransfers"] == 32 and bench[k]["matchingReceipts"] == 128
                for k in ("sequential","concurrent")), "Incomplete benchmark")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--disposable",action="store_true",required=True,help="Create new temporary validator identities and spend test grants.")
    parser.parse_args()
    os.umask(0o077)
    os.chdir(ROOT)
    LOCAL.mkdir(mode=0o700,exist_ok=True)
    require(not LOCAL.is_symlink() and LOCAL.stat().st_mode & 0o077 == 0, "Use a private .local directory")
    out = Path(tempfile.mkdtemp(prefix="labs-",dir=LOCAL))
    print("Isolated evidence",out,flush=True)
    env = {k:v for k,v in os.environ.items() if not k.startswith("TALVA_")}
    env["PYTHONOPTIMIZE"]="0"
    subprocess.run([sys.executable, "scripts/check.py", "--report"], env=env, check=True)
    (out/"checks.json").write_bytes((LOCAL/"checks.json").read_bytes())
    for name in ("talvad","talva-proof"):
        subprocess.run(["bash","scripts/go.sh","build","-mod=readonly","-o",".build/"+name,"./cmd/"+name],
                       env=env,check=True)
    # A previous supervisor may have exited while its local sockets remain in TIME_WAIT.
    # Leave other listeners alone, even when a new run starts immediately.
    import errno
    from devnet import ports_available
    deadline = time.monotonic() + 70
    waiting = False
    while True:
        try:
            ports_available()
            break
        except RuntimeError as error:
            if getattr(error.__cause__, "errno", None) != errno.EADDRINUSE or time.monotonic() >= deadline:
                raise
            if not waiting:
                print("Waiting up to 70 seconds for local devnet ports", flush=True)
                waiting = True
            time.sleep(1)
    log = out / "supervisor.log"
    with log.open("x",encoding="utf8") as stream:
        supervisor=subprocess.Popen([sys.executable,"-u","scripts/devnet.py","up"],env=env,
                                    stdout=stream,stderr=subprocess.STDOUT)
    try:
        deadline=time.monotonic()+75
        while time.monotonic()<deadline:
            require(supervisor.poll() is None, "Private supervisor stopped. Read "+str(log))
            text=log.read_text(encoding="utf8")
            if '"validator_heights"' in text:
                break
            time.sleep(.25)
        else:
            raise RuntimeError("New validator processes were not ready in time")
        home=Path(re.search(r"^isolated development data: (.+)$",text,re.M)[1])
        pin=re.search(r"^talva-devnet-1 ([a-f0-9]{64})$",text,re.M)[1]
        require(home.resolve().parent == LOCAL.resolve() and hashlib.sha256(
            (home/"node0/config/genesis.json").read_bytes()).hexdigest()==pin,"Untrusted genesis")
        env.update(TALVA_GENESIS=pin,TALVA_DEMO_GENESIS=pin,TALVA_RPC="http://127.0.0.1:18545")
        run_lab(out,env,home)
        require(supervisor.poll() is None,"Supervisor exited during checks")
    finally:
        if supervisor.poll() is None:
            supervisor.terminate()
        supervisor.wait(timeout=45)
    require(supervisor.returncode==0,"Supervisor did not stop cleanly")
    from labs_report import publish
    publish(out,pin)
    print("Local acceptance completed",out/"report.html",flush=True)


if __name__=="__main__":
    main()
