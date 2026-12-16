# Shielded-only asset preflight (devnet planning)

This offline helper checks whether a dossier references the required review
artifacts for an exact asset and release. It does not inspect artifacts, verify
cryptographic proofs or signatures, observe a chain, confirm reserves, enable
transfers or authorize deployment. Status is always **disabled**.

```sh
node contracts/shielded-policy/cli.mjs review PROPOSAL.json RETAINED_POLICY.json EVIDENCE.json
node --test contracts/tests/shielded-policy.test.mjs
```

Exit code 2 means malformed or mismatched inputs; 3 means missing references;
and 0 means coverage only, never readiness. Do not wire exit code 0 into
deployment. Activation and independent verification always remain false.

Retain the policy independently from the submission. Receiving both copies
from the same source proves only equality, not provenance.

| Key | Meaning |
| --- | --- |
| `network`, `chainId`, `genesis` | `talva-devnet-1`, `771811`, separately retained 64-character lowercase genesis digest |
| `assetId` | Full 32-byte identifier of the proposed asset in lowercase hex; not a ticker or existing ERC-20 address |
| `implementationSha256` | Separately retained lowercase SHA-256 of the reviewed implementation release artifact |
| `mode` | `public` or `shielded-only`; an asset's retained mode cannot change |
| `kind` | `fixed-supply` or `governed-stablecoin` |
| `publicFallback` | Always false; a new public asset needs a different identity |
| `bridge` | `disabled` for shielded-only; public may choose `public-offline-review-only`, which cannot activate a route |
| `ownerTelemetry` | `delayed-coarse-network-aggregates` for shielded-only; `public-ledger-and-node-health` for public |
| `reservePolicy` | `none` for fixed supply; `separate-custody-and-governance` for governed stablecoin |

The evidence file is `{"scope": POLICY, "references":[]}`, where `POLICY`
is the complete reviewed policy object. Start with an empty list and use
`missing` as the checklist. Each evidence reference is
`{"check":"REQUIREMENT", "artifactSha256":"LOWERCASE_64_HEX"}`. Independent
review needs the actual artifacts and their trusted provenance, not just these
fields. Never provide keys, proof payloads, transfers, wallet addresses, or
personal information.

## Separation requirements

- A future shielded-only asset has no public transfer or fallback entry point,
  no public swap path, and no compatible live bridge. Public and private
  ledger state, authorization domains and fee accounting must not be confused.
  Proof verification must be cost-bounded so a private workload cannot exhaust
  public throughput. Require evidence from an isolated, disposable network.
- Private ledger data and metadata privacy are separate concerns. Hidden
  amounts do not make publishing individual verification timings safe. The
  owner can see node health and delayed, coarse network load only: no
  participant, payment detail, individual event time, proof payload,
  transaction identifier, or asset-specific private activity. Suppress
  low-sample aggregates. This model demands review of that policy, but does
  not implement telemetry.
- Any future private stablecoin still needs independent reserve custody,
  authorized mint/burn, reconciliation and redemption controls, signer
  separation, and incident procedures. TTUSD stays a public test asset without
  reserves or redemption.
- There is no implied post-quantum assurance from this model or from the
  public account signature algorithm. Independent reviewers must evaluate
  the security assumptions of the actual proof stack and its implementations.
