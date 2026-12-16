#!/bin/sh
# Container entrypoint for the Last Call server.
# 1. Copies the committed replay table into the data volume (the image is the source of truth for it).
# 2. The server reads the role keys from a dotenv file (CONTRACTS_ENV_FILE). In the container they
#    arrive as environment variables, so they are written to a private file on /run/lastcall
#    (mount a tmpfs there) and removed from the environment before node starts. Nothing is printed.
set -eu
umask 077

DATA_DIR="${DATA_DIR:-/app/server/data}"
mkdir -p "$DATA_DIR"
cp /app/seed/replay.json "$DATA_DIR/replay.json"

if [ -z "${CONTRACTS_ENV_FILE:-}" ]; then
  dir=/run/lastcall
  [ -w "$dir" ] || dir="$(mktemp -d)"
  f="$dir/roles.env"
  : >"$f"
  for k in OPENER_PRIVATE_KEY AGENT_PRIVATE_KEY PROPOSER_PRIVATE_KEY; do
    eval "v=\${$k:-}"
    [ -n "$v" ] && printf '%s=%s\n' "$k" "$v" >>"$f"
    unset "$k"
  done
  v=""
  export CONTRACTS_ENV_FILE="$f"
fi

exec node dist/main.js "$@"
