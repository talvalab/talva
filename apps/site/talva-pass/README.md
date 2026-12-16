# Talva Pass reference app

This optional English-only demo separates ownership of a valueless public
collectible from a temporary right to enter one reference tournament. It is
not a wallet extension, arbitrary dApp signing, user login, a production
admission system, or confidential NFT. Nothing is deployed by the static site.

From the repository root, after `make bootstrap` and `make build`, start a
**disposable** loopback devnet and retain its genesis pin separately. In an
interactive terminal run:

```sh
TALVA_RPC=http://127.0.0.1:18545 node apps/site/talva-pass/run.mjs TRUSTED_GENESIS 4188
```

1. Verify the printed genesis and numeric loopback origin. Type
   `APPROVE SETUP` to create three throwaway ML-DSA-65 accounts, deploy the
   reference collection, issue one item to its owner, and grant the guest one
   limited tournament-entry role. An ordinary website must not do this setup.
2. Open the printed link. **Issue challenge**, then paste the public challenge
   into the same terminal. Inspect the contract, item, guest, origin, action,
   expiry and fee ceiling. Type `APPROVE USE` only if the exact request matches.
   Otherwise press Enter; no use transaction is signed.
3. Paste the mined receipt ID in **Verify entry**. The reference server checks
   the exact status, contract, sender, grant expiry, event fields, pinned
   runtime bytes and one live challenge against its selected local node. It
   consumes a valid challenge, so replaying the same proof fails. This is a
   single ephemeral local station: a new challenge replaces the prior one.
   No account login, production origin identity or independent chain proof is
   inferred. This app records no benefit other than displaying acceptance.
4. Type `EXIT` to close the local server and discard the wallet keys. Never
   import an existing wallet, paste a secret or use a real-funded network.

The verifier is same-origin and numeric loopback only. It exposes no method
to choose an RPC, obtain keys, sign a payload, or submit a transaction. Only
the interactive terminal can sign its specific reference contract operations.
The normal Chrome and native wallet remain distinct from this runner. Static
deployment has no live verifier, and installed Chrome or a generic connection
to third-party Web3 apps was not tested here.

Checks:

```sh
node --test apps/site/talva-pass/api.test.mjs
CHROMIUM_PATH=/path/to/chromium python3 apps/site/talva-pass/browser_smoke.py
```

The optional browser smoke requires Python Playwright and Pexpect. By default,
it starts and stops four isolated disposable validators. To join a separately
started **disposable loopback** cohort, set both `TALVA_WEB3_APP_GENESIS` (verified
pin) and `TALVA_WEB3_APP_RPC` (numeric loopback origin). The browser's receipt
verifier queries only the configured local node even in a four-node test.
