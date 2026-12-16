# 01 — First local run

**Inputs:** Linux or WSL, Go 1.27.5, Node.js 24.24.0, Python 3, GNU Make
and Git. For the native signer tests use
a C++20 compiler and OpenSSL 3.5+ with ML-DSA. Do not use production keys.

```sh
git clone https://github.com/talvalab/talva.git talva
cd talva
make doctor
make bootstrap
make devnet-up
```

Two important details:

- The supervisor is foreground. Keep that terminal open. Its output should list
  four validator heights. If ports are occupied, it stops instead of touching
  the other programs.
- The application RPC is `http://127.0.0.1:18545`; the separate consensus RPC
  is `http://127.0.0.1:26657`. The other three local nodes have separate
  directories, identities and ports. Never forward these RPCs to the Internet.

In separate terminals:

```sh
make devnet-status
make site-dev
```

Open the local site at `http://127.0.0.1:4173/`, the docs at `/docs/`
and TalvaScan at `/explorer/`. Then run `make demo` if you want the native
transfer, replay-rejection and Solidity issuer proof workflow. It spends only
new local development coins. The separate vault demonstration is
`npm --prefix contracts run demo:vault`.

To stop the foreground session use Ctrl+C or
`python3 scripts/devnet.py down`. Logs, development keys, and generated state
stay in a private local directory and must not be committed. A new standard
startup creates a new genesis. Previous addresses only regain their previous
balances when connected to their original state; a restored key is not a
restored blockchain.

## Troubleshooting

| Symptom | First check |
|---|---|
| Wrong Go binary | `go version`, then use the actual Go toolchain version in `chain/go.mod`. |
| Old browser still displays a previous status | Check the port for the active run and hard-reload the local page. |
| Scanner will not accept genesis | Do not confuse the application genesis pin with the sorted consensus-RPC genesis digest. |
| Device cannot connect from Windows | The wallet needs its own intended loopback endpoint; verify localhost access to the WSL node without opening a public interface. |
| Nothing appears in GitHub Actions | Select the precise commit and push/manual event. Local tests and GitHub tests are separate records. |

See [developer workflow](../operations/devnet.md) and [evidence](../verification.md).
