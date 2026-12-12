#!/bin/bash
# Copies the keys the public deployment needs from apps/api/.env into the linked
# Vercel project (Production and Preview), as Sensitive variables. Values go to
# the Vercel CLI on stdin and are never printed; the output shows names and the
# last 4 characters only.
#
# Usage (from a checkout linked with `vercel link`):
#   scripts/vercel-env.sh [path/to/apps/api/.env]
#   PUBLIC_WEB_URL=https://your-domain scripts/vercel-env.sh   (default https://curbside-black.vercel.app)
#
# Pushed when set in .env: ANTHROPIC_API_KEY, TAVILY_API_KEY, RESEND_API_KEY, EMAIL_FROM
# Always set (Production only, not secret): PUBLIC_WEB_URL, the public address that email links
#   (magic link, unsubscribe, delete) start with. Previews use their own URL. The .env value is for local dev.
# Generated here if the project doesn't have one yet: SESSION_SECRET (signs sessions and magic links)
# Never pushed: COURTLISTENER_TOKEN and ADMIN_TOKEN (the radar and admin refresh run on your Mac, not on Vercel)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
envfile="${1:-$root/apps/api/.env}"
[ -f "$envfile" ] || { echo "No .env at $envfile"; exit 1; }
[ -f "$root/.vercel/project.json" ] || { echo "This checkout isn't linked to a Vercel project. Run: vercel link"; exit 1; }
command -v vercel >/dev/null || export PATH="$(npm prefix -g)/bin:$PATH"

# Read one value from the .env file without sourcing it.
get() { { grep -E "^$1=" "$envfile" || true; } | tail -n 1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' | tr -d '\r'; }

push() {
  local name="$1" val="$2"
  printf '%s' "$val" | vercel env add "$name" --environment production,preview --sensitive --force --yes >/dev/null 2>&1 \
    && echo "  $name set (ends in ${val: -4})" \
    || { echo "  $name FAILED (run again, or check: vercel env ls)"; return 1; }
}

echo "Pushing to the linked Vercel project (Production + Preview):"
for name in ANTHROPIC_API_KEY TAVILY_API_KEY RESEND_API_KEY EMAIL_FROM; do
  val="$(get "$name")"
  if [ -n "$val" ]; then push "$name" "$val"; else echo "  $name not in .env, skipped"; fi
done

web="${PUBLIC_WEB_URL:-https://curbside-black.vercel.app}"
web="${web%/}"
if printf '%s' "$web" | vercel env add PUBLIC_WEB_URL production --force --yes >/dev/null 2>&1; then
  echo "  PUBLIC_WEB_URL set to $web (Production)"
else
  echo "  PUBLIC_WEB_URL FAILED (run again, or check: vercel env ls)"; exit 1
fi

if vercel env ls production 2>/dev/null | grep -q "SESSION_SECRET"; then
  echo "  SESSION_SECRET already set, kept (changing it signs everyone out)"
else
  push SESSION_SECRET "$(openssl rand -hex 32)"
fi
echo "Done. Redeploy for the new values to take effect."
