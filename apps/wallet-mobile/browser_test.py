"""Run mobile Chromium against a disposable local origin. No live wallet or node."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def visit(browser, origin, width, scheme):
    ctx = browser.new_context(viewport={"width": width, "height": 844}, color_scheme=scheme,
                              is_mobile=True, has_touch=True)
    page = ctx.new_page()
    page.set_default_timeout(5500)
    issues = []
    page.on("pageerror", lambda e: issues.append(str(e)))
    page.on("request", lambda r: issues.append(r.url) if not r.url.startswith(origin + "/") else None)
    page.goto(origin + "/")
    expect(page.locator("#ready")).to_have_text("Offline tools ready")
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    assert page.evaluate("document.documentElement.dataset.theme") == scheme
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.evaluate("document.querySelector('link[rel=manifest]').href") == origin + "/app.webmanifest"
    assert page.evaluate("Promise.all([192,512].map(async s=>{const i=new Image();i.src='/wallet-'+s+'.png';"
                         "await i.decode();return i.naturalWidth===s&&i.naturalHeight===s})).then(r=>r.every(Boolean))")
    cdp = ctx.new_cdp_session(page)
    try:
        problems = cdp.send("Page.getInstallabilityErrors")["installabilityErrors"]
        assert not problems, problems
    finally:
        cdp.detach()
    page.click("#sample")
    page.click("#generate")
    expect(page.locator("#total")).to_have_text("1.25 TLV")
    uri = page.inner_text("#detail")
    account = page.input_value("#destination")
    assert uri == "talva:" + account + "?atlv=1250000000000000000"
    # Compare every rendered QR module and its quiet zone to the locked Node QR encoder.
    encoded = subprocess.check_output([
        "node", "-e", "const m=require('./contracts/node_modules/qrcode').create(process.argv[1]).modules;"
        "console.log(JSON.stringify({size:m.size,bits:Array.from(m.data)}))", uri], cwd=ROOT)
    assert page.evaluate("""({size,bits})=>{
      const q=document.querySelector('#qr'), c=q.getContext('2d'), side=q.width/(size+8)
      if(!side||q.height!==q.width)return false
      for(let i=-4;i<size+4;i++)for(let j=-4;j<size+4;j++){
        const expected=i<0||j<0||i>=size||j>=size?0:bits[i*size+j]
        if(c.getImageData((j+4.5)*side,(i+4.5)*side,1,1).data[0] !== (expected?0:255))return false
      }
      return true
    }""", json.loads(encoded))
    if "--capture" in sys.argv:
        folder = HERE / ".build"
        folder.mkdir(exist_ok=True)
        page.screenshot(path=str(folder / f"receive-{width}-{scheme}.png"), full_page=True)
    page.fill("#amount", "0")
    assert page.is_hidden("#output")
    page.click("#generate")
    expect(page.locator("#message")).to_contain_text("more than zero")
    page.click('[data-view="balance"]')
    page.fill("#account", account)
    page.fill("#pin", "a"*64)
    page.click("#lookup")
    expect(page.locator("#message")).to_contain_text("disabled")
    assert page.is_hidden("#output")
    assert page.evaluate("navigator.serviceWorker.controller!==null")
    # An actual offline reload must restore the shell while leaving no request or balance behind.
    ctx.set_offline(True)
    page.reload()
    expect(page.locator("#ready")).to_have_text("Offline tools ready")
    assert page.input_value("#account")==page.input_value("#destination")==page.input_value("#pin")==""
    assert page.is_hidden("#output") and page.inner_text("#detail")==""
    page.click('[data-view="inspect"]')
    page.fill("#uri",uri)
    page.click("#decode")
    expect(page.locator("#total")).to_have_text("1.25 TLV")
    assert page.inner_text("#detail")==account
    page.fill("#uri",uri+"&atlv=2")
    page.click("#decode")
    expect(page.locator("#message")).to_contain_text("exact Talva")
    page.click('[data-view="receive"]')
    page.fill("#destination",account)
    page.fill("#amount","0.000000000000000001")
    page.click("#generate")
    expect(page.locator("#detail")).to_have_text("talva:"+account+"?atlv=1")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.click("#clear")
    assert page.input_value("#amount")==page.input_value("#uri")==""
    assert page.is_hidden("#output") and page.evaluate("document.querySelector('#qr').width") == 0
    page.click("#theme")
    assert page.evaluate("document.documentElement.dataset.theme") != scheme
    cached=page.evaluate("""async()=>{const result=[];for(const name of await caches.keys()){
      const shell=await caches.open(name);for(const req of await shell.keys())result.push(req.url)
    }return result}""")
    assert len(cached)==11 and all(url.startswith(origin+"/") and "?" not in url and "/api/" not in url for url in cached)
    assert page.evaluate("localStorage.length+sessionStorage.length") == 0
    assert not issues,issues
    ctx.close()
    print("PASS",width,scheme,"mobile shell, exact offline QR, guarded balance, no saved public account")


with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    port=sock.getsockname()[1]
env={k:v for k,v in os.environ.items() if k not in ("TALVA_RPC","TALVA_GENESIS")}
env["TALVA_MOBILE_PORT"]=str(port)
server=subprocess.Popen(["node","server.mjs"],cwd=HERE,env=env,stdout=subprocess.PIPE)
try:
    assert server.stdout.readline()
    with sync_playwright() as pw:
        chromium=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        print("Chromium",chromium.version)
        for width,scheme in [(320,"light"),(390,"dark"),(768,"light")]:
            visit(chromium,f"http://127.0.0.1:{port}",width,scheme)
        chromium.close()
finally:
    server.terminate()
    server.wait(timeout=5)
