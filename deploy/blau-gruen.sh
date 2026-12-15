#!/bin/sh
# Blau/Grün-Deploy: neue Version startet NEBEN der alten. Caddy schaltet erst um,
# wenn /api/health der neuen Version ok ist. Bei einem Fehler bleibt die alte online.
#
#   sh deploy/update.sh              # normaler Weg (holt Code, ruft dieses Skript)
#   sh deploy/blau-gruen.sh zurueck  # zurück auf die vorige Version (ohne Bauen)
#   sh deploy/blau-gruen.sh status   # welche Farbe ist online
#
# Ablauf: Platz prüfen → Datenbank-Sicherung → Migration → andere Farbe bauen und starten
# → prüfen → Caddy umschalten → alte Farbe entfernen (Image bleibt als :vorher für "zurueck").
# Migrationen dürfen nur HINZUFÜGEN (alte und neue Version laufen kurz zusammen auf derselben DB).
set -eu

cd "$(dirname "$0")"
FARB_DATEI=.aktiv-farbe
ZIEL_DATEI=caddy/aktiv.caddy
PRUEF_SEKUNDEN="${PRUEF_SEKUNDEN:-120}"
WARTE_SEKUNDEN="${WARTE_SEKUNDEN:-15}"
export GIT_SHA="${GIT_SHA:-unknown}"
[ -f ../.env ] || { echo "FEHLER: .env fehlt" >&2; exit 1; }
set -a; . ../.env; set +a
export COMPOSE_ENV_FILES=../.env

log() { echo "[$(date +%H:%M:%S)] $*"; }
fehler() { echo "FEHLER: $*" >&2; exit 1; }
andere() { if [ "$1" = blau ]; then echo gruen; else echo blau; fi; }
aktive_farbe() { if [ -f "$FARB_DATEI" ]; then cat "$FARB_DATEI"; else echo keine; fi; }
frei_mb() { df -Pm / | awk 'NR==2 {print $4}'; }
dc() { docker compose "$@" </dev/null; }

ziel_schreiben() {
  cat > "$ZIEL_DATEI.tmp" <<EOT
# Automatisch von deploy/blau-gruen.sh geschrieben. Online ist gerade: $1
(app_ziel) {
	reverse_proxy app-$1:3000
}
EOT
  mv "$ZIEL_DATEI.tmp" "$ZIEL_DATEI"
  git update-index --skip-worktree "$ZIEL_DATEI" 2>/dev/null || true
}

caddy_neu_laden() {
  ausgabe="$(dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile 2>&1)" \
    || { echo "$ausgabe" >&2; return 1; }
}

# $1 = Farbe, $2 = erwarteter Commit (leer = egal)
pruefen() {
  farbe="$1"; commit="${2:-}"; antwort=""
  ende=$(( $(date +%s) + PRUEF_SEKUNDEN ))
  while [ "$(date +%s)" -lt "$ende" ]; do
    antwort="$(dc exec -T "app-$farbe" bun -e "fetch('http://localhost:3000/api/health').then(r=>r.text()).then(t=>console.log(t))" 2>/dev/null || true)"
    if echo "$antwort" | grep -q '"ok":true' \
      && { [ -z "$commit" ] || echo "$antwort" | grep -q "\"commit\":\"$commit\""; }; then
      return 0
    fi
    sleep 2
  done
  echo "Letzte Antwort von /api/health: ${antwort:-keine}" >&2
  return 1
}

# Prüfung von außen über Caddy (zeigt, dass das Umschalten wirklich gegriffen hat)
pruefen_ueber_caddy() {
  host="${APP_HOST:-mein.stundling.app}"; commit="${1:-}"; i=0
  while [ "$i" -lt 10 ]; do
    antwort="$(curl -sk --max-time 5 --resolve "$host:443:127.0.0.1" "https://$host/api/health" || true)"
    if echo "$antwort" | grep -q '"ok":true' \
      && { [ -z "$commit" ] || echo "$antwort" | grep -q "\"commit\":\"$commit\""; }; then
      return 0
    fi
    i=$((i + 1)); sleep 1
  done
  return 1
}

farbe_entfernen() {
  [ "$1" = keine ] && return 0
  dc rm -sf "app-$1" >/dev/null 2>&1 || true
  docker rmi "stundling-app:$1" >/dev/null 2>&1 || true
}

# $1 = alte Farbe, $2 = neue Farbe, $3 = erwarteter Commit
umschalten() {
  alt="$1"; neu="$2"; commit="${3:-}"
  log "Prüfe $neu (bis zu $PRUEF_SEKUNDEN s)"
  if ! pruefen "$neu" "$commit"; then
    dc logs --tail 40 "app-$neu" >&2 || true
    farbe_entfernen "$neu"
    fehler "$neu ist nicht gesund. $alt bleibt online, nichts umgeschaltet."
  fi
  log "Schalte Caddy auf $neu"
  ziel_schreiben "$neu"
  if [ "$alt" = keine ]; then
    caddy_neu_laden || fehler "Caddy-Reload fehlgeschlagen"
    pruefen_ueber_caddy "$commit" || log "Hinweis: über Caddy noch nicht erreichbar (Zertifikat/DNS?). Bitte https://mein.stundling.app/api/health prüfen."
  elif ! caddy_neu_laden || ! pruefen_ueber_caddy "$commit"; then
    log "Umschalten hat nicht geklappt, zurück auf $alt"
    ziel_schreiben "$alt"
    caddy_neu_laden || true
    farbe_entfernen "$neu"
    fehler "Caddy konnte nicht auf $neu umschalten. $alt bleibt online."
  fi
  echo "$neu" > "$FARB_DATEI"
  # bisherige Version als :vorher merken (für "zurueck"); nur ein zweiter Name, kein Platz
  if [ "$alt" != keine ]; then
    docker tag "stundling-app:$alt" stundling-app:vorher 2>/dev/null || true
    log "Online: $neu. Warte $WARTE_SEKUNDEN s, dann wird $alt entfernt"
    sleep "$WARTE_SEKUNDEN"
    farbe_entfernen "$alt"
  fi
}

# ---- Demo (demo.stundling.app): eigener Postgres, eigene Schlüssel. Ein Fehler hier stoppt nie das Deploy. ----
zufall() { head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }

demo_geheimnisse() {
  for name in DEMO_POSTGRES_PASSWORD DEMO_APP_DB_PASSWORD; do
    grep -q "^$name=" ../.env || echo "$name=$(zufall)" >> ../.env
  done
  grep -q "^DEMO_DATA_KEY=" ../.env || echo "DEMO_DATA_KEY=$(head -c 32 /dev/urandom | base64)" >> ../.env
  set -a; . ../.env; set +a
}

demo_timer_installieren() {
  geaendert=0
  for f in stundling-demo-reset.service stundling-demo-reset.timer; do
    cmp -s "systemd/$f" "/etc/systemd/system/$f" 2>/dev/null || { cp "systemd/$f" /etc/systemd/system/ && geaendert=1; }
  done
  if [ "$geaendert" = 1 ]; then systemctl daemon-reload; fi
  systemctl enable --now stundling-demo-reset.timer >/dev/null 2>&1 || true
}

# $1 = Farbe, deren Image die Demo bekommt
demo_aktualisieren() {
  log "Demo: Daten zurücksetzen und neue Version starten"
  demo_geheimnisse || return 1
  docker tag "stundling-app:$1" stundling-app:demo || return 1
  dc up -d --wait postgres-demo || return 1
  dc build demo-seed || return 1
  timeout --foreground -k 10 300 docker compose run --rm -T demo-seed </dev/null || return 1
  dc up -d --no-build --wait --force-recreate app-demo || return 1
  demo_timer_installieren
}

bauen() {
  demo_geheimnisse || true   # Demo-Schlüssel anlegen, bevor Compose die Datei liest
  alt="$(aktive_farbe)"
  if [ "$alt" = blau ]; then neu=gruen; else neu=blau; fi
  log "Online: $alt. Neue Version kommt nach: $neu"
  if [ "$alt" = keine ]; then ziel_schreiben blau; else ziel_schreiben "$alt"; fi
  dc up -d --wait postgres caddy

  if [ "$(frei_mb)" -lt 5000 ]; then
    log "Wenig Platz ($(frei_mb) MB frei): räume Docker-Cache auf"
    docker builder prune -af >/dev/null; docker image prune -f >/dev/null
  fi
  [ "$(frei_mb)" -ge 2000 ] || fehler "nur $(frei_mb) MB frei. Bitte erst Platz schaffen."

  # Sicherung vor Datenbank-Änderungen (letzte 14 behalten)
  mkdir -p ../backups
  sicherung="../backups/vor-update-$(date +%Y%m%d-%H%M%S).sql.gz"
  log "Sicherung: $sicherung"
  dc exec -T postgres pg_dump -U stundling stundling | gzip > "$sicherung" \
    || { rm -f "$sicherung"; fehler "Sicherung fehlgeschlagen. $alt bleibt online."; }
  ls -1t ../backups/vor-update-*.sql.gz | tail -n +15 | xargs -r rm -f

  log "Baue $neu ($(echo "$GIT_SHA" | cut -c1-7))"
  dc build migrate "app-$neu"
  log "Migrationen"
  timeout --foreground -k 10 300 docker compose run --rm -T migrate </dev/null \
    || fehler "Migration fehlgeschlagen. $alt bleibt online (Sicherung: $sicherung)."

  dc up -d --no-build --force-recreate "app-$neu"
  commit="$GIT_SHA"; [ "$commit" = unknown ] && commit=""
  umschalten "$alt" "$neu" "$commit"

  demo_aktualisieren "$neu" || log "Hinweis: Die Demo konnte nicht aktualisiert werden. Die App ist trotzdem online (Log: docker compose logs app-demo demo-seed)."

  docker builder prune -af --filter until=1h >/dev/null 2>&1 || true
  docker image prune -f >/dev/null 2>&1 || true
  log "Fertig: $neu ist online mit $GIT_SHA ($(frei_mb) MB frei)"
}

zurueck() {
  alt="$(aktive_farbe)"
  case "$alt" in blau|gruen) ;; *) fehler "Keine vorige Farbe vorhanden (online: $alt)." ;; esac
  neu="$(andere "$alt")"
  docker image inspect stundling-app:vorher >/dev/null 2>&1 || fehler "Keine vorige Version gespeichert."
  docker tag stundling-app:vorher "stundling-app:$neu"
  log "Zurück: starte vorige Version als $neu (kein Bauen)"
  dc up -d --no-build --force-recreate "app-$neu"
  umschalten "$alt" "$neu" ""
  log "Fertig: $neu ist wieder online. Hinweis: die Datenbank bleibt auf dem neuen Stand."
}

case "${1:-bauen}" in
  bauen) bauen ;;
  zurueck) zurueck ;;
  status) echo "Online: $(aktive_farbe)" ;;
  *) fehler "Aufruf: sh blau-gruen.sh [bauen|zurueck|status]" ;;
esac
