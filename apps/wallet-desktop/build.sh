#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .build
for name in src/main:talva-wallet tests/vault:vault-test src/host:talva-connect; do
  "${CXX:-g++}" -std=c++20 -O2 -Wall -Wextra -Werror "${name%:*}.cpp" -lcrypto -o ".build/${name#*:}"
done
node tests/run.ts
python3 tests/terminal.py
