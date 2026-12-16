#!/usr/bin/env python3
"""Foreground, local-only orchestration for four TALVA validator processes."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import sys
import time
from urllib.request import build_opener, ProxyHandler

ROOT = Path(__file__).resolve().parents[1]
CHAIN = ROOT / "chain"
BINARY = CHAIN / ".build" / "talvad"
CHAIN_ID = "talva-devnet-1"
RPC = (26657, 26667, 26677, 26687)
PORTS = tuple(base + step for base in (18545, 26656, 26657) for step in (0, 10, 20, 30))
OPENER = build_opener(ProxyHandler({}))


def ports_available():
    for port in PORTS:
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError as err:
                raise RuntimeError(f"loopback port {port} is already occupied; no process was stopped") from err


def read_status(port):
    with OPENER.open(f"http://127.0.0.1:{port}/status", timeout=2) as response:
        state = json.loads(response.read(1024 * 1024))["result"]
    if state["node_info"]["network"] != CHAIN_ID:
        raise RuntimeError("unexpected network identity")
    return int(state["sync_info"]["latest_block_height"])


def wait_ready(children, seconds, control):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if control.exists():
            raise KeyboardInterrupt
        if any(c.poll() is not None for c in children):
            raise RuntimeError("a validator stopped; see its local log")
        try:
            heights = [read_status(port) for port in RPC]
            if all(n >= 2 for n in heights):
                return heights
        except (OSError, KeyError, ValueError):
            pass
        time.sleep(0.4)
    raise RuntimeError("four validators did not each reach height 2 in time")


def block_id(port, height):
    with OPENER.open(f"http://127.0.0.1:{port}/block?height={height}", timeout=3) as response:
        return json.loads(response.read(1024 * 1024))["result"]["block_id"]["hash"]


def resilience(children, home, logs):
    suspect = 3
    duplicate = subprocess.run(
        [BINARY,"start","--home",home,"--index",str(suspect)],
        cwd=CHAIN, capture_output=True, timeout=10)
    if duplicate.returncode == 0 or b"validator already active" not in duplicate.stderr:
        raise RuntimeError("duplicate live signer was not explicitly refused")
    before = read_status(RPC[0])
    children[suspect].terminate()
    children[suspect].wait(timeout=15)
    until = time.monotonic() + 30
    while time.monotonic() < until:
        if min(read_status(p) for p in RPC[:3]) >= before + 3:
            break
        time.sleep(0.4)
    else:
        raise RuntimeError("three validators did not continue while the fourth was stopped")
    target = min(read_status(p) for p in RPC[:3]) - 1
    children[suspect] = subprocess.Popen(
        [BINARY,"start","--home",home,"--index",str(suspect)],cwd=CHAIN,
        stdout=logs[suspect],stderr=subprocess.STDOUT)
    until = time.monotonic() + 30
    while time.monotonic() < until:
        if children[suspect].poll() is not None:
            raise RuntimeError("validator stopped while rejoining")
        try:
            if read_status(RPC[suspect]) > target:
                break
        except (OSError, KeyError, ValueError):
            pass
        time.sleep(0.4)
    else:
        raise RuntimeError("restarted validator did not recover to the observed height")
    ids = [block_id(port,target) for port in RPC]
    if len(set(ids)) != 1:
        raise RuntimeError("finalized block identity differs after rejoin")
    print(json.dumps({"network":CHAIN_ID, "scope":"four separate signer processes on shared host",
        "duplicate_signer_refused":True,"height_before_stop":before,"rejoined_checkpoint":target,
        "matching_block_hash":ids[0],"validators":4}),flush=True)


def doctor():
    print(f"chain={CHAIN_ID}; API=http://127.0.0.1:18545; CometBFT=http://127.0.0.1:26657")
    print("binary=" + ("present" if BINARY.is_file() else "missing; run make build"))
    print("python=" + sys.version.split()[0])
    return 0


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("up", "down", "smoke", "resilience", "status", "doctor"))
    args = parser.parse_args()
    if args.action == "doctor":
        return doctor()
    if args.action == "status":
        print(json.dumps({"chain":CHAIN_ID, "validators":[{"port":p, "height":read_status(p)} for p in RPC]}))
        return 0
    work = ROOT / ".local"
    if args.action == "down" and not work.exists():
        print("No local TALVA supervisor.")
        return 0
    work.mkdir(mode=0o700, exist_ok=True)
    if work.is_symlink() or os.stat(work).st_uid != os.getuid() or os.stat(work).st_mode & 0o077:
        raise RuntimeError("local state must be a private directory owned by the current user")
    path = work / "devnet-stop"
    lock_path = work / "devnet.lock"
    with lock_path.open("ab") as lock:
        try:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if args.action != "down":
                raise RuntimeError("the local TALVA supervisor is already active")
            path.touch(mode=0o600)
            for _ in range(100):
                try:
                    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    print("Stopped the local TALVA supervisor.")
                    return 0
                except BlockingIOError:
                    time.sleep(0.25)
            raise RuntimeError("shutdown requested, but completion was not observed")
        if args.action == "down":
            print("No local TALVA supervisor.")
            return 0
        path.unlink(missing_ok=True)
        return launch(args.action, work, path)


def launch(action, work, control):
    import tempfile
    if not BINARY.is_file():
        raise RuntimeError("build talvad first")
    ports_available()
    home = Path(tempfile.mkdtemp(prefix="devnet-", dir=work))
    print(f"isolated development data: {home}", flush=True)
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    children, logs = [], []
    try:
        subprocess.run([BINARY,"init","--home",home], cwd=CHAIN, check=True, timeout=30)
        for i in range(4):
            handle = (home / f"validator-{i}.log").open("wb")
            logs.append(handle)
            children.append(subprocess.Popen(
                [BINARY,"start","--home",home,"--index",str(i)],
                cwd=CHAIN, stdout=handle, stderr=subprocess.STDOUT))
        print(json.dumps({"chain":CHAIN_ID,"validator_heights":wait_ready(children,60,control)}), flush=True)
        if action == "smoke":
            return 0
        if action == "resilience":
            resilience(children,home,logs)
            return 0
        print("Foreground devnet; stop this supervisor with Ctrl+C.", flush=True)
        while all(c.poll() is None for c in children):
            if control.exists():
                return 0
            time.sleep(0.5)
        raise RuntimeError("a validator stopped; remaining child processes will be stopped")
    except KeyboardInterrupt:
        print("Stopping this devnet.")
        return 0
    finally:
        for c in children:
            if c.poll() is None:
                c.terminate()
        for c in children:
            try:
                c.wait(timeout=5)
            except subprocess.TimeoutExpired:
                # Only children spawned by this supervisor are ever signalled.
                c.kill()
                c.wait(timeout=5)
        for handle in logs:
            handle.close()
        control.unlink(missing_ok=True)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (RuntimeError, OSError, subprocess.SubprocessError) as error:
        print(f"TALVA: {error}", file=sys.stderr)
        raise SystemExit(1)
