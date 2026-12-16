"""Loopback-only owner ceremony. No pre-existing operator state, real wallet or public listener."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import select
import socket
import subprocess
import sys
import tempfile
import time
from urllib.request import build_opener, ProxyHandler, HTTPError

HERE=Path(__file__).resolve()
ROOT=HERE.parents[2]

def peer():
    from playwright.sync_api import sync_playwright, expect
    setup=json.loads(input())
    origin=setup["origin"]
    capture=Path(setup["capture"]) if setup["capture"] else None
    with sync_playwright() as pw:
        browser=pw.chromium.launch(args=["--ignore-certificate-errors-spki-list="+setup["tls"]])
        for width in [1440,390,820,320]:
            page=browser.new_page(viewport={"width":width,"height":980},color_scheme="light")
            page.set_default_timeout(12000)
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            def private(route):
                if route.request.url.startswith(origin+"/"):
                    route.continue_()
                else:
                    errors.append("unexpected network request")
                    route.abort()
            page.route("**/*",private)
            page.goto(origin)
            if width in (1440,390):
                page.click("#theme")
            def confirm(action):
                page.wait_for_selector("#request")
                raw=page.input_value("#request")
                c=json.loads(raw)
                assert c["action"]==action and c["origin"]==origin
                print(raw,flush=True)
                page.fill("#signature",input())
                page.click("#confirm")
                page.wait_for_selector("#desk")
                expect(page.locator("#note")).to_have_text("Proof accepted.")
            def go(label):
                if width<=960:
                    page.select_option("#mobile-view",label=label)
                else:
                    page.locator("#views").get_by_role("button",name=label,exact=True).click()
                assert page.text_content("#heading")==label
            def shot(name):
                if capture:
                    page.evaluate("window.scrollTo(0,0)")
                    page.screenshot(path=capture/(name+"-"+str(width)+".png"),full_page=name in ("attacks","degradations","recovered","planned","protection"))
            page.click("#login")
            confirm("login")
            labels=page.locator("#views button").all_text_contents()
            assert len(labels)==23
            assert page.locator("#node-fleet .fleet-node[data-state=observed]").count()==4
            assert page.locator(".chart-area svg").count()==1, page.locator(".activity-chart p").all_text_contents()
            assert page.evaluate("!localStorage.length&&!sessionStorage.length")
            if width in (1440,390):
                shot("overview")
                page.get_by_role("button",name="Open Attack signals").click()
                expect(page.locator(".incident-feed")).to_contain_text("Session refused")
                assert page.locator(".signal-plot rect").count()==60
                edge_row=page.locator("tr").filter(has_text="network").filter(has_text="observed")
                expect(edge_row.locator("td").nth(4)).to_have_text("1")
                # A nonzero counter must not choose a target or authorize any change.
                expect(page.locator(".protection-review select")).to_have_value("")
                expect(page.locator(".protection-review button")).to_be_disabled()
                if width==1440:
                    assert not page.locator('.protection-review option[value="docs"]').count()
                shot("attacks")
                page.get_by_role("button",name="15 min",exact=True).click()
                assert page.locator(".signal-plot rect").count()==15
                page.get_by_role("button",name="5 min",exact=True).click()
                assert page.locator(".signal-plot rect").count()==5
                page.get_by_role("button",name="Sign-in",exact=True).click()
                expect(page.locator(".incident-feed")).to_contain_text("Session refused")
                page.get_by_role("button",name="Approvals",exact=True).click()
                expect(page.locator(".incident-feed")).not_to_contain_text("Session refused")
                go("Degradations")
                expect(page.locator(".incident-feed")).to_contain_text("docs")
                shot("degradations")
                if width==1440:
                    expect(page.locator(".incident-feed")).to_contain_text("Site check failed")
                    print("start-docs",flush=True)
                    assert input()=="ready"
                    page.click("#refresh")
                    expect(page.locator(".incident-feed")).to_contain_text("Recovered")
                    page.get_by_role("button",name="Recovered",exact=True).click()
                    expect(page.locator(".incident-feed")).to_contain_text("docs")
                    shot("recovered")
            for label in labels:
                go(label)
                assert "undefined" not in page.inner_text("#result"),label
                assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),(label,width)
            if width==1440:
                go("Block activity")
                page.get_by_role("button",name="Interval",exact=True).click()
                assert page.locator(".trace").count()==1
                shot("activity")
                go("Transfer history")
                page.get_by_text("Load receipts",exact=True).click()
                expect(page.locator("#result table")).to_contain_text("success")
                go("Address book")
                # A bare 64-character value must never be submitted by an account form.
                account=page.locator('[name="id"]')
                sent=[]
                page.on("request",lambda r:sent.append(r.url) if r.url.endswith("/private/challenge") else None)
                account.fill("f"*64)
                page.get_by_text("Add watch",exact=True).click()
                assert not sent and not account.evaluate("e=>e.checkValidity()")
                prefix="tlvdev1"+"d"*64
                public=prefix+hashlib.sha256(prefix.encode()).hexdigest()[:10]
                account.fill(public[:-1]+("0" if public[-1]!="0" else "1"))
                page.get_by_text("Add watch",exact=True).click()
                page.wait_for_function("()=>document.querySelector('[name=id]').validity.customError")
                assert not sent
                account.fill(public)
                page.get_by_text("Add watch",exact=True).click()
                confirm("observe")
                page.get_by_text("Remove watch",exact=True).click()
                confirm("unwatch")
                go("Site controls")
                shot("controls")
                page.get_by_role("button",name="Pause market",exact=True).click()
                confirm("maintenance")
                go("Degradations")
                expect(page.locator(".planned-pause")).to_contain_text("market")
                assert "market" not in page.locator(".incident-feed").inner_text()
                shot("planned")
                go("Site controls")
                page.get_by_role("button",name="Resume market",exact=True).click()
                confirm("maintenance")
                go("Attack signals")
                page.get_by_role("button",name="All",exact=True).click()
                target=page.locator(".protection-review select")
                retype=page.locator(".protection-review input")
                pause=page.get_by_role("button",name="Review 5-minute pause",exact=True)
                before=len(sent)
                target.select_option("network")
                retype.fill("market")
                expect(pause).to_be_disabled()
                retype.fill("network")
                expect(pause).to_be_enabled()
                target.select_option("scan")
                expect(retype).to_have_value("")
                expect(pause).to_be_disabled()
                assert len(sent)==before
                target.select_option("network")
                retype.fill("network")
                pause.click()
                expect(page.locator("#intent")).to_contain_text("Pause the local network website and its APIs for 300 seconds")
                page.click("#cancel")
                expect(pause).to_be_disabled()
                expect(page.locator(".protection-active")).to_have_count(0)
                retype.fill("network")
                pause.click()
                confirm("maintenance")
                expect(page.locator(".protection-active")).to_contain_text("HTTP 503 observed")
                assert not page.locator('.protection-review option[value="network"]').count()
                shot("protection")
                if capture:
                    page.locator(".site-protection").screenshot(path=capture/"protection-detail.png")
                page.get_by_role("button",name="Review reopening network",exact=True).click()
                confirm("maintenance")
                expect(page.locator(".protection-active")).to_have_count(0)
                go("Company finance")
                page.fill('[name="limit"]',"100000")
                page.get_by_text("Set budget",exact=True).click()
                confirm("budget")
                page.fill('[name="amount"]',"325")
                page.fill('[name="reference"]',"DEMO-001")
                page.get_by_text("Review entry",exact=True).click()
                confirm("entry")
                expect(page.locator("#result")).to_contain_text("325")
                go("Backups")
                page.get_by_text("Create snapshot",exact=True).click()
                confirm("backup")
                page.get_by_text("Test recovery",exact=True).click()
                confirm("drill")
                expect(page.locator("#result")).to_contain_text("verified")
                go("Economics")
                expect(page.locator("#result")).to_contain_text("Model month 12")
                if setup["historical"]:
                    go("Mining rewards")
                    expect(page.locator("#result")).to_contain_text("9 test TLV")
                go("Security")
                shot("security")
            page.click("#logout")
            page.wait_for_selector("#gate")
            for selector in ["#result","#metrics","#instance","#heading","#intent","#urgent","#views"]:
                assert not page.text_content(selector)
            assert not page.input_value("#signature") and not page.input_value("#request") and not errors,errors
            page.close()
            print("tested",width,flush=True)
        browser.close()
    print("done",flush=True)

# The test signer is scoped to a new disposable policy. Never accept outside challenges.
SIGN="""
import {readFileSync} from 'node:fs';
import {createPrivateKey} from 'node:crypto';
import {approve} from './policy.mjs';
import {reviewOwnerChallenge} from './authorization.mjs';
const read=name=>readFileSync(process.argv[1]+'/offline/'+name);
const c=reviewOwnerChallenge(JSON.parse(readFileSync(0,'utf8')),JSON.parse(read('policy.json')));
const key=createPrivateKey({key:read('owner.pem'),passphrase:read('dev-unlock.bin')});
console.log(JSON.stringify(approve(key,'owner',c)));
"""

def ports(n,windows_peer=False):
    for _ in range(100):
        opened=[]
        try:
            for i in range(n):
                s=socket.socket()
                opened.append(s)
                s.bind(("127.0.0.1",port+i if i else 0))
                if not i:
                    port=s.getsockname()[1]
                    if windows_peer and port>=49152:
                        # Keep the browser relay clear of the Windows default dynamic port range.
                        raise OSError('Retry with a lower loopback port')
            return port
        except OSError:
            pass
        finally:
            for s in opened:
                s.close()
    raise RuntimeError("Loopback ports unavailable")

def check(args,tmp):
    root=tmp/"test-owner"
    cli=["node",str(HERE.parent/"cli.mjs")]
    env={k:v for k,v in os.environ.items() if not k.startswith("TALVA_")}
    pins=json.loads(subprocess.check_output(["node","services/network-observer/observer.mjs","--pins",args.genesis],env=env))
    assert pins["appGenesisSha256"]==args.pin and pins["network"]=="talva-devnet-1"
    port=ports(1,windows_peer=args.browser_python.lower().endswith('.exe'))
    base=ports(8)
    assert not base<=port<base+8
    control=root/"control"
    seal=root/"seal.bin"
    trust=tmp/"trust.json"
    journal=tmp/"operations"
    edge=tmp/"site-signals"
    edge.mkdir(mode=0o700)
    env.update(TALVA_SITE_OPERATIONS=str(journal),TALVA_SITE_SIGNALS=str(edge))
    subprocess.run(cli+["dev-init",root,str(port)],env=env,check=True,stdout=subprocess.DEVNULL)
    subprocess.run(cli+["site-trust",control,seal,trust],env=env,check=True,stdout=subprocess.DEVNULL)
    cert=subprocess.check_output(["openssl","x509","-in",control/"tls.crt","-pubkey","-noout"])
    pub=subprocess.check_output(["openssl","pkey","-pubin","-outform","der"],input=cert)
    setup={"tls":base64.b64encode(hashlib.sha256(pub).digest()).decode(),"origin":"https://127.0.0.1:"+str(port),
           "historical":bool(args.labs),"capture":""}
    def browser_path(path):
        if args.browser_python.lower().endswith(".exe"):
            return subprocess.check_output(["wslpath","-w",path],text=True).strip()
        return str(path)
    if args.capture:
        args.capture.mkdir(exist_ok=True,parents=True)
        setup["capture"]=browser_path(args.capture.resolve())
    serve={**env,"TALVA_OWNER_GENESIS":args.pin,"TALVA_OWNER_COMET_GENESIS":pins["cometGenesisSha256"],
           "TALVA_OWNER_SITES_PORT":str(base)}
    if args.labs:
        serve.update(TALVA_OWNER_LABS=str(args.labs),TALVA_OWNER_REPORT_SHA256=args.digest)
    children=[]
    def launch(cmd,config,**kw):
        proc=subprocess.Popen(cmd,env=config,stdout=subprocess.PIPE,**kw)
        children.append(proc)
        return proc
    opener=build_opener(ProxyHandler({}))
    def http(index):
        try:
            with opener.open("http://127.0.0.1:"+str(base+index)+"/",timeout=3) as response:
                return response.status
        except HTTPError as e:
            e.close()
            return e.code
    try:
        site_env={**env,"TALVA_SITE_TRUST":str(trust),"TALVA_SITES_PORT":str(base)}
        # Observe a missing test listener, then its recovery, without stopping any existing service.
        websites=launch(["node","apps/site/sites-dev.mjs","network","scan","wallet","market","pay","studio","pass"],site_env)
        server=launch(cli+["serve",control,seal],serve)
        for _ in range(120):
            assert websites.poll() is None and server.poll() is None
            try:
                with socket.create_connection(("127.0.0.1",port),timeout=1):
                    if http(3)==200:
                        break
            except OSError:
                pass
            time.sleep(.1)
        else:
            raise RuntimeError("Local servers unavailable")
        # One unsupported method on the disposable Network listener should be counted only by its site.
        from urllib.request import Request
        try:
            opener.open(Request("http://127.0.0.1:"+str(base)+"/",method="OPTIONS"),timeout=3).close()
            raise AssertionError("Local method policy did not reject the test request")
        except HTTPError as e:
            e.close()
            assert e.code==405
        for _ in range(100):
            snapshot=edge/"network.signals.json"
            if snapshot.exists() and any(row["method"]==1 for row in json.loads(snapshot.read_bytes())["buckets"]):
                break
            time.sleep(.1)
        else:
            raise RuntimeError("Local site counter did not update")
        # Exercise the unauthenticated read boundary on this test's newly generated private TLS listener.
        from http.client import HTTPSConnection
        import ssl
        check=HTTPSConnection("127.0.0.1",port,context=ssl.create_default_context(cafile=str(control/"tls.crt")),timeout=5)
        try:
            check.request("POST","/private/overview","null",{"Content-Type":"application/json","Origin":setup["origin"]})
            reply=check.getresponse()
            assert reply.status==403 and json.loads(reply.read())=={"error":"denied"}
        finally:
            check.close()
        peerproc=launch([args.browser_python,"-u",browser_path(HERE),"--peer"],env,stdin=subprocess.PIPE,bufsize=0)
        def send(data):
            peerproc.stdin.write(data+b"\n")
            peerproc.stdin.flush()
        send(json.dumps(setup).encode())
        changes=[("market",3,False),("market",3,True),("network",0,False),("network",0,True)]
        actions=["login","observe","unwatch"]+["maintenance"]*len(changes)+["budget","entry","backup","drill","login","login","login"]
        layouts=[]
        while True:
            if not select.select([peerproc.stdout],[],[],70)[0]:
                raise TimeoutError("Browser peer idle")
            line=peerproc.stdout.readline().strip()
            if line==b"done":
                break
            if line==b"start-docs":
                assert not layouts and actions[0]=="observe"
                docs=launch(["node","apps/site/sites-dev.mjs","docs"],site_env)
                for _ in range(60):
                    assert docs.poll() is None
                    try:
                        if http(4)==200:
                            break
                    except OSError:
                        pass
                    time.sleep(.1)
                else:
                    raise RuntimeError("Test listener did not become ready")
                send(b"ready")
                continue
            if line.startswith(b"tested "):
                layouts.append(int(line.split()[1]))
                continue
            assert line and actions,"Unexpected peer exit"
            c=json.loads(line)
            assert actions.pop(0)==c["action"]
            d=c["data"]
            if c["action"] in ("observe","unwatch"):
                assert d=={"scope":"company","id":"d"*64}
            if c["action"]=="maintenance":
                site,index,resume=changes.pop(0)
                assert d==dict(site=site,mode="resume" if resume else "pause",
                               durationSeconds=0 if resume else 300,expectedRevision=int(resume))
                assert http(index)==(503 if resume else 200)
                assert http(1)==http(3-index)==200
            if c["action"]=="budget":
                assert d["asset"]=="GEL" and d["limit"]=="100000" and http(0)==http(3)==http(1)==200
            if c["action"]=="entry":
                assert d["reference"]=="DEMO-001" and d["amount"]=="325" and d["category"]=="revenue"
            proof=subprocess.check_output(["node","--input-type=module","-e",SIGN,root],cwd=HERE.parent,
                                          env=env,input=line,timeout=10)
            send(proof.strip())
        assert not actions and layouts==[1440,390,820,320] and peerproc.wait(timeout=18)==0
        print("PASS: owner login, 23 views at four widths, separated signals and recovery, live data, address checks, scheduled and protective site pauses and resumes, ledger, budget, backup drill and logout")
    finally:
        for proc in reversed(children):
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=15)

if __name__=="__main__":
    if not __debug__:
        raise SystemExit("Assertions required")
    if sys.argv[1:]==["--peer"]:
        peer()
    else:
        p=argparse.ArgumentParser(description=__doc__)
        p.add_argument("--disposable",action="store_true",required=True)
        p.add_argument("--genesis",required=True,type=Path)
        p.add_argument("--pin",required=True)
        p.add_argument("--capture",type=Path)
        p.add_argument("--browser-python",default=sys.executable)
        p.add_argument("--labs",type=Path)
        p.add_argument("--digest")
        args=p.parse_args()
        if bool(args.labs)!=bool(args.digest):
            p.error("Set both --labs and --digest or neither")
        os.umask(0o077)
        os.chdir(ROOT)
        with tempfile.TemporaryDirectory() as directory:
            check(args,Path(directory))
