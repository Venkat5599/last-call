#!/usr/bin/env bash
# Policy check, run in CI and by `make check-links`.
#  1. No links to X in shipped content: web/, dashboard/src, server/src, scripts/, README.md, docs/.
#     Excluded on purpose: the filter code that blocks such links (dashboard/src/lib/api.ts,
#     server/src/core/citations.ts), test files and fixtures (they carry blocked links to prove
#     the filter works), and vendored contracts/lib/.
#  2. No personal names: the pattern below fails anywhere in the tree except node_modules/, .git/
#     and the local run logs in .dev/, .e2e/ and .demo/
# The patterns are assembled from pieces so this file never matches itself.
set -euo pipefail
cd "$(dirname "$0")/.."

host_x='(x|twitter)'
LINK_RE="https?://((www|mobile)\\.)?${host_x}\\.com/[A-Za-z0-9_]+"
NAME_RE="two""fer|sub""heeksh"
# The one allowed X link: the published demo post in README.md. Matched as the exact full URL
# (a longer path, extra digits or a query string is a different URL and still fails).
ALLOWED_URL_RE="https://x"'\.com/Archuser__/status/2133265765839343793'

status=0

targets=""
for p in web dashboard/src server/src scripts README.md docs; do
  [ -e "$p" ] && targets="$targets $p"
done
# shellcheck disable=SC2086
links="$(grep -rIEn --exclude-dir=node_modules --exclude-dir=.git \
  --exclude-dir=test --exclude-dir=tests --exclude-dir=__tests__ \
  --exclude='*.test.*' --exclude='*.spec.*' \
  "$LINK_RE" $targets 2>/dev/null |
  grep -v -e '^dashboard/src/lib/api\.ts:' -e '^server/src/core/citations\.ts:' |
  sed -E "s@${ALLOWED_URL_RE}([^A-Za-z0-9_/?#.=&%-]|\$)@\1@g" |
  grep -E "$LINK_RE" || true)"
if [ -n "$links" ]; then
  echo "FAIL: links to X in shipped content:"
  printf '%s\n' "$links" | cut -c1-200
  status=1
else
  echo "ok: no links to X in shipped content"
fi

# .dev/, .e2e/ and .demo/ are local, gitignored run logs that contain absolute paths.
names="$(grep -rIEin --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.dev --exclude-dir=.e2e --exclude-dir=.demo "$NAME_RE" . 2>/dev/null || true)"
if [ -n "$names" ]; then
  echo "FAIL: personal names found:"
  printf '%s\n' "$names" | cut -c1-200
  status=1
else
  echo "ok: no personal names"
fi

exit "$status"
