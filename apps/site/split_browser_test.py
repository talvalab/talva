"""Test the Split Pay preview, proof verifier and unsigned export in Chromium."""
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def address(c):
    prefix = "tlvdev1" + c * 64
    return prefix + hashlib.sha256(prefix.encode()).hexdigest()[:10]


addresses = [address(c) for c in "123"]
# Same deterministic development vector as split/model.test.mjs.
pin = "5043d3deffdf2b8ed13ce7a2694c9d9ee358002260d88b9950ccb55b3abe997e"
job = dict(format="talva-work/1", network="talva-devnet-1", genesis="a"*64,
           round="b"*64, totalAtlv=str(9*10**18), bits=8, addresses=addresses)
file = dict(name="round.json", mimeType="application/json", buffer=json.dumps(
    dict(job=job, proofs=[[112], [165, 256], [17, 110, 406]]), separators=(",", ":")).encode())


def check(page, origin, width, theme):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda req: errors.append(req.url) if not req.url.startswith(origin + "/") else None)
    page.set_default_timeout(5000)
    page.goto(origin + "/split/")
    page.wait_for_selector("#review:enabled")
    assert page.locator("html").get_attribute("data-theme") == theme
    assert page.inner_text("#total") == "12"
    assert page.locator("#legend strong").all_inner_texts() == ["6 TLV", "3.6 TLV", "2.4 TLV"]
    page.click("#review")
    assert page.locator("#download").is_hidden()
    assert "100 equal-difficulty" in page.inner_text("#reviewInfo")
    page.keyboard.press("Escape")
    page.click("#cost summary")
    for field, value in zip(("watts", "hours", "tariff", "other", "price"), ("200", "10", "0.25", "0.1", "0.2")):
        page.fill("#"+field, value)
    assert page.inner_text("#estimate") == "6 TLV · Cost 0.6 GEL · Break-even 0.1 GEL/TLV · Scenario net 0.6 GEL"
    page.select_option("#worker", "2")
    assert "−0.12 GEL" in page.inner_text("#estimate")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width

    page.click('[data-mode="equal"]')
    assert page.locator("#cost").is_hidden()
    fields = page.locator(".address")
    for i, a in enumerate(addresses):
        fields.nth(i).fill(a)
    page.wait_for_selector("#review:enabled")
    assert page.locator("#legend strong").all_inner_texts() == ["4 TLV"]*3
    fields.nth(1).fill(addresses[0])
    expect(page.locator("#error")).to_contain_text("distinct")
    assert page.is_disabled("#review")
    fields.nth(1).fill(addresses[1][:-1]+"0")
    expect(page.locator("#error")).to_contain_text("checksum")
    fields.nth(1).fill(addresses[1])
    page.click('[data-mode="percent"]')
    page.get_by_label("Percentage 1").fill("70")
    assert "100%" in page.inner_text("#error") and page.is_disabled("#review")
    for i, value in enumerate(["50", "30", "20"]):
        page.get_by_label("Percentage "+str(i+1)).fill(value)
    page.wait_for_selector("#review:enabled")
    page.click('[data-mode="exact"]')
    page.get_by_label("Amount 3").fill("2.400000000000000001")
    page.click("#review")
    assert page.inner_text("#exact") == "12.000000000000000001 TLV"
    assert page.evaluate("document.querySelector('#check').scrollWidth <= document.querySelector('#check').clientWidth")
    with page.expect_download() as download:
        page.click("#download")
    assert download.value.suggested_filename == "split.json"
    raw = download.value.path().read_bytes().rstrip(b"\r\n")
    assert page.inner_text("#fingerprint") == hashlib.sha256(raw).hexdigest()
    plan = json.loads(raw)
    assert [row["address"] for row in plan["recipients"]] == addresses
    assert plan["totalAtlv"] == str(12*10**18+1)
    assert plan["maxFeeAtlv"] == "5000000"
    assert sum(int(r["atlv"]) for r in plan["recipients"]) == int(plan["totalAtlv"])
    page.keyboard.press("Escape")
    page.click("#clear")
    assert page.locator(".line").count() == 2 and page.is_disabled("#review")
    for _ in range(6):
        page.click("#add")
    assert page.is_disabled("#add") and page.locator(".line").count() == 8
    page.click('[data-mode="work"]')
    page.click("#import")
    page.set_input_files("#file", file)
    page.fill("#pin", "0"*64)
    page.click("#verify")
    expect(page.locator("#fileError")).to_contain_text("fingerprint")
    report = dict(name="worker.json", mimeType="application/json", buffer=json.dumps(
        dict(commitment=pin, address=addresses[1], nonces=[165, 256]), separators=(",", ":")).encode())
    page.set_input_files("#report", report)
    page.fill("#pin", pin)
    page.click("#verify")
    page.wait_for_selector("#review:enabled")
    assert "6 shares" in page.inner_text("#verified")
    assert "Included all 2 reported shares" in page.inner_text("#proofNote")
    assert page.is_disabled("#add") and not page.is_editable("#budget")
    assert not fields.first.is_editable()
    assert page.locator("#legend strong").all_inner_texts() == ["1.5 TLV", "3 TLV", "4.5 TLV"]
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    page.click("#review")
    assert pin in page.inner_text("#details") and page.locator("#download").is_hidden()
    page.keyboard.press("Escape")
    page.click("#sample")
    assert page.is_editable("#budget") and page.inner_text("#badge") == "Estimate"
    page.click("#theme")
    assert page.locator("html").get_attribute("data-theme") != theme
    assert not errors, errors


with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
server = subprocess.Popen(["node", "apps/site/server.mjs"], cwd=ROOT, stdout=subprocess.PIPE,
                          env=dict(os.environ, TALVA_SITE_PORT=str(port)))
try:
    assert server.stdout.readline()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width, theme in [(320, "light"), (375, "dark"), (820, "light"), (1360, "dark")]:
            p = browser.new_page(viewport={"width": width, "height": 870}, color_scheme=theme)
            check(p, f"http://127.0.0.1:{port}", width, theme)
            p.close()
        browser.close()
    print("PASS Split Pay including the fee, calculator, checksums, export and verified work preview at four widths")
finally:
    server.terminate()
    server.wait(timeout=5)
