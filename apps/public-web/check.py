"""Build the public sites and open every route in Chromium with no network access."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from xml.etree import ElementTree
import argparse
import base64
import hashlib
import json
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
CSP = "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'"
HOSTS = ('talvachain.com','talvascan.com','talvawallet.com','talvapay.com','talvafinance.com','talva.net')
TYPES = {'html':'text/html', 'svg':'image/svg+xml', 'js':'text/javascript', 'css':'text/css', 'png':'image/png', 'woff2':'font/woff2'}

def check(out,capture):
    errors = []
    def serve(route):
        url = urlsplit(route.request.url)
        if url.scheme=='https' and url.hostname in HOSTS and route.request.method=='GET':
            item = out/url.hostname/url.path.lstrip('/')
            if url.path.endswith('/'):
                item = item/'index.html'
            ext = item.suffix[1:]
            if item.resolve().is_relative_to(out/url.hostname) and item.is_file() and ext in TYPES:
                body=item.read_bytes()
                policy=CSP
                if ext=='html':
                    structured=body.split(b'<script type="application/ld+json">',1)[1].split(b'</script>',1)[0]
                    digest=base64.b64encode(hashlib.sha256(structured).digest()).decode('ascii')
                    policy+="; img-src 'self'; font-src 'self'; style-src 'self'; script-src 'self' 'sha256-"+digest+"'"
                route.fulfill(body=body,content_type=TYPES[ext],headers={'Content-Security-Policy':policy})
                return
        errors.append(route.request.url)
        route.abort()

    subprocess.run(['node','apps/public-web/build.mjs',out],cwd=ROOT,check=True)
    assert sorted(x.name for x in out.iterdir())==sorted(HOSTS)
    if capture:
        capture.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as engine:
        browser = engine.chromium.launch()
        print('Chromium',browser.version,flush=True)
        static = browser.new_page(java_script_enabled=False,service_workers='block',viewport=dict(width=320,height=800))
        static.route('**/*',serve)
        static.set_default_timeout(4000)
        page = browser.new_page(service_workers='block',reduced_motion='reduce')
        # Test the copy control without touching the operator's system clipboard.
        page.add_init_script("""Object.defineProperty(navigator, 'clipboard', {
            value: {writeText: async text => { window.copiedCommand = text }}
        })""")
        page.route('**/*',serve)
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
        page.set_default_timeout(4000)
        titles,descriptions=set(),set()
        screenshots=set()
        for host in HOSTS:
            base='https://'+host+'/'
            sitemap=ElementTree.parse(out/host/'sitemap.xml')
            locations=[e.text for e in sitemap.findall('.//{*}loc')]
            assert locations==[base,base+'guide/']
            assert (out/host/'robots.txt').read_text()==f'User-agent: *\nAllow: /\nSitemap: {base}sitemap.xml\n'
            ElementTree.parse(out/host/'layers.svg')
            png=(out/host/'preview.png').read_bytes()
            assert png.startswith(bytes.fromhex('89504e470d0a1a0a')) and len(png)<=2**21
            screenshots.add(hashlib.sha256(png).digest())
            for url in locations:
                static.goto(url)
                assert static.locator('#links').is_visible()
                assert static.locator('h1').is_visible()
                if url==base:
                    assert static.locator('.sample:visible').count()==3
                    assert not static.locator('.choices').is_visible()
                page.goto(url)
                page.evaluate('document.fonts.ready')
                assert page.locator('h1').count()==1
                assert page.locator('form,input,iframe,object').count()==0
                assert page.locator('link[rel=canonical]').get_attribute('href')==url
                assert page.locator('meta[property="og:url"]').get_attribute('content')==url
                assert page.locator('meta[name=robots]').get_attribute('content').startswith('index,follow')
                assert page.evaluate('[...document.images].every(i=>i.complete&&i.naturalWidth>0)')
                titles.add(page.title())
                descriptions.add(page.locator('meta[name=description]').get_attribute('content'))
                data = json.loads(page.locator('script[type="application/ld+json"]').text_content())
                assert data['@graph'][-1]['url']==url
                assert page.locator('meta[property="og:image"]').get_attribute('content')==base+'preview.png'
                assert page.locator('img[src="/preview.png"]').first.evaluate('img=>img.naturalWidth===img.width || (img.naturalWidth===+img.getAttribute("width") && img.naturalHeight===+img.getAttribute("height"))')
                if url==base:
                    page.locator('[data-zoom]').click()
                    assert page.locator('dialog').is_visible()
                    page.keyboard.press('Escape')
                    assert not page.locator('dialog').is_visible()
                    page.evaluate('window.scrollTo(0,0)')
                if url!=base:
                    assert data['@graph'][-2]['@type']=='BreadcrumbList'
                    assert data['@graph'][-2]['itemListElement'][-1]['item']==url
                    assert page.locator('.next-guide').get_attribute('href').endswith('/guide/')
                for target in page.evaluate('[...document.links].map(a=>a.href)'):
                    link=urlsplit(target)
                    if target=='https://github.com/talvalab/talva':
                        continue
                    assert link.scheme=='https' and link.hostname in HOSTS and link.path in ('/','/guide/','/preview.png'),target
                    if link.fragment:
                        content=(out/link.hostname/link.path.strip('/')/'index.html').read_text(encoding='utf8')
                        assert f'id="{link.fragment}"' in content
                for width in [1440,1024,920,768,390,375,320]:
                    page.set_viewport_size(dict(width=width,height=920))
                    if capture and width in (1440,390) and url==base:
                        page.evaluate("document.activeElement.blur(); window.scrollTo(0,0)")
                        page.mouse.move(0, 0)
                        page.screenshot(path=capture/f'{host}-{width}.png')
                        page.locator('#example').screenshot(path=capture/f'{host}-example-{width}.png')
                        page.evaluate("window.scrollTo(0,0)")
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(url,width)
                    if url==base:
                        choices=page.locator('.choices button')
                        assert choices.count()==3
                        for index in (1,2,0):
                            choices.nth(index).click()
                            assert page.locator('.sample:visible').count()==1
                            assert page.locator(f'#case-{index}').is_visible()
                            assert page.locator('[aria-pressed=true]').count()==1
                            assert choices.nth(index).get_attribute('aria-pressed')=='true'
                            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(url,width,index)
                            if host=='talvapay.com':
                                shares=page.locator('.sample:visible meter').evaluate_all('ms=>ms.map(m=>m.value)')
                                assert len(shares)==index+2 and sum(shares)==100
                                amounts=page.locator('.sample:visible dd').all_inner_texts()
                                assert [float(x.split()[0]) for x in amounts]==[12*share/100 for share in shares]
                            if host=='talvafinance.com':
                                assert page.locator('.sample:visible dd').last.inner_text()==['0.00 TTUSD','4.08 TTUSD','10.38 TTUSD'][index]
                        page.keyboard.press('ArrowLeft')
                        assert page.locator('#case-2').is_visible()
                        page.keyboard.press('Home')
                        assert page.locator('#case-0').is_visible()
                        page.evaluate("window.scrollTo(0,0)")
                page.click('#menu')
                assert page.locator('header nav').is_visible()
                page.keyboard.press('Escape')
                assert not page.locator('header nav').is_visible()
                page.click('#theme')
                assert page.locator('html').get_attribute('data-theme')=='light'
                page.click('#theme')
                if url==base:
                    page.locator('summary').first.click()
                    assert page.locator('details[open]').count()==1
                if host=='talva.net':
                    page.locator('pre:visible button').first.click()
                    assert page.locator('pre:visible button').first.inner_text()=='Copied'
                    assert page.evaluate('window.copiedCommand')=='make bootstrap'
                assert not errors,errors
            print('PASS',host,flush=True)
        assert len(titles)==len(descriptions)==12 and len(screenshots)==6
        browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--capture',type=Path)
    with TemporaryDirectory() as folder:
        check(Path(folder).resolve(),parser.parse_args().capture)
