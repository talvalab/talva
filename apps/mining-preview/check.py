"""Exercise the offline preview in Chromium and capture desktop and mobile states."""
import json
from pathlib import Path
import sys
from playwright.sync_api import expect, sync_playwright
from build import OUT, build

SHOTS = OUT.parent / "Talva-Mining-screens"
PAGES = ("overview", "split", "costs")


def open_page(b, width, height, scale=1):
    page=b.new_page(viewport={"width":width,"height":height}, device_scale_factor=scale,
                    offline=True, has_touch=width<520, is_mobile=width<520)
    page.set_default_timeout(4500)
    errors=[]
    external=[]
    page.on("pageerror",lambda err:errors.append(str(err)))
    page.on("request",lambda r:external.append(r.url[:80]) if r.url.startswith(("http:","https:")) else None)
    page.on("console",lambda m:errors.append(m.text[:140]) if m.type=="error" else None)
    page.goto(OUT.resolve().as_uri())
    page.wait_for_selector("#panel-overview:visible")
    page.evaluate("document.fonts.ready")
    page.evaluate("Promise.all(Array.from(document.images, img=>img.decode()))")
    assert page.evaluate("document.fonts.check('14px Geist')")
    return page,errors,external


def switch(p,key):
    p.click('nav a[href="#'+key+'"]')
    p.wait_for_selector('#panel-'+key+':visible')
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert p.evaluate('window.scrollY === 0')


def check(b,w):
    p,errors,external=open_page(b,w,850)
    assert p.inner_text("#accepted")=="38" and p.inner_text("#portion")=="38.78%"
    assert p.inner_text("#reward").startswith("3.4898")
    p.click("#proof")
    assert "matches all 38" in p.inner_text("#content")
    assert "fa37abc835" in p.inner_text("#content")
    p.keyboard.press("Escape")
    p.click("#mask")
    assert "3.4898" not in p.inner_text("#panel-overview")
    p.click("#mask")
    p.click("#interval")
    p.locator("#chart").focus()
    p.keyboard.press("ArrowLeft")
    assert "7,000 attempts" in p.inner_text("#tooltip")
    p.click("#cumulative")
    p.click('[data-worker="2"]')
    assert p.inner_text("#accepted")=="26"
    p.select_option("#round","1")
    expect(p.locator("#accepted")).to_have_text("34")
    p.click('[data-worker="0"]')
    assert p.inner_text("#reward").startswith("2.8125")
    p.click("#proof")
    assert "matches all 30" in p.inner_text("#content")
    p.click("#close")
    p.click("#theme")
    switch(p,"split")
    p.fill("#v0","45")
    assert p.is_disabled("#apply") and "5% left" in p.inner_text("#balance")
    p.fill("#v1","30")
    assert not p.is_disabled("#apply")
    p.click("#apply")
    with p.expect_download() as ev:
        p.click("#export")
    plan=json.loads(ev.value.path().read_text(encoding="utf8"))
    assert plan["simulation"] and plan["totalAtlv"]=="2812500000000000000"
    assert sum(int(row["atlv"]) for row in plan["allocation"])==int(plan["totalAtlv"])
    assert [row["percent"] for row in plan["allocation"]]==[45,30,15,10]
    p.click("#save")
    expect(p.locator("#summaryLegend")).to_contain_text("45%")
    switch(p,"split")
    p.click("#equalize")
    assert p.input_value("#v0")=="25"
    p.click("#reset")
    assert p.input_value("#v0")=="50"
    switch(p,"costs")
    expect(p.locator("#result")).to_contain_text("0.213334 GEL / TLV")
    p.locator("#price").press("Home")
    expect(p.locator("#result")).to_contain_text("−0.60")
    p.fill("#watts","-500")
    assert not p.locator(".outcome").count()
    p.click("#defaults")
    expect(p.locator("#result")).to_contain_text("+0.38")
    p.click("#about")
    assert p.locator("dialog").is_visible()
    p.keyboard.press("Escape")
    assert not errors and not external,(errors,external)
    p.close()
    print("Passed",w)


def capture(b):
    SHOTS.mkdir(exist_ok=True)
    for key,h in zip(PAGES,[954,914,822]):
        p,errors,external=open_page(b,1440,h,1.5)
        if key=="split":
            p.click("#theme")
        switch(p,key)
        p.mouse.move(1,1)
        p.wait_for_timeout(160)
        assert p.evaluate('document.querySelector("footer").getBoundingClientRect().bottom <= innerHeight')
        p.screenshot(path=SHOTS/(key+".png"),animations="disabled")
        assert not errors and not external,(errors,external)
        p.close()
    for key in PAGES:
        p,errors,external=open_page(b,390,798,2)
        if key=="split":
            p.click("#theme")
        switch(p,key)
        p.mouse.move(1,1)
        p.wait_for_timeout(180)
        p.screenshot(path=SHOTS/("mobile-"+key+".png"),animations="disabled")
        panel=dict(overview=".activity",split=".editor",costs=".costReview")[key]
        assert p.locator(panel).evaluate('el=>el.getBoundingClientRect().bottom < document.querySelector("nav").getBoundingClientRect().top')
        print("Captured mobile",key)
        assert not errors and not external,(errors,external)
        p.close()


if __name__=="__main__":
    build()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        print("Chromium",browser.version)
        if "--only-capture" not in sys.argv:
            for width in [320,390,768,821,1024,1440]:
                check(browser,width)
        if "--capture" in sys.argv or "--only-capture" in sys.argv:
            capture(browser)
        browser.close()
