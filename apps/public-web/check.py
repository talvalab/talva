"""Build the public sites and open every route in Chromium with no network access."""
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from xml.etree import ElementTree
import argparse
import json
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
CSP = "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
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
                route.fulfill(body=item.read_bytes(),content_type=TYPES[ext],headers={'Content-Security-Policy':CSP})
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
        page = browser.new_page(service_workers='block',reduced_motion='reduce')
        page.route('**/*',serve)
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
        page.set_default_timeout(4000)
        titles,descriptions=set(),set()
        for host in HOSTS:
            base='https://'+host+'/'
            sitemap=ElementTree.parse(out/host/'sitemap.xml')
            locations=[e.text for e in sitemap.findall('.//{*}loc')]
            assert locations==[base,base+'guide/']
            assert (out/host/'robots.txt').read_text()==f'User-agent: *\nAllow: /\nSitemap: {base}sitemap.xml\n'
            ElementTree.parse(out/host/'layers.svg')
            for url in locations:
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
                for target in page.evaluate('[...document.links].map(a=>a.href)'):
                    link=urlsplit(target)
                    if target=='https://github.com/talvalab/talva':
                        continue
                    assert link.scheme=='https' and link.hostname in HOSTS and link.path in ('/','/guide/'),target
                    if link.fragment:
                        content=(out/link.hostname/link.path.strip('/')/'index.html').read_text(encoding='utf8')
                        assert f'id="{link.fragment}"' in content
                for width in [1440,1024,920,768,390,320]:
                    page.set_viewport_size(dict(width=width,height=920))
                    if capture and width in (1440,390) and url==base:
                        page.screenshot(path=capture/f'{host}-{width}.png')
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),(url,width)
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
                assert not errors,errors
            print('PASS',host,flush=True)
        assert len(titles)==len(descriptions)==12
        browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--capture',type=Path)
    with TemporaryDirectory() as folder:
        check(Path(folder).resolve(),parser.parse_args().capture)
