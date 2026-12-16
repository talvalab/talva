# 07 — GitHub, engineering and release status

## The repository is the source of truth

- [Original requirements](../../MASTER_PROMPT.md) and [traceability](../requirements.md)
  establish scope. A requirement in the document is not an implemented feature.
- [Verification](../verification.md) links evidence. State the exact revision,
  platform, command, result and gaps. Keep test-only outputs labelled.
- [Dependency matrix](../architecture/dependency-matrix.md) distinguishes
  directly tested upstream libraries from the preferred stack considered.
- [Security policy](../../SECURITY.md) explains private incident disclosure.
  Never put a password, key, backup, customer data or exploit detail in an issue.
- Prefer an auditable public-review sequence: checkout, verify dependencies,
  tests, development evidence, independent review, exact manifest, explicit
  authorization. The repo remains private unless the owner changes visibility.

## Reproduce checks

```sh
make bootstrap
make test
make devnet-smoke
make security-check
python3 scripts/package_chrome.py
```

The Linux GitHub job and a browser test can demonstrate development
characteristics; neither demonstrates live Windows Native Messaging,
Web Store review or production safety. Rebuild a Chrome ZIP from the same
revision and compare SHA-256 before use. Store packaging checks separately from
any future vendor-signed release.

Use the issue form for a reproducible problem or a proposed feature, and link
the exact source or run. Choose development-only actions by default. For
potential security incidents use the private route in SECURITY.md.
