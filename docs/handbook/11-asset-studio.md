# 11 — Asset Studio and cross-chain route review

Run `make site-dev` in a checked-out repository and open
[Asset Studio](http://127.0.0.1:4173/asset-studio/). The page uses no wallet
connection, stores no form data, and sends no form values to the server.
Export a request, then use the command displayed on the page. Take the
trusted genesis fingerprint independently from your local devnet
initialization; it must not be copied from a request you received.

| Asset template | Supported now | Not implied |
| --- | --- | --- |
| Fixed supply | Public transfer template for chain ID 771811; exact initial supply and recipient; no continuing issuer or upgrade authority | Public listing, verified issuer identity, audited contracts, or integration with third-party wallets |
| Governed stablecoin sandbox | Existing TTUSD contract with a fixed cap, zero supply at deployment, distinct two-of-three ML-DSA-65 issuance authorities, transfer eligibility and emergency controls | Value, backing, reserves, redemption, partner integration, USDT or any right to withdraw fiat |
| Public collectible | Capped ERC-721 collection plan with an exact metadata directory identifier | Content hosting, an external wallet, or confidential ownership |
| Shielded only | Explicitly unavailable; no request is produced | Full anonymity, invisible fees, or a production verifier |

Read the [fixed-supply template](../../contracts/asset-templates/README.md) and
[pinned stablecoin issuer toolkit](../../contracts/issuer-toolkit/README.md).
Preview means planning only: use disposable keys, recheck the nonce and
genesis, and verify the deployed contract's exact identity and receipt before
integrating it. Never identify an asset by ticker, logo or display name.

## Privacy architecture and release gates

Choose a fixed visibility at deployment: public or shielded-only. Do not offer
a mixed mode, a transparent transfer entry point, or a privacy downgrade for
a shielded asset. Keep public balances and shielded notes separate. Audit the proof of membership
and spending authority, the per-asset supply invariant, range constraints,
nullifier uniqueness, and atomic failure before enabling any shielded mode.
Wallets must support safe recovery and optional narrow proof of payment without
exposing spending keys. Do not give an issuer an undisclosed global viewing key
or silently send publicly when a private mode was selected.

Shielded sender, recipient and amount data are the ledger privacy target.
Even that does not imply
anonymous network activity: timing, fees, relays, wallet discovery traffic,
and a surrounding transaction envelope can still leak information. Require
an explicit threat model, independently reviewed cryptography, on-chain
verification and costs, and wallet build/test evidence. Existing ML-DSA
signatures do not establish that a chosen proof system is post-quantum.
The [Zcash protocol](https://zips.z.cash/protocol/protocol.pdf) is a reference
for notes, viewing keys and nullifiers, not an installed dependency or a
claim about TALVA implementation.

## Stablecoin operations

For a real issuer, reserve custody, attestations, eligibility, authorized
mint/burn, settlement and redemption must be independently evidenced. Require
supply-versus-reserves reconciliation, separation of signer and treasurer roles,
redemption and incident procedures, and external review before accepting real
funds. Do not combine a shielded stablecoin with eligibility or freezes until
the policy semantics and disclosure limits are explicitly designed and tested.
TTUSD is not a regulated money or reserve product.

## Adding a bridge route

Use the [offline bridge planner](../../contracts/bridge-planner/README.md).
Treat its output as a disabled review document. Independently retain the
source and destination genesis, token addresses and expected bytecode digests.
Never take endpoints, finality or verified status from the asset issuer's
marketing information alone. Begin with a single public pair, separate route
pause and approval powers, exact unit matching and conservative caps. No
direct shielded bridge route is supported by this design.

Before activation, implement and independently review verification of finalized
source events, domain-bound idempotency, durable accounting, replay protection,
and authenticated timeout/recovery rules that cannot both refund and release
the same funds. Verify minted supply against custody at both ends, including
in-flight events and blocked routes. Monitor and test limits, pauses and
reconciliation with disposable assets across separately hosted networks. The
configuration alone supplies none of these execution guarantees.
