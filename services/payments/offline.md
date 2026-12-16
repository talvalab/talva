# Offline TLV on a disposable devnet

Use Node.js 24.24 from the repository root. No live money, public endpoint, wallet key import or background retry. The device preparing a snapshot and the recipient reconnecting later use the existing SDK with a pinned loopback node. Preparing the signing body and checking a transferred signature require no RPC.

## Quick demos

```sh
node services/payments/offline-cli.mjs demo
node --test services/payments/*.test.mjs
```

The disconnected demo creates two disposable identities and synthetic account context, signs with ML-DSA-65, verifies the exact wire and detects a second copy in memory. It ends at `signed-unsettled`.

For an actual local transfer start [four disposable validators](../../docs/operations/devnet.md). In another terminal pin the genesis digest from your own trusted initializer. The following demo spends two devnet registration grants, signs with a disposable in-memory key and sends 0.125000000000000001 test TLV once. It checks the sender's debit, nonce and recipient's credit and matches the receipt on all four cohosted APIs. The signing function has no RPC client. The surrounding process remains connected.

```bash
read -r -p 'Trusted talva-devnet-1 genesis digest > ' TALVA_GENESIS
export TALVA_GENESIS
export TALVA_RPC=http://127.0.0.1:18545
node services/payments/offline-cli.mjs live-demo
```

## Transfer a file across disconnected devices

For this Linux terminal example, use a fresh test-only [native wallet](../../apps/wallet-desktop/README.md) and two registered devnet accounts. Use a private directory on each device, outside any shared folder. Set `TALVA_GENESIS` from the trusted initializer as above. Independently establish `SENDER`, `RECIPIENT` and `TLV` with the intended counterparty. Use full checksummed tlvdev1 addresses and decimal TLV values. Do not source these values from a received file.

1. Online, the payer captures an account snapshot. Keep it private. It includes balance and nonce. The snapshot is unsigned and reserves no funds. Its expiry is 900 blocks above the observed head.

```bash
umask 077
RUN=$(mktemp -d)
node services/payments/offline-cli.mjs snapshot "$SENDER" "$RUN/context.json"
```

2. Disconnect. Set `VAULT` to the disposable registered sender's native vault. Build the exact signing body. Review the native screen including network, addresses, amount, nonce, gas and expiry. Approve only the intended transaction. The terminal signer receives its passphrase directly. Transfer only the resulting signed file privately to the intended receiver. Anyone holding it can try to submit it while valid.

```bash
node services/payments/offline-cli.mjs body "$RUN/context.json" "$SENDER" "$RECIPIENT" "$TLV" "$RUN/body.json"
apps/wallet-desktop/.build/talva-wallet approve "$VAULT" "$TALVA_GENESIS" "$(cat "$RUN/body.json")" > "$RUN/transfer.json"
node services/payments/offline-cli.mjs inspect "$RUN/transfer.json" "$SENDER" "$RECIPIENT" "$TLV"
```

3. The receiver sets `FILE` to the signed file. Offline inspection is read-only. Receive records the first verified transaction ID for a genesis, payer and nonce. A repeat returns `recordedNow=false`. A conflicting signature or payment for that slot fails. The verification does not establish a valid current balance or protect against another recipient receiving a competing transfer.

```bash
node services/payments/offline-cli.mjs inspect "$FILE" "$SENDER" "$RECIPIENT" "$TLV"
node services/payments/offline-cli.mjs receive "$FILE" "$SENDER" "$RECIPIENT" "$TLV"
```

4. Reconnect. Check status first. Only if the result is `unconfirmed`, the exact file was recorded and no prior submission was attempted, explicitly authorize one submission with the reviewed transaction ID.

```bash
node services/payments/offline-cli.mjs status "$FILE" "$SENDER" "$RECIPIENT" "$TLV"
```

```bash
read -r -p 'Reviewed transaction ID > ' CHECKED_ID
node services/payments/offline-cli.mjs submit "$FILE" "$SENDER" "$RECIPIENT" "$TLV" "$CHECKED_ID"
```

## Settlement limits

The only positive online result is `node-observed`, an exact matching success receipt from the trusted local node. This does not establish independently verified finality. The transfer has no invoice ID. Do not automatically credit an order based solely on a file, a signature, an acknowledgement or repeated receipt observations.

The commands `status` and `submit` exit with code 2 on unresolved results. An expired transfer, changed nonce, missing receipt or lost response requires manual reconciliation by the original transaction ID. A late lookup can still find an earlier, timely receipt. Preserve the original file and run only `status` if uncertain. Do not issue a replacement or retry after a lost acknowledgement.

The CLI uses SQLite in `.local/offline-pay/journal.sqlite`. Protect the whole checkout and its private files. The irreversible per-ID attempt marker is committed before submitting. Even a crash before the first broadcast can leave a reservation. Deleting, copying or restoring an older journal breaks these guarantees. Separate journals do not coordinate. The journal stores the genesis digest, public sender address, nonce, transaction ID and attempt flag. It stores no private key or signed envelope.
