"""Opt-in extension to native checkout. Requires two grants on a new quiet loopback devnet."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.parse import urlparse
import zipfile

HERE = Path(__file__).resolve()


def browser_peer():
    from playwright.sync_api import sync_playwright, expect
    archive = base64.b64decode(input(), validate=True)
    with tempfile.TemporaryDirectory(prefix="talva-extension-") as tmp, sync_playwright() as pw:
        ext = Path(tmp)/"extension"
        with zipfile.ZipFile(io.BytesIO(archive)) as z:
            for name in z.namelist():
                if not re.fullmatch(r"(icons/)?[a-z0-9_-]+\.(?:js|mjs|html|css|png|json)", name):
                    raise ValueError("Unexpected package entry")
            z.extractall(ext)
        context = pw.chromium.launch_persistent_context(
            str(Path(tmp)/"profile"), executable_path=os.getenv("CHROMIUM_PATH") or pw.chromium.executable_path,
            headless=True, ignore_default_args=["--disable-extensions"],
            args=["--disable-extensions-except="+str(ext), "--load-extension="+str(ext)],
            viewport={"width": 400, "height": 740})
        try:
            worker = next(iter(context.service_workers), None) or context.wait_for_event("serviceworker",timeout=15000)
            extension = urlparse(worker.url).hostname
            assert re.fullmatch("[a-p]{32}", extension)
            page = context.new_page()
            page.set_default_timeout(10000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto("chrome-extension://"+extension+"/popup.html")
            loc = page.locator
            expect(loc("#identifier")).to_have_text(extension)
            print(extension, flush=True)
            data = json.loads(input())
            import socket
            import time
            for retry in range(25):
                try:
                    with socket.create_connection(("127.0.0.1",19463),timeout=1):
                        break
                except OSError:
                    time.sleep(0.2)
            else:
                raise RuntimeError("Loopback companion unavailable from browser host")
            page.on("requestfailed",lambda r:print("Browser request failed", r.failure,file=sys.stderr))
            page.on("response",lambda r:print("Companion response", r.status,file=sys.stderr) if r.url.endswith("/wallet") else None)
            loc("#code").fill(data.pop("code"))
            loc("#pair button").click()
            expect(loc("#address")).to_have_text(data["sender"], timeout=12000)
            expect(loc("#pin")).to_have_attribute("title",data["genesis"])
            for approved in [False,True]:
                loc("#send").click()
                loc("#to").fill(data["recipient"])
                loc("#value").fill("0.123")
                loc("#review").click()
                expect(loc("#status")).to_contain_text("terminal")
                print("review",flush=True)
                assert input()=="refresh"
                loc("#refresh").click()
                if not approved:
                    expect(loc("#status")).to_have_text("Not submitted.")
                else:
                    expect(loc("#status")).to_have_text("Transfer confirmed by local node.")
                    expect(loc("#hash")).to_have_text(re.compile("^[a-f0-9]{64}$"))
                    print(loc("#hash").text_content(),flush=True)
            assert not errors
        finally:
            context.close()


def run(browser_python):
    import pty
    import select
    import terminal_live as native
    sys.path.insert(0, str(HERE.parents[2]/"scripts"))
    from package_chrome import package

    pin = os.getenv("TALVA_GENESIS","")
    if not re.fullmatch("[a-f0-9]{64}",pin) or os.getenv("TALVA_RPC","http://127.0.0.1:18545")!="http://127.0.0.1:18545":
        raise SystemExit("Pin a fresh local devnet on default ports")
    script = str(HERE)
    if browser_python.lower().endswith(".exe"):
        script = subprocess.check_output(["wslpath","-w",script],text=True).strip()
    archive = package()[1]
    print("Devnet extension SHA-256",hashlib.sha256(archive).hexdigest(),flush=True)
    peer = subprocess.Popen([browser_python,"-u",script,"--peer"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,bufsize=0)

    def receive():
        if not select.select([peer.stdout],[],[],40)[0]:
            raise TimeoutError("No browser response")
        return peer.stdout.readline().strip().decode("ascii")

    def send(value):
        peer.stdin.write(value+b"\n")
        peer.stdin.flush()

    try:
        send(base64.b64encode(archive))
        extension = receive()
        assert re.fullmatch("[a-p]{32}",extension), "Extension identity unavailable"
        native.EXTENSION = extension
        with tempfile.TemporaryDirectory() as tmp:
            keys = [Path(tmp)/party for party in ("sender","recipient")]
            first, second = (native.invoke("create",key).splitlines()[1] for key in keys)
            for key in keys:
                assert json.loads(native.invoke("register",key))["status"]=="success"
            before = native.balance(second)
            master,slave = pty.openpty()
            child = subprocess.Popen(["node",HERE.parent/"companion.mjs",extension,keys[0]],stdin=slave,stderr=slave)
            try:
                native.until(master,b"Passphrase: ")
                os.write(master,native.PASSWORD+b"\n")
                secret = re.search(rb"only\): ([a-f0-9]{32})",native.until(master,b"Ctrl+C to revoke")).group(1)
                send(json.dumps(dict(sender=first,recipient=second,genesis=pin,code=secret.decode())).encode())
                for approved in [False,True]:
                    assert receive()=="review", "No browser review"
                    review = native.until(master,b"> ")
                    assert first.encode() in review and second.encode() in review and b"0.123" in review
                    if not approved:
                        os.write(master,b"NO\n")
                        native.until(master,b"Not submitted.")
                        assert native.balance(second)==before
                    else:
                        os.write(master,b"SIGN\n")
                        native.until(master,b"Passphrase: ")
                        os.write(master,native.PASSWORD+b"\n")
                        native.until(master,b"Receipt: success")
                        assert native.balance(second)-before==123000000000000000
                    send(b"refresh")
                tx = receive()
                receipt = native.request(secret)
                assert re.fullmatch("[a-f0-9]{64}",tx) and receipt["state"]=="success" and tx==receipt["hash"]
                assert peer.wait(timeout=20)==0
                print("PASS Chromium pairing, decline, native approval, matching receipt and exact 0.123 TLV credit",tx)
            finally:
                if child.poll() is None:
                    child.terminate()
                    child.wait(timeout=8)
                os.close(master)
                os.close(slave)
    finally:
        peer.stdin.close()
        if peer.poll() is None:
            try:
                peer.wait(timeout=12)
            except subprocess.TimeoutExpired:
                peer.terminate()
                peer.wait(timeout=8)


if __name__=="__main__":
    if not __debug__:
        raise SystemExit("Run checks without Python optimization")
    if sys.argv[1:]==["--peer"]:
        browser_peer()
    else:
        parser=argparse.ArgumentParser(description=__doc__)
        parser.add_argument("--disposable",required=True,action="store_true")
        parser.add_argument("--browser-python",default=sys.executable,help="Python with full Playwright Chromium, optionally a Windows .exe from WSL")
        run(parser.parse_args().browser_python)
