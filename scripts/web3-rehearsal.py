#!/usr/bin/env python3
"""One disposable four-node TALVA run for integrated Web3 checks."""
import json
import os
from pathlib import Path
import random
import socket
import subprocess
import tempfile
import time
from urllib.request import build_opener, ProxyHandler

root = Path(__file__).resolve().parents[1]
binary = root / "chain/.build/talvad"
direct = build_opener(ProxyHandler({}))


def free_ports():
    for offset in random.sample(range(1000, 10000), 75):
        probes = []
        try:
            for i in range(4):
                for base in (18545, 26656, 26657):
                    s = socket.socket()
                    probes.append(s)
                    s.bind(("127.0.0.1", base + offset + 10*i))
            return offset
        except OSError:
            pass
        finally:
            for s in probes:
                s.close()
    raise RuntimeError("No four-node loopback port range is available")


def run(home):
    logs, nodes = [], []
    offset = free_ports()
    app = [18545 + offset + 10*i for i in range(4)]
    comet = [26657 + offset + 10*i for i in range(4)]
    try:
        initial = subprocess.check_output([binary, "init", "--home", home, "--offset", str(offset)], cwd=root / "chain", text=True)
        pins = json.loads(subprocess.check_output(
            ["node", "services/network-observer/observer.mjs", "--pins", home / "node0/config/genesis.json"],
            cwd=root, text=True))
        app_pin, comet_pin = pins["appGenesisSha256"], pins["cometGenesisSha256"]
        assert app_pin in initial, "Initialization output and the locally retained application pin must agree"
        for i in range(4):
            out = (home / f"rehearsal-node-{i}.log").open("wb")
            logs.append(out)
            nodes.append(subprocess.Popen([binary, "start", "--home", home, "--offset", str(offset),
                                           "--index", str(i)], cwd=root / "chain", stdout=out, stderr=subprocess.STDOUT))
        end = time.monotonic() + 45
        while time.monotonic() < end:
            if any(p.poll() is not None for p in nodes):
                raise RuntimeError("Disposable node stopped before readiness")
            try:
                views = [json.loads(direct.open(f"http://127.0.0.1:{p}/v1/status", timeout=2).read(65536)) for p in app]
                if all(x["height"] >= 3 and x["genesis"] == app_pin and x["chainId"] == 771811 for x in views):
                    break
            except (OSError, ValueError, KeyError):
                pass
            time.sleep(.25)
        else:
            raise RuntimeError("Pinned disposable nodes did not reach readiness")
        print(json.dumps({"scope":"four cohosted loopback validators; never public", "genesis":app_pin}), flush=True)
        subprocess.run(["node", "contracts/asset-templates/devnet-smoke.mjs", app_pin, *map(str, app)], cwd=root,
                       timeout=55, check=True)
        subprocess.run(["node", "contracts/collectibles/devnet-smoke.mjs", app_pin, *map(str, app)], cwd=root,
                       timeout=60, check=True)
        subprocess.run(["node", "contracts/demo.mjs"], cwd=root, timeout=70, check=True,
                       env=dict(os.environ, TALVA_RPC=f"http://127.0.0.1:{app[0]}", TALVA_DEMO_GENESIS=app_pin))
        env = dict(os.environ, TALVA_OWNER_SMOKE_GENESIS=app_pin, TALVA_OWNER_SMOKE_COMET_GENESIS=comet_pin,
                   TALVA_OWNER_SMOKE_RPC_PORT=str(app[0]), TALVA_OWNER_SMOKE_NODE_PORTS=",".join(f"{a}:{c}" for a,c in zip(app,comet)),
                   TALVA_WEB3_APP_GENESIS=app_pin, TALVA_WEB3_APP_RPC=f"http://127.0.0.1:{app[0]}")
        # Distinct browser tools are executed against the same disposable ledger.
        if os.getenv("TALVA_WEB3_BROWSER", ""):
            subprocess.run(["python3", "apps/site/talva-pass/browser_smoke.py"], env=env, cwd=root, timeout=120, check=True)
            subprocess.run(["python3", "services/control-plane/browser-smoke.py"], env=env, cwd=root, timeout=90, check=True)
    finally:
        for proc in nodes:
            if proc.poll() is None:
                proc.terminate()
        for proc in nodes:
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
        for log in logs:
            log.close()


if __name__ == "__main__":
    if not binary.is_file():
        raise SystemExit("Run make build first.")
    with tempfile.TemporaryDirectory(prefix="talva-web3-rehearsal-") as tmp:
        run(Path(tmp) / "network")
