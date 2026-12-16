# Network stack decision · development checkpoint · 2026-12-12

The requested combined Cosmos SDK + Cosmos EVM + CometBFT stack is **not demonstrated** by matching product names or by replacing modules blindly. This checkpoint exercises a narrower route: CometBFT ABCI plus upstream Geth execution. It does not import SDK bank/staking or Cosmos EVM, use conventional Ethereum accounts to authorize, or assert production compatibility.

## Directly inspected upstream tag metadata and module constraints

| Component | Source and revision | Decision |
| --- | --- | --- |
| Cosmos EVM v0.7.5 | [go.mod](https://github.com/cosmos/evm/blob/2ea3b9183b6b64956bc0d4e0de9b516664f03b06/go.mod) | Go 1.25.9; SDK v0.54.3, CometBFT v0.39.3, Geth v1.16.8 with Cosmos fork replacement v1.17.2-cosmos-0. Not the same consensus/SDK family. |
| Cosmos SDK v0.55.2 | [go.mod](https://github.com/cosmos/cosmos-sdk/blob/c65ac3c00905ba049e292a9a1e3370b931c4c5d0/go.mod) | Go 1.26.11; CometBFT v0.40.0 and CIRCL v1.6.3. A candidate for separate integration, not a tested pairing with EVM v0.7.5. |
| CometBFT v0.40.1 | [tag source](https://github.com/cometbft/cometbft/tree/22a34944f1b94d090d8a485433716cea8029a596) | Apache-2.0, validator ML-DSA-65 via CIRCL. Initial 0.40.0 pin superseded after [upstream security advisory](https://github.com/cometbft/cometbft/security/advisories/GHSA-xhmq-g59g-c4cv). Its [version fallback](https://github.com/cometbft/cometbft/blob/22a34944f1b94d090d8a485433716cea8029a596/version/version.go) still says 0.39.0. Confirm build metadata with go version -m, not the status banner. |
| Geth v1.17.11 | [tag source](https://github.com/ethereum/go-ethereum/tree/8f1cb1550562e2066276b9b815af025758e03926) | LGPL-3.0 library code; execution and in-memory state only. No Geth executable or blockchain service. Review relinking, redistribution and notices before any binary release. |
| CIRCL v1.6.3 | [ML-DSA-65](https://github.com/cloudflare/circl/tree/v1.6.3/sign/mldsa/mldsa65) | BSD-3-Clause; used by CometBFT. No hand-written cryptography. Provider usage does not establish module certification. |

The actual Go lock is [go.mod](../../chain/go.mod) + [go.sum](../../chain/go.sum). Toolchain: Go 1.27.5, Linux amd64 archive SHA-256 174b28eaedab04ef98bf14ee72d24122d14f66fcde618c76028b61d9f88fff91 from the [Go distribution](https://go.dev/dl/). Check the tracked tree with go mod verify, go test -count=1 ./..., go vet ./... and go build -mod=readonly from chain. Check upstream advisory feeds and the compiled application again before use. Pinned hashes establish identity, not security.

## Security scope

Official recent GitHub advisory metadata was sampled for CometBFT, SDK, Cosmos EVM, Geth and CIRCL. That is not a transitive or exhaustive audit. The first binary scan found issues in Pion DTLS, x/net and gRPC. The DTLS path ran through CometBFT node → optional lp2p → libp2p WebRTC, **not** the Geth engine. Runtime uses the default legacy Comet transport, not the optional libp2p host. Dependency inclusion is still relevant to release review. The first patch set pins Pion DTLS v3.1.14, x/net v0.64.0 and gRPC v1.83.2. See the final module lock and [verification notes](../verification.md) for the actual release candidate, not earlier scan results.

## Evidence and open gates

The initial four-process integration reached height 17 with equal state commitments on all four APIs after registrations, an exact 0.25 development TLV transfer, delegation, claim and undelegation. A clean restart preserved the height-10 receipt and a new transfer completed at height 30. This was a local pre-patch run, not evidence of WAN resilience or a final binary guarantee. A fresh genesis is mandatory for incompatible dev profiles. See the [node guide](../../chain/README.md) for current behavior and limits.

A future SDK integration must independently reproduce this wire codec, rejection of all classical authority paths, PQ validator creation and rotation, proposal filters, state-root replay, asset conservation, fee/revert accounting, authorization precompiles and power updates. It must review genesis and state compatibility, upstream licensing, security advisories, dependency replacements and deployment operations before activation. No public activation, bridge or production credential generation is part of this decision.

The final network dependency adjustment upgrades go-libp2p v0.47.0 → v0.52.0 to remove the old unversioned pion/stun → DTLS v2 path. The new dependency graph uses pion/stun/v3 and DTLS v3.1.14. This changes dependencies of optional networking code; it does not enable WebRTC, switch transport, or change ML-DSA parameters. Confirm with go list -deps ./cmd/talvad and go version -m on the actual binary.
