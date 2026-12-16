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
data, local pages and fragments, robots and sitemap consistency, six widths,
theme switching, mobile menu controls, FAQ and rendering errors. Optional
captures show the six homepages in 1440 px and 390 px viewports.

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
- The browser check uses this policy. Frame restrictions require an HTTP
  response header.

```text
Content-Security-Policy: default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'
```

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
