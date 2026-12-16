"""Offline popup rendering/flow regression. No extension worker, real key or node."""
import hashlib
import hmac
import json
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
ORIGIN = "http://127.0.0.1:19463/"
CODE = "a" * 32
ASSETS = {"popup.html": "text/html; charset=utf-8", "popup.css": "text/css",
          "popup.mjs": "text/javascript", "auth.mjs": "text/javascript",
          "icons/48.png": "image/png", "icons/128.png": "image/png"}


def address(seed):
    prefix = "tlvdev1" + seed * 64
    return prefix + hashlib.sha256(prefix.encode()).hexdigest()[:10]


def mac(domain, text):
    return hmac.new(CODE.encode(), (domain + "\n" + text).encode(), "sha256").hexdigest()


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 600}, service_workers="block")
    errors, transfers = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script("""globalThis.chrome = {
      runtime:{id:'n'.repeat(32)},tabs:{query:async()=>[]},
      storage:{session:{get:async()=>({theme:'light',locale:true}),set:async()=>{}}}
    };
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{}}});""")

    def intercept(route):
        req = route.request
        filename = req.url.removeprefix(ORIGIN)
        if filename in ASSETS:
            return route.fulfill(path=HERE / filename, content_type=ASSETS[filename])
        if filename != "wallet" or req.method != "POST":
            return route.abort()
        assert req.headers["x-talva"] == mac("request", req.post_data)
        args = req.post_data_json
        if "ticket" in args:
            transfers.append((args["ticket"], args["to"], args["amount"]))
            reply = {"state": "review"}
        else:
            reply = dict(address=address("c"), genesis="b" * 64, height=42, tlv="125.875",
                         fee="0.0000000000001", ticket="fixture", state="idle")
            if transfers:
                reply.update(state="unknown", ticket="", hash="d" * 64)
        text = json.dumps(reply)
        route.fulfill(body=text, content_type="application/json",
                      headers={"Content-Length": str(len(text)), "X-Talva": mac(args["nonce"], text)})

    # Intercept all traffic, including static files and the mock companion.
    page.route("**/*", intercept)
    page.goto(ORIGIN + "popup.html")
    loc = page.locator

    def layout():
        assert page.evaluate("()=>document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors

    expect(loc("html")).to_have_attribute("lang", "en")
    expect(loc("header strong")).to_have_text("TALVA")
    expect(loc("footer span")).to_have_text("talva-devnet-1")
    expect(loc("#lang")).to_have_count(0)
    expect(loc("#pair button")).to_have_text("Connect")
    layout()
    loc("#code").fill(CODE)
    loc("#pair button").click()
    expect(loc("#address")).to_have_text(address("c"))
    expect(loc("#amount")).to_have_text("125.875")
    expect(loc(".balance .value")).to_have_text("125.875 TLV")
    layout()
    loc("#theme").click()
    assert page.evaluate("()=>document.documentElement.style.colorScheme") == "dark"
    loc("#send").click()
    expect(loc("#send")).to_have_attribute("aria-pressed", "true")
    expect(loc("#fee")).to_have_text("0.0000000000001 TLV")
    expect(loc("#to")).to_have_attribute("placeholder", "tlvdev1…")
    loc("#to").fill(address("e"))
    loc("#value").fill("1.025")
    layout()
    loc("#review").click()
    expect(loc("#status")).to_contain_text("terminal")
    expect(loc("#review")).to_be_disabled()
    loc("#refresh").click()
    expect(loc("#hash")).to_have_text("d" * 64)
    expect(loc("#send")).to_be_disabled()
    loc("#copy").click()
    expect(loc("#copy-status")).to_contain_text("copied")
    expect(loc("#status")).to_contain_text("Do not retry")
    assert transfers == [("fixture", address("e"), "1.025")]
    layout()
    page.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in (320, 368):
            check(browser, width)
        browser.close()
    print("PASS: English popup, both themes, pairing, review and unknown receipt (offline fixtures only)")
