# Talva public information sites

The pages describe Talva during development. A guide, an FAQ and the other
Talva properties are reachable without client-side JavaScript. No page has
a signing surface, live chain data, analytics tag, wallet download, payment
form or dependency on the owner service.

| Canonical host | Guide |
| --- | --- |
| talvachain.com | How a TLV transfer works |
| talvascan.com | Reading a transaction receipt |
| talvawallet.com | Inside a wallet approval |
| talvapay.com | Planning a split payment |
| talvafinance.com | How a paper order moves |
| talva.net | Your first local devnet |

## Interactive examples

Each homepage links to its own `#example` section. Network follows a test
transfer, Scan compares receipt outcomes, Wallet highlights changes to a
request, Pay splits 12 test TLV, Finance matches a paper order against two
fictional offers, and Developers previews local commands. The examples
are fixed illustrations from [examples.mjs](examples.mjs). No request,
approval, trade or payment is submitted. The copy button writes only the
displayed command after a click. It cannot run commands.

The three choices can be selected with a pointer, Enter, Space, the left
and right arrow keys, Home or End. Without JavaScript, the three cases
are displayed in sequence. Guides link back to each example and forward
to the next guide.

## Capture the application interfaces

The published site uses a different PNG for each product. The [gallery](../../docs/screenshots/talva/README.md) includes the underlying development app, a desktop page and a mobile page for each website. The application images are checked in so CI builds require no running app.

To refresh the six source images from the repository root, use the project Node toolchain, installed mobile QR dependencies, Python, Playwright and Chromium. Run the following in a disposable environment with no production services.

```sh
python -B apps/public-web/capture.py
```

This starts temporary loopback web servers. The RPC and application URLs point to an unused local port. The mobile page goes offline before the sample amount is entered. There is no connection to a signer or real network. The split planner must show 6, 3.6 and 2.4 test TLV. Inspect each output for private information before publication.

Build the site after capture and run the checks below. The desktop and mobile captures for the gallery use the generated site. Keep the origin binary and site bundle together when deploying or rolling back. The new pages require the matching origin with `/preview.png` in its static file list.

## Build

From the repository root with Node.js 24.24.0, choose a fresh output path.

```sh
node apps/public-web/build.mjs .local/public-sites-preview
```

The build fails if a generated host directory already exists. All website
assets are explicit local files. The templates read product copy from
[catalog.mjs](catalog.mjs) and generate the vector graphics in [art.mjs](art.mjs).
The sites share the [Talva brand](../../packages/brand) and a self-hosted
Geist Latin variable font with the [SIL Open Font License](../mining-preview/Geist-OFL.txt).
Keep the license file with each site. The only browser preference saved by
the code is the individual site's chosen light or dark theme.

## Verify offline

With Python, Playwright and its Chromium browser installed, run this check.

```sh
python apps/public-web/check.py --capture .local/public-sites-screens
```

The test generates fresh output in a temporary directory, intercepts all
page requests, supplies only local files under the six hostnames and fails
on other requests. It checks both routes on each site, one H1 per document,
distinct titles and descriptions, canonical and Open Graph URLs, structured
data, local pages and fragments, robots and sitemap consistency, seven widths,
theme switching, mobile menu controls, FAQ and rendering errors. It checks
all example choices, the paper order totals, payment shares and navigation
with JavaScript disabled. A test double exercises the copy control without
writing to the system clipboard. Optional captures show the six homepages
and example sections in 1440 px and 390 px viewports.

## Publish the static files separately

Verify control, HTTPS and routing for all six destinations and the
[repository link](https://github.com/talvalab/talva) before announcing
them. Serve each host from only its own generated subdirectory. Keep the
checkout, build parent, local application, operator data, configuration,
source maps and temporary files outside every webroot. There is no public
API proxy or application runtime to start.

- Serve `/` and `/guide/` from their respective `index.html`. Use a permanent
  redirect for alternate addresses, and return HTTP 404 for absent content.
- Preserve MIME types for CSS, JavaScript, SVG, WOFF2, XML and text. Use
  revalidation for assets because filenames are stable.
- The browser check mirrors the origin's Content Security Policy. The
  HTML policy allows local styles, scripts, fonts and images. It also
  includes the SHA-256 digest of the page's JSON-LD script, computed
  from its exact UTF-8 bytes. See [the origin policy](../../services/web-origin/static.go).
  Frame restrictions require an HTTP response header.
- Keep private previews access-controlled. The generated public pages allow
  indexing. Each domain has an absolute canonical URL per page, JSON-LD,
  Open Graph and social metadata, a local image, `/robots.txt` and its own
  `/sitemap.xml`.
- After a deployment, check the two canonical URLs, static assets, response
  headers and crawler files on every host. Submit each sitemap to the
  corresponding verified search property. Offline tests cannot establish
  DNS ownership, TLS, live availability, crawling, indexing or ranking.

Publishing the website does not start a blockchain. Review all development
language and the network status notice before a future network launch.
