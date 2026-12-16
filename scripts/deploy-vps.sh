#!/usr/bin/env bash
# Build the server image and run it on a VPS behind Caddy (HTTPS via the API host name).
#
#   scripts/deploy-vps.sh             build, ship, write the env file, add the Caddy site if missing, (re)start
#   scripts/deploy-vps.sh --no-build  reuse the image already on the VPS; rewrite the env file and restart
#
# Settings (environment, defaults in brackets):
#   VPS          ssh target                          [root@187.127.137.136]
#   API_HOST     public host name served by Caddy    [lastcall-api.187-127-137-136.sslip.io]
#   HOST_PORT    local port on the VPS (127.0.0.1)   [8810]
#   DASHBOARD_ORIGIN  the site origin allowed by CORS, e.g. https://last-call-xxx.vercel.app
#   CHAIN_ID [84532]  RPC_URL [https://base-sepolia-rpc.publicnode.com]
#   SOURCE       head = server code from the last commit, worktree = files on disk   [head]
#
# Secrets: CENTAUR_API_KEY (server/.env.local) and OPENER/AGENT/PROPOSER_PRIVATE_KEY (contracts/.env)
# are piped over ssh into /etc/lastcall/lastcall.env (root, 0600). They are never printed, never put
# on a command line and never baked into the image. The build context is staged from an allow-list,
# so no .env file can reach it.
#
# On the VPS this touches only: the lastcall-api container and images, the lastcall-data volume,
# /etc/lastcall/, and one appended site block in /etc/caddy/Caddyfile (backed up first, validated,
# restored if validation fails).
set -euo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

VPS="${VPS:-root@187.127.137.136}"
API_HOST="${API_HOST:-lastcall-api.187-127-137-136.sslip.io}"
HOST_PORT="${HOST_PORT:-8810}"
CHAIN_ID="${CHAIN_ID:-84532}"
# Not https://sepolia.base.org: it limits eth_getLogs to 200 blocks and the server reads events in
# 9,000-block steps, so the chain view never syncs there (HTTP 413).
RPC_URL="${RPC_URL:-https://base-sepolia-rpc.publicnode.com}"
DASHBOARD_ORIGIN="${DASHBOARD_ORIGIN:-}"
NAME=lastcall-api
VOLUME=lastcall-data
SOURCE="${SOURCE:-head}"   # head: build from the last commit; worktree: from the files on disk
BUILD=1
[ "${1:-}" = "--no-build" ] && BUILD=0

SSH=(ssh -o BatchMode=yes -o ConnectTimeout=20 "$VPS")
[ -d "$HOME/.docker/bin" ] && PATH="$HOME/.docker/bin:$PATH"
need ssh docker git

DEP="$ROOT/contracts/deployments/$CHAIN_ID.json"
[ -f "$DEP" ] || die "$DEP missing: deploy the contracts first (make deploy-sepolia)"
[ -f "$ROOT/server/.env.local" ] || die "server/.env.local missing (CENTAUR_API_KEY)"
[ -f "$ROOT/contracts/.env" ] || die "contracts/.env missing (role keys)"
for k in OPENER_PRIVATE_KEY AGENT_PRIVATE_KEY PROPOSER_PRIVATE_KEY; do
  grep -qE "^$k=." "$ROOT/contracts/.env" || die "$k missing in contracts/.env"
done
grep -qE '^CENTAUR_API_KEY=.' "$ROOT/server/.env.local" || die "CENTAUR_API_KEY missing in server/.env.local"
[ -n "$DASHBOARD_ORIGIN" ] || warn "DASHBOARD_ORIGIN unset: only same-origin (Vercel rewrite) calls will work"

TAG="$NAME:$(git -C "$ROOT" rev-parse --short HEAD)-$(date +%Y%m%d%H%M%S)"

if [ "$BUILD" = 1 ]; then
  CTX="$(mktemp -d)"
  trap 'rm -rf "$CTX"' EXIT
  FILES=(server/package.json server/package-lock.json server/tsconfig.json server/src server/data/replay.json contracts/abi)
  if [ "$SOURCE" = worktree ]; then
    (cd "$ROOT" && tar cf - "${FILES[@]}") | tar xf - -C "$CTX"
  else
    # Committed code only, so half-done local edits never ship.
    git -C "$ROOT" archive HEAD "${FILES[@]}" | tar xf - -C "$CTX"
  fi
  cp "$ROOT/server/Dockerfile" "$ROOT/server/docker-entrypoint.sh" "$CTX/server/"
  mkdir -p "$CTX/contracts/deployments"
  cp "$DEP" "$CTX/contracts/deployments/"
  say "building $TAG for linux/amd64"
  docker build --platform linux/amd64 -f "$CTX/server/Dockerfile" -t "$TAG" "$CTX"
  say "shipping image to $VPS"
  docker save "$TAG" | gzip -1 | "${SSH[@]}" 'gunzip | docker load'
else
  TAG="$("${SSH[@]}" "docker inspect -f '{{.Config.Image}}' $NAME")"
  say "reusing $TAG"
fi

say "writing /etc/lastcall/lastcall.env on the VPS (values not shown)"
{
  grep -E '^CENTAUR_API_KEY=' "$ROOT/server/.env.local"
  grep -E '^(OPENER_PRIVATE_KEY|AGENT_PRIVATE_KEY|PROPOSER_PRIVATE_KEY)=' "$ROOT/contracts/.env"
  printf 'CHAIN_ID=%s\nRPC_URL=%s\nDEPLOYMENT_FILE=/app/contracts/deployments/%s.json\n' "$CHAIN_ID" "$RPC_URL" "$CHAIN_ID"
  printf 'PUBLIC_BASE_URL=https://%s\nDASHBOARD_ORIGIN=%s\nPORT=8787\n' "$API_HOST" "$DASHBOARD_ORIGIN"
} | "${SSH[@]}" 'mkdir -p /etc/lastcall && chmod 700 /etc/lastcall && install -m600 -o root -g root /dev/stdin /etc/lastcall/lastcall.env'

say "ensuring the Caddy site for $API_HOST"
"${SSH[@]}" "API_HOST='$API_HOST' HOST_PORT='$HOST_PORT' bash -s" <<'REMOTE'
set -euo pipefail
CF=/etc/caddy/Caddyfile
if grep -qF "$API_HOST {" "$CF"; then
  echo "caddy: site already present"
else
  BAK="$CF.bak.lastcall-$(date +%Y%m%d%H%M%S)"
  cp -p "$CF" "$BAK"
  printf '\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "$API_HOST" "$HOST_PORT" >>"$CF"
  if caddy validate --config "$CF" --adapter caddyfile >/dev/null 2>&1; then
    systemctl reload caddy
    echo "caddy: site added (backup $BAK)"
  else
    cp -p "$BAK" "$CF"
    echo "caddy: validation failed, Caddyfile restored" >&2
    exit 1
  fi
fi
REMOTE

say "starting $NAME on 127.0.0.1:$HOST_PORT"
"${SSH[@]}" "TAG='$TAG' NAME='$NAME' VOLUME='$VOLUME' HOST_PORT='$HOST_PORT' bash -s" <<'REMOTE'
set -euo pipefail
docker volume inspect "$VOLUME" >/dev/null 2>&1 || docker volume create "$VOLUME" >/dev/null
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --restart unless-stopped \
  -p "127.0.0.1:$HOST_PORT:8787" \
  --env-file /etc/lastcall/lastcall.env \
  -v "$VOLUME:/app/server/data" \
  --tmpfs /run/lastcall:uid=1000,gid=1000,mode=0700 \
  --memory 768m --log-opt max-size=20m --log-opt max-file=3 \
  "$TAG" >/dev/null
# keep only the running image of ours
docker images --format '{{.Repository}}:{{.Tag}}' | grep "^$NAME:" | grep -vxF "$TAG" | xargs -r docker rmi >/dev/null 2>&1 || true
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$HOST_PORT/api/health" >/dev/null 2>&1; then break; fi
  sleep 2
done
docker ps --filter "name=^/$NAME$" --format '{{.Names}} {{.Image}} {{.Status}} {{.Ports}}'
curl -fsS "http://127.0.0.1:$HOST_PORT/api/health"; echo
REMOTE

say "public check: https://$API_HOST/api/health"
curl -fsS --max-time 30 "https://$API_HOST/api/health" && echo
