#!/bin/bash
# Makes the seed database the Vercel deployment ships (apps/api/seed/curbside.sqlite)
# from a local Curbside database, keeping only public records:
#   kept:    lawsuits, lawsuit_sources, firms, plaintiffs, rule_changes, help_programs,
#            radar stats and link checks, geocodes of lawsuit locations
#   removed: businesses (owner profiles, emails, rambles), matches, checklist, emails,
#            magic links, onboarding lookups, usage log, provider response cache
#
# Usage: scripts/vercel-seed.sh [path/to/curbside.sqlite]
#   default source: apps/api/data/curbside.sqlite in this checkout
# Safe while the radar is writing: it copies with SQLite's online backup.
# Then deploy: scripts/vercel-deploy.sh (or `vercel deploy`).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
src="${1:-$root/apps/api/data/curbside.sqlite}"
out="$root/apps/api/seed/curbside.sqlite"
[ -f "$src" ] || { echo "No database at $src"; exit 1; }
command -v sqlite3 >/dev/null || { echo "sqlite3 is not installed"; exit 1; }

mkdir -p "$(dirname "$out")"
tmp="$(mktemp -d)/seed.sqlite"
sqlite3 "$src" ".backup '$tmp'"

for t in alert_deliveries alert_email_records alert_tokens applicability_sources matches checklist_state emails magic_links onboarding_suggestions onboarding_lookups businesses usage cache; do
  if [ -n "$(sqlite3 "$tmp" "SELECT name FROM sqlite_master WHERE type='table' AND name='$t'")" ]; then
    sqlite3 "$tmp" "PRAGMA foreign_keys = OFF; DELETE FROM $t;"
  fi
done
# Geocodes: keep only points that are lawsuit locations (drops addresses typed during onboarding tests).
sqlite3 "$tmp" "DELETE FROM geocode_cache WHERE NOT EXISTS (SELECT 1 FROM lawsuits l WHERE l.lat = geocode_cache.lat AND l.lng = geocode_cache.lng);"
sqlite3 "$tmp" "PRAGMA journal_mode = DELETE; VACUUM;" >/dev/null

mv "$tmp" "$out"
echo "Seed written to apps/api/seed/curbside.sqlite ($(du -h "$out" | cut -f1 | tr -d ' '))"
for t in lawsuits lawsuit_sources rule_changes help_programs businesses; do
  n="$(sqlite3 "$out" "SELECT count(*) FROM $t" 2>/dev/null || echo "-")"
  echo "  $t: $n"
done
