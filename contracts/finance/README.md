# Talva finance contracts on the local devnet

This exercise uses five temporary ML-DSA-65 identities, five development grants,
native test TLV and one fixed-supply TFX token. No real asset, production signing,
operator permission or price feed is involved. The signed calls use Talva's
devnet SDK. No browser or user wallet signs in this exercise.

## Run the local checks

Use Node.js 24.24.0 and the locked dependencies. Run from the repository root.

```sh
npm --prefix contracts ci --ignore-scripts
node contracts/finance/compile.mjs
node --test contracts/tests/finance.test.mjs
```

The compiler emits creation code hashes. The EthereumJS tests exercise Shanghai
bytecode against an in-memory substitute for the PQ registry. They check
rejections, state, fees retained by the pool, time boundaries, events and
conservation. The fixture omits node transaction fees and signatures.

## Run four local validators

In a Linux or WSL development checkout with Go 1.27.5, follow the
[devnet guide](../../docs/operations/devnet.md). Use `make devnet-up` on a
fresh isolated network. In another terminal use the trusted digest printed
by that initialization. Use the default loopback ports with no other callers.

```sh
read -r -p 'Genesis digest > ' TALVA_GENESIS
export TALVA_GENESIS
node contracts/finance/demo.mjs --disposable
```

The demo registers five disposable accounts. All token and TLV amounts are
integers in base units. The borrower buys TFX, sells part of it, takes a loan,
and repays the principal and interest. The same account leases a name and
receives a funded stream and majority-approved grant. The initiating user
pays local gas for each transaction, even read methods sent as transactions
and expected reverts. No retry is automatic. Stop the supervisor after the run.
On interruption discard the temporary network instead of resubmitting blindly.

| Product | Exercised behavior | Boundaries |
| --- | --- | --- |
| Swap | Add liquidity, enforce minimum output, trade both directions and withdraw. The 30 basis point swap fee stays in reserves. | One pair, fixed seeder, no price oracle or routing. LP shares cannot be transferred. Direct token donations are outside reserve accounting and may remain stuck. |
| Lend | Fund an agreed amount of TFX, borrow against exact TLV collateral and repay before maturity. | One bilateral term loan. No pooled lending, oracle or trading liquidations. Default and offer refunds are tested in EthereumJS. |
| Flow | Open an irrevocable stream from a fully funded deposit and claim for a fixed recipient. | A user must trigger claims. Vesting uses block height, with rounding down until maturity. |
| ID | Commit a hash with a fresh secret salt, reveal after one block and resolve the leased label. | Only lowercase ASCII letters and digits, letter first, 3–32 bytes. Reveal within 100 blocks. Renewal resets expiry to 100,000 blocks from renewal. Check the full registered ID independently before paying. |
| Grant | Escrow TLV, vote on a proposal digest with a fixed electorate, then settle after a delay. | A strict majority of the full roster passes. Otherwise the sponsor receives the refund. This vote has no company or network governance authority. |

Token transfers require exact allowances. The pool and loan check the deployed
token code hash for the fixed-supply template with six decimals and 10¹² base
units. Two identically configured tokens can share a code hash. The rehearsal
uses the exact address just deployed in the pinned session. A ticker alone is
insufficient. Unexpected direct token deposits have no sweep function.

## Observations and limits

Windows and WSL2 Ubuntu 24.04.3 with Node.js 24.24.0 passed 17 tests.
A separate four-process WSL run on 2026-12-16 observed 39 matching receipts,
including three expected reverts, by height 50. Gas cost totaled 6,922,024 atlv
including account setup, deployment and getters. The 144,519,711 TFX units
remaining with the borrower and all other balances matched the model. All
four nodes matched on nonces, account data, contract code and native balances.
Token balances were checked via the signed getter receipts. Storage was not
independently proven. The test does not establish distributed consensus,
independent finality, third-party review, public liquidity, or mainnet safety.
