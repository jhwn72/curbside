#!/bin/bash
# Saves an API key from the Mac clipboard into apps/api/.env without ever printing it.
# Usage: copy a key, then run: scripts/set-key.sh ANTHROPIC_API_KEY
set -e
name="$1"
root="$(cd "$(dirname "$0")/.." && pwd)"
env="$root/apps/api/.env"
[ -n "$name" ] || { echo "Usage: scripts/set-key.sh NAME"; exit 1; }
[ -f "$env" ] || cp "$root/apps/api/.env.example" "$env"
val="$(pbpaste | tr -d '[:space:]')"
[ -n "$val" ] || { echo "Clipboard is empty. Copy the key first."; exit 1; }
bad() { echo "That doesn't look like a $1. Nothing was saved."; exit 1; }
case "$name" in
  ANTHROPIC_API_KEY) [[ "$val" == sk-ant-* ]] || bad "Anthropic key (starts with sk-ant-)";;
  TAVILY_API_KEY) [[ "$val" == tvly-* ]] || bad "Tavily key (starts with tvly-)";;
  COURTLISTENER_TOKEN) [[ "$val" =~ ^[0-9a-f]{40}$ ]] || bad "CourtListener token (40 letters and numbers)";;
  RESEND_API_KEY) [[ "$val" == re_* ]] || bad "Resend key (starts with re_)";;
esac
{ grep -v "^$name=" "$env" || true; printf '%s=%s\n' "$name" "$val"; } > "$env.tmp"
mv "$env.tmp" "$env"; chmod 600 "$env"
printf '' | pbcopy
echo "Saved $name (ending in ${val: -4}) to apps/api/.env and cleared your clipboard."
