SHELL := /bin/bash
export PATH := $(HOME)/.foundry/bin:$(PATH)

.PHONY: help dev preview build e2e test test-contracts test-server test-server-live test-dashboard \
        deploy-local deploy-sepolia deploy-sepolia-check check-links lint-scripts install demo demo-stop

help:
	@echo "make dev                 anvil + contracts + API + dashboard + landing, one command"
	@echo "make preview             build the dashboard, serve landing + /app + /api on one origin (:8080)"
	@echo "make demo                click-only local demo: open, settled and reversed markets on :8080 (stays running)"
	@echo "make demo-stop           stop what make demo started"
	@echo "make e2e                 end-to-end check on a throwaway local chain"
	@echo "make test                contracts, server unit and dashboard tests"
	@echo "make test-server-live    server checks against the real Centaur API (needs a key)"
	@echo "make deploy-local        deploy to anvil on :8545"
	@echo "make deploy-sepolia      deploy to Base Sepolia (checks the deployer balance first)"
	@echo "make check-links         no X links, no personal names"

install:
	cd server && npm ci
	cd dashboard && npm ci

dev:
	./scripts/dev.sh

build:
	cd dashboard && VITE_API_BASE= npm run build

preview: build
	@echo "API expected at $${API_URL:-http://127.0.0.1:8787} (start it with: npm --prefix server run dev)"
	PORT=$${PORT:-8080} node scripts/serve.mjs

e2e:
	./scripts/e2e.sh

demo:
	./scripts/demo-prep.sh

demo-stop:
	./scripts/demo-stop.sh

test: test-contracts test-server test-dashboard

test-contracts:
	cd contracts && forge test

test-server:
	cd server && npm test

test-server-live:
	cd server && npm run test:contract

test-dashboard:
	cd dashboard && npm run typecheck && npm test

deploy-local:
	$(MAKE) -C contracts deploy-local

deploy-sepolia:
	./scripts/deploy-base-sepolia.sh

deploy-sepolia-check:
	./scripts/deploy-base-sepolia.sh --check

check-links:
	./scripts/check-links.sh

lint-scripts:
	@if command -v shellcheck >/dev/null; then shellcheck -x scripts/*.sh; else for f in scripts/*.sh; do bash -n "$$f" || exit 1; done; echo "bash -n ok (shellcheck not installed)"; fi
	node --check scripts/serve.mjs
