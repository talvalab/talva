# Release and launch checklist

The first package is for developer review and local runs. It contains no production genesis, production wallet keys, certificates, issuer agreements, mainnet allocations, public endpoints or funds. Do not start a public network from the development identity.

1. Freeze and independently review protocol and canonical PQ authorization paths, staking and economic invariants.
2. Verify license/branding/organization data, exact network IDs and intended operators. Prepare a clean ceremony with dedicated keys and publicly reviewable allocation documents; refuse all test identities.
3. Rehearse four or more independently operated validators, stopping and rejoining one, a minority partition, node restore, external observation/verification, protocol migration and abort. Record safety, liveness and compatibility outcomes separately.
4. Independently audit the node, signer, wallet, issuer authority, company thresholds and deployment system. Review wallet recovery, reproducible build provenance, update paths and backup recovery on operator hardware.
5. Produce exact immutable release artifacts with separate signing/quorum authority. Use off-host audit evidence, target-specific operator manifests, compatible rollbacks and rate-limited public edges. Never automatically rewind finalized state.
6. Confirm production fee, supply, timelocks, selectors, treasury cosigners and approved regions. Omit claims about exchanges, stablecoin approvals, audits or world-leading performance until independently justified.
7. Obtain explicit owner and applicable independent approvals against the exact manifest before public activation. `make release-check` intentionally refuses activation from this development tree.

## Web3 and asset release gates

- Approve the exact wallet and application origin handshake, network and expiry,
  user review flow, and supported contract methods on real client builds.
- Test concurrent public and shielded workloads without violating liveness,
  verify the shielded proof pipeline and independent cryptographic review, and
  prevent any private record from entering operator logs or the owner console.
- Verify cross-chain finality and custody invariants on both endpoints before
  any live bridge activation. An offline route plan supplies no bridge.
- Reconcile real issuer supply, reserves, allowed control functions, external
  identity and redemption policy before enabling customer deposits.
