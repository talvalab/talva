# Talva Labs · four-node transfer measurements

Run this opt-in check against a fresh [disposable network](../operations/devnet.md) with four local validators. From the checkout root, use Node.js 24.24.0 and the independently trusted genesis digest printed by `talvad init`. The benchmark requires no existing wallet or key file.

```bash
read -r -p 'Trusted local genesis digest > ' TALVA_GENESIS
export TALVA_GENESIS
export TALVA_RPC=http://127.0.0.1:18545
umask 077
RUN=$(mktemp -d)
node scripts/labs-bench.mjs --disposable > "$RUN/labs.json"
```

Only use the report if the command finished successfully. To use a local test port offset, add it to the first validator's application API port. For example, a 300 offset uses `http://127.0.0.1:18845`. The three observers are the same IPv4 loopback host with ports 10, 20 and 30 above the first one. All four must match the trusted pin.

## Method

The workload is fixed. Eight fresh ML-DSA-65 accounts use eight development grants. Registration transactions and fees appear separately in `setup`. Each of four senders always transfers 0.001 test TLV to its own paired recipient. The timed sample contains 64 transfers, 32 for each mode.

- Sequential runs prepare, sign, submit and check one payment on all four APIs before starting the next.
- Concurrent runs start four asynchronous operations in the same Node.js process. Each has an independent sender and nonce. Synchronous signatures share the same CPU thread. There are eight such batches.
- Eight cycles run one group of four of each kind, alternating which kind starts first. The four accounts on each side are reused to reduce differences in state. The CLI checks matching account states before the first group and after every group. It requires all four reported heights to advance and each to reach the observed receipts. These 17 checkpoints capture availability during the run only.
- For each payment the primary receipt must identify the expected transaction ID, payer, sender, recipient, amount, operation and success status. Both fee and gas used must match 21,000 plus four times the envelope length in bytes at 1 atlv per gas. The other three receipts must match the full primary receipt. Group checks compare sender debits including fees, recipient credits and nonce changes on all four nodes.

## Read the numbers

`primaryMs` starts before SDK preparation and includes sender and recipient lookups, signing, submission and polling for a receipt at the first node. `allFourMs` adds three matching receipt checks started together after primary confirmation. Additional group balance checks and registrations are outside the per-transfer timers. Raw records contain transaction IDs, heights, fees and both timings. The CLI reports nearest-rank percentiles. At 32 samples, p50 is the 16th sorted value, p95 the 31st and p99 the maximum. The SDK polls at 250 ms intervals, which can visibly affect the distribution.

A timeout, inconsistent receipt, stalled height or failed account check stops the test. Treat any partial attempt as unresolved. Inspect transaction IDs and validator receipts before considering a fresh isolated run. Do not use this tool to retry a payment.

These measurements include local client and polling costs. They do not establish a finality proof, public TPS, global ranking, independent uptime, network partition tolerance or an SLA. The workload excludes smart contracts, cross-region connectivity, competing users and growing history. Four concurrent observations can share a block, and repeated requests in a batch are correlated.

## Recorded local run · 2026-12-16

On WSL Ubuntu with 32 logical CPUs, Node.js 24.24.0 and a fresh Go 1.27.5 node build, `node scripts/labs-bench.mjs --disposable` ran against application ports 18845, 18855, 18865 and 18875. The initializer digest was `83e9d18a22a3870440b2c81a7a7f4451e7c9b7cfb592d2b18ae5468a93cb99ed`. The interval from 14:37:25 to 14:38:13 UTC includes group checks after registration.

| Mode and observer | Transfers | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: |
| Sequential, primary | 32 | 1261.136 | 1264.945 | 1268.377 |
| Sequential, all four | 32 | 1263.493 | 1271.088 | 1513.670 |
| Concurrent, primary | 32 | 1027.041 | 1276.062 | 1276.276 |
| Concurrent, all four | 32 | 1272.162 | 1279.338 | 1279.427 |

The primary and all-four rows refer to the same transfers. All 64 transfers and 256 receipt observations matched. At the 17 checkpoints each API reported heights 10, 14, 15, 16, 20, 24, 25, 26, 30, 34, 35, 36, 40, 44, 45, 46 and 50. Each mode sent 0.032 test TLV. Sequential fees totaled 2,066,864 atlv and concurrent fees totaled 2,066,880 atlv. The eight registrations cost 514,176 atlv separately. Transfer envelopes vary slightly in length as nonces gain digits. A Python check recomputed the three order statistics and fee sums from the raw records. The temporary network and its keys were retired.

The first sequential ID was `e04a6db1b5526bda122b854beb371f8e432d278c4bcf12f27364f53ba59204cb` at height 11. The first concurrent ID was `5742f558940f88550aa42c32ffa5d01fb79c5b696a358c2e6652a4544ddf27fc` at height 15. These are identifiers from a local rehearsal. A new run generates new accounts, heights, timings and fees.
