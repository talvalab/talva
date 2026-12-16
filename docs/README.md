# Talva documentation

Talva is a development network for payments and digital assets. Neuronix LTD develops the software. TLV is the native unit. All runnable examples here use disposable data. The public websites explain the software. A visitor can explore the examples without submitting a transaction or creating an account.

[Repository home](../README.md) · [Screenshots](screenshots/talva/README.md) · [Verification log](verification.md) · [Release status](operations/mainnet-readiness.md)

## Choose your first task

| I want to… | Start here | What to check |
| --- | --- | --- |
| See the products without installing anything | [Visual guide](screenshots/talva/README.md) | Compare a public example and the corresponding development interface. |
| Start a local chain | [First local run](handbook/01-start.md) | Check the chain identity and local validator status before using test funds. |
| Understand a transfer | [Architecture and sequence diagrams](architecture/system-tour.md) | Distinguish admission, block inclusion, execution and independent verification. |
| Read a balance from code | [Build a read-only client](handbook/21-build-a-client.md) | Compare the genesis from local initialization and the identity reported by the endpoint. |
| Split a payment or handle an offline request | [Payment lifecycle](handbook/22-payment-lifecycle.md) | Reconcile recipients, amounts, a single execution result and the separate fee. |
| Review what works today | [Capability guide](handbook/09-devnet-features.md) and [evidence](verification.md) | Check the platform, command, observed result and limitations for the exact workflow. |

## Three ways to explore

### 1. Use the public examples

Start with the [network](https://talvachain.com/#example) and review the three stages of the same 12 test TLV payment. In [TalvaScan](https://talvascan.com/#example), select **Reverted** and then **Pending**. A reverted payment has an execution outcome. A pending request still lacks a receipt.

In [Wallet](https://talvawallet.com/#example), compare the original invoice with the two altered requests. In [Pay](https://talvapay.com/#example), select three recipients. The preview allocates 6, 3.6 and 2.4 test TLV. The three values sum to 12 before the fee. No public form collects wallet material.

The [paper order book](https://talvafinance.com/#example) uses a separate, fixed dataset. At a 1.02 TTUSD limit it fills four units and leaves six open. At 1.05 it fills four at 1.02 and six at 1.05. The simulated cost is 10.38 TTUSD before fees. TTUSD has no redemption claim. These figures have no relationship to a live market.

### 2. Inspect the software locally

Use a fresh checkout on Linux or WSL2. [Prerequisites and setup](handbook/01-start.md) cover the toolchain. From the repository root, the following commands check the SDK and render the six static sites. Choose a new output directory for each build.

```sh
node --version
node packages/sdk/test.ts
node apps/public-web/build.mjs .local/first-web-build
```

The SDK test uses local data. The build writes a separate directory for each hostname. Each directory includes a home page, a guide, a product capture, the brand assets and the crawler files. See [building and reviewing the websites](../apps/public-web/README.md) for browser checks. To inspect the local application interfaces separately, use the [eight-site directory](operations/sites.md).

### 3. Run a disposable development network

Read [network operations](operations/devnet.md) and [the local launch guide](TALVA-GUIDE.md). Start with empty state. Save the application genesis fingerprint from the initializer. Keep the listeners on loopback and open the [read-only client tutorial](handbook/21-build-a-client.md) before attempting a transfer.

When you are ready for the [transfer exercise](architecture/system-tour.md), record the transaction identifier, outcome, actual fee and receiving account. Compare the change in balance with the original request. Use [Talva Proof](handbook/talva-proof.md) to see which facts can be established independently. An isolated network on a single machine cannot establish public validator independence.

## Reference library

### Protocol and developer tools

| Document | Scope |
| --- | --- |
| [Network handbook](handbook/03-network.md) · [Node source](../chain/README.md) | Local initialization, validator lifecycle and application state |
| [Integration handbook](handbook/04-integrate.md) · [SDK](../packages/sdk/README.md) | Client operations, transaction representation and error handling |
| [Indexer operations](operations/indexer.md) · [Explorer](../apps/explorer/README.md) | Local observations, stored history and reading account data |
| [Crypto agility](architecture/crypto-agility.md) | Signature scheme changes, compatibility boundaries and migration rehearsals |
| [Engineering notes](handbook/07-engineering.md) · [Quick reference](handbook/08-quick-reference.md) | Code navigation, checks and commonly used commands |

### Signing, merchants and payments

| Document | Scope |
| --- | --- |
| [Wallet handbook](handbook/02-wallet.md) · [Windows guide](handbook/13-windows-wallet.md) | Disposable vaults, backup and review workflow |
| [Desktop signer](../apps/wallet-desktop/README.md) · [Browser extension](../apps/wallet-extension/README.md) · [Mobile companion](../apps/wallet-mobile/README.md) | Separate responsibilities for signing, browser requests and read-only tools |
| [Split payments](handbook/split-pay.md) · [Merchant library](../services/payments/README.md) | Allocation, invoice checks and local settlement evidence |
| [Offline payments](../services/payments/offline.md) | What the recipient can verify before reconnecting and what remains unsettled |
| [Web3 integration](handbook/12-web3.md) · [Paymaster](../services/paymaster/README.md) | Request review, identity and sponsorship boundaries |

### Economics and application experiments

| Document | Scope |
| --- | --- |
| [Economics](../economics/README.md) · [Vaults](handbook/05-vaults-economics.md) | Supply model, allocation and simulated scenarios |
| [Earn](handbook/earn.md) · [Work rounds](handbook/work-round.md) | Staking and separately budgeted work rewards. A work submission confers no consensus voting rights. |
| [Market](handbook/10-market.md) · [Asset Studio](handbook/11-asset-studio.md) | Paper orders, test assets and issuer controls |
| [Contract catalogue](../contracts/README.md) · [Vault contracts](../contracts/vaults/README.md) | Contract exercises, approvals and test boundaries |
| [Bridge planner](../contracts/bridge-planner/README.md) · [Bridge lab](../contracts/bridge-lab/README.md) | Route planning and controlled simulations without public deposits |
| [Twenty local scenarios](handbook/labs.md) · [Bench instructions](handbook/labs-bench.md) | Repeatable development exercises and interpretation of results |

### Operations and assurance

- [Threat model](security/threat-model.md) and [security review notes](security/review-2026-12-12.md) describe threats and review scope. Report problems through the [security policy](../SECURITY.md).
- [Site publication](operations/public-information.md), [static server](../services/web-origin/README.md) and [website controls](../services/web-origin/owner.md) describe the public information layer. A site pause has no effect on consensus.
- [Operator handbook](handbook/06-operations.md) and [private development console](handbook/owner-console.md) describe diagnostics and approval boundaries. Exclude owner data and private credentials from public reports.
- [Dependency evidence](evidence/dependency-checks.md) records dependency checks. [Launch checklist](operations/launch.md), [activation conditions](launch-gates.json) and [mainnet readiness](operations/mainnet-readiness.md) document outstanding requirements.

## Reading evidence

| Label | What it establishes |
| --- | --- |
| Screenshot | A particular interface rendered at capture time. It may show disconnected or simulated state. |
| Unit or browser test | A defined input produced the recorded result under the given test conditions. |
| Disposable network exercise | Local processes executed the scenario with that network identity and fresh state. |
| Public website check | An HTTP client received the expected response for a named domain. |
| Independent review | An external assessment needs its own reviewer, scope, findings and remediation record. |

When filing a development issue, include the commit, platform, command, expected outcome and observed outcome. Remove personal identifiers, account secrets, local vault files and private infrastructure details. See [contributing](../CONTRIBUTING.md) for project conventions.
