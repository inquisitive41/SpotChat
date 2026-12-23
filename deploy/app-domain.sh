#!/usr/bin/env bash
# One-time setup of the website https://app.spotchat.uz on the SpotChat server.
#
# It adds an nginx site for app.spotchat.uz that hands every request to the existing
# spotchat.uz site on this server (same web build, same API, same media), then asks
# Let's Encrypt for a certificate with the certbot already used for spotchat.uz.
# Nothing in the spotchat.uz site is changed. Safe to run again.
#
# Run as root:
#   curl -fsSL https://raw.githubusercontent.com/inquisitive41/SpotChat/main/deploy/app-domain.sh | bash
set -euo pipefail

APP_HOST="${APP_HOST:-app.spotchat.uz}"
MAIN_HOST="${MAIN_HOST:-spotchat.uz}"
SITE="/etc/nginx/sites-available/$APP_HOST"
LINK="/etc/nginx/sites-enabled/$APP_HOST"

log() { echo "[app-domain] $*"; }
[ "$(id -u)" -eq 0 ] || { log "STOP: run as root"; exit 1; }
command -v nginx >/dev/null || { log "STOP: nginx not found"; exit 1; }
command -v certbot >/dev/null || { log "STOP: certbot not found (it renews $MAIN_HOST, so it should be here)"; exit 1; }
[ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ] || { log "STOP: no sites-available/sites-enabled"; exit 1; }

if nginx -T 2>/dev/null | grep -Eq "server_name[^;]*[[:space:]]$APP_HOST[[:space:];]" && [ ! -e "$SITE" ]; then
  log "STOP: another nginx site already names $APP_HOST; leaving it alone"
  exit 1
fi

if [ ! -e "$SITE" ]; then
  log "writing $SITE"
  cat > "$SITE" <<NGINX
# app.spotchat.uz: the SpotChat website (works in any browser). Every request goes to
# the spotchat.uz site on this server, so both always serve the same build and API.
server {
    listen 80;
    listen [::]:80;
    server_name $APP_HOST;

    client_max_body_size 2m;

    location / {
        proxy_pass https://127.0.0.1;
        proxy_ssl_server_name on;
        proxy_ssl_name $MAIN_HOST;
        proxy_set_header Host $MAIN_HOST;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_http_version 1.1;
        proxy_read_timeout 60s;
    }
}
NGINX
fi
ln -sf "$SITE" "$LINK"

if ! nginx -t; then
  log "STOP: nginx config test failed, removing the new site"
  rm -f "$LINK"
  exit 1
fi
systemctl reload nginx

log "requesting a certificate for $APP_HOST"
if ! certbot --nginx -d "$APP_HOST" --non-interactive --redirect --keep-until-expiring; then
  log "certbot failed: the site works over http only for now. Check that $APP_HOST points to this server."
  exit 1
fi
nginx -t && systemctl reload nginx

code=$(curl -s -o /dev/null -w '%{http_code}' "https://$APP_HOST/" || true)
log "https://$APP_HOST/ answers HTTP $code"
[ "$code" = "200" ] && log "done" || log "check the site in a browser"
