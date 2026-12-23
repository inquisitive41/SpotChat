#!/usr/bin/env bash
# Puts the newest web client build (GitHub release web-latest) into the nginx web root.
# Only the web client: the API is not touched. Run from cron every few minutes:
# it downloads the build only when its version differs from the one in the web root.
#
# Install (as root):
#   curl -fsSL https://raw.githubusercontent.com/inquisitive41/SpotChat/main/deploy/web-update.sh -o /usr/local/bin/spotchat-web-update \
#     && chmod +x /usr/local/bin/spotchat-web-update \
#     && echo '*/5 * * * * root /usr/local/bin/spotchat-web-update >> /var/log/spotchat-web-update.log 2>&1' > /etc/cron.d/spotchat-web-update \
#     && /usr/local/bin/spotchat-web-update
set -euo pipefail

WEB_ROOT="${WEB_ROOT:-/var/www/spotchat}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/spotchat-web}"
KEEP_BACKUPS=2   # the server is short on disk
BASE="https://github.com/inquisitive41/SpotChat/releases/download/web-latest"

log() { echo "[spotchat-web $(date '+%F %T')] $*"; }

[ -d "$WEB_ROOT" ] || { log "STOP: $WEB_ROOT does not exist"; exit 1; }
exec 9>/tmp/spotchat-web-update.lock
flock -n 9 || exit 0

LATEST=$(curl -fsSL "$BASE/version.txt" | tr -dc '0-9a-f')
CURRENT=$(tr -dc '0-9a-f' < "$WEB_ROOT/version.txt" 2>/dev/null || true)
[ -n "$LATEST" ] || { log "STOP: cannot read the published version"; exit 1; }
[ "$LATEST" = "$CURRENT" ] && exit 0

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/web.tgz" "$BASE/web-dist.tar.gz"
mkdir "$TMP/web" && tar -xzf "$TMP/web.tgz" -C "$TMP/web"
[ "$(tr -dc '0-9a-f' < "$TMP/web/version.txt")" = "$LATEST" ] || { log "build and version.txt do not match yet, retrying later"; exit 0; }
[ -f "$TMP/web/index.html" ] || { log "STOP: the build has no index.html"; exit 1; }

mkdir -p "$BACKUP_DIR"
tar -czf "$BACKUP_DIR/web-$(date +%Y%m%d-%H%M%S)-${CURRENT:0:7}.tgz" -C "$WEB_ROOT" --exclude=./media .
ls -1t "$BACKUP_DIR"/web-*.tgz | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f

cp -a "$TMP/web/." "$WEB_ROOT/"
log "web client ${CURRENT:0:7} -> ${LATEST:0:7}"
