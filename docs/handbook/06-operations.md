# 06 — Private operations and recovery

Use the [Owner Console guide](../../services/control-plane/README.md) only on a
trusted development machine. Bootstrap local test state and a narrowly scoped
TLS certificate according to that guide. Never place production signing
material or operator configuration in GitHub, an extension, a public website
or a support message.

| Responsibility | Keep separate from |
|---|---|
| Read operator state / company ledger | Sign payments, validator votes or deployments |
| Native wallet custody | Browser UI, public address sharing and merchant monitoring |
| Staging deployment approval | Fleet-wide or public production activation |
| Backup | Restore and recovery verification |
| GitHub workflow test | Release authorization, audit and launch |

The console supports local authorization and reviewed staging checks; this is
not evidence of production fleet management, production wallet control or
operator availability. Public site routes do not serve private measures or
control-plane data.

## Recovery exercise

1. Use a disposable test environment, independent from production keys and
   communications. Confirm exact versions and expected chain identity.
2. Inventory the ledger, source revision, node state, identity recovery and
   approved deployment metadata. Keep secrets separately protected.
3. Restore a copy off-host. Validate the data before re-enabling any sender or
   signer. Never copy a production validator private key into two live
   processes or assume an old signer state is safe.
4. Verify independent receipts and release controls. Record what remained
   unavailable, how much state was recovered, and how long the exercise took.
5. Stop and preserve logs if identities contradict or the runtime would need to
   overwrite authenticated chain state. Do not force a reset to hide ambiguity.

Use the [launch checklist](../operations/launch.md) and the
[threat model](../security/threat-model.md) before any real deployment.
