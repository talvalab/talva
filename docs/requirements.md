# Scope and traceability

The [original specification](../MASTER_PROMPT.md) remains authoritative. The project intentionally blocks unsupported production functions rather than simulating them. This trace maps every section to engineering work and lists gaps; see [verification](verification.md) for observed tests and what they prove. Additional requested designs are separated into [opt-in vault](../contracts/vaults/TimedVault.sol) and [research proposals](architecture/innovation-research.md).

| Spec | Location | Acceptance gaps to verify before marking complete |
|---|---|---|
| §0 Assignment | README, evidence, source tree | A development iteration is not an audited financial network. |
| §1 Identity | apps/site, docs, protocol | Real branding and publisher clearance. |
| §2 Design | packages/design-tokens, apps/site, apps/explorer, owner console | Native and browser cross-platform accessibility checks. |
| §3 Isolation | local supervisor, dev-only profile, release gate | Production credentials, independent operators and public launch deliberately not provisioned. |
| §4 Dependencies | docs/architecture, chain/go.mod and go.sum, contracts lock | Cross-platform pin and audit; document incompatibilities with the preferred upstream stack. |
| §5 Monorepo | repository root, Taskfile / Makefile | Complete supported tool matrix and repeatable build artifacts. |
| §6 Security | docs/security, component threat models | Independent reviews of consensus, custody, execution, wire format and cryptographic implementation. |
| §7 Cryptography | protocol, chain, native wallet, SDK | Official and differential vectors, algorithm agility and review across all authority domains. |
| §8 Strict PQ | protocol, native signing, test scripts | Audit every effective operation and classical bypass route; unsupported routes must stay disabled. |
| §9 Wire specification | protocol/transaction.md | Final schema compatibility, cross-platform byte vectors, stable typed-message paths. |
| §10 Account and recovery | protocol, packages/sdk, wallet core | Fully tested on-chain rotation/recovery, full identities in public integrations, production namespace selection. |
| §11 EVM | chain, contracts | Complete verified authenticated execution; receipts, failure accounting, full tooling/VM compatibility and origin binding. |
| §12 Stake / BFT | chain, economics | Independent operators and security testing, complete lifecycle and dynamic governance. |
| §13 P2P | chain configuration, threat model | Audited PQ peer identities and key exchange, independent topology and peer-store hardening. |
| §14 Light client and data | indexer, chain docs | Actual PQ light verification, signed snapshots, pruning and archival validation. |
| §15 Performance | scripts/bench.mjs | Sustained, adversarial and geographically distributed workload measurements, not just local timings. |
| §16 Economics | economics | Independent policy approval and equality to actual on-chain accounting; simulations are labeled. |
| §17 TRON reference | master spec, economics | No TRON inheritance, listing or reward claim. |
| §18 Issuer toolkit | contracts/issuer, service docs | Exact PQ deployment/administration, operations, token verification; no actual issuer partnership. |
| §19 Fees and Talva Pay | services/payments, services/paymaster | Live atomic fee settlement and finality-safe merchant integration end-to-end. |
| §20 Windows wallet | apps/wallet-desktop | Windows native execution, GUI, installer, trust, operating-system and update lifecycle. |
| §21 Browser and SDK | apps/wallet-extension, packages/sdk, packages/connector | Browser installation/native-messaging UI and security checks, dApp and staking/issuer workflows. |
| §22 Validator wallet | chain, ops docs | Full wizard, hardened signer migration, operator role and recovery; no unrestricted remote shell. |
| §23 Website | apps/site, packages/i18n | Public site deployment, external browser and accessibility feedback. |
| §24 TalvaScan | apps/explorer, services/indexer | Full indexed validator/governance/vesting/receipt views, PostgreSQL operations and verifiable query coverage. |
| §25 Exchange / wallet | protocol, development docs and SDK | Validated exchange and Trust Wallet adapters; no claim of vendor support. |
| §26 Interoperability | docs/security, supported profile | No initial bridge. Future bridges require separately verified PQ authority and finality. |
| §27 Governance | launch gates, economics | Authenticated proposal, rollout, activation, migration, independent operators, safe halt and preservation tests. |
| §28 Infrastructure | scripts/devnet.py, docs/operations | Network deployment, backups, restore, alerting, signed snapshots, real topology. |
| §29 Supply chain | verify workflow, dependency locks, release gate | Signed/reproducible artifacts, complete SBOM and dependency audit. |
| §30 Correctness | component tests, scripts/live-proof.mjs | Complete threat-matrix and distributed end-to-end acceptance suite. |
| §31 Milestones | verification, launch gates | Publish actual milestone status, not implied completion. |
| §32 Demo | scripts/live-proof.mjs, SDK demo and component tests | The authoritative 22 steps are not certified as one end-to-end run. |
| §33 Handoff | README, docs/operations, docs/verification | Signed distribution, recovery materials and targeted external review. |
| §34 Autonomous progress | component workstreams and integrated verification | Missing authority cannot be replaced by simulated approval. |
| §35 Owner Console | apps/owner-console, services/control-plane | Full live accounting/operational mapping, externally supervised recovery, company threshold actions. |
| §36 Controlled deployment | services/deploy-agent, launch gates | Production promotions and service deployment require exact independently authorized manifest; no public changes. |
| §37 Leadership | benchmark and threat-model evidence | No world-leading performance/security claim; multi-country or independent measurements not yet evidenced. |
| §38 Upstream references | master spec, dependency matrix and locks | Security advisory updates and upstream compatibility rechecks before release. |
| §39 Start | README, tested development commands | Production activation remains explicitly blocked. |
