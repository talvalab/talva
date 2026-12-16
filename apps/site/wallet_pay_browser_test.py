"""One opt-in, disposable SDK wallet split, checked through the actual TalvaScan UI."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
if sys.argv[1:] != ["--disposable"] or not re.fullmatch("[a-f0-9]{64}", os.getenv("TALVA_GENESIS", "")):
    raise SystemExit("Requires --disposable and the initializer's trusted TALVA_GENESIS.")

def origin(url):
    value = urlsplit(url)
    return (value.scheme, value.hostname, value.port)

proc = subprocess.Popen(["node", "contracts/consumer/wallet-pay.mjs", "--disposable"], cwd=ROOT,
                        stdout=subprocess.PIPE, text=True)
try:
    assert "Private one-payment link" in proc.stdout.readline()
    link = proc.stdout.readline().strip()
    assert re.fullmatch(r"http://127\.0\.0\.1:[0-9]+/split/#session=[0-9a-f]{64}",link)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width": 1330, "height": 960})
        page.set_default_timeout(10000)
        errors = []
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.context.on("request",lambda r:errors.append("External request") if origin(r.url)!=origin(link) else None)
        page.goto(link)
        page.wait_for_selector("#review:enabled")
        assert "#" not in page.url
        assert page.locator(".address").count()==3 and not page.locator(".address").first.is_editable()
        assert page.locator("#legend strong").all_inner_texts()==["4.5 TLV","2.7 TLV","1.8 TLV"]
        page.click("#review")
        page.wait_for_selector("#confirmSplit:visible")
        assert os.environ['TALVA_GENESIS'] in page.inner_text("#details")
        page.keyboard.press("Escape")
        expect(page.locator(".layout")).not_to_have_attribute("inert","")
        page.fill("#budget","12")
        page.click("#review")
        page.wait_for_selector("#confirmSplit:visible")
        assert "12 TLV" in page.inner_text("#exact")
        assert all(s in page.inner_text("#details") for s in ["6 TLV","3.6 TLV","2.4 TLV"])
        page.click("#confirmSplit")
        page.wait_for_selector("#scanReceipt",timeout=80000)
        assert "four validators" in page.inner_text("h1")
        transaction = page.locator("#scanReceipt").get_attribute("href").split("/")[-1]
        assert re.fullmatch("[a-f0-9]{64}",transaction)
        print("Payout",transaction,page.inner_text(".payOutcome p"),flush=True)
        with page.expect_popup() as target:
            page.click("#scanReceipt")
        scan = target.value
        expect(scan.locator("body")).to_contain_text(transaction,timeout=15000)
        expect(scan.locator("body")).to_contain_text("success")
        expect(scan.locator("body")).to_contain_text("evm-call")
        response = scan.request.get(page.url.split("/split/")[0]+"/api/tx/"+transaction)
        data = response.json()
        assert data["value"]=="12000000000000000000" and data["txId"]==transaction
        assert data["status"]=="success" and data["kind"]=="evm-call" and 0<int(data["fee"])<=5000000
        assert not errors,errors
        print(json.dumps({"transaction":transaction,"feeAtlv":data["fee"],"height":data["height"],
                          "talvaScan":True,"wallet":"disposable","production":False}))
        browser.close()
finally:
    proc.terminate()
    proc.wait(timeout=8)
