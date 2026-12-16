# DApp release review

This tool compares a **trusted, already built, local static directory** to an
independently retained fingerprint. It records exact file names, lengths, and
SHA-256 hashes, plus the intended origin, TALVA devnet genesis and chain ID.
It never runs the app, signs an operation, hosts the output, writes to the
network, or checks that remote bytes match. It is not an application audit.

On a supported development environment:

```sh
node packages/dapp-release/cli.mjs plan BUILT_DIRECTORY APP_ORIGIN GENESIS > release.json
node packages/dapp-release/cli.mjs verify BUILT_DIRECTORY APP_ORIGIN GENESIS REVIEWED_FINGERPRINT
node --test packages/dapp-release/release.test.mjs
```

Run against an application build that is owned by the current reviewer, stable,
and not being built or modified concurrently. Save the JSON **outside** the built
directory. Check the output and retain the fingerprint separately after reviewing
the intended origin, genesis, contents and external dependencies. An origin is
an exact HTTPS origin (no path) or a numeric loopback HTTP origin with an explicit
development port. Backends, environment variables, secrets, metadata external to
the built directory and remote scripts are outside this inventory. Do not use a
local match as evidence of wallet compatibility, authorization or public deploy.
