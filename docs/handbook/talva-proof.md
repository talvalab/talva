# Talva Proof on a disposable development network

Talva Proof checks whether one signed transaction was included in a block on your local `talva-devnet-1`. Give it the sender's transaction ID, the block height and a genesis file and digest from your own initializer. It produces a JSON report and can save a bundle for independent offline verification.

**An included transaction can revert.** This tool cannot prove the result of a transfer, a receipt, a balance, a state root's contents or the success of a contract call. Reports always carry `"executionVerified":false` and `"stateVerified":false`.

## Prepare the verifier

Use Bash in a private Linux or WSL checkout with the project's pinned toolchain and dependencies. From the repository root run the following commands. The tests generate disposable keys and synthetic blocks and use loopback HTTP only.

```bash
(
  set -e
  cd chain
  go test -mod=readonly -count=1 ./cmd/talva-proof
  go vet -mod=readonly ./cmd/talva-proof
  go build -mod=readonly -o .build/talva-proof ./cmd/talva-proof
)
```

Follow the [devnet guide](../operations/devnet.md) to start a fresh private network with `make devnet-up` in a separate terminal. Keep its directory and the 64 lowercase hexadecimal characters printed by your own initializer beside `talva-devnet-1`. This digest covers the **exact file bytes**. The RPC genesis encoding has a different digest. Never accept a replacement trust pin from a node, proof bundle, payment request or block explorer.

Run the following in the original Bash shell. Continue only after `sha256sum` reports `OK`.

```bash
read -r -p 'Devnet directory > ' DEVNET
read -r -p 'Initializer digest > ' TALVA_GENESIS
GENESIS_FILE="$DEVNET/node0/config/genesis.json"
printf '%s  %s\n' "$TALVA_GENESIS" "$GENESIS_FILE" | sha256sum -c -
```

## Collect a real local proof

If you already have a transaction, use its exact lowercase ID without `0x` and its block height. Otherwise this optional example registers two disposable accounts and sends 0.25 test TLV using the default four local application ports. It also checks that the nodes reject an incompatible signature and a replay. For the example, copy `txId` and `height` from its output.

```bash
export TALVA_GENESIS
node scripts/live-proof.mjs
```

Wait for at least one successor block. The collector requires CometBFT to return a canonical commit for the selected height. It only issues read requests to `127.0.0.1`. It ignores environment proxies and refuses redirects. The default CometBFT port is 26657. For a manually offset network add its offset to 26657 and use the result as `--port`.

```bash
read -r -p 'Transaction ID > ' TX
read -r -p 'Transaction block height > ' HEIGHT
umask 077
PROOF_DIR=$(mktemp -d)
VERIFY=(./chain/.build/talva-proof --genesis "$GENESIS_FILE" --pin "$TALVA_GENESIS" --height "$HEIGHT" --tx "$TX")
"${VERIFY[@]}" --port 26657 --out "$PROOF_DIR/inclusion.json"
```

The report includes the block and data hashes, zero-based transaction index, transaction count and signed and total voting power at the target block. A valid report has `"included":true`. A failed check exits nonzero. The optional `--out` argument writes a new private file and refuses to overwrite existing files. The bundle contains the selected signed transaction, sibling transaction digests, headers and validator signatures. Keep it private. Never share the validator home or copy signing keys.

## Verify offline

Keep the original genesis file, your independently recorded digest, the expected transaction ID and height available. The following command works in the same shell after the nodes stop while the trusted file is still present. Offline mode makes no RPC calls. Preserve the original bundle bytes, including JSON field order.

```bash
"${VERIFY[@]}" --in "$PROOF_DIR/inclusion.json"
```

## Trust model and limits

* The verifier supports the first 256 blocks of the four-validator initializer, with 1,000 units of voting power per ML-DSA-65 key. It checks the application and consensus validator identities against each other. Every header from height 1 through the target must link to its predecessor and the preceding commit, starting with the genesis time. Both validator hashes must match the pinned static set throughout. Changes to membership or voting power stop verification, including a new set announced in the target header.
* CometBFT checks every present precommit signature, signer position and block ID. More than two thirds of voting power must commit each block. Three of these four validators suffice. The verifier does not establish freshness, detect a conflicting quorum on another fork or protect against compromise of the trusted validators. The online canonical flag is a collection prerequisite. The offline proof ends at the target commit.
* The verifier recomputes the SHA-256 ID of the exact signed Talva wire bytes. It checks the sender's domain, account identity and ML-DSA-65 signature, rebuilds the transaction data root and checks the CometBFT Merkle path and position against the signed header. The collector supports at most 16 transactions per block, 128,000 bytes per envelope and an 8 MiB bundle.
* It does not evaluate sponsorship, account nonces, fees, contracts or chain state. It performs no validator rotation, remote light-client synchronization or settlement authorization. Restrict it to disposable local tests.
