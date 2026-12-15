#!/bin/sh
# Einmalig auf dem Server (als root), nur für die Ersteinrichtung:
#   curl -fsSL https://raw.githubusercontent.com/DrBroty/stundling.app/main/deploy/einrichten.sh | sh
# oder nach dem Klonen: sh /opt/stundling/deploy/einrichten.sh
# Erzeugt den Deploy-Key (nur lesen), klont das Repo, legt .env an, aktiviert den Timer.
set -eu
DIR=/opt/stundling
KEY=/root/.ssh/stundling_deploy
REPO=git@github.com:DrBroty/stundling.app.git

command -v docker >/dev/null || { echo "FEHLER: Docker fehlt (curl -fsSL https://get.docker.com | sh)" >&2; exit 1; }
mkdir -p /root/.ssh && chmod 700 /root/.ssh
[ -f "$KEY" ] || ssh-keygen -t ed25519 -N "" -C "stundling-deploy@$(hostname)" -f "$KEY" >/dev/null
ssh-keyscan -t ed25519 github.com >> /root/.ssh/known_hosts 2>/dev/null
grep -q "stundling_deploy" /root/.ssh/config 2>/dev/null || cat >> /root/.ssh/config <<EOT
Host github.com
  IdentityFile $KEY
  IdentitiesOnly yes
EOT

if ! GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes" git ls-remote "$REPO" >/dev/null 2>&1; then
  echo
  echo "Deploy-Key bei GitHub eintragen (nur lesen, Haken bei Write NICHT setzen):"
  echo "  https://github.com/DrBroty/stundling.app/settings/keys/new"
  echo
  cat "$KEY.pub"
  echo
  echo "Danach dieses Skript noch einmal starten."
  exit 0
fi

[ -d "$DIR/.git" ] || git clone "$REPO" "$DIR"
cd "$DIR"
if [ ! -f .env ]; then
  zufall() { head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 32; }
  cat > .env <<EOT
POSTGRES_PASSWORD=$(zufall)
APP_DB_PASSWORD=$(zufall)
# Schlüssel für sensible Felder. SICHERN (getrennt vom Server), ohne ihn sind die Daten unlesbar.
DATA_KEY=$(head -c 32 /dev/urandom | base64)
DATA_KEY_VERSION=1
APP_URL=https://mein.stundling.app
APP_HOST=mein.stundling.app
WEB_HOST=stundling.app
MAIL_FROM="Stundling <no-reply@stundling.app>"
# Mailversand (Cloudflare-Token): hier eintragen, nie ins Repo
EMAIL_SMTP_URL=
EOT
  chmod 600 .env
  echo ".env angelegt: $DIR/.env (EMAIL_SMTP_URL noch eintragen)"
fi

cp deploy/systemd/stundling-deploy.service deploy/systemd/stundling-deploy.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now stundling-deploy.timer
echo "Fertig. Erster Deploy: sh $DIR/deploy/update.sh  (danach automatisch jede Minute)"
