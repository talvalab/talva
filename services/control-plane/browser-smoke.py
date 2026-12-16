"""Optional Chromium rehearsal. Uses only a disposable local owner and pinned TLS certificate."""
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import time

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
CLI = str(HERE / "cli.mjs")

# Test-only automation. Does not load user keys, accept external challenges or expose a signer service.
SIGN = """
import {readFileSync} from 'node:fs';
import {createPrivateKey} from 'node:crypto';
import {approve} from './policy.mjs';
const base=process.argv[1]+'/offline/';
const challenge=JSON.parse(readFileSync(0,'utf8'));
const policy=JSON.parse(readFileSync(base+'policy.json'));
if (challenge.instance!==policy.instance || challenge.origin!==policy.origin ||
    challenge.action!=='login' || challenge.data!==null) throw Error('test scope');
const key=createPrivateKey({key:readFileSync(base+'owner.pem'),passphrase:readFileSync(base+'dev-unlock.bin')});
console.log(JSON.stringify(approve(key,'owner',challenge)));
"""


def check(path):
    root = path / "owner"
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    subprocess.run(["node", CLI, "dev-init", root, str(port)], check=True, stdout=subprocess.PIPE)
    cert = root / "control/tls.crt"
    pin = subprocess.check_output(["openssl", "x509", "-in", cert, "-pubkey", "-noout"])
    pin = subprocess.check_output(["openssl", "pkey", "-pubin", "-outform", "der"], input=pin)
    pin = subprocess.check_output(["openssl", "dgst", "-sha256", "-binary"], input=pin)
    pin = subprocess.check_output(["openssl", "base64", "-A"], input=pin).decode()
    import os
    # With an explicitly pre-pinned disposable devnet, test real protocol fee values.
    live = os.getenv("TALVA_OWNER_SMOKE_GENESIS", "")
    comet = os.getenv("TALVA_OWNER_SMOKE_COMET_GENESIS", "")
    env = {**os.environ, "TALVA_OWNER_APP_PORT": os.getenv("TALVA_OWNER_SMOKE_RPC_PORT", "18545") if live else "0",
           "TALVA_OWNER_CANARY_DIR": "", "TALVA_OWNER_GENESIS": live, "TALVA_OWNER_COMET_GENESIS": comet,
           "TALVA_OWNER_NODE_PORTS": os.getenv("TALVA_OWNER_SMOKE_NODE_PORTS", "18545:26657,18555:26667,18565:26677,18575:26687"), "TALVA_OWNER_WATCH_ACCOUNT": ""}
    server = subprocess.Popen(["node", CLI, "serve", root / "control", root / "seal.bin"],
                              env=env, stdout=subprocess.PIPE)
    try:
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("owner listener failed")
            with socket.socket() as s:
                if not s.connect_ex(("127.0.0.1", port)):
                    break
            time.sleep(.05)
        origin = f"https://127.0.0.1:{port}"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM", "/usr/bin/chromium"),
                                         args=["--ignore-certificate-errors-spki-list=" + pin])
            for width in [320, 390, 820, 1280]:
                page = browser.new_page(viewport={"width": width, "height": 850})
                page.set_default_timeout(5000)
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.route("**/*", lambda route: route.continue_() if
                           route.request.url.startswith(origin + "/") else route.abort())
                page.goto(origin)
                capture = Path(os.environ["TALVA_OWNER_CAPTURE"]) if os.getenv("TALVA_OWNER_CAPTURE") else None
                if capture and width == 1280:
                    page.screenshot(path=capture / "08-owner-login-light.png")
                assert page.locator("html").get_attribute("lang") == "en"
                assert not page.locator("#language").count()
                assert page.evaluate("document.body.scrollWidth <= innerWidth")
                page.click("#theme")
                page.click("#login")
                page.wait_for_selector("#request")
                challenge = page.input_value("#request")
                assert json.loads(challenge)["origin"] == origin
                proof = subprocess.check_output(
                    ["node", "--input-type=module", "-e", SIGN, root],
                    cwd=HERE, text=True, input=challenge)
                page.fill("#signature", proof)
                page.click("#confirm")
                page.wait_for_selector("#desk")
                tabs = page.locator("#views button")
                assert tabs.count() >= 10
                assert page.locator("html").get_attribute("data-theme") == "dark"
                if capture and width == 1280:
                    page.screenshot(path=capture / "owner-overview-en-dark.png", full_page=True)
                assert (live if live else "trusted development genesis") in page.inner_text("#result")
                fleet = page.locator("#node-fleet")
                nodes = fleet.locator(".fleet-node")
                assert nodes.count() == 4
                assert "not finality" in fleet.inner_text()
                assert [nodes.nth(i).locator("h3").inner_text() for i in range(4)] == [f"Node {i+1}" for i in range(4)]
                if live and comet:
                    assert fleet.locator(".fleet-node[data-state=observed]").count() == 4
                if not live:
                    assert fleet.locator(".fleet-node[data-state=unpinned]").count() == 4
                compact = page.locator("#mobile-view")
                assert compact.is_visible() == (width <= 960)
                assert compact.locator("option").count() == tabs.count()

                def navigate(label):
                    if compact.is_visible():
                        compact.select_option(label=label)
                    else:
                        tabs.get_by_text(label, exact=True).click()

                navigate("Treasury")
                accrued = page.locator("[data-treasury=accrued] dd").inner_text()
                pool = page.locator("[data-treasury=pool] dd").inner_text()
                if live:
                    assert accrued.endswith(" TLV") and accrued == pool
                    assert accrued != "0 TLV", "generate a test fee before running the live smoke"
                else:
                    assert accrued == pool == "Unavailable"
                assert page.locator("[data-treasury=account] dd").inner_text() == "Unavailable"
                assert "prepare only" in page.locator("[data-treasury=permission] dd").inner_text()
                if capture and width in (390, 1280):
                    page.screenshot(path=capture / f"{'09' if width == 1280 else '10'}-owner-treasury-{width}-en-dark.png", full_page=True)
                for i in range(tabs.count()):
                    navigate(tabs.nth(i).text_content())
                    assert tabs.nth(i).get_attribute("aria-pressed") == "true"
                    assert page.text_content("#heading") == tabs.nth(i).text_content()
                    assert "undefined" not in page.inner_text("#result")
                    assert page.evaluate("document.body.scrollWidth <= innerWidth"), (width, i)
                page.click("#logout")
                page.wait_for_selector("#gate")
                assert not page.text_content("#result")
                assert not page.text_content("#metrics")
                assert not page.text_content("#instance")
                assert not page.input_value("#request")
                assert not page.input_value("#signature")
                assert not errors, errors
                page.close()
                print(f"Owner Chromium {width}px: login, all tabs, English only, theme, logout; {'live nonzero test fee' if live else 'unpinned data blocked'} OK")
            browser.close()
    finally:
        server.terminate()
        server.wait(timeout=5)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp))
