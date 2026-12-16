# Talva Labs · private acceptance run

Run the checks on an isolated Linux or WSL2 file system with a fresh user-owned
checkout. This creates disposable keys and spends test grants. Use neither real
keys nor a public endpoint. This is a rehearsal of selected behavior across 20
products. It does not establish complete product readiness.

## Reproduce the run

Use Bash, GNU Make, Go 1.27.5, Node.js 24.24.0, Python 3.12 with PTY support,
a C++20 compiler and OpenSSL 3.5 or newer with ML-DSA support and development
headers. See [development setup](../operations/devnet.md) for pinned dependencies
and loopback ports. Native builds need headers and libcrypto from the same build.
Start with free standard ports and no other rehearsal running in this checkout.

```bash
umask 077
make doctor
make bootstrap
make labs-disposable
```

The last command runs `python3 scripts/labs.py --disposable`. Allow several
minutes after the dependencies are cached. The runner clears inherited Talva
settings. It builds the daemon and proof tool, starts a new private supervisor,
pins the generated genesis and stops the supervisor before publishing a result.
Save the reported directory and the initializer digest printed in that run's
private supervisor log. Keep them on this computer. Local node directories
contain **disposable signing keys**. Do not distribute them.

The report directory under `.local/labs-*` contains a standalone `report.html`,
a machine-readable `report.json` and individual JSON observations. The HTML
needs no server. To check the saved inputs against the same checkout, enter
the original directory and the separately retained digest.

```bash
read -r -p 'Evidence directory > ' OUT
read -r -p 'Expected genesis digest > ' PIN
python3 scripts/verify_labs.py "$OUT" --pin "$PIN"
python3 scripts/test_labs_report.py "$OUT" --pin "$PIN"
```

The comparison covers the input hashes, expected scenarios, product results,
test totals and local release policy. The report is unsigned. Hashes help
identify accidental changes. They cannot establish provenance against a party
who can rewrite all files. For cryptographic verification of the original
transfer use [Talva Proof](talva-proof.md) with the original genesis file and
the saved `inclusion.json`. A failed run may leave partial evidence. Keep the
diagnostics, fix the error and run in a new directory. Never retry a financial
action on the basis of a missing report.

## Scope of the evidence

- **Network, TalvaScan, Wallet and Proof.** Four processes on one host observe a
  transfer. The native terminal signs and cancels payments, including a
  [disconnected authorization](../../services/payments/offline.md) that needs
  reconnection. The scanner matches receipts, balances and blocks. Proof checks
  inclusion online and from a saved file. It cannot establish state or execution.
  The [mobile companion](../../apps/wallet-mobile/README.md) has a read-only
  balance comparison using a public test recipient.
- **Pay and Earn.** The [work round](work-round.md) distributes a fixed budget
  by verified shares in one payout. Registration and deployment have their own
  charges. Consensus remains PoS/BFT. [Earn](earn.md) tests delegation,
  unbonding, early rejection and claim. The mature withdrawal uses a clock fixture.
- **Swap, Lend, Launch, ID, Flow and Grants.** The [finance demonstration](../../contracts/finance/README.md)
  tests token issuance, a pool, repayment, alias resolution, a stream and a grant.
  These are test contracts. Price discovery and lending risk remain out of scope.
- **USD and Vault.** Check test supply changes and escrow cancellation. There
  are no fiat reserves or authorized redemption services.
- **DAO and Intent.** The [automation exercises](../../contracts/automation/README.md)
  check a treasury vote, delayed execution, two payments and revocation. The
  delayed payout uses artificial time. DAO has no authority over consensus.
- **Market and Bridge.** Paper trading and [two synthetic ledgers](../../contracts/bridge-lab/README.md)
  run locally. Neither service moves external assets.
- **Grid and Labs.** Observer and indexer tests accompany the [64-transfer sample](labs-bench.md).
  Elapsed time includes polling and client overhead on one machine. It establishes
  no public throughput or service-level guarantee.

## Separate checks

The [one-payment browser checkout](split-pay.md#review-and-pay-in-a-private-browser-session)
has its own explicit opt-in on a separate disposable network. The [SEO preview](../operations/seo.md)
uses proposed domains with indexing disabled. Browser automation, proof race tests,
device checks and external reviews are separate from the default Labs command.
See the [verification record](../verification.md) for measured results and
[release conditions](../launch-gates.json) for approvals outside this report.
