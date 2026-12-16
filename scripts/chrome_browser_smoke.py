"""Optional real Chromium smoke test. No companion, key, balance or real funds."""
import os
from pathlib import Path
import tempfile
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
EXTENSION = Path(os.environ.get("TALVA_CHROME_UNPACKED", ROOT / "apps" / "wallet-extension")).resolve()


def main():
    with tempfile.TemporaryDirectory(prefix="talva-chrome-") as profile:
        with sync_playwright() as p:
            context = p.chromium.launch_persistent_context(
                profile,
                # The lightweight headless shell cannot run MV3 background workers.
                executable_path=os.getenv("CHROMIUM_PATH") or p.chromium.executable_path,
                headless=True,
                ignore_default_args=["--disable-extensions"],
                viewport={"width": 400, "height": 740},
                args=[
                    "--no-sandbox",
                    "--disable-extensions-except=" + str(EXTENSION),
                    "--load-extension=" + str(EXTENSION),
                ],
            )
            try:
                worker = next((w for w in context.service_workers if w.url.startswith("chrome-extension://")), None)
                if worker is None:
                    worker = context.wait_for_event("serviceworker", predicate=lambda w: w.url.startswith("chrome-extension://"), timeout=12_000)
                origin = "chrome-extension://" + urlparse(worker.url).hostname
                page = context.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(origin + "/popup.html")
                page.locator("body").wait_for()
                assert page.locator("h1").count() == 1, page.locator("body").inner_text()
                details = page.evaluate("""() => ({
                    manifest: chrome.runtime.getManifest(),
                    heading: document.querySelector('h1').textContent,
                    body: document.body.innerText,
                    scrollWidth: document.documentElement.scrollWidth,
                    innerWidth
                })""")
                assert "talva" in details["manifest"]["name"].lower(), details
                assert "devnet" in details["body"].lower(), details
                assert details["scrollWidth"] <= details["innerWidth"], details
                assert not errors, errors
                print("PASS: real Chromium unpacked MV3 loads its service worker and devnet wallet popup; no native pairing or signing tested")
            finally:
                context.close()


if __name__ == "__main__":
    main()
