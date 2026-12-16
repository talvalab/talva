# 08 — TALVA quick reference

TALVA is a separate development network with its own native coin, Talva
(TLV). TTUSD is a test token with no dollar redemption. There is no upgrade
or migration from GENORYN or QUBIQOIN. Do not reuse their keys, nodes or
balances.

## From startup to the first receipt

Use Linux or WSL. Check the [prerequisites](01-start.md), then run these
commands from the repository root. Use separate terminals for the two
foreground processes. No real funds or existing wallet keys are needed.

| Terminal | Command | What to check |
| --- | --- | --- |
| 1 | `make bootstrap`, then `make devnet-up` | Leave the local supervisor running. |
| 2 | `make devnet-status` | All four validator processes should report heights. |
| 2 | `make site-dev` | Open the [local site](http://127.0.0.1:4173/) and [TalvaScan](http://127.0.0.1:4173/explorer/). |
| 3 | `make demo` | The demo creates test accounts and submits a test TLV transfer. Check its receipt. |

**Submission is not settlement.** A pending response is not confirmation.
If the response is interrupted, look up the transaction ID on the trusted
local node before retrying. Invalid signatures or malformed fields must be
rejected. If the node is unavailable, treat the balance and transaction
status as unknown, not zero or failed.

## Chrome and key safety

Extract the [developer wallet package](02-wallet.md) into a local directory.
In a disposable Chrome profile, choose **Developer mode → Load unpacked**
and select the folder containing `manifest.json`. This is not a Chrome Web
Store release.

- Keep private keys, vault passwords and recovery material out of the browser.
- Verify the network, recipient, amount and fee ceiling in the trusted native
  wallet before signing.
- Sharing a public address lets a site link it to your activity. It does not
  authorize payments.

## Scheduled release and inheritance

The [test vault](05-vaults-economics.md) locks funds under a predefined rule
and rejects early claims. Inactivity is not evidence of death or a substitute
for legal verification. No transfer happens automatically. The beneficiary
must claim eligible funds. Use test TLV only.

## What a passing run means

Four agreeing local processes demonstrate agreement on one development run,
not four independent operators, performance on other machines or a security
audit. A local run, a successful GitHub check and authorization to launch
are distinct. Compare the [recorded results](../verification.md) against
the [public release gates](../operations/launch.md).
