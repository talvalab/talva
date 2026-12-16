"""Exercise all eight disposable origins without DNS, credentials or a live ledger."""
from contextlib import ExitStack
from pathlib import Path
import os
import socket
import subprocess
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def free_range():
    for port in range(35120, 50000, 8):
        with ExitStack() as stack:
            try:
                for i in range(8):
                    stack.enter_context(socket.socket()).bind(("127.0.0.1", port + i))
                return port
            except OSError:
                continue
    raise RuntimeError("Need eight consecutive loopback ports")


base = free_range()
origins = [f"http://127.0.0.1:{base + i}/" for i in range(8)]
env = dict(os.environ, TALVA_SITES_PORT=str(base),
           TALVA_NODE_URL="http://127.0.0.1:1", TALVA_APP_URL="http://127.0.0.1:1")
server = subprocess.Popen(["node", "apps/site/sites-dev.mjs"], cwd=ROOT, env=env, stdout=subprocess.PIPE)
try:
    for origin in origins:
        assert origin in server.stdout.readline().decode()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width, scheme in [(1360, "light"), (1360, "dark"), (375, "light"), (375, "dark")]:
            page = browser.new_page(viewport={"width": width, "height": 870}, color_scheme=scheme)
            page.set_default_timeout(5000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("request", lambda req: errors.append(req.url) if not req.url.startswith(tuple(origins)) else None)
            for i, heading in enumerate(["payments", "TalvaScan", "Talva Wallet", "TLV",
                                         "Developer guides", "Talva Pay", "Asset Studio", "Talva Pass"]):
                page.goto(origins[i])
                page.wait_for_selector("h1")
                assert heading in page.inner_text("h1"), (i, page.inner_text("h1"))
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (i, width)
                if i == 3:
                    page.wait_for_selector("#account:enabled")
                    assert page.locator(".instrument img").is_visible()
                if i in (0, 1):
                    page.get_by_text("Disconnected", exact=True).first.wait_for()
                site = page.locator("html").get_attribute("data-site")
                dark = scheme == "dark"
                assert page.locator("html").get_attribute("data-theme") == scheme, site
                assert page.evaluate("getComputedStyle(document.body).backgroundColor") == (
                    "rgb(16, 16, 16)" if dark else "rgb(255, 255, 255)"), site
                header = page.locator("header .brand img")
                logo = "talva.svg" if i >= 6 else "talva-lockup-inverse.svg" if dark else "talva-lockup.svg"
                assert header.get_attribute("src") == "/brand/"+logo, site
                if i == 0:
                    preview = page.locator("#preview img")
                    assert preview.get_attribute("src") == ("/preview-dark.png" if dark else "/preview.png")
                    assert page.locator(".metrics .coin").get_attribute("src") == "/brand/coin.svg"
                page.evaluate("Promise.all(Array.from(document.images, img => img.decode()))")
                assert page.evaluate("Array.from(document.images).every(img => getComputedStyle(img).filter === 'none')"), site
                action = page.locator("main button" if i >= 6 else ".solid").first
                assert action.evaluate("e => getComputedStyle(e).backgroundColor") == "rgb(255, 115, 0)", site
                assert action.evaluate("e => getComputedStyle(e).color") == "rgb(16, 16, 16)", site
                if "--capture" in sys.argv:
                    path = ROOT / "apps/site/.build" / f"{site}-{scheme}-{width}.png"
                    path.parent.mkdir(exist_ok=True)
                    page.screenshot(path=str(path), animations="disabled")
                if i == 1:
                    page.locator('a[href="#economics"]').first.click()
                    page.wait_for_selector("#policy table")
                    assert page.url == origins[i]+"#economics"
                if i == 4:
                    page.locator('[data-guide="sdk"]').click()
                    page.wait_for_selector("article code")
                    assert page.url == origins[i]+"#sdk"
                if i in (2, 5):
                    page.locator('main a[href$="/split/"]').first.click()
                    page.wait_for_url(origins[5]+"split/")
                    page.wait_for_selector("#review:enabled")
                    assert page.locator("#home").get_attribute("href") == origins[5]
                    assert page.locator('header nav a').nth(1).get_attribute("href") == origins[1]
                    assert page.locator("html").get_attribute("data-theme") == scheme
                if i == 7:
                    page.locator('header a').last.click()
                    page.wait_for_url(origins[6])
            page.goto(origins[0])
            previews = ("/preview.png", "/preview-dark.png")
            for path in previews if dark else reversed(previews):
                page.locator("#theme").click()
                assert page.locator("#preview img").get_attribute("src") == path
                logo = "talva-lockup-inverse.svg" if path == "/preview-dark.png" else "talva-lockup.svg"
                assert page.locator("header .brand img").get_attribute("src") == "/brand/"+logo
                page.evaluate("Promise.all(Array.from(document.images, img => img.decode()))")
            page.locator('.hero a').last.click()
            page.wait_for_url(origins[2])
            page.locator('main a').first.click()
            page.wait_for_url(origins[4]+'#windows')
            page.wait_for_selector("article code")
            page.locator('header .brand').click()
            page.wait_for_url(origins[0])
            page.locator('main a[href="'+origins[1]+'"]').first.click()
            page.wait_for_url(origins[1])
            page.wait_for_selector('.scan-mast')
            assert not errors, errors
            page.close()
        browser.close()
    print("PASS: eight sites, orange actions, neutral light/dark themes, loaded marks and local navigation on desktop and mobile")
finally:
    server.terminate()
    server.wait(timeout=5)
