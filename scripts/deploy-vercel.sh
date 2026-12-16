#!/usr/bin/env bash
# Deploy the landing (web/) and the dashboard (dashboard/dist at /app/) to Vercel as static files,
# with /api/* rewritten to the server on the VPS.
#
#   scripts/deploy-vercel.sh
#
# Settings (environment, defaults in brackets):
#   VERCEL_PROJECT   project name                            [last-call]
#   API_ORIGIN       where /api/* goes                       [https://lastcall-api.187-127-137-136.sslip.io]
#   PUBLIC_SITE_URL  the production alias, e.g. https://last-call-xxx.vercel.app. Used to make og:image
#                    and og:url absolute in the uploaded copy (web/ itself is not edited). When unset,
#                    the script deploys once, reads the alias Vercel assigned and deploys again with it.
#   OUT              assembled folder                         [$TMPDIR/lc-vercel]
#
# The folder is assembled from web/ and dashboard/dist only, plus vercel.json from
# ops/vercel.json.template. It is not linked to git, so Vercel has no repo connection.
set -euo pipefail
# shellcheck source=scripts/lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

VERCEL_PROJECT="${VERCEL_PROJECT:-last-call}"
API_ORIGIN="${API_ORIGIN:-https://lastcall-api.187-127-137-136.sslip.io}"
API_ORIGIN="${API_ORIGIN%/}"
PUBLIC_SITE_URL="${PUBLIC_SITE_URL:-}"
OUT="${OUT:-${TMPDIR:-/tmp}/lc-vercel}"
OUT="${OUT%/}"
need node npm vercel

say "building the dashboard (VITE_API_BASE empty: calls /api on the same origin)"
(cd "$ROOT/dashboard" && VITE_API_BASE='' npm run build >/dev/null)
[ -f "$ROOT/dashboard/dist/index.html" ] || die "dashboard build produced no index.html"

assemble() {
  local site="$1" keep_link=""
  [ -d "$OUT/.vercel" ] && keep_link="$(mktemp -d)" && cp -R "$OUT/.vercel" "$keep_link/"
  rm -rf "$OUT"
  mkdir -p "$OUT/app"
  cp -R "$ROOT/web/." "$OUT/"
  cp -R "$ROOT/dashboard/dist/." "$OUT/app/"
  sed "s#__API_ORIGIN__#$API_ORIGIN#g" "$ROOT/ops/vercel.json.template" >"$OUT/vercel.json"
  [ -n "$keep_link" ] && cp -R "$keep_link/.vercel" "$OUT/" && rm -rf "$keep_link"
  if [ -n "$site" ]; then
    # Same rewrite scripts/serve.mjs applies when PUBLIC_SITE_URL is set.
    # SERVE_MJS goes in the environment, not argv: serve.mjs starts a server when argv[1] names it.
    OUT="$OUT" SITE="$site" SERVE_MJS="$ROOT/scripts/serve.mjs" node --input-type=module -e '
      import fs from "node:fs"; import path from "node:path";
      const { absolutizeOg } = await import(process.env.SERVE_MJS);
      const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) return e.name === "app" && d === process.env.OUT ? [] : walk(p);
        return p.endsWith(".html") ? [p] : [];
      });
      for (const f of walk(process.env.OUT)) {
        const rel = "/" + path.relative(process.env.OUT, f).split(path.sep).join("/");
        fs.writeFileSync(f, absolutizeOg(fs.readFileSync(f, "utf8"), process.env.SITE, rel));
      }'
  fi
  find "$OUT" -name '.env*' -not -path "$OUT/.vercel/*" -delete
}

deploy() {
  (cd "$OUT" && vercel deploy --prod --yes 2>&1) | tee "$OUT.log" >&2
}

alias_of() {
  # The project's own production alias (<project>[-suffix].vercel.app), never a team-scoped URL.
  # Text output says "Aliased: <url>"; non-TTY JSON output says "Production URL: <url>".
  grep -oE '(Aliased|Production URL): https://[a-z0-9-]+\.vercel\.app' "$OUT.log" | head -1 | sed -E 's/^[^:]+: //'
}

assemble "$PUBLIC_SITE_URL"
if [ ! -f "$OUT/.vercel/project.json" ]; then
  (cd "$OUT" && vercel link --yes --project "$VERCEL_PROJECT" >/dev/null 2>&1) || die "vercel link failed"
  rm -f "$OUT/.env.local" "$OUT"/.env*.local
  # A public site: turn off Vercel Authentication (it answers every request with a login wall).
  vercel project protection disable "$VERCEL_PROJECT" --sso >/dev/null 2>&1 || warn "could not disable deployment protection; check the project settings"
fi
deploy
SITE="$(alias_of || true)"
if [ -z "$PUBLIC_SITE_URL" ] && [ -n "$SITE" ]; then
  say "redeploying with og:image and og:url on $SITE"
  PUBLIC_SITE_URL="$SITE"
  assemble "$SITE"
  deploy
fi
[ -n "$PUBLIC_SITE_URL" ] || PUBLIC_SITE_URL="$SITE"
say "site: ${PUBLIC_SITE_URL:-see $OUT.log}"
if [ -n "$PUBLIC_SITE_URL" ]; then
  for p in / /app/ /api/health; do
    printf '%s %s\n' "$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$PUBLIC_SITE_URL$p")" "$p"
  done
  say "set DASHBOARD_ORIGIN=$PUBLIC_SITE_URL on the server: DASHBOARD_ORIGIN=$PUBLIC_SITE_URL scripts/deploy-vps.sh --no-build"
fi
