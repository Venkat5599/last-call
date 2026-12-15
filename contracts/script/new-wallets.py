#!/usr/bin/env python3
"""Generate role wallets for Last Call.

Writes private keys only to contracts/.env (mode 600) and addresses to
contracts/.env.addresses. Both files are gitignored. Keys are never printed.
Refuses to overwrite an existing contracts/.env.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV = os.path.join(ROOT, ".env")
ADDRS = os.path.join(ROOT, ".env.addresses")
ROLES = ["DEPLOYER", "OPENER", "AGENT", "PROPOSER"]
KEY_RE = re.compile(r"^0x[0-9a-fA-F]{64}$")
ADDR_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")


def cast(*args):
    return subprocess.run(["cast", *args], check=True, capture_output=True, text=True).stdout.strip()


def new_wallet():
    data = json.loads(cast("wallet", "new", "--json"))
    # Seen shapes: {"success":..,"data":[{...}]}, [{...}], {...}
    if isinstance(data, dict) and "data" in data:
        data = data["data"]
    if isinstance(data, list):
        data = data[0]
    key = data.get("private_key") or data.get("privateKey")
    addr = data.get("address")
    if not key or not KEY_RE.match(key):
        sys.exit("unexpected private key format from cast")
    if not addr or not ADDR_RE.match(addr):
        sys.exit("unexpected address format from cast")
    derived = cast("wallet", "address", "--private-key", key)
    if derived.lower() != addr.lower():
        sys.exit("cast wallet address does not match the generated address")
    return key, derived


def main():
    if os.path.exists(ENV):
        sys.exit(f"{ENV} exists; not overwriting. Delete it first to rotate keys.")
    keys, addrs = {}, {}
    for role in ROLES:
        keys[role], addrs[role] = new_wallet()

    fd = os.open(ENV, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("# Private keys for the Last Call role wallets. Test networks only. Never commit.\n")
        for role in ROLES:
            f.write(f"{role}_PRIVATE_KEY={keys[role]}\n")
    os.chmod(ENV, 0o600)

    with open(ADDRS, "w") as f:
        f.write("# Role addresses. OWNER is the deployer.\n")
        f.write(f"DEPLOYER={addrs['DEPLOYER']}\n")
        f.write(f"OPENER={addrs['OPENER']}\n")
        f.write(f"AGENT={addrs['AGENT']}\n")
        f.write(f"PROPOSER={addrs['PROPOSER']}\n")
        f.write(f"OWNER={addrs['DEPLOYER']}\n")

    for role in ROLES:
        print(f"{role:9s} {addrs[role]}")
    print(f"keys written to {ENV} (600), addresses to {ADDRS}")


if __name__ == "__main__":
    main()
