"""Optional browser checks. Requires Playwright and Chromium, never navigates off localhost."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from subprocess import Popen, PIPE
import os, sys, socket

root = Path(__file__).resolve().parent
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
env = dict(os.environ, TALVA_SITE_PORT=str(port), TALVA_NODE_URL="http://127.0.0.1:1", TALVA_APP_URL="http://127.0.0.1:1")
srv = Popen(["node", root / "server.mjs"], stdout=PIPE, env=env)
try:
    assert srv.stdout.readline(), "Server failed"
    base = f"http://127.0.0.1:{port}"
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        errors=[]
        for width in [1440, 1280, 1070, 820, 375, 320]:
            page=b.new_page(viewport={"width":width, "height":870}, color_scheme="light")
            page.set_default_timeout(3500)
            page.on('pageerror', lambda exc: errors.append(str(exc)))
            page.add_init_script("localStorage.setItem('talva.ui.locale','ka')")
            page.goto(base)
            assert page.locator('html').get_attribute('lang')=='en'
            assert page.locator('#locale').count()==0
            page.locator('#toggle').click()
            assert page.locator('#sitemap').is_visible()
            page.keyboard.press('Escape')
            assert not page.locator('#sitemap').is_visible()
            for theme in ['light','dark']:
                if theme=='dark':
                    page.locator('#theme').click()
                    page.wait_for_selector('html[data-theme=dark]')
                page.goto(base+'/docs/')
                page.wait_for_selector('#findGuide')
                assert page.locator('.guide').count()==11
                page.fill('#findGuide','absent test string')
                assert page.locator('.guide:visible').count()==0
                assert page.locator('#noGuides').inner_text().startswith('No guides')
                page.fill('#findGuide','companion.mjs')
                assert page.locator('.guide:visible').count()==1
                page.fill('#findGuide','chrome')
                assert page.locator('.guide:visible').count()==1
                page.locator('.guide:visible').click()
                page.wait_for_selector('article code')
                assert 'companion.mjs' in page.locator('article code').inner_text()
                # Never modify the user's clipboard during automated checks.
                page.evaluate("Object.defineProperty(navigator, 'clipboard', {value:{writeText:async text=>window.copied=text}})")
                page.locator('#copyCode').click()
                assert page.evaluate('window.copied') == page.locator('article code').text_content()
                for route in ['/', '/#economics', '/#wallet','/#ecosystem','/#docs','/#network','/#pay','/#staking','/#issuers',
                              '/#security','/#developers','/#governance','/#about','/#legal','/#status','/explorer/', '/explorer/#economics']:
                    page.goto(base+route)
                    page.wait_for_selector('h1')
                    assert page.locator('html').get_attribute('data-theme')==theme
                    if route.endswith('economics'): page.wait_for_selector('#policy table')
                    if route in ['/','/explorer/']:
                        page.locator('#health').get_by_text('Disconnected').wait_for()
                        if '--capture' in sys.argv and width in [1280,375,1440]:
                            out=root / ".build" / ('scan' if 'explorer' in route else 'home')
                            out.parent.mkdir(exist_ok=True)
                            page.screenshot(path=f'{out}-{theme}-{width}.png')
                    if page.evaluate('document.documentElement.scrollWidth>innerWidth'):
                        errors.append((theme,width,route))
                for item in ['site','devnet','windows','chrome','sdk','asset','checkout','sponsor','vault','indexer','privateOps']:
                    page.goto(base+'/#docs/'+item)
                    page.wait_for_selector('article code')
                    assert page.locator('article code').inner_text().strip()
                    if page.evaluate('document.documentElement.scrollWidth>innerWidth'):
                        errors.append((theme,width,item))
                page.goto(base+'/explorer/')
                page.locator('#identifier').fill('___')
                page.locator('#identifier').press('Enter')
                page.wait_for_selector('#validation:not(:empty)')
                page.locator('#identifier').fill('42')
                page.locator('#identifier').press('Enter')
                page.wait_for_url('**/#block/42')
            page.close()
        b.close()
        assert not errors,errors
        print("PASS: English and light/dark, 6 widths, disconnected state, keyboard menu, economics, guide filter, 11 guides and explorer search")
finally:
    srv.terminate()
    srv.wait()
