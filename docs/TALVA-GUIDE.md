# TALVA: project and operator guide

**Scope: private, local, valueless development.** TALVA is an independent
network. Its native asset is Talva (TLV). TTUSD is a testing instrument with
no backing, redemption or affiliation with USDT. Nothing in this guide starts,
signs off on, or announces a public network.

[Quick start](handbook/01-start.md) · [Site map](operations/sites.md) · [Historical screenshots](screenshots/README.md) ·
[Windows wallet](handbook/13-windows-wallet.md) ·
[Ecosystem map](ECO-SYSTEM.md) · [Evidence ledger](verification.md) ·
[Owner handoff](operations/owner-handoff.md) · [Release checklist](operations/launch.md)

## 1. Choose the right checkout

| Use case | Source and evidence |
|---|---|
| Talva Network, TalvaScan, docs, Chrome, private console, Web3, paper market | Use the default branch and follow [current verification](verification.md). Run [separate sites](operations/sites.md) with Node.js 24.24.0. |
| Native Windows wallet | Build the [Talva wallet](../apps/wallet-desktop/README.md) from the same revision as your devnet. [Windows CI](../.github/workflows/windows-wallet.yml) packages the devnet build. The [archived binary](handbook/13-windows-wallet.md#archived-build-only) cannot connect to Talva. |
| Product requirements versus current scope | [Specification](../MASTER_PROMPT.md), [traceability](requirements.md) and [dependency decisions](architecture/dependency-matrix.md). Requirements are not claims of delivery. |

The automatic checks and screenshots belong to their cited revisions. A
screenshot is not a receipt, a performance benchmark or an audit.

## 2. Run the local system

Use a disposable Linux or WSL workspace, GitHub access, Go 1.27.5, Node.js
24.24.0, Python 3 and GNU Make. Add a C++20 compiler and OpenSSL 3.5+ for
native wallet tests. Dependency installation needs registry access.

```sh
git clone https://github.com/talvalab/talva.git talva
cd talva
make doctor
make bootstrap
make devnet-up
```

Leave the supervisor running. In another terminal, run `make devnet-status`
and `make demo`. The first should show height progression across four local
validators. The second is a valueless native PQ transfer and token-issuer
exercise; distinguish accepted submission, included receipt and verified
account changes. New startup is **not** restart of old chain state: the default
devnet command creates a new genesis. Do not expose any loopback service or
reuse a production key.

In a third terminal, run `make site-dev`. Open the [home page](http://127.0.0.1:4173/),
[handbook](http://127.0.0.1:4173/docs/),
[explorer](http://127.0.0.1:4173/explorer/),
[Asset Studio](http://127.0.0.1:4173/asset-studio/) and
[paper market](http://127.0.0.1:4173/market/). A disconnected explorer should say
so; no balance should be interpreted as zero without a verified observation.
The optional [indexer](operations/indexer.md) and
[owner-only console](../services/control-plane/README.md) each have their own
trust configuration. Keep them separate from the public-facing site.

## 3. Architecture and trust boundaries

| Layer | What it does | What it cannot prove or do |
|---|---|---|
| [Chain](../chain/README.md) | CometBFT consensus, Go ABCI application, Geth EVM execution, ML-DSA-65 authorization, staking and fee accounting. | A same-host devnet is not a distributed adversarial test. No Cosmos SDK integration or blanket post-quantum transport guarantee is asserted. |
| [Native custody](handbook/02-wallet.md) | Encrypted local vault, backup and in-person recovery; explicit transaction review. | Browser pages, site, owner console and support staff do not hold recovery material or approve payments. |
| [Chrome extension](../apps/wallet-extension/README.md) | Devnet extension presenting supported requests to a separately installed native companion. | Unpacked installation is not Web Store approval, arbitrary dApp signing or Windows native-messaging acceptance. |
| [Explorer and indexer](operations/indexer.md) | Public network observations and verified configured-source relationships. | A pinned RPC result is not an independently verified proof of finality. |
| [Owner Console](../services/control-plane/README.md) | Access-controlled view of configured local nodes, skew and conflicts, and fee reconciliation from the designated primary. | No privileged spending, private transfer visibility, fleet discovery, control of user balances, or fee summation across replicas. |
| [Site and brand](brand/README.md) | English UI and docs, dark/light modes, black and white with Talva Orange, reusable identity assets. | Brand assets do not establish rights, a signed publisher or network authenticity. |

## 4. User and developer walkthroughs

1. **Wallet and staking.** Choose [native Windows](handbook/13-windows-wallet.md)
   or the [Chrome/native companion](handbook/02-wallet.md) path. Create a
   disposable vault, record and independently verify the devnet identity,
   receive test TLV, review a send, check a confirmed receipt and try
   staking. Backup recovery and transaction cancellation are separate checks.
2. **Issue an asset.** Use [Asset Studio](handbook/11-asset-studio.md) for an
   unsigned deployment plan. Public fixed-supply ERC-20 and governed test
   stablecoin are different models. The source and active runtime, genesis,
   address, precision and issuer policy all matter; symbols alone prove
   nothing. The wallet must not sign an arbitrary typed-in token address.
3. **Build an app.** Start at [Web3](handbook/12-web3.md) for SDK, public
   ERC-721, Talva Pass and static release fingerprinting. A Pass grants one
   guest a narrowly scoped action until a stated height. It is not a blanket
   login, a general browser provider, or on-chain website hosting.
4. **Practise trading.** [Paper Market](handbook/10-market.md) uses a
   disposable paper wallet and synthetic TLV/TTUSD liquidity. Try a limit
   order, immediate-or-cancel, partial fill and cancellation. There are no
   deposits, withdrawals, ordinary wallet signing or real counterparties.
5. **Integrate payment and recovery features.** The
   [integrator guide](handbook/04-integrate.md) covers test issuance and
   settlement; the [vault and economics guide](handbook/05-vaults-economics.md)
   covers delays and inheritance. [Six devnet workflows](handbook/09-devnet-features.md)
   describes Safe Send, Signed Invoice, Recovery Drill, Spend Pass, Split Pay
   and Independent Mode. Check each guide for what ran end to end.
6. **Operate and diagnose.** Use the [operations guide](handbook/06-operations.md)
   for recovery, and [engineering guide](handbook/07-engineering.md) for
   tests and versioned evidence. When a receipt or node state is uncertain,
   inspect the existing transaction identifier before retrying.

## 5. What remains gated

- **Windows:** clean Windows 11 interactive approval, transfer and staking
  acceptance remain distinct from the automated WPF smoke test. No signed
  installer, production updater or public release. Token/NFT signing, private
  transfer, arbitrary dApps, active bridges and live trading are disabled.
- **Privacy and bridges:** a private-issuance policy preflight and an offline
  bridge planner exist. Neither provides a shielded verifier, independent
  finality, asset movement or a public fallback for private requests.
- **Exchange:** real settlement, liquidity and real counterparties are not
  connected. Any future execution needs independent reconciliation and
  user-approved limits, and must stop on ambiguous settlement.
- **Merchant rails:** [POS/card architecture](architecture/merchant-rails.md)
  is design-only. No processor, card network, fiat rail or issuer approved.
- **Network:** independent operators, external security review, genesis
  ceremony, restoration, real load and long-duration tests, and signed
  release artifacts still require evidence. Domestic and international
  benchmarks are not inferred from same-host timing.
- **Treasury:** owner view is observational; payout keys and operations are
  separate. Modelled fees and rewards are assumptions, not guaranteed
  proceeds or a verified claim of being cheaper than another network.

Run `make test`, `make security-check` and `make devnet-smoke` on the exact
checkout. Compare the results with [verification](verification.md) and
[launch gates](launch-gates.json). Never bypass an explicit gate to make a
demonstration look complete.
