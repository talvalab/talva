# Threat model and test boundaries

## Assets and trust boundaries

- **Consensus**: authenticated quorum, validator keys, replica state, genesis and upgrade policy. A four-process single-host devnet exercises integration, not independence or WAN finality. Validator consensus, P2P identity, key exchange, RPC authentication and endpoint access are separate layers; support in one does not imply protection in the others.
- **Execution**: signatures bind the exact transaction, network, operation, sequence, and governance domain. Prohibit classical or unchecked alternatives in the app, RPC and EVM; a normal EVM mnemonic or address alone is not proof of PQ authorization. EVM support and safety claims require tested canonical transaction conversion, replay and failure accounting.
- **Wallet**: signing secrets remain in the trusted native boundary. Confirmations display chain, destination and amounts outside content supplied by a site. A browser connector is an untrusted transport, not a key store. Wallet recovery and updates require independent verification on Windows.
- **Company control**: console authentication is distinct from spending, validators and release approvals. Preparing an action is not authorization to spend, change the validator set, deploy public infrastructure or rewrite finalized state. Never log secrets. Do not give public services access to the console or its database.
- **Explorer and merchant data**: RPC and indexed data are observations. Validate network identity, retain finality provenance, fail closed on contradictions, and reconcile actual settled asset and amount before fulfilling. Do not expose private owner records or count unverified observations as balances.
- **Dependencies and operations**: pinned sources and reviewed artifacts, no unattended promotion, minimal permissions, scoped backup and verified restoration. Production needs vetted external operators, security review, recovery rehearsal and owner approval.

## Evidence required before production

Review validator key lifecycle and fork/upgrade procedures; independently audit PQ account and VM boundaries, wallets, stake and fee invariants, issuer roles and operational permissions. Test partition, restart, backup and data migration across independently operated nodes. Measure finality under disclosed conditions. Document distinct residual classical dependencies instead of claiming the entire stack is quantum-proof. Published code is not audit completion, tested custody, security leadership, or a production release.

See the [2026-12-12 internal security review](review-2026-12-12.md) for concrete findings and remaining evidence requirements.
