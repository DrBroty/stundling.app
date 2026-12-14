#!/bin/sh
# Holt einen Commit (Standard: origin/live) und baut ihn per Blau/Grün.
#   sh deploy/update.sh            # origin/live
#   sh deploy/update.sh <commit>   # bestimmter Commit
# Exit 3 = läuft schon.
set -eu
cd "$(dirname "$0")/.."

exec 9>.update.lock
flock -n 9 || { echo "Update läuft schon."; exit 3; }

[ -f .env ] || { echo "FEHLER: .env fehlt (siehe docs/DEPLOY.md)" >&2; exit 1; }
set -a; . ./.env; set +a

git fetch -q origin +refs/heads/main:refs/remotes/origin/main +refs/heads/live:refs/remotes/origin/live
ziel="${1:-$(git rev-parse origin/live)}"
git checkout -q --detach "$ziel"
echo "Stand: $(git log -1 --format='%h %s')"
GIT_SHA="$ziel" sh deploy/blau-gruen.sh bauen
