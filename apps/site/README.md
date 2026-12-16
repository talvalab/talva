# TALVA public site and TalvaScan

Run `npm run sites:dev` for eight separate local origins or `npm run sites:dev -- scan` for TalvaScan alone.
The [site map](../../docs/operations/sites.md) lists proposed domains, ports, API boundaries and local checks.
Use the single gateway below for the original path-based browser rehearsals.
Scoped site listeners also support [signed maintenance](../../services/control-plane/operations.md)
on a disposable network. The combined gateway cannot use those controls.
Keep the private Owner Console on its own HTTPS listener.

[Split Pay](../../docs/handbook/split-pay.md) is available at `/split/` on the Pay
origin or the gateway. The browser computes amounts, checks optional work files
locally and downloads unsigned payment plans. The terminal runner owns the
disposable sender. Run `python apps/site/split_browser_test.py` for the browser checks.
The [one-payment session](../../docs/handbook/split-pay.md#review-and-pay-in-a-private-browser-session)
uses a separate loopback origin and an in-memory test signer. It is disabled on the ordinary sites.

`python apps/site/sites_browser_test.py --capture` saves all eight sites at 1360 and 375 px in both themes under `apps/site/.build`. The check uses disposable loopback ports and a disconnected node.

The native TLV mark is available at `/brand/coin.svg`. For applications that require PNGs, use `/brand/tlv-32.png`, `/brand/tlv-128.png` or `/brand/tlv-512.png`. See the [identity guide](../../docs/brand/README.md) for print versions and color guidance.

Run `node apps/site/server.mjs` from the checkout with the repository Node version. No browser package installation or bundling is required. Open http://127.0.0.1:4173/ or http://127.0.0.1:4173/explorer/. The menu reaches the wallet availability page, developers’ guide, network and validator information, governance, legal templates and other public sections. The interface is English-only. The theme preference uses local storage. This is a development-only loopback server, not a production reverse proxy.

## Inputs

- `TALVA_SITE_PORT`: 4173 by default.
- `TALVA_NODE_URL`: CometBFT, http://127.0.0.1:26657.
- `TALVA_APP_URL`: application, http://127.0.0.1:18545.
- `TALVA_CHAIN_ID`: expected devnet, talva-devnet-1.
- `TALVA_GENESIS_SHA256`: optional expected SHA-256 of recursively key-sorted compact JSON from Comet /genesis result.genesis, not the raw file fingerprint. Without this setting the first Comet fingerprint is pinned in process memory. App genesis is separately pinned on first observation. Restart for a deliberately new devnet. Both sources are trusted local inputs; matching network names do not prove common ancestry.

Only numeric loopback HTTP origins are accepted. No external RPC, owner API, remote images, private wallet or write operations. Responses expose selected fields only. Search queries live in URL fragments; search only for public identifiers, never secrets. Blocks and commit counts are node observations, not independent proof validation. Refresh manually for a new observation. Offline economics uses an explicitly labeled policy, not simulated activity. No unsigned wallet is offered.

## Tests

- `node --test apps/site/site.test.mjs`: isolated loopback fixtures, filtering, network checks, translations, palette.
- Optional visual check: install Python Playwright and its Chromium runtime in your test environment, then `python apps/site/browser_test.py --capture`. Alternatively set CHROMIUM_PATH to a compatible Chromium executable. The test starts a separate disconnected server and checks 320, 375, 820, 1070 1280 and 1440 px viewports. Captures are local, ignored files in apps/site/.build. The home page shows a disconnected TalvaScan view in both themes. After checking the images for private data, copy scan-light-1280.png to preview-en.png and scan-dark-1280.png to preview-dark.png. No staged balances appear.

## Offline guide library

Open http://127.0.0.1:4173/docs/ (redirect to /#docs) for 11 English guides. Search titles, commands and guide text and navigate by keyboard. Share local bookmarks such as /#docs/devnet, /#docs/windows, /#docs/chrome or /#docs/vault. Product pages at /#wallet and /#ecosystem link to related guides. All instructions are bundled; source links open the Talva repository. The gateway never serves arbitrary Markdown, runs the commands, pairs a wallet, or accesses the Owner Console. The logo routes serve an explicit subset of packages/brand. The site and extension do not share an origin or credentials.

Asset Studio: open `http://127.0.0.1:4173/asset-studio/` for browser-local,
unsigned token requests. See the [Asset Studio handbook](../../docs/handbook/11-asset-studio.md)
and optional `python3 apps/site/asset_studio_browser_test.py` browser checks.
