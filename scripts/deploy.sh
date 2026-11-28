#!/usr/bin/env bash
# Copia il codice nella cartella di installazione, aggiorna le dipendenze e riavvia il servizio.
# Gira sul runner self-hosted con lo stesso utente dell'app, che è un servizio utente systemd
# (systemctl --user, niente sudo). Non tocca mai .env, data/ e config/bacnet-map.json.
set -euo pipefail

: "${DEPLOY_DIR:?imposta DEPLOY_DIR (cartella di installazione)}"
SERVICE="${DEPLOY_SERVICE:-smart-clima}"

# Il runner non legge il profilo della shell: se Node è installato con nvm, lo carica da qui.
if ! command -v npm >/dev/null && [ -s "$HOME/.nvm/nvm.sh" ]; then
  set +u; . "$HOME/.nvm/nvm.sh" >/dev/null; set -u
fi
command -v npm >/dev/null || { echo "npm non trovato: installa Node 24 (per esempio con nvm)" >&2; exit 1; }

rsync -a --delete \
  --exclude='.git/' --exclude='.github/' --exclude='node_modules/' \
  --exclude='.env' --exclude='.env.*' --exclude='data/' --exclude='config/bacnet-map.json' \
  ./ "$DEPLOY_DIR/"

cd "$DEPLOY_DIR"
npm ci --omit=dev

systemctl --user restart "$SERVICE"
sleep 10
if ! systemctl --user is-active --quiet "$SERVICE"; then
  echo "Il servizio $SERVICE non è ripartito:" >&2
  journalctl --user -u "$SERVICE" -n 30 --no-pager >&2 || true
  exit 1
fi
echo "$SERVICE aggiornato e attivo."
