"""Optional Linux Chromium + disposable foreground wallet smoke. No chain or credentials."""
import os
import pty
import re
import select
import shutil
import socket
import subprocess
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def until(fd, pattern, timeout=12):
    end = time.monotonic() + timeout
    data = b""
    while time.monotonic() < end:
        if not select.select([fd], [], [], max(0, end - time.monotonic()))[0]:
            break
        data += os.read(fd, 32768)
        match = re.search(pattern, data)
        if match:
            return match
    raise AssertionError("Disposable terminal did not show the expected prompt")


def main():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    site = subprocess.Popen(["node", "apps/site/server.mjs"], cwd=ROOT,
                            env={**os.environ, "TALVA_SITE_PORT": str(port)}, stdout=subprocess.PIPE)
    master, slave = pty.openpty()
    signer = subprocess.Popen(["node", "services/market/paper-wallet.mjs", origin],
                              cwd=ROOT, stdin=slave, stdout=slave, stderr=slave)
    os.close(slave)
    try:
        assert site.stdout.readline().strip(), "site startup failed"
        until(master, rb"Paste TPM1 challenge:")
        chromium = os.environ.get("CHROMIUM_PATH") or shutil.which("chromium")
        with sync_playwright() as p:
            cfg = {} if not chromium else {"executable_path": chromium}
            browser = p.chromium.launch(**cfg)
            page = browser.new_page(viewport={"width": 1280, "height": 900}, color_scheme="light")
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(origin + "/market/")
            page.locator("#account").click()

            def approve():
                field = page.locator("#challenge")
                expect(field).to_have_value(re.compile(r"^TPM1\."), timeout=8000)
                challenge = field.input_value()
                os.write(master, challenge.encode() + b"\n")
                until(master, rb"Type APPROVE to sign")
                os.write(master, b"APPROVE\n")
                proof = until(master, rb"(TPP1\.[A-Za-z0-9_-]{7015})").group(1).decode()
                page.locator("#proof").fill(proof)
                page.locator("#confirm").click()
                page.locator("#modal").wait_for(state="hidden")
                # Respect the service's 300 ms per-session challenge/proof pacing.
                page.wait_for_timeout(310)
            approve()
            page.locator("#kind").select_option("ioc")
            page.locator("#price").fill("1.10")
            page.locator("#quantity").fill("2")
            page.locator("#review").click()
            approve()
            state = page.evaluate("fetch('/api/market/snapshot').then(r=>r.json())")
            assert state["simulation"] and state["trades"][0]["quantity"] == "2.00"
            assert state["balances"]["TLV"]["available"] == "1002.00"
            if preview := os.environ.get("TALVA_MARKET_PREVIEW"):
                page.mouse.move(1, 1)
                page.screenshot(path=preview, full_page=True, animations="disabled")
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_selector("html[lang=en] #trades[aria-pressed=true]")
            assert page.locator("#locale").count() == 0
            expect(page.locator("#rows")).to_contain_text("2.00 TLV @ 1.01 TTUSD")
            page.locator("#balances").click()
            expect(page.locator("#rows")).to_contain_text("1002.00")
            page.locator("#trades").click()
            page.locator("#theme").click()
            page.wait_for_selector("html[data-theme=dark]")
            page.evaluate("window.scrollTo(0,0)")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if mobile := os.environ.get("TALVA_MARKET_MOBILE_PREVIEW"):
                page.mouse.move(1, 1)
                page.screenshot(path=mobile, full_page=True, animations="disabled")

            # Mobile: rest a limit order, check the reserve and release it.
            page.locator("#kind").select_option("limit")
            page.locator("#price").fill("1.00")
            page.locator("#review").click()
            expect(page.locator("#summary")).to_contain_text("LIMIT · 2 TLV @ 1.00 TTUSD")
            approve()
            expect(page.locator("[data-cancel]")).to_have_count(1)
            page.locator("#balances").click()
            expect(page.locator(".balance").last).to_contain_text("2.0000")
            page.locator("#orders").click()
            page.locator("[data-cancel]").click()
            expect(page.locator("#summary")).to_contain_text("Cancel")
            approve()
            expect(page.locator("#rows")).to_contain_text("No open orders")
            page.locator("#balances").click()
            expect(page.locator(".balance").last).to_contain_text("997.9800")
            # Sell into the bid, then switch to the two-point fill chart.
            page.locator("#sell").click()
            page.locator("#review").click()
            approve()
            page.locator("#history").click()
            expect(page.locator("#plot svg")).to_have_attribute("aria-label", "2 fills")
            expect(page.locator("#plot")).to_contain_text("0.99 – 1.01 TTUSD")
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator("#account").click()
            expect(page.locator("#account")).to_have_text("Connect test wallet")
            expect(page.locator("#rows")).to_contain_text("Connect a disposable wallet")
            assert not errors, errors
            browser.close()
        print("PASS: desktop paper market, foreground wallet proof for log in and fill, English mobile fills, balances, reserve, cancel, price chart and logout")
    finally:
        for process in (signer, site):
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=8)
        os.close(master)


if __name__ == "__main__":
    main()
