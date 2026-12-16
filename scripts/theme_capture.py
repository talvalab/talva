"""Capture the local English release surfaces and the actual extension markup in a browser fixture."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import socket
from subprocess import Popen, PIPE
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = r"""({theme, linked}) => {
  const session = 'a'.repeat(32);
  globalThis.chrome = {
    runtime: {id:'n'.repeat(32)}, i18n:{getUILanguage:()=> 'en'}, tabs:{query:async()=>[]},
    storage:{session:{get:async()=>({theme,...(linked?{session}:{})}),
      set:async()=>{},remove:async()=>{}}}
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    if (url !== 'http://127.0.0.1:19463/wallet' || !linked) return original(url,opts);
    const {nonce} = JSON.parse(opts.body);
    const payload = JSON.stringify({address:'tlvdev1'+'ab'.repeat(37),genesis:'b'.repeat(64),
      height:42,tlv:'125.875',fee:'0.0000000000001',ticket:'fixture',state:'idle'});
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw',enc.encode(session),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode(nonce+'\n'+payload)));
    const header = [...mac].map(x=>x.toString(16).padStart(2,'0')).join('');
    return new Response(payload,{headers:{'X-Talva':header,'Content-Length':String(payload.length)}});
  };
}"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    out = args.output
    out.mkdir(exist_ok=True, parents=True)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = {**os.environ, "TALVA_SITE_PORT": str(port)}
    site = Popen(["node", ROOT / "apps/site/server.mjs"], cwd=ROOT, env=env, stdout=PIPE)
    base = f"http://127.0.0.1:{port}"
    wallet = ThreadingHTTPServer(("127.0.0.1", 0), partial(
        SimpleHTTPRequestHandler, directory=ROOT / "apps/wallet-extension"))
    thread = threading.Thread(target=wallet.serve_forever, daemon=True)
    thread.start()
    try:
        assert site.stdout.readline(), "site failed"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            with browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce") as ctx:
                p = ctx.new_page()
                p.goto(base)
                p.locator("h1").wait_for()
                p.locator("#health dt").first.wait_for()
                assert p.locator("html[lang=en]").count() == 1
                p.screenshot(path=out / "01-home-en-light.png")
                p.locator("#theme").click()
                p.wait_for_selector('html[data-theme="dark"]')
                p.screenshot(path=out / "02-home-en-dark.png")
                p.goto(base + "/explorer/")
                p.wait_for_selector("#health dl")
                if os.getenv("TALVA_THEME_LIVE"):
                    p.locator("#result table").wait_for()
                p.locator('#identifier').wait_for()
                p.screenshot(path=out / "04-talvascan-en-dark.png")
                for name, route in [
                    ("05-documentation-en-dark.png", "/#docs"), ("06-talva-pay-en-dark.png", "/#pay"),
                    ("07-wallet-web-en-dark.png", "/#wallet"),
                    ("network-en-dark.png", "/#network"), ("staking-en-dark.png", "/#staking"),
                    ("economics-en-dark.png", "/#economics"), ("issuers-en-dark.png", "/#issuers"),
                    ("developers-en-dark.png", "/#developers"), ("security-en-dark.png", "/#security"),
                    ("ecosystem-en-dark.png", "/#ecosystem"), ("governance-en-dark.png", "/#governance"),
                ]:
                    p.goto(base + route)
                    p.wait_for_selector("h1")
                    if route.endswith("economics"):
                        p.wait_for_selector("#policy table")
                    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
                    p.screenshot(path=out / name)
                p.set_viewport_size({"width": 390, "height": 900})
                p.goto(base)
                assert p.locator("html[lang=en]").count() == 1
                assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
                p.screenshot(path=out / "03-home-en-mobile-dark.png", full_page=False)
            for filename, theme, linked in [
                ("11-wallet-popup-link-light.png", "light", False),
                ("12-wallet-popup-send-en-dark.png", "dark", True),
            ]:
                page = browser.new_page(viewport={"width": 368, "height": 625}, reduced_motion="reduce")
                page.add_init_script(f"({FIXTURE})({{'theme':'{theme}','linked':{str(linked).lower()}}})")
                page.goto(f"http://127.0.0.1:{wallet.server_port}/popup.html")
                if linked:
                    page.locator("#amount").wait_for()
                    page.locator("#send").click()
                    page.locator("#outbound").wait_for()
                else:
                    page.locator("#pair button").wait_for()
                    assert page.locator("#pair button").inner_text() == "Connect"
                assert page.locator("html[lang=en]").count() == 1
                page.screenshot(path=out / filename, full_page=True)
                page.close()
            browser.close()
        print("Talva Orange: browser page, English dark/light and mobile, and two extension rendering fixtures captured.")
    finally:
        site.terminate()
        site.wait(timeout=8)
        wallet.shutdown()
        wallet.server_close()


if __name__ == "__main__":
    main()
