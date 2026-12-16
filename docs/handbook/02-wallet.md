# 02 — Wallet, Chrome and custody

## Windows / Chrome setup

1. Get the source from the **private** TALVA repository. Build and test the
   native wallet from the [Windows instructions](../../apps/wallet-desktop/README.md).
   Do not rely on binaries received from another sender.
2. Create a **new test-only vault**. Record and independently check your
   local application genesis pin. Keep the vault file, backup, and unlock
   input outside the browser and outside source control.
3. Build an installable, unpacked browser directory/ZIP from this exact
   repository revision using `python3 scripts/package_chrome.py`. Extract it
   to a durable local folder. See the SHA-256 beside it.
4. In a disposable Chrome profile open `chrome://extensions`. Use
   **Developer mode → Load unpacked** and select the directory containing
   `manifest.json`. Verify the exact extension ID. Do not load the repository
   root or an unrelated ZIP.
5. In the trusted terminal set `TALVA_GENESIS` to your local application
   genesis hash. Use the developer wallet CLI to register the disposable vault
   on that chain, then start the local companion:
   `node apps/wallet-extension/companion.mjs EXTENSION_ID REGISTERED_VAULT`.
   It listens on numeric loopback only. Keep this terminal open. Pair using the
   short-lived session code displayed in that terminal, inside the extension
   popup only. Do not give the code to a website.
6. Receive/copy your public address or, for a native TLV send, inspect the exact
   destination, amount and fee ceiling in the trusted terminal approval. An
   unknown or interrupted receipt needs reconciliation before any retry.
7. The optional, separate one-time public address share feature uses
   [per-user Windows Native Messaging](../../apps/wallet-extension/README.md).
   It does not authorize transactions and is not required for the wallet session.

[Chrome's Native Messaging documentation](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
describes the origin-bound host manifest and Windows registration. The free
local package does not imply Chrome Web Store review or public availability.

## Trust limits

- A public address can be linked to online activity, even though it is not a
  secret key. Share it only intentionally. Never use an address disclosure as a
  login proof. Browser pages must not instruct the native wallet to sign.
- Check network, exact recipient, units, fees and action type on the trusted
  native confirmation surface before any signing. A website name or copied
  clipboard field is not sufficient.
- The development wallet trusts its pinned local RPC, not an independently
  implemented browser light client. Disconnected, invalid and unavailable
  states are not zero balances. A pending result is not proof of settlement.
- No website, support operator or extension popup needs your unlock password,
  backup material, mnemonic or signing key. Reject prompts that ask for them.
  An unlocked native app and compromised operating system remain threat cases.
- If you see the wrong network, unknown recipient, or interrupted result,
  stop. Use the transaction identifier and trusted local receipts to reconcile
  before attempting a retry.

## Restore and remove

Test a newly created vault with disposable funds: export encrypted backup,
restore to an independent local file, compare the public address, and test a
native approval and a cancellation. Record what you actually checked.
Never overwrite the only backup. The blockchain and the key backup are
different recovery dependencies.

To disconnect the wallet session, stop the foreground companion and clear the
connection in the popup. If you opted into one-time Native Messaging address
sharing, revoke its separate pairing as documented before removing the extension. The public address already disclosed to a page cannot
be taken back. If uninstalling after a test, preserve any intended encrypted
backup independently; removing the extension does not rotate the wallet keys.
