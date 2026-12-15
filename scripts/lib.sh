#!/usr/bin/env bash
# Shared helpers for the scripts in this folder. Sourced, not run.
# bash 3.2 compatible (macOS default shell), no GNU-only tools, no `timeout`.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export ROOT
# Foundry installs to ~/.foundry/bin and is often not on PATH in non-login shells.
if [ -d "$HOME/.foundry/bin" ]; then
  PATH="$HOME/.foundry/bin:$PATH"
  export PATH
fi

say() { printf '%s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

have() { command -v "$1" >/dev/null 2>&1; }

need() {
  local c missing=""
  for c in "$@"; do
    have "$c" || missing="$missing $c"
  done
  [ -z "$missing" ] || die "missing tools:$missing (Foundry: https://getfoundry.sh, Node 22+, python3, curl)"
}

# True when something listens on TCP port $1 on localhost.
port_busy() {
  if have lsof; then
    lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1
  fi
}

# Poll a URL until it answers 2xx/3xx. wait_http URL SECONDS
wait_http() {
  local url="$1" secs="${2:-30}" i=0
  while [ "$i" -lt "$((secs * 4))" ]; do
    if curl -fsS -o /dev/null --max-time 2 "$url" 2>/dev/null; then return 0; fi
    sleep 0.25
    i=$((i + 1))
  done
  return 1
}

# True when an EVM JSON-RPC answers at $1.
rpc_up() { cast chain-id --rpc-url "$1" >/dev/null 2>&1; }

wait_rpc() {
  local url="$1" secs="${2:-15}" i=0
  while [ "$i" -lt "$((secs * 5))" ]; do
    rpc_up "$url" && return 0
    sleep 0.2
    i=$((i + 1))
  done
  return 1
}

# Read one KEY from a dotenv file without echoing it anywhere. env_get FILE KEY
env_get() {
  local file="$1" key="$2" line
  [ -f "$file" ] || return 1
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      "$key="*)
        line="${line#*=}"
        line="${line%\"}"
        line="${line#\"}"
        printf '%s' "$line"
        return 0
        ;;
    esac
  done <"$file"
  return 1
}

# Value of a top-level key in a JSON file. json_get FILE KEY
json_get() {
  python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$1" "$2"
}

# Has the server package got an entry point we can run? Prints it.
server_entry() {
  local f
  for f in src/main.ts src/index.ts src/server.ts; do
    if [ -f "$ROOT/server/$f" ]; then
      printf '%s' "$f"
      return 0
    fi
  done
  return 1
}

# Install node deps in $1 if node_modules is missing.
ensure_node_modules() {
  local dir="$1"
  [ -f "$dir/package.json" ] || return 1
  if [ ! -d "$dir/node_modules" ]; then
    say "installing npm packages in ${dir#"$ROOT"/} (first run only)"
    if [ -f "$dir/package-lock.json" ]; then
      (cd "$dir" && npm ci --no-audit --no-fund >/dev/null) || return 1
    else
      (cd "$dir" && npm install --no-audit --no-fund >/dev/null) || return 1
    fi
  fi
  return 0
}
