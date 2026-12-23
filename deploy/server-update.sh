#!/usr/bin/env bash
# Updates SpotChat on this server from the main branch on GitHub.
#
# First run (as root):
#   curl -fsSL https://raw.githubusercontent.com/inquisitive41/SpotChat/main/deploy/server-update.sh | bash
# It finds the project folder and the nginx web root, deploys the newest main whose
# CI passed, and installs a cron job that repeats this every 5 minutes.
#
# Nothing secret is read or printed: values come from the server's own .env files.
set -euo pipefail

REPO="inquisitive41/SpotChat"
CONF=/etc/spotchat-deploy.conf
STATE_DIR=/var/lib/spotchat-deploy
BACKUP_DIR=/var/backups/spotchat
INSTALL_PATH=/usr/local/bin/spotchat-deploy
CRON_FILE=/etc/cron.d/spotchat-deploy
COMPOSE_FILE=docker-compose.supabase.yml
SEARCH_ROOT="${SPOTCHAT_SEARCH_ROOT:-/}"
AUTO=false
[ "${1:-}" = "--auto" ] && AUTO=true

log() { echo "[spotchat $(date '+%F %T')] $*"; }
die() { log "STOP: $*"; exit 1; }

[ "$(id -u)" = "0" ] || [ -n "${SPOTCHAT_ALLOW_NON_ROOT:-}" ] || die "run as root"
for cmd in curl tar docker python3; do
  command -v "$cmd" >/dev/null || die "$cmd is not installed"
done
docker compose version >/dev/null 2>&1 || die "docker compose is not available"

exec 9>/tmp/spotchat-deploy.lock
flock -n 9 || { log "another deploy is running"; exit 0; }

env_value() {  # env_value FILE KEY -> value without quotes, empty when missing
  [ -f "$1" ] || return 0
  sed -n "s/^$2=//p" "$1" | tail -n 1 | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

# --- 1. Project folder and web root --------------------------------------------------
if [ -f "$CONF" ]; then
  # shellcheck disable=SC1090
  . "$CONF"
else
  mapfile -t found < <(find "$SEARCH_ROOT" -xdev \( -path /proc -o -path /sys -o -path /var/lib/docker \
      -o -name node_modules -o -path "$BACKUP_DIR" \) -prune -o -name "$COMPOSE_FILE" -type f -print 2>/dev/null)
  [ "${#found[@]}" -eq 1 ] || { printf '  %s\n' "${found[@]:-none}"; die "expected exactly one $COMPOSE_FILE, found ${#found[@]}"; }
  PROJECT_DIR=$(dirname "${found[0]}")
  [ -f "$PROJECT_DIR/.env" ] || die "$PROJECT_DIR/.env not found"

  WEB_APP_URL=$(env_value "$PROJECT_DIR/.env" WEB_APP_URL)
  DOMAIN=$(printf '%s' "${WEB_APP_URL:-https://spotchat.uz/}" | sed -E 's#^https?://##; s#[/:].*$##')
  NGINX_DUMP=$(${SPOTCHAT_NGINX_CMD:-nginx -T} 2>/dev/null) || die "cannot read the nginx config (nginx -T)"
  WEB_ROOT=$(printf '%s' "$NGINX_DUMP" | python3 -c '
import re, sys
domain, text = sys.argv[1], sys.stdin.read()
text = re.sub(r"#[^\n]*", "", text)
roots = set()
# Walk server { ... } blocks; keep the root of those that serve the domain
for m in re.finditer(r"\bserver\s*\{", text):
    depth, i = 1, m.end()
    while depth and i < len(text):
        depth += {"{": 1, "}": -1}.get(text[i], 0); i += 1
    block = text[m.end():i]
    names = re.findall(r"\bserver_name\s+([^;]+);", block)
    if not any(domain in n.split() for n in names):
        continue
    roots.update(r.strip() for r in re.findall(r"^\s*root\s+([^;]+);", block, re.M))
roots = sorted(roots)
print(roots[0] if len(roots) == 1 else "")
print("\n".join(roots), file=sys.stderr)
' "$DOMAIN") || true
  [ -n "$WEB_ROOT" ] || die "could not find exactly one nginx root for $DOMAIN"
  [ -d "$WEB_ROOT" ] || die "nginx root $WEB_ROOT does not exist"

  mkdir -p "$(dirname "$CONF")"
  printf 'PROJECT_DIR=%q\nWEB_ROOT=%q\n' "$PROJECT_DIR" "$WEB_ROOT" > "$CONF"
  log "project folder: $PROJECT_DIR"
  log "web root for $DOMAIN: $WEB_ROOT"
fi

# --- 2. Newest commit on main whose CI passed ----------------------------------------
SHA=$(curl -fsS "https://api.github.com/repos/$REPO/commits/main" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sha"])') \
  || die "cannot reach GitHub"
mkdir -p "$STATE_DIR"
LAST=$(cat "$STATE_DIR/deployed" 2>/dev/null || true)
install_self() {  # keeps the cron copy of this script current
  [ -f "$PROJECT_DIR/deploy/server-update.sh" ] || return 0
  install -m 755 "$PROJECT_DIR/deploy/server-update.sh" "$INSTALL_PATH"
  if ! $AUTO; then
    echo "*/5 * * * * root $INSTALL_PATH --auto >> /var/log/spotchat-deploy.log 2>&1" > "$CRON_FILE"
    log "auto update: every 5 minutes, log in /var/log/spotchat-deploy.log"
  fi
}
if [ "$SHA" = "$LAST" ]; then
  $AUTO || { log "already on ${SHA:0:7}"; install_self; }
  exit 0
fi
CI=$(curl -fsS "https://api.github.com/repos/$REPO/commits/$SHA/check-runs?per_page=100" | python3 -c '
import json, sys
runs = json.load(sys.stdin).get("check_runs", [])
if not runs or any(r["status"] != "completed" for r in runs): print("pending")
elif all(r["conclusion"] in ("success", "skipped", "neutral") for r in runs): print("success")
else: print("failure")') || die "cannot read CI status"
if [ "$CI" != "success" ]; then
  log "main ${SHA:0:7}: CI $CI, not deploying"
  exit 0
fi
log "deploying ${SHA:0:7}"

# --- 3. Backup, then code ------------------------------------------------------------
mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
tar -czf "$BACKUP_DIR/project-$STAMP.tgz" -C "$PROJECT_DIR" --exclude=./media --exclude=node_modules --exclude=./apps/web/dist .
tar -czf "$BACKUP_DIR/web-$STAMP.tgz" -C "$WEB_ROOT" --exclude=./media .
ls -1t "$BACKUP_DIR"/*.tgz | tail -n +11 | xargs -r rm -f   # keep the last 5 pairs

if [ -d "$PROJECT_DIR/.git" ]; then
  git -C "$PROJECT_DIR" diff --quiet HEAD || die "$PROJECT_DIR has local changes to tracked files"
  git -C "$PROJECT_DIR" fetch -q "https://github.com/$REPO.git" "$SHA"
  git -C "$PROJECT_DIR" checkout -q --detach "$SHA"
else
  # Untracked files (.env, media, .env.production.local) stay as they are
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$SHA" | tar -xzf - --strip-components=1 -C "$PROJECT_DIR"
fi

# --- 4. Web client: built in Docker, so the server needs no Node.js ------------------
BOT=$(env_value "$PROJECT_DIR/.env" TELEGRAM_BOT_USERNAME)
docker run --rm -v "$PROJECT_DIR":/app -w /app -e VITE_TELEGRAM_BOT_USERNAME="${BOT#@}" node:20-slim \
  sh -c 'npm ci --no-audit --no-fund --workspace=@spot-chat/web --include-workspace-root && npm run build --workspace=@spot-chat/web' \
  || die "web build failed; the site was not changed"
if [ "$(realpath "$WEB_ROOT")" != "$(realpath "$PROJECT_DIR/apps/web/dist")" ]; then
  cp -a "$PROJECT_DIR/apps/web/dist/." "$WEB_ROOT/"
fi
log "web client updated in $WEB_ROOT"

# --- 5. API -----------------------------------------------------------------------------
cd "$PROJECT_DIR"
docker compose -f "$COMPOSE_FILE" up -d --build api
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3000/ >/dev/null 2>&1; then API_OK=1; break; fi
  sleep 2
done
[ -n "${API_OK:-}" ] || { docker compose -f "$COMPOSE_FILE" logs --tail 40 api; die "API did not answer after 60 seconds"; }
log "API is up"

echo "$SHA" > "$STATE_DIR/deployed"

# --- 6. Repeat every 5 minutes ------------------------------------------------------
install_self
log "done: ${SHA:0:7} is live"
