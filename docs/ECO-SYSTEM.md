# TALVA ecosystem

TALVA is the network. Talva (TLV) is its native unit. Neuronix LTD is the
development studio label. TTUSD is disposable test issuance; it is not USDT,
not redeemable, and not a claim about an external issuer.

> **Release boundary:** all current launch instructions are for local,
> valueless development. An owner-authorized public deployment, independent
> audit, signed production artifacts and distributed operators are separate.

[Full project guide](TALVA-GUIDE.md) · [Separate sites and domains](operations/sites.md) · [Historical captures](screenshots/README.md)

## Choose a starting point

| Goal | Product | Start here |
|---|---|---|
| Run the local stack | TALVA Network | [First run](handbook/01-start.md) |
| Install the Chrome wallet | Talva Wallet | [Chrome setup](handbook/02-wallet.md) |
| Use keys, backup and recovery | Talva Wallet Desktop | [Windows setup and current feature status](handbook/13-windows-wallet.md) |
| Browse blocks and network health | TalvaScan | [Network and explorer](handbook/03-network.md) |
| Integrate a native TLV or TTUSD workflow | Talva Pay and SDK | [Integration handbook](handbook/04-integrate.md) |
| Understand vaults and economic policy | TALVA | [Vaults and economics](handbook/05-vaults-economics.md) |
| Plan future terminal and card acceptance | Talva Pay | [Merchant rails design](architecture/merchant-rails.md) |
| Practise spot orders with a disposable paper wallet | TALVA Market | [Market walkthrough](handbook/10-market.md) |
| Build a Web3 frontend or test app-scoped rights | TALVA Web3 | [Web3 developer handbook](handbook/12-web3.md) |
| Plan token issuance and bridge routes | Asset Studio | [Asset Studio handbook](handbook/11-asset-studio.md) |
| Try six devnet product workflows | TALVA | [New devnet features](handbook/09-devnet-features.md) |
| Review controls and release evidence | Owner Console | [Operations](handbook/06-operations.md) |
| Review logo assets and how to apply them | TALVA Brand | [Brand system](brand/README.md) |
| Read scope, tradeoffs and release gates | Repository Handbook | [Engineering status](handbook/07-engineering.md) |

## First session

1. On Linux or WSL, run `make bootstrap` in the repository root, then
   `make devnet-up`. Leave the supervisor running. This is a local network.
2. In another terminal, run `make site-dev`. Open the [local site](http://127.0.0.1:4173/)
   or [TalvaScan](http://127.0.0.1:4173/explorer/).
3. Create a disposable vault before trying the wallet. Keep the password,
   recovery material and signing key out of Chrome.
4. If the node is unreachable, your balance is **unknown**, not zero.
   Wait for a confirmed receipt even for a test transfer.
5. Review the [quick reference](handbook/08-quick-reference.md) and
   [release gates](operations/launch.md). Passing a devnet test does not
   authorize mainnet launch.

## Product boundaries

Public site and TalvaScan use read-only routes. Wallet and developer adapters
are separate from explorer data. The operator console is private and does not
replace company spending or deployment authorities. The repository contains
code; it does not provision customer accounts, collect funds or activate a
public product.
