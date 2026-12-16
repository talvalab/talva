SHELL := /bin/bash
.DEFAULT_GOAL := doctor
.PHONY: doctor bootstrap build test devnet-up devnet-status devnet-smoke demo site-dev sites-dev indexer-dev owner-dev wallet-dev security-check economics-simulate bench release-check chrome-package labs-disposable

doctor:
	python3 scripts/devnet.py doctor
	@node -v
	@python3 --version

bootstrap:
	install -d -m 700 .local
	@test -s chain/go.sum || (echo 'Chain dependency lock is missing' >&2; exit 1)
	bash scripts/go.sh mod download
	npm --cache "$(CURDIR)/.local/npm" --prefix contracts ci --ignore-scripts
	npm --cache "$(CURDIR)/.local/npm" --prefix apps/wallet-desktop ci --ignore-scripts

build:
	mkdir -p chain/.build
	bash scripts/go.sh build -trimpath -o .build/talvad ./cmd/talvad

test:
	python3 scripts/check.py

labs-disposable:
	python3 scripts/labs.py --disposable

devnet-up: build
	python3 scripts/devnet.py up

devnet-status:
	python3 scripts/devnet.py status

devnet-smoke: build
	python3 scripts/devnet.py smoke

demo:
	node scripts/live-proof.mjs
	npm --prefix contracts run demo

site-dev:
	node apps/site/server.mjs

sites-dev:
	node apps/site/sites-dev.mjs

indexer-dev:
	install -d -m 700 .local
	@[[ "$${TALVA_GENESIS_SHA256:-}" =~ ^[0-9a-fA-F]{64}$$ ]] || (echo 'Set verified TALVA_GENESIS_SHA256; see docs/operations/indexer.md' >&2; exit 1)
	node services/indexer/server.mjs ".local/blocks-$$TALVA_GENESIS_SHA256.sqlite"

owner-dev:
	@test -n "$(OWNER_STATE)" -a -n "$(OWNER_SEALING_KEY)" || (echo 'See the Owner Console runbook; supply isolated paths via environment.' >&2; exit 1)
	node services/control-plane/cli.mjs serve "$(OWNER_STATE)" "$(OWNER_SEALING_KEY)"

wallet-dev:
	bash apps/wallet-desktop/build.sh

security-check:
	python3 scripts/check.py --source-only

economics-simulate:
	install -d -m 700 .local
	python3 -m economics.simulator --out .local/economics

bench:
	node scripts/bench.mjs

release-check:
	python3 scripts/release_gate.py

chrome-package:
	python3 scripts/package_chrome.py
