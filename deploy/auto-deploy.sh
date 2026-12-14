#!/bin/sh
# Vom systemd-Timer jede Minute gestartet. GitHub setzt den Branch "live" erst, wenn die CI auf main grün ist
# (.github/workflows/ci.yml). Ist dort ein neuer Commit, der auch auf main liegt → update.sh (Blau/Grün).
# Ein fehlgeschlagener Commit wird nicht immer wieder versucht: erst der nächste neue Commit oder `sh deploy/update.sh`.
# Log: journalctl -u stundling-deploy -n 100
set -u
cd "$(dirname "$0")/.."
FEHLER_DATEI=deploy/.auto-deploy-fehler

git fetch -q origin +refs/heads/main:refs/remotes/origin/main +refs/heads/live:refs/remotes/origin/live 2>&1 \
  || { echo "git fetch fehlgeschlagen (Netz/GitHub?), nächster Versuch beim nächsten Lauf"; exit 0; }

ziel="$(git rev-parse origin/live 2>/dev/null)" || exit 0
if [ "$(git rev-parse HEAD)" = "$ziel" ]; then exit 0; fi
if [ "$(cat "$FEHLER_DATEI" 2>/dev/null)" = "$ziel" ]; then exit 0; fi
if ! git merge-base --is-ancestor "$ziel" origin/main; then
  echo "Branch live ($ziel) liegt nicht auf main. Kein Update."
  echo "$ziel" > "$FEHLER_DATEI"; exit 1
fi

echo "Neuer Stand auf live: $(git log -1 --format='%h %s' "$ziel")"
rc=0
sh deploy/update.sh "$ziel" || rc=$?
[ "$rc" = 3 ] && exit 0
if [ "$rc" = 0 ]; then rm -f "$FEHLER_DATEI"; else echo "$ziel" > "$FEHLER_DATEI"; fi
exit "$rc"
