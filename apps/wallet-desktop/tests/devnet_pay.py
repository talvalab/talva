"""Explicit disposable POSIX wallet -> TLV -> TalvaScan rehearsal, against loopback only."""
import argparse
import base64
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import pty
import re
import secrets
import select
import subprocess
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request

WALLET = Path(__file__).resolve().parents[1]
ROOT = WALLET.parents[1]
NATIVE = WALLET / ".build/talva-wallet"
CLI = ["node", str(WALLET / "wallet.ts")]
OFFLINE = ["node", str(ROOT / "services/payments/offline-cli.mjs")]
NETWORK = "talva-devnet-1"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


LOCAL = build_opener(ProxyHandler({}), NoRedirect())


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def read(url):
    with LOCAL.open(url, timeout=6) as response:
        return json.load(response)


def terminal(command, prompts, password, env, approved=True, review=()):
    """Feed a private, one-use PTY and check the exact review before approving."""
    master, slave = pty.openpty()
    try:
        proc = subprocess.Popen(command, cwd=WALLET, env=env, stdin=slave,
                                stdout=subprocess.PIPE, stderr=slave)
        try:
            for prompt, answer in prompts:
                data = b""
                deadline = time.monotonic() + 12
                while prompt not in data:
                    check(time.monotonic() < deadline and len(data) < 32768 and
                          select.select([master], [], [], 6)[0], "Missing expected native wallet prompt")
                    data += os.read(master, 8192)
                    check(password not in data, "Terminal exposed the test password")
                if prompt == b"> ":
                    lines = data.decode().splitlines()
                    check(all(line in lines for line in review), "Unexpected transaction review")
                os.write(master, answer + b"\n")
            raw = proc.communicate(timeout=65)[0]
            check((proc.returncode == 0) == approved, "Unexpected native approval result")
            check(password not in raw, "Unexpected secret in wallet output")
            if not approved:
                check(not raw, "Cancellation emitted a transaction")
            return raw.decode()
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
    finally:
        os.close(master)
        os.close(slave)


@contextmanager
def scan(env):
    # Launch the existing scan-only HTTP gateway. The Comet fingerprint and
    # application genesis digest are distinct. Check the latter on every run.
    startup = """
      import {createSite} from './apps/site/server.mjs'
      const server=createSite(process.env,{site:'scan'})
      server.listen(0,'127.0.0.1',()=>console.log(server.address().port))
    """
    server = subprocess.Popen(["node", "--input-type=module", "-e", startup], cwd=ROOT,
                              env=env, stdout=subprocess.PIPE, text=True)
    try:
        check(select.select([server.stdout], [], [], 10)[0], "TalvaScan failed to start")
        port = int(server.stdout.readline())
        url = f"http://127.0.0.1:{port}/api"
        status = read(url + "/status")
        check(status["network"] == NETWORK and status["app"]["genesis"] == env["TALVA_GENESIS"]
              and status["height"] and status["genesis"], "Unexpected TalvaScan network")
        yield url
    finally:
        if server.poll() is None:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


def cli(env, command, *args, code=0, disconnected=False):
    local_env = dict(env)
    if disconnected:
        local_env.update(TALVA_RPC="disabled", TALVA_APP_URL="disabled", TALVA_NODE_URL="disabled")
    result = subprocess.run([*OFFLINE, command, *args], cwd=ROOT, env=local_env,
                            timeout=65, capture_output=True, text=True)
    check(result.returncode == code, "Unexpected offline CLI outcome for " + command)
    return json.loads(result.stdout)


def approval(pin, sender, recipient, tlv, nonce):
    terms = [f"Genesis: {pin}", f"Sender: {sender}", f"ML-DSA-65  /  v1  /  nonce: {nonce}",
             "Gas limit: 100000  /  1 atlv per gas  /  priority 0"]
    if recipient:
        terms.extend(["Action: transfer", f"Recipient: {recipient}", f"Amount: {tlv} TLV",
                      "Maximum fee: 100000 atlv"])
    else:
        terms.extend(["Action: register", "Amount: 0 TLV"])
    return terms


def accounts(origin, sender, recipient):
    return [read(origin + "/v1/accounts/" + addr[7:71]) for addr in (sender, recipient)]


def inspect(env, gateway, peers, tx, previous, sender, recipient, value):
    """Find the exact transaction in its block, check replay refusal and four balances."""
    r = read(gateway + "/tx/" + tx)
    height = r["height"]
    check(r["txId"] == tx and r["status"] == "success" and r["kind"] == "transfer" and
          r["sender"] == sender[7:71] and r["to"] == recipient[7:71] and r["value"] == str(value),
          "TalvaScan receipt does not match")
    block = read(gateway + "/block/" + str(height))
    check(tx.upper() in block["txs"], "Transaction missing from TalvaScan block")
    raw = read(env["TALVA_NODE_URL"] + "/block?height=" + str(height))
    check(raw["result"]["block_id"]["hash"] == block["hash"], "Block hash mismatch")
    wires = [base64.b64decode(item, validate=True) for item in raw["result"]["block"]["data"]["txs"]]
    matches = [w for w in wires if hashlib.sha256(w).hexdigest() == tx]
    check(len(matches) == 1, "Expected exactly one committed wire")
    wire = matches[0]
    fee = 21000 + 4 * len(wire)
    check(r["fee"] == r["gasUsed"] == str(fee), "Incorrect execution charge")
    request = Request(peers[0] + "/v1/tx", data=wire, headers={"Content-Type": "application/json"})
    try:
        with LOCAL.open(request, timeout=8):
            raise RuntimeError("Already committed transfer accepted again")
    except HTTPError as e:
        with e:
            check(e.code == 400, "Unexpected replay response")
    deadline = time.monotonic() + 15
    for peer in peers:
        while read(peer + "/v1/status")["height"] <= height:
            check(time.monotonic() < deadline, "Validator lag after payment")
            time.sleep(.15)
        receipt = read(peer + "/v1/receipts/" + tx)
        check(all(receipt[k] == v for k, v in r.items()) and receipt["payer"] == sender[7:71],
              "Validator disagrees with TalvaScan receipt")
        src, dst = accounts(peer, sender, recipient)
        check(int(previous[0]["balance"]) - int(src["balance"]) == fee + value and
              int(dst["balance"]) - int(previous[1]["balance"]) == value and
              int(src["nonce"]) == int(previous[0]["nonce"]) + 1 and
              dst["nonce"] == previous[1]["nonce"], "Unexpected account deltas")
        for expected in (src, dst):
            seen = read(gateway + "/account/" + expected["id"])
            check(all(expected[k] == seen[k] for k in ("id", "balance", "nonce")), "Scan account mismatch")
    return dict(txId=tx, height=height, atlv=str(value), feeAtlv=str(fee), validators=len(peers),
                scanReceipt=True, scanBlock=True, scanBalances=True, replayHTTP=400)


def exercise(env, peers, gateway, run):
    pin = env["TALVA_GENESIS"]
    pay, collect = run / "payer", run / "payee"
    pinword = secrets.token_hex(24).encode()
    unlock = [(b"Passphrase: ", pinword)]
    confirm = [(b"> ", b"SIGN"), *unlock]
    create = [(b"New passphrase: ", pinword), (b"Repeat passphrase: ", pinword)]
    participants = []
    for path in [pay, collect]:
        raw = terminal([*CLI, "create", path], create, pinword, env)
        identifier, addr = raw.strip().splitlines()
        check(identifier == addr[7:71] and re.fullmatch(r"tlvdev1[0-9a-f]{74}", addr), "Unexpected address")
        terms = approval(pin, addr, None, None, "0")
        output = terminal([*CLI, "register", path], unlock + confirm, pinword, env, review=terms)
        receipt = json.loads(output)
        check(receipt["status"] == "success" and receipt["sender"] == identifier, "Registration failed")
        participants.append(addr)
    sender, recipient = participants
    before = accounts(peers[0], sender, recipient)
    direct = [*CLI, "transfer", pay, recipient, "0.123"]
    terms = approval(pin, sender, recipient, "0.123", before[0]["nonce"])
    terminal(direct, unlock + [(b"> ", b"NO")], pinword, env, approved=False, review=terms)
    check(before == accounts(peers[0], sender, recipient), "Cancelled payment changed an account")
    r = json.loads(terminal(direct, unlock + confirm, pinword, env, review=terms))
    check(r["status"] == "success", "Native transfer failed")
    first = inspect(env, gateway, peers, r["txId"], before, sender, recipient, 123000000000000000)

    # Exercise the same native review in detached mode. Deliberately disable
    # the RPC environment until the receiving device would reconnect.
    before = accounts(peers[0], sender, recipient)
    snapshot, body, wire = run / "snapshot.json", run / "body.json", run / "transfer.json"
    tlv = "0.125000000000000001"
    terms = approval(pin, sender, recipient, tlv, before[0]["nonce"])
    cli(env, "snapshot", sender, snapshot)
    cli(env, "body", snapshot, sender, recipient, tlv, body, disconnected=True)
    offline_env = dict(env, TALVA_RPC="disabled", TALVA_APP_URL="disabled", TALVA_NODE_URL="disabled")
    signed = terminal([NATIVE, "approve", pay, pin, body.read_text()], confirm, pinword, offline_env, review=terms)
    wire.write_text(signed)
    args = [wire, sender, recipient, tlv]
    review = cli(env, "inspect", *args, disconnected=True)
    check(review["state"] == "signed-unsettled", "Offline file must remain unsettled")
    check(cli(env, "receive", *args, disconnected=True)["recordedNow"], "Missing first record")
    check(not cli(env, "receive", *args, disconnected=True)["recordedNow"], "Duplicate receive")
    check(before == accounts(peers[0], sender, recipient), "Offline steps changed balances")
    check(cli(env, "status", *args, code=2)["state"] == "unconfirmed", "Expected unconfirmed payment")
    paid = cli(env, "submit", *args, review["txId"])
    check(paid["state"] == "node-observed" and cli(env, "status", *args) == paid, "Missing observed receipt")
    second = inspect(env, gateway, peers, review["txId"], before, sender, recipient, 125000000000000001)
    print(json.dumps(dict(network=NETWORK, genesis=pin, cancelled=True, direct=first, detached=second,
                          offlineBeforeReconnection=review["state"], afterReconnection=paid["state"],
                          scope="Disposable POSIX native wallet and cohosted TalvaScan HTTP API"), indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--disposable", action="store_true", required=True, help="Spend two fresh local grants")
    parser.parse_args()
    os.umask(0o077)
    pin = os.environ.get("TALVA_GENESIS", "")
    check(re.fullmatch(r"[a-f0-9]{64}", pin), "Pin the digest printed by this disposable initializer")
    origin = os.environ.get("TALVA_RPC", "http://127.0.0.1:18545")
    match = re.fullmatch(r"http://127\.0\.0\.1:([1-9][0-9]{3,4})", origin)
    check(match and 18545 <= int(match[1]) <= 48545, "Expected first local validator API")
    base = int(match[1])
    peers = [f"http://127.0.0.1:{base + i * 10}" for i in range(4)]
    env = dict(os.environ, TALVA_RPC=origin, TALVA_APP_URL=origin, TALVA_CHAIN_ID=NETWORK,
               TALVA_NODE_URL=f"http://127.0.0.1:{26657 + base - 18545}")
    env.pop("TALVA_GENESIS_SHA256", None)
    for peer in peers:
        status = read(peer + "/v1/status")
        check(status["network"] == NETWORK and status["chainId"] == 771811 and
              status["genesis"] == pin and status["height"] >= 2, "Mismatched disposable network")
    with tempfile.TemporaryDirectory(prefix="talva-devnet-pay-") as folder, scan(env) as gateway:
        exercise(env, peers, gateway, Path(folder))


if __name__ == "__main__":
    main()
