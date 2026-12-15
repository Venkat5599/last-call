export PATH := $(HOME)/.foundry/bin:$(PATH)

.PHONY: build test gas abi wallets deploy-local deploy-base-sepolia anvil-stop

build:
	forge build

test:
	forge test

gas:
	forge test --gas-report --match-contract LastCallPayoutTest

abi: build
	./script/export-abi.sh

wallets:
	python3 script/new-wallets.py

deploy-local:
	./script/deploy.sh local

deploy-base-sepolia:
	./script/deploy.sh base-sepolia

anvil-stop:
	@if [ -f cache/anvil.pid ]; then kill $$(cat cache/anvil.pid) 2>/dev/null || true; rm -f cache/anvil.pid; echo "anvil stopped"; else echo "no anvil pid file"; fi
