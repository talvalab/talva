# Single-host development network

Prerequisites: Linux shell, Go 1.27.5, Node.js 24.24.0, Python 3.12, GNU Make. Install OpenSSL 3.5 or later and a C++20 compiler for native wallet tests. The Go module and contracts npm inputs are pinned in their respective manifests/lockfiles. There is no dependency on another Talva project or a remote signing service.

```sh
make doctor
make bootstrap
make test
make devnet-up
```

Keep `make devnet-up` running. In a second terminal:

```sh
make devnet-status
make demo
node scripts/live-proof.mjs
TALVA_SAMPLE_COUNT=10 make bench
make site-dev
```

The network is confined to the numeric loopback ports below. The supervisor refuses all occupied ports rather than replacing unrelated services. Each validator gets a new private data directory and key. Stop the foreground process with Ctrl+C, or run `python3 scripts/devnet.py down` from another terminal. Local data remains for inspection; it is excluded from Git.

| Validator | Application API | CometBFT RPC | P2P |
|---|---:|---:|---:|
| 0 | 18545 | 26657 | 26656 |
| 1 | 18555 | 26667 | 26666 |
| 2 | 18565 | 26677 | 26676 |
| 3 | 18575 | 26687 | 26686 |

Do not forward these endpoints, connect a real wallet, change production infrastructure, or send real assets. Use installed versions from the dependency matrix. Check [verification](../verification.md) for actual coverage; this is not the full 22-step acceptance demonstration.
