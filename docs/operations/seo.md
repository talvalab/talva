# Review Talva search previews offline

Run these commands from the workspace root with Node 24.24.0.

```sh
node --test apps/site/seo.test.mjs
node scripts/site_preview_seo.mjs --preview
```

The [exporter](../../scripts/site_preview_seo.mjs) prints a JSON object with the
absolute output directory. Each run creates a new `.local/seo-preview/review-*`
folder. Open a product's `index.html` directly from disk to inspect its copy
and page source. No server, wallet, credentials or devnet are required.

The [site directory](sites.md) lists eight proposed names for Network, Scan,
Wallet, Market, Docs, Pay, Asset Studio and Pass. The exporter reads the
[domain map](../../apps/site/sites.mjs) without checking availability,
registration, DNS or control. Every proposed HTTPS root appears as metadata
and plain text. The preview has no clickable external links or remote assets.

Each product folder contains three files.

- `index.html` contains an English title, description, canonical root, Open
  Graph fields, WebPage JSON-LD and visible copy with product limitations.
  The HTML declares `noindex,nofollow` and blocks external resources.
- `robots.txt` disallows all crawling and advertises no sitemap.
- `sitemap.xml` contains only the proposed root. Keep this sample private.
  Do not submit it to a crawler.

The [tests](../../apps/site/seo.test.mjs) compare eight rendered documents
with their proposed origins, check unique copy, parse the JSON-LD, compare
crawler directives and reject publication flags and destination overrides.
They also check that the active HTML entry points still request no indexing.

## Check the browser output

With Python, Playwright and its Chromium browser already installed, run the
following from the repository root in a Python interpreter. This exports a
fresh set and opens 16 local documents in offline browser contexts.

```python
from pathlib import Path
import json
import subprocess
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

def node(*args):
    return json.loads(subprocess.check_output(["node", *args], text=True))

export = node("scripts/site_preview_seo.mjs", "--preview")
root = Path(export["output"])
assert root.parent.resolve() == Path(".local/seo-preview").resolve()
sites = node("--input-type=module", "-e",
             "import {sites} from './apps/site/sites.mjs'; console.log(JSON.stringify(sites))")
assert sorted(p.name for p in root.iterdir()) == sorted(sites)
errors, requests = [], []
with sync_playwright() as pw:
    browser = pw.chromium.launch()
    print(browser.version)
    for width in (375, 1360):
        page = browser.new_page(offline=True, viewport={"width":width, "height":870})
        page.on("request", lambda r: requests.append(r.url) if not r.url.startswith("file:") else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        for key, site in sites.items():
            folder = root / key
            page.goto((folder / "index.html").as_uri())
            canonical = "https://" + site["domain"] + "/"
            def meta(selector):
                return page.locator("head meta[" + selector + "]").get_attribute("content")
            assert page.locator("head link[rel=canonical]").get_attribute("href") == canonical
            assert meta("name=robots") == "noindex,nofollow"
            data = page.locator('head script[type="application/ld+json"]').text_content()
            schema = json.loads(data)
            assert schema["name"] == page.title() == meta('property="og:title"')
            assert schema["description"] == meta("name=description") == page.inner_text(".lead")
            assert meta('property="og:description"') == schema["description"]
            assert meta('property="og:url"') == schema["url"] == canonical
            assert page.locator("h1").is_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            xml = ET.parse(folder / "sitemap.xml")
            assert [loc.text for loc in xml.findall(".//{*}loc")] == [canonical]
            assert (folder / "robots.txt").read_text() == "User-agent: *\nDisallow: /\n"
        print(width, len(sites))
        page.close()
    browser.close()
print(root, len(errors), len(requests))
assert not errors and not requests, (errors[:3], requests[:3])
```

## Release boundary

Keep the generated files outside all served directories. Crawler directives
do not enforce access control. These static drafts are separate from the
interactive sites and leave their HTML unchanged. The exporter has no option
to publish, submit a sitemap or enable indexing.

Any public release requires a separate review of domain ownership, DNS, TLS,
approved product content, real routes, canonical URLs and crawler policy
along with the [launch gates](launch.md). This exercise gives no evidence of
indexing, search ranking or public deployment.
