# Isolated Compose development topology

Candidate recipe, not production. Docker was not available in the local validation environment, so this recipe is unverified there. The Go and Debian image manifests are pinned by digest. The final image installs Debian's Python package on build; full bit-for-bit image reproducibility is not claimed.

```sh
docker compose -f infra/compose/compose.yaml up --build
docker compose -f infra/compose/compose.yaml exec devnet python3 scripts/devnet.py status
docker compose -f infra/compose/compose.yaml down
```

The container has no external network and no published ports; the four validators communicate over its loopback. The named volume keeps development state and must never be reused for public launch. Start the native host profile when you want to open the website and explorer in a desktop browser. Public operations, databases, TLS, monitoring and independent nodes require their own reviewed deployments; no compose task performs those actions.
