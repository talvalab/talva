"""Run a disposable four-validator loopback net and exercise Pass via Chromium + a PTY."""
from contextlib import ExitStack
import json
import os
from pathlib import Path
import re
import socket
import subprocess
from tempfile import TemporaryDirectory
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import urlopen

import pexpect
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[3]
CHAIN = ROOT / "chain"
BIN = CHAIN / ".build" / "talvad"


def available_offset():
    for offset in range(15000, 30000, 51):
        with ExitStack() as stack:
            try:
                for base in (18545, 26656, 26657):
                    for step in (0, 10, 20, 30):
                        sock = stack.enter_context(socket.socket())
                        sock.bind(("127.0.0.1", base + offset + step))
            except OSError:
                continue
            return offset
    raise RuntimeError("No free disposable devnet port range.")


def run():
    supplied_pin=os.environ.get("TALVA_WEB3_APP_GENESIS")
    supplied_rpc=os.environ.get("TALVA_WEB3_APP_RPC")
    if supplied_pin is not None or supplied_rpc is not None:
        assert supplied_pin and re.fullmatch(r"[a-f0-9]{64}", supplied_pin)
        assert supplied_rpc and re.fullmatch(r"http://127\.0\.0\.1:[1-9][0-9]{0,4}", supplied_rpc)
        assert int(supplied_rpc.rsplit(":", 1)[1]) <= 65535
    else:
        assert BIN.is_file(), "Run make build first."
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    nodes = []
    with TemporaryDirectory(prefix="talva-pass-smoke-") as data:
        try:
            if supplied_pin and supplied_rpc:
                pin, rpc = supplied_pin, supplied_rpc
                scope = "provided disposable local devnet; one pinned node queried by browser verifier"
            else:
                scope = "four local validators; one pinned node queried by browser verifier"
                offset = available_offset()
                args = ["--home", data, "--offset", str(offset)]
                pin = subprocess.check_output([BIN, "init", *args], cwd=CHAIN, text=True).split()[-1]
                for i in range(4):
                    nodes.append(subprocess.Popen([BIN, "start", *args, "--index", str(i)],
                                                  cwd=CHAIN, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL))
                limit = monotonic() + 30
                while True:
                    assert all(n.poll() is None for n in nodes)
                    try:
                        states = [json.load(urlopen(f"http://127.0.0.1:{18545+offset+i*10}/v1/status", timeout=2)) for i in range(4)]
                        if all(s["genesis"] == pin and s["height"] >= 2 for s in states):
                            break
                    except URLError:
                        pass
                    if monotonic() >= limit:
                        raise RuntimeError("Four validators did not reach readiness")
                    sleep(.2)

                rpc=f"http://127.0.0.1:{18545+offset}"
            env = dict(os.environ, TALVA_RPC=rpc)
            with pexpect.spawn("node", ["apps/site/talva-pass/run.mjs", pin, str(port)], env=env,
                               cwd=str(ROOT), encoding="utf-8", timeout=35) as terminal:
                terminal.expect_exact("Type APPROVE SETUP to continue: ")
                terminal.sendline("APPROVE SETUP")
                terminal.expect_exact("Paste the public browser challenge (or EXIT): ")
                with sync_playwright() as pw:
                    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
                    page = browser.new_page(viewport={"width": 1280, "height": 900}, color_scheme="dark")
                    errors=[]
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(origin+"/talva-pass/")
                    expect(page.locator("#status")).to_contain_text("local verifier session")
                    page.locator("#issue").click()
                    expect(page.locator("#challenge")).to_have_value(re.compile(r"^0x[a-f0-9]{64}$"))
                    challenge=page.locator("#challenge").input_value()
                    terminal.sendline(challenge)
                    terminal.expect_exact("Type APPROVE USE to sign: ")
                    terminal.sendline("REJECT")
                    terminal.expect_exact("Use not signed.")
                    terminal.expect_exact("Paste the public browser challenge (or EXIT): ")
                    terminal.sendline(challenge)
                    terminal.expect_exact("Type APPROVE USE to sign: ")
                    terminal.sendline("APPROVE USE")
                    terminal.expect(r"Use receipt: ([a-f0-9]{64}) success at block ([0-9]+)")
                    tx,height=terminal.match.groups()
                    page.locator("#tx").fill(tx)
                    page.locator("#submit").click()
                    expect(page.locator("#result")).to_contain_text(f"Tournament entry verified at block {height}. Challenge consumed.")
                    check = """async data => (await fetch('/api/talva-pass/verify', {method:'POST',
                      headers:{'Content-Type':'application/json','X-Talva-Pass':'v1'},body:JSON.stringify(data)})).status"""
                    assert page.evaluate(check, {"challenge":challenge,"txId":tx}) == 400
                    assert not errors,errors
                    page.set_viewport_size({"width":320,"height":800})
                    assert page.evaluate("document.documentElement.scrollWidth===innerWidth")
                    if out:=os.environ.get("TALVA_PASS_CAPTURE"):
                        page.set_viewport_size({"width":1280,"height":900})
                        page.screenshot(path=out, full_page=True, animations="disabled")
                    browser.close()
                    terminal.expect_exact("Paste the public browser challenge (or EXIT): ")
                    terminal.sendline("EXIT")
                    terminal.expect(pexpect.EOF)
                    terminal.close()
                    assert terminal.exitstatus == 0
                    print(json.dumps({"genesis":pin,"receipt":tx,"height":int(height),"scope":scope,
                                      "terminal_rejection":True,"terminal_approval":True,"challenge_consumed":True,"verified":True}))
        finally:
            for n in nodes:
                if n.poll() is None:
                    n.terminate()
            for n in nodes:
                try:
                    n.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    n.kill()
                    n.wait()


if __name__=="__main__":
    run()
