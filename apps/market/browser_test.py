"""Playwright responsive and offline UI tests. No signing or network requests outside loopback."""
from pathlib import Path
from subprocess import Popen, PIPE
import os
import socket
import time
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
base = f"http://127.0.0.1:{port}/market/"
env = dict(os.environ, TALVA_SITE_PORT=str(port))
site = Popen(["node", "apps/site/server.mjs"], cwd=root, env=env, stdout=PIPE)
try:
    assert site.stdout.readline()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        errors = []
        for width in [1280, 1080, 820, 760, 500, 375, 320]:
            page = browser.new_page(viewport={"width":width, "height":870}, color_scheme="light")
            page.set_default_timeout(4000)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.add_init_script("localStorage.setItem('talva.ui.locale','ka')")
            page.goto(base)
            next_challenge = 0
            for theme in ["light", "dark"]:
                page.wait_for_selector(f"html[lang=en][data-theme={theme}] #account:enabled")
                assert page.locator("#locale").count() == 0
                assert "Paper trading" in page.inner_text(".notice")
                assert page.locator(".notice strong").evaluate("e => e.scrollWidth <= e.clientWidth")
                assert "Bids" in page.inner_text("#plot")
                assert "Asks" in page.inner_text("#plot")
                assert not page.evaluate(r"/[\u10a0-\u10ff]/u.test(document.body.innerText)")
                if width <= 760:
                    page.locator('.jump [href="#ladder"]').click()
                page.locator('[data-price="1.02"]').click()
                assert page.input_value("#price") == "1.02"
                assert page.get_attribute("#buy", "aria-pressed") == "true"
                if width <= 760:
                    assert page.locator("#ticket").bounding_box()["y"] < 90
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width, theme)
                page.locator("#sell").click()
                assert page.input_value("#price") == "0.99"
                page.locator("#kind").select_option("ioc")
                page.locator("#quantity").fill("0.01")
                assert "0.0099 TTUSD" in page.inner_text("#quote")
                page.locator("#history").click()
                assert page.locator("#plot .empty").is_visible()
                page.locator("#depth").click()
                if os.getenv("TALVA_SCREENSHOTS"):
                    page.screenshot(path=f"/tmp/tlv-{width}-{theme}.png",full_page=True)
                # Both themes share one paper session. Respect the server's 300 ms issue limit.
                time.sleep(max(0, next_challenge - time.monotonic()))
                page.locator("#account").click()
                page.locator("#modal").wait_for()
                next_challenge = time.monotonic() + 0.30
                assert page.input_value("#challenge").startswith("TPM1.")
                page.locator("#proof").fill("not a proof")
                assert page.locator("#confirm").is_disabled()
                assert page.evaluate("document.querySelector('#modal').scrollWidth <= document.querySelector('#modal').clientWidth")
                page.keyboard.press("Escape")
                if theme=="light":
                    page.locator("#theme").click()
            page.route("**/api/market/snapshot",lambda route:route.abort())
            page.locator("#refresh").click()
            page.wait_for_selector("#state[data-online=false]")
            assert page.locator("#account").is_disabled()
            assert page.locator("#review").is_disabled()
            page.close()
        assert not errors, errors
        browser.close()
        print("PASS: paper market in English, light/dark, 320–1280px, malformed proof, offline")
finally:
    site.terminate()
    site.wait(timeout=5)
