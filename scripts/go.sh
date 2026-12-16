#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root/chain"
private_go="$root/chain/.build/go/bin/go"
if [[ -n "${TALVA_GO:-}" ]]; then
  go_cmd="$TALVA_GO"
elif [[ -x "$private_go" ]]; then
  go_cmd="$private_go"
else
  go_cmd="$(command -v go || true)"
fi
if [[ -z "$go_cmd" ]] || ! "$go_cmd" version 2>/dev/null | grep -q '^go version go'; then
  echo 'Go compiler not found. Install the version declared in chain/go.mod; set TALVA_GO if needed.' >&2
  exit 1
fi
mkdir -p .build/go-cache .build/mod
export GOCACHE="${GOCACHE:-$root/chain/.build/go-cache}"
export GOMODCACHE="${GOMODCACHE:-$root/chain/.build/mod}"
export GOTOOLCHAIN=local
exec "$go_cmd" "$@"
