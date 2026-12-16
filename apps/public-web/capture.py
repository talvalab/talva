"""Capture six public-safe local Talva interfaces. No node, account or signing is required."""
from contextlib import ExitStack
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os
import shutil
import socket
import subprocess


def launch(stack, script, key):
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        port = s.getsockname()[1]
    env = {k:v for k,v in os.environ.items() if not k.startswith('TALVA_')}
    env.update(TALVA_NODE_URL='http://127.0.0.1:1', TALVA_APP_URL='http://127.0.0.1:1')
    env[key] = str(port)
    proc = subprocess.Popen([shutil.which('node'), script], env=env, stdout=subprocess.PIPE)
    stack.callback(proc.wait, timeout=6)
    stack.callback(proc.terminate)
    line = proc.stdout.readline().decode()
    assert str(port) in line, line
    return 'http://127.0.0.1:' + str(port)


if __name__ == '__main__':
    out = Path('docs/screenshots/talva')
    out.mkdir(exist_ok=True, parents=True)
    with ExitStack() as stack, sync_playwright() as pw:
        base = launch(stack, 'apps/site/server.mjs', 'TALVA_SITE_PORT')
        mobile = launch(stack, 'apps/wallet-mobile/server.mjs', 'TALVA_MOBILE_PORT')
        browser = pw.chromium.launch()
        for name, path, width, height in [
            ('network', '/', 1360, 840),
            ('scan', '/explorer/', 1360, 810),
            ('wallet', '/', 390, 844),
            ('pay', '/split/', 1360, 930),
            ('finance', '/market/', 1360, 870),
            ('developers', '/#docs', 1360, 870),
        ]:
            phone = name == 'wallet'
            origin = mobile if phone else base
            page = browser.new_page(viewport=dict(width=width, height=height),
                                    is_mobile=phone, has_touch=phone, color_scheme='dark', reduced_motion='reduce')
            page.set_default_timeout(9000)
            page.route('**/*', lambda r: r.continue_() if r.request.url.startswith(origin + '/') else r.abort())
            page.goto(origin + path)
            if name in ('network', 'scan'):
                page.get_by_text('Disconnected', exact=True).first.wait_for()
            elif phone:
                expect(page.locator('#ready')).to_have_text('Offline tools ready')
                page.context.set_offline(True)
                page.fill('#amount', '12')
                page.click('h1')
            elif name == 'pay':
                page.wait_for_selector('#review:enabled')
                page.click('[data-mode="percent"]')
                page.click('#sample')
                page.fill('#budget', '12')
                page.click('h1')
                amounts = page.locator('#legend strong').all_inner_texts()
                assert [float(n.split()[0]) for n in amounts] == [6, 3.6, 2.4], amounts
            elif name == 'finance':
                page.wait_for_selector('#account:enabled')
            else:
                page.wait_for_selector('#findGuide')
            page.mouse.move(0, 0)
            page.evaluate('document.fonts.ready')
            page.evaluate('Promise.all([...document.images].map(img=>img.decode()))')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.screenshot(path=out/(name + '.png'), animations='disabled')
            print(name, width, height, flush=True)
            page.close()
        browser.close()
