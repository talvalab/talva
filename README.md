# Talva Network · TLV

[**Documentation**](docs/README.md) · [**Screenshots**](docs/screenshots/talva/README.md) · [Run locally](docs/handbook/01-start.md) · [Architecture](docs/architecture/system-tour.md) · [SDK tutorial](docs/handbook/21-build-a-client.md) · [Payments](docs/handbook/22-payment-lifecycle.md)

Neuronix LTD develops Talva, a local blockchain for testing payments and digital assets. Follow a TLV transfer from a wallet to a block, read the receipt in TalvaScan and compare the result with a locally verified proof.

**Development network only.** The six websites are public. The blockchain runs on a private devnet with disposable keys and test balances. Never use real funds or keys.

[![Six Talva websites, including the explorer, wallet, payment planner, market and developer tools](docs/screenshots/talva/overview.png)](docs/screenshots/talva/README.md)

## Inside the applications

| Split a test payment | Inspect a paper order |
| --- | --- |
| [![Split 12 TLV between three recipients](docs/screenshots/talva/pay.png)](docs/screenshots/talva/pay.png) | [![Talva paper trading view](docs/screenshots/talva/finance.png)](docs/screenshots/talva/finance.png) |
| [Follow the payment lifecycle](docs/handbook/22-payment-lifecycle.md) | [Understand the order book](docs/handbook/10-market.md) |

| Read the network state | Explore local blocks |
| --- | --- |
| [![Talva local network overview](docs/screenshots/talva/network.png)](docs/screenshots/talva/network.png) | [![Disconnected TalvaScan explorer](docs/screenshots/talva/scan.png)](docs/screenshots/talva/scan.png) |
| [Trace a transfer](docs/architecture/system-tour.md) | [Build a read-only client](docs/handbook/21-build-a-client.md) |

[Mobile wallet screenshot](docs/screenshots/talva/wallet.png) · [Developer library screenshot](docs/screenshots/talva/developers.png) · [All 18 application, desktop and mobile views](docs/screenshots/talva/README.md)

## Where to begin

| Goal | Path through the documentation |
| --- | --- |
| Understand the protocol | [System overview and diagrams](docs/architecture/system-tour.md) → [Node](chain/README.md) → [Talva Proof](docs/handbook/talva-proof.md) |
| Build your first integration | [Local setup](docs/handbook/01-start.md) → [GET-only client](docs/handbook/21-build-a-client.md) → [SDK](packages/sdk/README.md) |
| Review a wallet request | [Mobile companion](apps/wallet-mobile/README.md) → [Browser connector](apps/wallet-extension/README.md) → [Desktop signer](apps/wallet-desktop/README.md) |
| Test merchant payments | [Invoice and receipt](docs/handbook/22-payment-lifecycle.md) → [Split allocation](docs/handbook/split-pay.md) → [Offline state](services/payments/offline.md) |
| Evaluate the release | [Verification log](docs/verification.md) → [Threat model](docs/security/threat-model.md) → [Mainnet readiness](docs/operations/mainnet-readiness.md) |

## Talva websites

| Site | What you can read |
| --- | --- |
| [Talva Network](https://talvachain.com/) | Protocol overview and TLV transfer lifecycle |
| [TalvaScan](https://talvascan.com/) | How to read a transaction receipt |
| [Talva Wallet](https://talvawallet.com/) | Local approval and custody |
| [Talva Pay](https://talvapay.com/) | How to plan a split payment |
| [Talva Finance](https://talvafinance.com/) | Paper trading and order flow |
| [Talva Developers](https://talva.net/) | How to start a private development network |

[Static HTTPS origin](services/web-origin/README.md) · [Website operations on Windows](services/web-origin/owner.md) · [Deployment and recovery](docs/operations/public-information.md)

These six websites are informational. Their [static build and browser checks](apps/public-web/README.md) run separately from the interactive development apps. The pages contain no key entry form, wallet installer or live payment endpoint. Read [mainnet readiness](docs/operations/mainnet-readiness.md) before evaluating the protocol.

## Rehearse the 20 local scenarios

On a prepared Linux or WSL2 checkout, run `make labs-disposable`. The
[walkthrough](docs/handbook/labs.md) describes the tools, isolated accounts,
offline HTML report, simulated components and release limits. Leave the
standard loopback ports free. A passing report does not authorize deployment.

- [Mobile wallet companion](apps/wallet-mobile/README.md) for payment requests and read-only balances
- [Split checkout](docs/handbook/split-pay.md#review-and-pay-in-a-private-browser-session) with a disposable signer
- [Private search previews](docs/operations/seo.md) for the eight proposed sites

## Explore eight local sites

With Node.js 24.24.0 run `npm run sites:dev`. Open [Talva Network](http://127.0.0.1:4173/)
and [TalvaScan](http://127.0.0.1:4174/) independently. The [site directory](docs/operations/sites.md)
also covers Wallet, Market, Guides, Pay, Asset Studio and Pass. No public DNS is required.

Start a fresh `talva-devnet-1` with disposable keys. Previous development wallets, addresses,
signed messages and databases belong to a different network. Keep any backups with their matching software.

## Split payments and work rewards

Open [Talva Pay Split](http://127.0.0.1:4178/split/) with the eight sites running.
Preview up to eight recipients and compare mining costs in GEL. The
[local walkthrough](docs/handbook/split-pay.md) covers a single atomic payout,
proof checks and how to detect a share missing from the submitted round.
Work distributes a fixed test budget. The chain continues to use PoS/BFT.
See [cryptographic upgrade checks](docs/architecture/crypto-agility.md)
for the separate offline key migration exercise.

## Start here

- [Full project and operator guide](docs/TALVA-GUIDE.md)
- TalvaScan in [light](apps/site/preview-en.png) and [dark](apps/site/preview-dark.png) themes · [Historical captures](docs/screenshots/README.md)
- [Windows wallet setup and feature status](docs/handbook/13-windows-wallet.md)
- [Ecosystem documentation](docs/ECO-SYSTEM.md)
- [TALVA Paper Market](docs/handbook/10-market.md)
- [Owner Console · monitoring, access, company controls and recovery](docs/handbook/owner-console.md)
- [Devnet features and private Owner Console](docs/handbook/09-devnet-features.md)
- [Chrome wallet setup](docs/handbook/02-wallet.md) and [brand assets](docs/brand/README.md)
- [Local verification and release boundaries](docs/verification.md)
- [Operator handoff and launch decision](docs/operations/owner-handoff.md)

## Start locally

From a Linux or WSL checkout with Go 1.27.5, Node.js 24.24, Python and GNU Make:

```sh
make bootstrap
make devnet-up
```

Keep the network process open. In separate terminals:

```sh
make demo                          # native PQ proof and TTUSD test workflow
make site-dev                      # http://127.0.0.1:4173 and /explorer/
npm --prefix contracts run demo:vault   # separate opt-in vault exercise
```

After `make site-dev`, open the site at `/`, the local handbook at `/docs/`, or TalvaScan at `/explorer/`. The local paper market is at `/market/`; it does not trade real assets.

```sh
python3 scripts/package_chrome.py  # deterministic Chrome ZIP and checksum
```

The Chrome zip is for **Load unpacked** in a disposable Chrome profile, not a public store install. Follow the wallet handbook for the native companion. Chrome never holds the native signing key.

Run `make test` with OpenSSL 3.5+ development headers and a C++20 compiler. The [native Windows devnet wallet](docs/handbook/13-windows-wallet.md) source is included in this checkout. The pinned Windows CI verifies the build and WPF forms, not a completed transfer through the Windows interface. For the private panel, use the [Owner Console runbook](services/control-plane/README.md); never expose its API through the public site.

## Evidence and limits

- [What passed and what remains](docs/verification.md)
- [Full specification](MASTER_PROMPT.md) and [requirements trace](docs/requirements.md)
- [Local network and operations guide](docs/operations/devnet.md)
- [Vaults and advanced research directions](docs/architecture/innovation-research.md)
- [Threat model](docs/security/threat-model.md) and [production release gates](docs/operations/launch.md)

This development network is not an audited, fully post-quantum network stack: post-quantum transaction and vote signatures do not guarantee post-quantum transport or independent light-client verification. No issuer approval, exchange listing, public deployment, production readiness or performance superiority is claimed. Public launch remains a separate owner decision after the launch gates are satisfied.
