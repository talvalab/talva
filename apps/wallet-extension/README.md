# Talva Wallet • Devnet 0.3.1

Chrome Manifest V3 development preview for one **registered** local account. Receive/copy a checksummed address, refresh TLV balance and height, and request a native-reviewed TLV transfer. English interface with light and dark themes. No mainnet, Web Store distribution, third-party signing API or browser-held vault keys.

Use the Talva extension, companion and native wallet from the same checkout.
The Talva devnet has a new account domain, address prefix and pairing protocol.
Resolve any pending transfer on its original devnet before switching. Revoke
any old Windows pairing with its original `revoke.ps1`, then create a fresh
disposable Talva vault and pair again.

## Automated development payment

For an isolated test, start a fresh private network and build the POSIX
desktop wallet. Set `TALVA_GENESIS` from that initializer. Use a trusted
machine and free port 19463. The test spends two disposable grants and
automatically approves one 0.123 test TLV transfer between its own vaults.
It uses a temporary browser profile, verifies the displayed genesis, declines
the first review and matches the confirmed receipt with the credited balance.
It needs Python Playwright with full Chromium for the browser process.

```sh
python3 apps/wallet-extension/browser_live.py --disposable
```

From WSL2, optionally add `--browser-python /mnt/c/Python313/python.exe`
when Playwright runs on Windows. Adjust the path to the trusted installation.
The operating system must forward the local port to Windows. Keep the
companion on loopback. Do not run two companions at the same time.

## Start a local session

1. Build [Talva Wallet](../wallet-desktop/README.md) with its matching native runtime. Start a private four-validator devnet per the [repository guide](../../README.md). Use Node 24.24.x. The companion expects the node locally at `http://127.0.0.1:18545`. Set `TALVA_GENESIS` in the terminal to the 64 lowercase hex hash printed by **your trusted local initialization**, not one supplied by a website or fetched blindly from status. The companion ignores `TALVA_RPC`; leave it unset for the desktop CLI too.
2. Create and register a disposable vault if needed. A new registration consumes a finite local test grant. Use a private local directory **outside the checkout**, not a cloud-synced folder. Never enter a vault passphrase in Chrome.
3. From the repository root run `python3 scripts/package_chrome.py`. Extract the generated ZIP into a trusted folder. In a disposable Chrome 123+ profile open `chrome://extensions`, turn on Developer mode and **Load unpacked** that folder. Alternatively load `apps/wallet-extension` from your verified checkout. The ZIP is the browser component only; the companion needs the checkout. Pin the extension and record its 32 lowercase letter ID.
4. Run the foreground companion in an interactive terminal. Replace uppercase placeholders. Approve the initial identity inspection by entering the vault passphrase in the native terminal. It does not unlock the account for later signing.

```sh
# From the repository root; first two commands only for a new disposable account.
node apps/wallet-desktop/wallet.ts create /PRIVATE/PATH/test.vault
node apps/wallet-desktop/wallet.ts register /PRIVATE/PATH/test.vault
node apps/wallet-extension/companion.mjs EXTENSION_ID /PRIVATE/PATH/test.vault
```

5. Click the toolbar icon. Compare the ID under **How to pair** with your trusted terminal. Paste the temporary 32-hex **session code**, not a passphrase, into the extension popup only. Select **Connect**. Compare the full receiving address with the terminal before copying. The balance is a snapshot from your local node, not independently verified.
6. Select **Send**, enter a different registered `tlvdev1` address and positive decimal TLV (at most 18 fractional digits, no exponent), then **Review in terminal**. Check the extension ID, network, genesis, full sender and recipient, amount, fee cap, nonce and expiry there. Type `SIGN` only for the exact action you requested, then enter the vault password. Any other response declines. The native process blocks the companion while reviewing. Reopen or refresh the popup **after** the terminal finishes. Closing the popup does not cancel a request. No automatic retry.
7. If a receipt is uncertain, check `node apps/wallet-desktop/wallet.ts receipt TX_ID` using the transaction ID printed in the terminal **before considering a retry**. Unknown status prevents further sends in this session. Never assume a timeout implies failure.
8. To revoke, finish or reject any pending prompt, stop the companion with Ctrl+C, then choose **Forget session**. Forgetting only clears the browser's code; stopping the process invalidates it. Start a fresh process to change accounts or rotate the code. Do not share the code or leave terminal scrollback visible.

## Trust and verification

- Chrome's [host match patterns](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) do not scope our numeric loopback host grant to one port. The popup CSP and client restrict connections to HTTP 127.0.0.1:19463, and the server checks exact Host, extension Origin, method and path. No all-sites permission, web-exposed resources or injected background requests. The optional link below uses activeTab, scripting and nativeMessaging. Storage is Chrome session storage, not sync.
- A random 128-bit session code authenticates request and response HMAC-SHA-256 tags; the code itself is not transmitted. This is **authentication, not encryption**. The companion retains up to 4,096 request nonces per process, then requires restart. A refresh replaces the previous transfer ticket. Tickets expire in two minutes; terminal review has a separate two-minute bound before submission plus the chain height expiry. If timed out, explicitly dismiss the terminal prompt.
- The only spend operation is a single native TLV transfer. No extension-controlled executable, file path, server, chain switch, freeform signature, contract call or site-originated transfer. The companion uses the native desktop binary with inherited terminal input and no shell. The SDK checks the returned signed body and submitted transaction ID; the companion also matches receipt sender, operation, destination and amount. The browser cannot authorize a transfer alone.
- Assumes trusted local installation, terminal, user profile and node. Not a defense against same-user malware, screen capture, stolen pairing code, replaced binaries, dishonest RPC data, process interference or local denial of service. No Windows, installed Chrome, Chrome Web Store or independent security acceptance claimed.
- From the root: `node --test apps/wallet-extension/wallet.test.mjs` and `python3 scripts/package_chrome.py --check`. For the real POSIX terminal integration only, run `python3 apps/wallet-extension/terminal_live.py` with a fresh disposable devnet and its trusted `TALVA_GENESIS`. This consumes two grants, verifies decline, then checks a signed 0.123 TLV transfer, receipt and exact balance increase. It simulates the extension HTTP client; it does not launch Chrome.
- Optional offline UI regression: run `python3 apps/wallet-extension/popup_smoke.py` with Playwright and Chromium installed (or set `CHROMIUM_PATH`). It checks both themes and the transfer review and unknown-receipt states at 320 and 368 pixels. These are fixtures, not proof of signing or installed extension support.
- Before distribution, manually validate load/reload, local access permissions, wrong code, wrong pin, missing node, expired ticket, cancellation, popup close/reopen, both themes, clipboard and the independent Windows pairing. Do not disable Chrome security controls to work around a failure.

## Optional Windows public-address link (separate pairing)

One-shot, **public address only**, not a signer or proof of ownership. No background dApp request API; an explicit toolbar click and separate Windows Yes/No prompt are required per disclosure. No vault, signing channel, account permission cache or network switching. This mode can disclose the paired public address when the wallet is locked: possession of the address is not authority. No Windows browser validation yet.

1. Build the native host per ../wallet-desktop. Keep the trusted OpenSSL runtime accessible to the host when started by Chrome. Use a user-only local directory and verify no untrusted DLLs are present.
2. Inspect the unpacked manifest and scripts. In a disposable Chrome profile load this folder as an unpacked extension. Record its 32-letter ID. Read the **public** 64-hex ID from the first line of the native binary’s inspect command (not the JS receive command).
3. From this directory, run `.\register.ps1 -ExtensionId <chrome-id> -AccountId <public-id>`. This creates a per-user Chrome NativeMessagingHosts entry and a public pairing under LOCALAPPDATA/TalvaDevLink. No keys or passwords. Pair again to change accounts. Close pending dialogs before changing or revoking pairing.
4. In ../../packages/connector run `python -m http.server 8787 --bind 127.0.0.1`. Open http://127.0.0.1:8787/example.html and click Listen. Use the extension on that tab. Confirm the exact origin and public address in the Windows dialog. Reject any unexpected prompt. Credentials embedded in URLs are refused. Check cancellation, tab navigation, expiry, missing host and wrong extension ID before relying on it.
5. Run `.\revoke.ps1` and remove the extension to disconnect. Already disclosed data cannot be recalled. Random challenge markers remain for replay rejection. They can be removed after unpairing and waiting for expiry (60 seconds).

Chrome supplies the extension origin to the native host; the installed extension is trusted to derive the top-level website origin. The host accepts only the bounded connect frame, checks pairing, expiry, exclusive challenge creation, and prompts before releasing an address. The extension rechecks the same tab, document and origin. No protection against local same-user compromise or a replaced extension. Browser page data can be forged by same-origin scripts. Never infer authentication from a postMessage.

### Interrupted submission

The foreground companion saves a local `.pending-transfer.json` sidecar beside the vault
before submitting. It contains public transaction intent metadata, not a signature or key;
keep the directory private. Keep the sidecar with that vault on the same device. After
restart, refresh and wait for an exact matching receipt from the pinned local node.
Both live and restarted sessions check the receipt against the signed expiry and
a fresh pinned head, as well as the exact transfer, payer, intrinsic gas and fee.
An older sidecar without expiry and gas requires manual reconciliation before upgrading;
do not invent missing fields. A missing/mismatched receipt blocks new sends, even after expiry. It is not permission
to retry or delete the sidecar. Do not run another copy of the vault to work around it.
Lost or corrupt files require operator reconciliation with the local chain; this does
not coordinate clones of a vault or establish independent light-client finality.
The browser ZIP contains only the popup and browser runtime. Use the companion from the matching checkout.
