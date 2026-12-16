# Public collectibles (TALVA devnet only)

A bounded [ERC-721](https://eips.ethereum.org/EIPS/eip-721) core and metadata collection
based on the unmodified [OpenZeppelin Contracts v5.4.0
release](https://github.com/OpenZeppelin/openzeppelin-contracts/releases/tag/v5.4.0)
MIT package. `contracts/package-lock.json` pins its npm tarball and SHA-512 integrity.
The newer stable OpenZeppelin 5.6.1 ERC-721 dependency path uses Cancun-only instructions
and does not compile unchanged on TALVA's Shanghai EVM. This is a compatibility pin,
not an assertion that the code, older dependency, or TALVA integration is independently audited.

## Prepare an unsigned deployment

From the repository root after the locked contracts dependencies have been bootstrapped:

```sh
node contracts/collectibles/cli.mjs artifact
node contracts/collectibles/cli.mjs plan TRUSTED_GENESIS REQUEST.json
node --test contracts/tests/collectibles.test.mjs
```

The request has exact keys `network` ("talva-devnet-1"), `chainId` (771811),
`genesis`, full `deployerId`, canonical decimal-string `deployerNonce`, and `metadata`.
The latter has `name` (1–64 printable ASCII, no leading/trailing space), `symbol`
(2–10 uppercase letters/digits beginning with a letter), `maxSupply` (1–10000),
and `metadataDirectoryCID` (canonical lowercase base32 CIDv1 DAG-PB SHA-256).
For a real description of the collection, review the pinned directory's files
at paths `1`, `2`, and so on before deployment. The CID is content-addressed but
syntax verification does **not** show that content is available, actually a
directory, accurate, legal, served safely, or safely rendered by a client.
Files, media and personal data do not get stored on TALVA.

Use an independently obtained genesis pin. The planner commits to full account ID,
nonce, directory CID, exact init-code digest and source-tree digest in the review
fingerprint; this fingerprint is not a signature. The CLI never signs or submits.
On-chain, the constructor checks the devnet numeric chain ID and TALVA PQ registry;
genesis pin verification remains a signing-client requirement. The issuer is the
registered PQ deployer, and cannot be changed. The deployment starts with zero
tokens. Only that issuer can mint sequential IDs, within the immutable cap. Issuer
status does not permit taking existing tokens without the holder's ordinary approval.

Opt-in local-network check after starting an isolated four-process devnet:

```sh
node contracts/collectibles/devnet-smoke.mjs TRUSTED_GENESIS APP_PORT_1 APP_PORT_2 APP_PORT_3 APP_PORT_4
```

That runner requires disposable chain state; its metadata CID is synthetic and no
IPFS data is fetched. It checks exact deployment/transfer receipts, the mint cap and
runtime agreement. Never run it against a real network or submit real funds.

## Boundaries and compatibility

- Uses standard ERC-165 discovery, both ERC-721 safe-transfer signatures,
  allowances/operators, metadata reads, and the standard receiver hook. TALVA
  intentionally restricts transfers and grants of approval to registered PQ
  accounts or deployed contracts (approval revocation is not gated). Arbitrary
  Ethereum address, wallet, or marketplace compatibility is not claimed.
- Use safe transfers for contract recipients; as with ERC-721, the non-safe
  transfer method does not perform a recipient callback. A collection-wide
  approval grants transfer authority over all of that owner's items in the collection;
  the standard has no built-in expiry. A wallet should present that scope explicitly.
- A metadata record is not proof of provenance, an IP ownership right, a real-world
  entitlement, or a price. Treat downloaded content as untrusted.
- No public network, live marketplace, bridging, custody, royalty, ERC-1155,
  ERC-721 enumeration, upgrade proxy, operator superuser, or shielded transfers.
  Scoped Talva Pass grants are a separate policy, not an ERC-721 approval.
