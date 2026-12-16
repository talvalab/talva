# Talva Wallet mobile companion

This read-only web app prepares and checks payment requests for `talva-devnet-1`, chain `771811`. Use public test data only. It has no signing, seed recovery, submission or offline settlement capability.

## Local use

Use Node 24.24 with the existing dependencies from `contracts/package-lock.json`. If the dependencies are missing, install them with `npm --prefix contracts ci --ignore-scripts`. The server packages the pinned QR encoder locally. No CDN or remote app service is needed.

Run from the repository root.

```sh
node apps/wallet-mobile/server.mjs
```

Open [the dedicated loopback origin](http://127.0.0.1:4198/). Set `TALVA_MOBILE_PORT` to change the port. Wait for **Offline tools ready**. Supported browsers offer **Install app** or **Add to Home Screen**. Keep this origin dedicated to the companion since its service worker owns the root scope. Close old tabs and reopen after updates. Clear site data to remove the cached shell.

- **Receive** checks the public address and a positive decimal amount up to 18 places. **Use example** fills a synthetic address and 1.25 test TLV. Never pay the example.
- **Check URI** accepts the exact native form `talva:<tlvdev1 address>?atlv=<integer>`. It works offline alongside Receive. A checksum alone cannot verify ownership, registration, the intended genesis or settlement. Confirm the network and recipient separately.
- **Balance** is disabled by default. To enable it, set `TALVA_GENESIS` to the 64 lowercase hex digits from your disposable devnet initializer before starting the server. Set `TALVA_RPC` only if its HTTP port differs from `http://127.0.0.1:18545`. Only numeric IPv4 loopback is accepted. Enter the trusted hash again with a registered address in the app. The adapter verifies network, chain, genesis and account identity. The displayed height comes from the subsequent status check. A single node observation cannot establish finality.

Only the public shell is cached. Inputs and results stay in memory until cleared or the page exits. The app never stores balances, addresses or requests in browser storage. A manual copy places the URI on the system clipboard. Balance checks send public details to the local adapter and may appear in local node logs.

## Verification and limits

```sh
node --test apps/wallet-mobile/model.test.mjs
python apps/wallet-mobile/browser_test.py --capture
```

The browser test requires Python Playwright with local Chromium. Optionally set `CHROMIUM_PATH` to its executable. The capture flag saves synthetic screenshots under `.build/`. Tests cover a simulated local RPC, Chromium installability checks, responsive touch layouts, the QR matrix, offline reload and cache contents.

This is a PWA for modern browsers, including those on Android and HyperOS. Physical phones resolve loopback to the phone itself. Distribution to other devices needs a separately reviewed HTTPS origin and an appropriate read-only service for online lookup. Keep this helper and devnet RPC private. Native packaging, installation on hardware, device QR scanning and public distribution remain unverified.
