"""Optional local TalvaScan UI regression test. Synthetic responses, not ledger evidence."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from subprocess import Popen, PIPE
import os
import socket

root = Path(__file__).resolve().parents[2]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
env = dict(os.environ, TALVA_SITE_PORT=str(port), TALVA_NODE_URL="http://127.0.0.1:1", TALVA_APP_URL="http://127.0.0.1:1")
base = f"http://127.0.0.1:{port}/explorer/"
tx = "cd" * 32
stamp = "2026-12-12T09:08:07.000Z"


def fixture(route):
    path = route.request.url.split("/api/")[1]
    if path == "status":
        return route.fulfill(status=status, json={"network": "talva-devnet-1", "height": "18", "observed": stamp,
                                                  "catchingUp": syncing, "app": {"supply": "1000000000000000001"}})
    kind, key = path.split("/")
    if kind == "block":
        block = {"height": key, "hash": "ab" * 32, "time": stamp, "transactions": 1, "txs": [tx]}
        if key != "18":
            block["signatures"] = 4
        return route.fulfill(json=block)
    if kind == "tx":
        return route.fulfill(json={"txId":key, "receipt":"unavailable"})
    if kind == "account":
        return route.fulfill(json={"id":key,"balance":"1"})
    if kind == "contract":
        return route.fulfill(json={"address":key, "codeSize":123})
    if kind == "validators":
        return route.fulfill(json={"height":"18","total":1,"validators":[{"address":"ab"*20,"power":"15","pubkey":"ML-DSA-65"}]})
    raise ValueError(path)


def fits():
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, page.url)


srv = Popen(["node", root / "apps/site/server.mjs"], stdout=PIPE, env=env)
try:
    assert srv.stdout.readline(), "Server failed"
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        errors = []
        for width, scheme in [(1280,"dark"),(850,"light"),(768,"dark"),(390,"light"),(320,"dark")]:
            page = browser.new_page(viewport={"width":width, "height":900},color_scheme=scheme)
            page.set_default_timeout(4000)
            page.on("pageerror",lambda exc: errors.append(str(exc)))
            status, syncing = 200, False
            page.route("**/api/**", fixture)
            page.goto(base)
            page.wait_for_selector("#result table")
            assert page.locator("#result tbody tr").count() == 6
            assert "Not reported" in page.locator("#result tbody tr").first.inner_text()
            assert page.locator("#health dl").get_attribute("data-state") == "online"
            fits()
            page.click('a[href="#blocks/12"]')
            page.wait_for_selector('a[href="#block/12"]')
            page.click('a[href="#blocks/18"]')
            page.click('a[href="#block/18"]')
            page.wait_for_selector("#result .data")
            fits()
            page.click('a[href="#tx/'+tx+'"]')
            page.wait_for_selector("#result .data")
            page.get_by_text("receipt unavailable").wait_for()
            fits()
            page.select_option("#category","account")
            page.fill("#identifier",tx)
            page.press("#identifier","Enter")
            page.wait_for_url("**/#account/"+tx)
            page.wait_for_selector("#result .data")
            page.get_by_text("0.000000000000000001 TLV",exact=True).wait_for()
            page.select_option("#category","contract")
            page.fill("#identifier","0x"+"ef"*20)
            page.press("#identifier","Enter")
            page.get_by_text("0x"+"ef"*20,exact=True).wait_for()
            page.wait_for_selector("#result .data")
            fits()
            page.click('.tabs [href="#validators"]')
            page.wait_for_selector("#result table")
            fits()
            page.click('.tabs [href="#economics"]')
            page.wait_for_selector("#policy table")
            assert "1.000000000000000001 TLV" in page.locator("#result").inner_text()
            fits()
            page.click('.tabs [href="#transparency"]')
            page.get_by_role("heading",name="Coverage").wait_for()
            page.wait_for_selector("#result .data")
            fits()
            syncing = True
            page.click('.tabs [href="#blocks"]')
            page.wait_for_selector("#health [data-state=syncing]")
            page.wait_for_selector("#result table")
            status = 409
            page.click("#refresh")
            page.wait_for_selector("#health [data-state=conflict]")
            assert not page.locator("#result table").count()
            status = 503
            page.click("#refresh")
            page.wait_for_selector("#health [data-state=offline]")
            fits()
            page.close()
        browser.close()
        assert not errors,errors
        print("PASS: TalvaScan fixtures, 5 viewports, both themes, lookup, pagination, tabs, sync, mismatch and disconnect.")
finally:
    srv.terminate()
    srv.wait()
