"""Exercise the browser entry point locally; never signs, deploys or funds anything."""
import json
import os
from pathlib import Path
import socket
from subprocess import PIPE, Popen, run
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

site = Path(__file__).resolve().parent
repo = site.parents[1]
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
base = f"http://127.0.0.1:{port}"
env = dict(os.environ, TALVA_SITE_PORT=str(port))
server = Popen(["node", str(site / "server.mjs")], stdout=PIPE, env=env)
try:
    assert server.stdout.readline()
    with sync_playwright() as p, TemporaryDirectory() as tmp:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        capture = os.getenv("ASSET_STUDIO_CAPTURE")
        for width, theme in [(320, "light"), (390, "dark"), (1280, "light"), (1440, "dark")]:
            page = browser.new_page(viewport={"width": width, "height": 1080}, color_scheme=theme)
            problems, requests = [], []
            page.on("pageerror", lambda exc: problems.append(str(exc)))
            page.on("request", lambda req: requests.append((req.method, req.url)))
            page.goto(base + "/#issuers")
            page.get_by_role("link", name="Asset Studio").click()
            page.wait_for_url("**/asset-studio/")
            page.locator("#asset").select_option("standard")
            assert page.locator("html").get_attribute("lang") == "en"
            assert page.locator("html").get_attribute("data-theme") == theme
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
            if capture:
                page.screenshot(path=f"{capture}/asset-studio-{width}-{theme}.png", full_page=True)
            genesis = "f" * 64
            for key, value in {
                "genesis": genesis, "deployer": "a" * 64, "nonce": "0",
                "token-name": "Example Token", "symbol": "EXT", "supply": "1000000",
                "recipient": "b" * 64,
            }.items():
                page.locator("#" + key).fill(value)
            page.locator("#prepare").click()
            assert page.locator("#result").is_visible()
            assert page.locator("#visibility option").count() == 2
            page.locator("#visibility").select_option("shielded")
            assert page.locator("#prepare").is_disabled()
            assert not page.locator("#result").is_visible()
            assert page.locator("#request").text_content() == ""
            page.locator("#studio").evaluate("(form) => form.requestSubmit()")
            assert not page.locator("#result").is_visible()
            page.locator("#visibility").select_option("public")
            page.locator("#prepare").click()
            assert page.locator("#result").is_visible()
            with page.expect_download() as d:
                page.locator("#download").click()
            target = Path(tmp) / "asset-request.json"
            d.value.save_as(target)
            assert json.loads(target.read_text())["metadata"]["supplyBaseUnits"] == "1000000"
            assert d.value.suggested_filename == "asset-request.json"
            if width == 1280:
                report = run(["node", "contracts/asset-templates/cli.mjs", "plan",
                              genesis, str(target)], cwd=repo, capture_output=True, text=True, check=True)
                assert json.loads(report.stdout)
            page.locator("#asset").select_option("stable")
            assert not page.locator("#result").is_visible()
            for i, prefix in enumerate("ccd", 1):
                page.locator(f"#governor-{i}").fill(prefix * 64)
            page.locator("#prepare").click()
            assert "three distinct" in page.locator("#error").text_content()
            page.locator("#governor-2").fill("e" * 64)
            page.locator("#prepare").click()
            assert page.locator("#result").is_visible()
            stable_request = page.locator("#request").text_content()
            page.locator("#visibility").select_option("shielded")
            assert page.locator("#prepare").is_disabled()
            assert not page.locator("#result").is_visible()
            assert page.locator("#request").text_content() == ""
            page.locator("#studio").evaluate("(form) => form.requestSubmit()")
            assert not page.locator("#result").is_visible()
            target.write_text(stable_request)
            if width == 1280:
                report = run(["node", "contracts/issuer-toolkit/cli.mjs", "plan",
                              genesis, str(target)], cwd=repo, capture_output=True, text=True, check=True)
                assert json.loads(report.stdout)["initialSupplyBaseUnits"] == "0"
            page.locator("#visibility").select_option("public")
            page.locator("#asset").select_option("collectible")
            for key, value in {"collection-name":"Example Collection","collection-symbol":"EXC",
                               "collection-cap":"15","collection-cid":"bafybei" + "a" * 52}.items():
                page.locator("#" + key).fill(value)
            page.locator("#prepare").click()
            assert page.locator("#result").is_visible()
            target.write_text(page.locator("#request").text_content())
            if width == 1280:
                report = run(["node", "contracts/collectibles/cli.mjs", "plan",
                              genesis, str(target)], cwd=repo, capture_output=True, text=True, check=True)
                assert json.loads(report.stdout)["template"] == "public-collectible"
            page.locator("#visibility").select_option("shielded")
            assert page.locator("#prepare").is_disabled()
            assert not page.locator("#result").is_visible()
            assert all(method == "GET" and url.startswith(base + "/") for method, url in requests)
            assert not problems, problems
            page.close()
        browser.close()
        print("PASS: four widths, light/dark, all three request types reach their actual CLIs, privacy fails closed, no form network requests")
finally:
    server.terminate()
    server.wait()
