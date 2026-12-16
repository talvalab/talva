#!/usr/bin/env python3
"""Run against disposable loopback devnet only, never an existing chain directory."""
import json
from pathlib import Path
import random
import socket
import subprocess
import tempfile
import time

SRC = Path(__file__).resolve().parent
ROOT = SRC.parents[1]
CHAIN = ROOT / "chain"
NODE = CHAIN / ".build" / "talvad"
CLI = ("node", str(SRC / "observer.mjs"))
BASE = (18545, 26656, 26657)


def select_offset():
    for offset in random.sample(range(2000, 9000), 50):
        with_sockets = []
        try:
            for ix in range(4):
                for base in BASE:
                    sock = socket.socket()
                    with_sockets.append(sock)
                    sock.bind(("127.0.0.1", base + offset + 10 * ix))
            return offset
        except OSError:
            pass
        finally:
            for sock in with_sockets:
                sock.close()
    raise RuntimeError("no free disposable port set")


def run_json(args, timeout=10):
    return json.loads(subprocess.check_output(args, text=True, timeout=timeout))


def run(home):
    offset = select_offset()
    subprocess.run([NODE, "init", "--home", home, "--offset", str(offset)],
                   cwd=CHAIN, check=True, timeout=30, stdout=subprocess.DEVNULL)
    pins = run_json([*CLI, "--pins", home / "node0/config/genesis.json"])

    def source(ix, kind):
        app, _, comet = (port + offset + ix * 10 for port in BASE)
        return {"label": f"validator-{ix}", "kind": kind,
                "app": f"http://127.0.0.1:{app}", "comet": f"http://127.0.0.1:{comet}"}

    config = home / "observer.json"
    p = {**pins, "minHeight": 2,
         "sources": [source(0, "endpoint"), source(1, "endpoint"), source(2, "local-node")]}
    config.write_text(json.dumps(p))
    processes = []
    logs = []
    try:
        for ix in range(4):
            log = (home / f"validator-{ix}.log").open("wb")
            logs.append(log)
            processes.append(subprocess.Popen(
                [NODE, "start", "--home", home, "--offset", str(offset), "--index", str(ix)],
                cwd=CHAIN, stdout=log, stderr=subprocess.STDOUT,
            ))
        report = None
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            if any(proc.poll() is not None for proc in processes):
                failed = next(ix for ix, proc in enumerate(processes) if proc.poll() is not None)
                raise RuntimeError(f"disposable validator {failed} stopped")
            try:
                report = run_json([*CLI, config])
                if report["selected"]["label"] == "validator-0" and len(report["sources"]) == 3 and all(
                        item["status"] == "usable" for item in report["sources"]):
                    break
            except subprocess.CalledProcessError:
                pass
            time.sleep(0.35)
        else:
            raise RuntimeError("expected three usable devnet sources")
        assert report["independentlyVerified"] is False
        primary_height = report["selected"]["appHeight"]
        processes[0].terminate()
        processes[0].wait(timeout=10)
        report = run_json([*CLI, config])
        assert report["selected"]["label"] == "validator-1"
        assert report["degraded"] is True
        backup_height = report["selected"]["appHeight"]
        p["sources"].pop(1)
        config.write_text(json.dumps(p))
        report = run_json([*CLI, config])
        assert report["selected"]["kind"] == "local-node"
        assert report["independentlyVerified"] is False
        local_height = report["selected"]["appHeight"]

        # Both pins are required; a project or human may configure a wrong pin.
        for key in ("appGenesisSha256", "cometGenesisSha256"):
            wrong = {**p, key: "0" * 64}
            config.write_text(json.dumps(wrong))
            rejected = subprocess.run([*CLI, config], capture_output=True, timeout=10, text=True)
            assert rejected.returncode == 2
            assert json.loads(rejected.stdout)["selected"] is None
        return {"network": pins["network"], "primary_height": primary_height, "fallback_height": backup_height,
                "local_fallback_height": local_height, "both_wrong_pin_variants_refused": True,
                "independently_verified": False, "scope": "four disposable validator processes on one host"}
    finally:
        for proc in processes:
            if proc.poll() is None:
                proc.terminate()
        for proc in processes:
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=5)
        for log in logs:
            log.close()


if __name__ == "__main__":
    if not NODE.is_file():
        raise SystemExit("Build the local devnet first: make build")
    with tempfile.TemporaryDirectory(prefix="talva-observer-") as dirname:
        print(json.dumps(run(Path(dirname)), sort_keys=True))
