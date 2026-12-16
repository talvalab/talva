# Administrative trust boundary — local development only

An untrusted browser, stale local RPC, stolen cookie, tampered request or stale backup must not silently authorize an owner action. Bind single-use ML-DSA-65 proofs to this origin, service, network, instance, key epoch, action, exact intent and expiration. A second login revokes the first. Private reads require the session; origin, CSRF and fresh operation proofs protect writes. Browser data is a rendering surface, not authority. Treat RPC as a diagnostic source, not finality or a proof of ownership. Never send credentials to RPC.

The separate CLI is the approval surface. Review the complete challenge on the signing host and verify origin, instance ID and scope independently. Same-machine malware, compromised signer, browser extension, filesystem/KMS administrator, fraudulent RPC, log truncation after backup, compromised dependencies, collusion and coercion remain risks. Pin a signed audit checkpoint independently. Keep recovery authority offline and separate. Independent key generation in one demo process does not create independent operators. A stolen key requires recovery and revocation, not a password reset.

## Additional owner actions

A signed command may update a private budget, address label or review record,
create a host-local snapshot, test recovery, freeze the current owner epoch,
publish a bounded maintenance instruction for an enrolled local listener or
promote one previously approved status artifact. Review each request on the
offline machine. Every operation is specific to the current session. Public
maintenance evidence omits the session tag and the service keeps that binding
privately until confirmation.

Site journal verification and the encrypted owner ledger are separate writes.
An interruption between them can require reconciliation. Unknown state must
never be treated as permission to repeat a command. The emergency lock blocks
new logins and owner commands. It is not a substitute for operator isolation,
independent recovery holders or revocation of unrelated credentials.

Cache only operational status in memory. A signed export can contain private
business data, IDs and public approval evidence. Never upload a backup,
report or screenshot of a real owner session to public services. The optional
Labs import checks selected files against an operator-provided digest and
does not authenticate the operator or prove an external event.

## Staging

The staging agent accepts a single declarative static-status service artifact and narrow configuration, never an executable, URL or script. Nothing here can instruct a public node, broadcast a transfer, consume a treasury signature on-chain or roll back consensus. Staging only; do not expose this development service or its data directory on a public host. A future production deployment requires independent review, managed TLS, isolated hosts, hardware-backed custody, durable external audit retention, a proven live chain verifier and production-specific policy.

## Diagnostic data

The authenticated overview contains bounded local observations. Console
rejections can be caused by mistakes or expired sessions. The optional
[site counter files](edge-signals.md) are unsigned, can be altered or
withheld by the writer and must never authorize commands. A failed probe
does not establish an outage elsewhere. No automatic lock, pause, recovery
or change in signing authority follows from a signal.

Console history is volatile. Startup, clock changes, sampling gaps and the
retention limit constrain the evidence. Treat screenshots and local reports
as private. Keep the signed audit chain and independent evidence separate.
There is no visibility into upstream denial of service or a host that has
stopped reporting altogether.
