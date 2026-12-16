# Disposable native payment and TalvaScan test

The opt-in Linux or WSL test creates two throwaway vaults and registers both against a pinned four-validator Talva development network. It tests the real POSIX approval prompts and the TalvaScan HTTP gateway. It accepts no existing vault, passphrase or spending key.

## Run locally

Use a private disposable checkout. Follow the [devnet guide](../../../docs/operations/devnet.md) to install the locked dependencies, build the node and run four validators. Build the [native wallet](../README.md) with a C++20 compiler and OpenSSL 3.5 or newer. Keep all endpoints on loopback. From the repository root in another terminal, run the following commands.

```bash
bash apps/wallet-desktop/build.sh
read -r -p 'Trusted devnet initializer digest > ' TALVA_GENESIS
export TALVA_GENESIS
export TALVA_RPC=http://127.0.0.1:18545
python3 apps/wallet-desktop/tests/devnet_pay.py --disposable
```

Pin the digest from the local initializer or the matching genesis file, independently of the node API. When using a port offset, specify the first validator's offset application port in `TALVA_RPC`. The test derives the other three application API ports and the first CometBFT RPC port from it. The read-only TalvaScan gateway binds an ephemeral local port. The ordered CometBFT genesis fingerprint is distinct from the application genesis hash.

## What passes

1. The native wallet reviews each action, sender, nonce, genesis and fee ceiling. A cancellation emits no payment and leaves both observed accounts unchanged.
2. After explicit simulated terminal acceptance the native wallet sends 0.123 test TLV. This consumes one sender nonce and charges the actual execution fee.
3. A [second transfer](../../../services/payments/offline.md) uses a cached snapshot. The native signer approves 0.125000000000000001 test TLV with the RPC environment disabled. The receiving CLI verifies it, stores a pending record, rejects duplicate insertion and reports no online settlement. The test re-enables access, checks the receipt is absent and submits the exact reviewed transaction ID once.
4. Both payments must appear in the TalvaScan receipt, block and account API responses. The test obtains the original wire from the local CometBFT block and verifies that submitting it again returns HTTP 400. All four application APIs must agree on debit, credit, fees, receipt and nonce changes after advancing.

Registration costs are separate. The test closes its temporary scan server, removes its temporary vaults and leaves the local devnet running under its original supervisor. The CLI retains a public transfer ID and nonce reservation in the checkout's private SQLite journal. Preserve this journal until retiring that disposable network.

The test covers one POSIX terminal and cohosted processes, with generated test passwords. It does not exercise Windows dialogs, a browser UI, hardware isolation, an actual loss of connectivity, independent validator operators or cryptographic verification of finality. Never use this procedure with production funds.
