# 21 · Build a read-only Talva client

Read a validator operator's TLV balance from a disposable `talva-devnet-1` and
check that the node reports the genesis you started. The client uses the
[TypeScript SDK](../../packages/sdk/index.ts) and makes only HTTP GET requests.
It needs no wallet, account registration or test grant.

Run the commands in Bash from the root of the [Talva repository](https://github.com/talvalab/talva).
Use a private Linux checkout or the Linux filesystem inside WSL2. Keep all
listeners on loopback. Use only the fresh data created for this exercise.

## 1. Check the SDK offline

Use Node.js 24.24.0 from [`.node-version`](../../.node-version).
[`@talva/sdk`](../../packages/sdk/package.json) is a private package in this
checkout. Node can load its TypeScript source directly. This step needs no
dependency install or running chain.

```bash
node --version
node packages/sdk/test.ts
node --input-type=module <<'JS'
import { parseTLV, formatTLV } from './packages/sdk/index.ts'
const units = parseTLV('1.000000000000000001')
console.log(units, formatTLV(units))
JS
```

Expect one passing SDK test and this final line.

```text
1000000000000000001 1.000000000000000001
```

One TLV equals 10¹⁸ atlv. Keep amounts as decimal strings across the API.
Use `BigInt` for arithmetic and `formatTLV` for display. Converting the first
column to a JavaScript `Number` loses the final unit. The test uses disposable
in-memory keys and checks the codec and signature paths offline. It submits
nothing to a ledger.

## 2. Start a disposable network in terminal A

You also need Go 1.27.5, Python 3.12, GNU Make and npm. The first bootstrap
downloads dependencies. See the [devnet runbook](../operations/devnet.md)
for the port list and the [Makefile](../../Makefile) for the build commands.

```bash
make doctor
make bootstrap
make devnet-up
```

`make doctor` may report a missing binary on the first run. The last command
builds `talvad` and starts four validator processes. Leave it running. Look for
these lines in the supervisor output. Bracketed values stand for your run's
directory and digest. The heights are illustrative.

```text
isolated development data: <absolute path under .local/devnet-...>
talva-devnet-1 <64 lowercase hexadecimal characters>
{"chain": "talva-devnet-1", "validator_heights": [2, 2, 2, 2]}
Foreground devnet; stop this supervisor with Ctrl+C.
```

The [supervisor](../../scripts/devnet.py) waits until every validator has
reached at least height 2. The network name and numeric chain ID stay the
same across runs. Each new run generates its own validator keys and genesis.
Save the directory and digest from **this terminal** for the next step.

## 3. Check the network identity in terminal B

Open another Bash shell in the same checkout. At the prompts paste only the
directory path and then only the digest, without quotes. Both come from
terminal A.

```bash
make devnet-status
read -r -p 'Devnet directory > ' DEVNET
read -r -p 'Initializer digest > ' TALVA_GENESIS
```

Expect four entries in `validators`, each with a `port` and `height`.
`make devnet-status` queries the CometBFT ports. The client below uses the
application API on `127.0.0.1:18545`. It hashes the exact bytes of the local
genesis file before contacting the API. Using a digest copied from the API
itself would defeat this check. The [indexer](../operations/indexer.md)
uses a different encoding and digest.

## 4. Read an operator account

Paste the entire block into terminal B, including the final `JS` line. The
shell passes the two values to this Node process only.

```bash
DEVNET="$DEVNET" TALVA_GENESIS="$TALVA_GENESIS" node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Devnet, formatTLV } from './packages/sdk/index.ts'

const { DEVNET, TALVA_GENESIS: pin } = process.env
assert.ok(DEVNET, 'missing devnet directory')
assert.match(pin ?? '', /^[0-9a-f]{64}$/, 'invalid initializer digest')
const bytes = await readFile(join(DEVNET, 'node0/config/genesis.json'))
assert.equal(createHash('sha256').update(bytes).digest('hex'), pin,
  'genesis file differs from initializer digest')

const client = await Devnet.connect('http://127.0.0.1:18545', pin)
const validators = await client.get('/v1/validators')
assert.ok(Array.isArray(validators) && validators.length === 4,
  'expected four development validators')
const operator = await client.account(validators[0].id)
const status = await client.status()

console.log(JSON.stringify({
  network: status.network,
  chainId: String(status.chainId),
  genesis: status.genesis,
  observedHeight: status.height,
  validatorCount: validators.length,
  operatorId: operator.id,
  balanceAtlv: operator.balance,
  balanceTLV: formatTLV(operator.balance),
  nonce: operator.nonce
}, null, 2))
JS
```

### Read the result

Expect this JSON structure. The two placeholders represent 64-character
hexadecimal strings. The numbers are illustrative. A fresh operator can
have a zero liquid balance while holding a bond.

```json
{
  "network": "talva-devnet-1",
  "chainId": "771811",
  "genesis": "<initializer digest>",
  "observedHeight": 12,
  "validatorCount": 4,
  "operatorId": "<first validator operator ID>",
  "balanceAtlv": "0",
  "balanceTLV": "0",
  "nonce": "1"
}
```

| Call | What the client checks |
| --- | --- |
| `Devnet.connect(base, pin)` | Reads `/v1/status` and checks network, chain ID, genesis and height. The explicit pin catches a different run on the same port. |
| `client.get('/v1/validators')` | Returns JSON. The example checks the array size and uses the first operator ID. The generic getter does no validator membership verification. |
| `client.account(id)` | Requests `/v1/accounts/{id}` and checks the full ID, public key derivation, EVM handle, key version, nonce and balance encoding. |
| `client.status()` | Rechecks the pinned network after the account read. `observedHeight` belongs to this final response. |

These reads can span blocks. The node reports the balance and nonce. The
client cannot prove them against a committed state root. Running the example
again can show a higher height with the same balance. Four processes on one
host still share that host's trust assumptions.

## 5. Stop the network

Press Ctrl+C in terminal A, or run the following command in terminal B.

```bash
python3 scripts/devnet.py down
```

The supervisor leaves the private directory in `.local` for inspection.
Keep its files out of commits, issues and logs shared with others. On the
next run, repeat the prompts with the new directory and digest.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| TypeScript loading or ML-DSA-65 fails | Check `node --version` in both terminals. Use the pinned runtime and rerun the offline test. Keep ML-DSA-65 authorization enabled. |
| `local state must be a private directory owned by the current user` | Use a fresh checkout on a Linux filesystem with private directory permissions. Run bootstrap as your own user. |
| `loopback port ... is already occupied` | If your previous supervisor just stopped, wait for its sockets to clear. Leave unrelated processes alone. Check all twelve ports in the runbook. |
| `ENOENT` or a digest mismatch | Check the directory and digest against terminal A. Stop if they differ. Keep the original genesis file unchanged and never substitute the indexer digest. |
| `explicit loopback RPC required` or HTTP 403 | Use the exact numeric origin in the example, without a trailing slash. Run the client in Node. The application rejects browser Origin headers. |
| `fetch failed` or timeout | Confirm the foreground process is still running and `make devnet-status` reports four heights. Inspect the run's `validator-0.log` locally. |
| `full identity required` or HTTP 404 | Read a current operator ID from the same run. The account route expects 64 lowercase hex characters. A short EVM handle or display address will fail. |

## Continue with the same checkout

- [Network and explorer](03-network.md) explains what each API can establish.
- [Integration guide](04-integrate.md) and [transaction format](../../protocol/transaction.md)
  cover the separate signing and submission path. A pending acknowledgement
  alone cannot establish a successful transfer.
- [Talva Proof](talva-proof.md) checks transaction inclusion separately from
  execution. Its optional transfer exercise spends disposable test grants.
- [Verification record](../verification.md) lists prior checks and their scope.
  This local exercise establishes no independent audit or public deployment.
