# Split Pay on a disposable Talva devnet

Send native test TLV to 2–8 registered accounts in one atomic call. You will first send a demo payment, then reuse its three recipients and contract to try a split of your own. An optional exercise distributes a fixed budget according to verified CPU work.

**Use only a fresh local `talva-devnet-1`.** The browser prepares unsigned plans. The runner signs each new distribution with a fresh in-memory ML-DSA-65 test sender. Never supply wallet keys, a seed phrase or real funds. Keep all ports on loopback.

## Start the network and pin its identity

Use a private Linux or WSL checkout with Go 1.27.5, Node.js 24.24.0, Python 3.12 and GNU Make. Run all commands from the repository root in Bash. See [local devnet setup](../operations/devnet.md) for prerequisites and ports.

In terminal 1, install the locked dependencies on first use and start the validators.

```bash
make doctor
make bootstrap
make devnet-up
```

Keep that terminal running. Record the directory printed after `isolated development data` and the 64 lowercase hex characters printed beside `talva-devnet-1` by your own initializer. Each new network has a different genesis.

In terminal 2, start the local site and leave it running.

```bash
make site-dev
```

Use terminal 3 for the rest of this guide. At the prompts paste the directory and digest from terminal 1. The check compares the digest with the actual bytes of the first validator's genesis file. Stop if it fails. Never take the expected digest from a payment file or the RPC endpoint being checked.

```bash
make devnet-status
read -r -p 'Devnet directory > ' DEVNET
read -r -p 'Genesis digest > ' TALVA_GENESIS
printf '%s  %s\n' "$TALVA_GENESIS" "$DEVNET/node0/config/genesis.json" | sha256sum -c -
```

After seeing `OK`, set the runner's application API and create a private directory for this session.

```bash
export TALVA_GENESIS
export TALVA_RPC=http://127.0.0.1:18545
umask 077
RUN=$(mktemp -d .local/split-guide.XXXXXXXX)
printf 'Save files in %s\n' "$PWD/$RUN"
```

## Review and pay in a private browser session

This optional path uses the verified `TALVA_GENESIS` from above. Run the
following command in its own terminal on a trusted local computer.

```bash
node contracts/consumer/wallet-pay.mjs --disposable
```

It immediately registers four disposable accounts and deploys a contract using test grants.
Open the private URL printed by this process. Anyone with access to that session can
authorize one capped test payment. Keep it out of logs, shared chat and screenshots.
The normal split site has no access to this signer.

1. Use the three fixed recipients shown in the browser and allocate at most 20 test TLV.
2. Review the amounts and the fee limit. Cancel to edit. Review expires after two minutes.
3. Confirm once. The terminal process signs using its temporary key. The session expires
   after 20 minutes. Check the four observations and open the transaction in TalvaScan.
4. If the result is unknown, check the transaction ID first. Do not resubmit. Stop the
   process with Ctrl+C. Registration and deployment charges are separate from the payout fee.

With Python Playwright and Chromium installed, `python apps/site/wallet_pay_browser_test.py --disposable`
creates its own session and tests cancellation, confirmation and the receipt. This exercise
does not unlock or import a browser extension wallet.

## Make the first payment

The following command submits transactions. It registers three throwaway recipients and a sender, deploys SplitPay and pays 0.1, 0.2 and 0.3 TLV respectively.

```bash
node contracts/consumer/split.mjs --demo > "$RUN/demo.json"
cat "$RUN/demo.json"
```

Check `genesis` against your pin and look for `payment.status` equal to `observed`. If the command failed, stop and inspect the error before continuing. Save the public addresses as `$A`, `$B` and `$C` and the deployed contract as `$CONTRACT` in this shell.

```bash
A=$(node -p "require('./$RUN/demo.json').plan.recipients[0].address")
B=$(node -p "require('./$RUN/demo.json').plan.recipients[1].address")
C=$(node -p "require('./$RUN/demo.json').plan.recipients[2].address")
CONTRACT=$(node -p "require('./$RUN/demo.json').payment.contract")
printf 'A=%s\nB=%s\nC=%s\nCONTRACT=%s\n' "$A" "$B" "$C" "$CONTRACT"
```

These accounts remain registered on this devnet. The demo discards their keys when it exits.

### Read the fees and receipt

- `setup` lists each registration and deployment separately with `kind`, `txId` and `feeAtlv`. Each subsequent payment still registers a new sender. Reusing `$CONTRACT` avoids another deployment. The runner checks the exact compiled runtime and requires a zero contract balance.
- `payment` covers one `evm-call`. Look for `txId`, `height`, `sender`, `contract`, `principalTLV`, `recipients`, `feeAtlv`, `feeTLV` and `senderDebitAtlv`. The sender pays the principal plus one execution fee at 1 atlv per gas, capped at 5,000,000 atlv. Each recipient receives the full planned share. One TLV equals 10¹⁸ atlv.
- `observed` means the runner checked the receipt, transfer events, every credit, one sender nonce increment and the exact debit against one local node. This provides no independent proof of finality. A revert rolls back all shares and can still consume a nonce and a fee.

## Prepare a 6 TLV split in the browser

1. Open [Talva Pay locally](http://127.0.0.1:4173/split/) and select **Percent**. Set the total to `6` and use three rows.
2. Paste the full `tlvdev1…` addresses printed for A, B and C. Enter `50`, `30` and `20` respectively. Check for **3 TLV**, **1.8 TLV** and **1.2 TLV**.
3. Select **Review split**, check every address and amount, then **Download split.json**. Save the original file in the directory printed above. Keep its compact JSON unchanged.

**Equal** divides a total evenly. **Amounts** accepts exact positive TLV values with up to 18 decimal places. Percentages must sum to 100%. Remaining atomic units go to the largest fractional remainders, with full addresses breaking ties. Each recipient must receive at least 1 atlv. The maximum total is 99.9999999999899 TLV, leaving room for fees from a 100 TLV test grant.

Check the file against the review. For this example `totalAtlv` should be `6000000000000000000` and `maxFeeAtlv` should be `5000000`. The runner checks registration on the pinned network. It excludes the sender and requires distinct recipient addresses and handles.

```bash
cat "$RUN/split.json"
node contracts/consumer/split.mjs --plan "$RUN/split.json" --contract "$CONTRACT"
node contracts/consumer/split.mjs --status "$RUN/split.json"
```

The last command reads the recorded payment and returns its receipt summary directly. It sends nothing. Check it before further transfers change the balances.

## Estimate costs for a worker

Select **Work shares** and expand **Mining costs and break-even price**. Select one worker and enter power at the wall, hours, the GEL rate per kWh, and other costs for the same round. Include hardware wear and any fees that worker actually pays. The break-even price divides total costs by the worker's allocation. An optional price shows a hypothetical net result. The calculator rounds expenses and the break-even price up to a millionth of a lari. It rounds proceeds down. It has no live prices.

A 200 W machine running for 10 hours uses 2 kWh. At 0.25 GEL/kWh with 0.10 GEL of other costs, a 6 TLV allocation would require 0.10 GEL per TLV just to cover the 0.60 GEL expense. These are illustrative values. Test TLV has no cash value.

## Optional work-share rehearsal

This exercise distributes 3 test TLV from a disposable sender's grant. It does not issue tokens, earn validator rewards or change consensus. Any cost or break-even estimate relies on your inputs. There is no promised profit.

Initialize a job with the same three public addresses and a difficulty of 8 leading zero bits. Keep the original fingerprint printed by `init` separately from the proof files. Paste only those 64 hex characters into `$PIN`. This fingerprint binds the network, genesis, random round identifier, budget, difficulty and ordered roster.

```bash
node scripts/split-work.mjs init "$TALVA_GENESIS" 3 8 "$A" "$B" "$C" > "$RUN/job.json"
read -r -p 'Original round fingerprint > ' PIN
```

Run three bounded SHA-256 searches in the foreground. Each starts at nonce 0 and tries 10,000 candidates. The address is part of each hash input. A search may find zero matching nonces.

```bash
node scripts/split-work.mjs search "$RUN/job.json" "$A" 0 10000 > "$RUN/a.json"
node scripts/split-work.mjs search "$RUN/job.json" "$B" 0 10000 > "$RUN/b.json"
node scripts/split-work.mjs search "$RUN/job.json" "$C" 0 10000 > "$RUN/c.json"
node scripts/split-work.mjs collect "$RUN/job.json" "$PIN" \
  "$RUN/a.json" "$RUN/b.json" "$RUN/c.json" > "$RUN/round.json"
node scripts/split-work.mjs plan "$RUN/round.json" "$PIN" > "$RUN/review.json"
cat "$RUN/review.json"
```

`collect` requires one report per roster address. The verifier checks the difficulty of each submitted proof, rejects repeated nonces for a worker, limits the round to 4,096 proofs and requires accepted shares for at least two workers. A worker with zero accepted shares receives nothing. Compare the reports with the proof lists in roster order. A valid fingerprint cannot reveal omitted shares or prove worker identity, eligibility or funding.

`plan` prints the verified proof count and plan SHA-256 to the terminal. To review in the browser, select **Work shares** → **Verify round**, load `round.json`, enter the original fingerprint and select **Check proofs**. Select **Review split** and compare the count, plan hash, addresses and shares. Manually typed counts provide an estimate only.

A miner can compare their **own saved copy** of a nonempty search report against the proposed distribution. Supply it in the optional worker report field or run the following offline check.

```bash
node scripts/split-work.mjs audit "$RUN/round.json" "$PIN" "$RUN/a.json"
```

Compare the returned plan hash with the plan being reviewed. The check requires each nonce in the saved report to appear under the same address in the verified round. If it finds an omitted valid share it reports the address and nonce. A miner needs the original copy and an independently verified round fingerprint. This does not prove when a share was sent or whether the operator received it. It cannot force inclusion or detect omissions in someone else's report without a copy. Keep the compact JSON emitted by the tools unchanged.

When satisfied, submit the original round. Passing `review.json` to `--plan` would skip the proof checks and the round lock.

```bash
node contracts/consumer/split.mjs --round "$RUN/round.json" "$PIN" --contract "$CONTRACT"
node contracts/consumer/split.mjs --status-round "$RUN/round.json" "$PIN"
```

The first command rechecks the genesis, fingerprint and proofs, then recomputes the payout. Compare `round.commitment`, `round.count` and `round.planHash` with your review and check `payment` as before.

## If a payment is interrupted

Keep the original files and `.local/split-pay/`. Before submitting a payout the runner records the transaction ID and reserves the allocation under `planKey`. That checkout blocks an identical allocation on the same genesis, even with reordered rows. Work submissions also reserve the round fingerprint so a changed proof set cannot trigger another `--round` payment there.

These records are local to the checkout. Another checkout or device can submit duplicates. A record may survive an interrupted submission without a confirmed payment. Use `--status` or `--status-round` with the original inputs. Later balance changes may prevent reconciliation. If the outcome remains uncertain, inspect the recorded transaction ID and receipt before taking further action. **Do not delete the records or resend on timeout.**

Stop the site and validators with Ctrl+C after checking receipts. For more details see the [consumer contract guide](../../contracts/consumer/README.md) and [verification record](../verification.md).
