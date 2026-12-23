#!/usr/bin/env bash
# Updates SpotChat on this server from the main branch on GitHub.
#
# First run (as root):
#   curl -fsSL https://raw.githubusercontent.com/inquisitive41/SpotChat/main/deploy/server-update.sh | bash
# It finds the project from the running API container's compose labels and the nginx
# web root from the nginx config, updates the code to the newest main whose CI passed,
# unpacks the web client that GitHub Actions built (release web-latest) and installs a
# cron job that repeats this every 5 minutes. The API is rebuilt only with --with-api.
#
# Nothing secret is read or printed: values come from the server's own .env files.
set -euo pipefail

REPO="inquisitive41/SpotChat"
CONF=/etc/spotchat-deploy.conf
STATE_DIR=/var/lib/spotchat-deploy
BACKUP_DIR=/var/backups/spotchat
INSTALL_PATH=/usr/local/bin/spotchat-deploy
CRON_FILE=/etc/cron.d/spotchat-deploy
log() { echo "[spotchat $(date '+%F %T')] $*"; }
die() { log "STOP: $*"; exit 1; }

WEB_URL="https://github.com/$REPO/releases/download/web-latest/web-dist.tar.gz"
AUTO=false
WITH_API=false
for arg in "$@"; do
  case "$arg" in
    --auto) AUTO=true ;;
    --with-api) WITH_API=true ;;   # also rebuild and restart the API container
    *) die "unknown option $arg" ;;
  esac
done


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

# --- 1. Project folder, compose service and web root ---------------------------------
if [ -f "$CONF" ]; then
  # shellcheck disable=SC1090
  . "$CONF"
else
  # The running API container tells where its compose project lives
  mapfile -t found < <(docker ps --format '{{.Names}}' | while read -r name; do
    docker inspect "$name" --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}|{{index .Config.Labels "com.docker.compose.project.config_files"}}|{{index .Config.Labels "com.docker.compose.service"}}|{{.Config.Image}}'
  done | awk -F'|' '$1 != "" && $3 != ""' | while IFS='|' read -r dir files service image; do
    [ -f "$dir/apps/api/app/main.py" ] && printf '%s|%s|%s|%s\n' "$dir" "$files" "$service" "$image"
  done | sort -u)
  if [ "${#found[@]}" -ne 1 ]; then
    printf '  %s\n' "${found[@]:-none}"
    docker ps --format '  running: {{.Names}} {{.Image}}'
    die "expected exactly one running SpotChat API started by docker compose, found ${#found[@]}"
  fi
  IFS='|' read -r PROJECT_DIR COMPOSE_FILES SERVICE IMAGE <<< "${found[0]}"
  [ -f "$PROJECT_DIR/.env" ] || log "note: $PROJECT_DIR/.env not found"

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
print("nginx roots for " + domain + ": " + (", ".join(roots) or "none"), file=sys.stderr)
' "$DOMAIN") || true
  [ -n "$WEB_ROOT" ] || die "could not find exactly one nginx root for $DOMAIN"
  [ -d "$WEB_ROOT" ] || die "nginx root $WEB_ROOT does not exist"

  mkdir -p "$(dirname "$CONF")"
  printf 'PROJECT_DIR=%q\nCOMPOSE_FILES=%q\nSERVICE=%q\nIMAGE=%q\nWEB_ROOT=%q\n' \
    "$PROJECT_DIR" "$COMPOSE_FILES" "$SERVICE" "$IMAGE" "$WEB_ROOT" > "$CONF"
  log "project folder: $PROJECT_DIR"
  log "compose: $COMPOSE_FILES, service $SERVICE, image $IMAGE"
  log "web root for $DOMAIN: $WEB_ROOT"
fi
COMPOSE=(docker compose --project-directory "$PROJECT_DIR")
IFS=',' read -r -a _files <<< "$COMPOSE_FILES"
for f in "${_files[@]}"; do COMPOSE+=(-f "$f"); done

# --- 2. Newest commit on main whose CI passed ----------------------------------------
SHA=$(curl -fsS "https://api.github.com/repos/$REPO/commits/main" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sha"])') \
  || die "cannot reach GitHub"
mkdir -p "$STATE_DIR"
LAST=$(cat "$STATE_DIR/deployed" 2>/dev/null || true)
install_self() {  # keeps the cron copy of this script current
  [ -f "$PROJECT_DIR/deploy/server-update.sh" ] || return 0
  install -m 755 "$PROJECT_DIR/deploy/server-update.sh" "$INSTALL_PATH"
  if ! $AUTO; then
    api_flag=""; $WITH_API && api_flag=" --with-api"
    echo "*/5 * * * * root $INSTALL_PATH --auto$api_flag >> /var/log/spotchat-deploy.log 2>&1" > "$CRON_FILE"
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
# The web client is built by GitHub Actions (release web-latest); fetch it before changing anything
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/web.tgz" "$WEB_URL" || die "cannot download the web build"
mkdir "$TMP/web" && tar -xzf "$TMP/web.tgz" -C "$TMP/web"
BUILT=$(cat "$TMP/web/version.txt" 2>/dev/null || true)
if [ "$BUILT" != "$SHA" ]; then
  log "web build for ${SHA:0:7} is not published yet (have ${BUILT:-none}), trying again later"
  exit 0
fi
log "deploying ${SHA:0:7}"

# --- 3. Backup, then code ------------------------------------------------------------
mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
tar -czf "$BACKUP_DIR/project-$STAMP.tgz" -C "$PROJECT_DIR" --exclude=./media --exclude=node_modules --exclude=./apps/web/dist --exclude=./.git .
tar -czf "$BACKUP_DIR/web-$STAMP.tgz" -C "$WEB_ROOT" --exclude=./media .
ls -1t "$BACKUP_DIR"/*.tgz | tail -n +11 | xargs -r rm -f   # keep the last 5 pairs

if [ -d "$PROJECT_DIR/.git" ]; then
  git -C "$PROJECT_DIR" diff --quiet HEAD || die "$PROJECT_DIR has local changes to tracked files (git status)"
  git -C "$PROJECT_DIR" fetch -q "https://github.com/$REPO.git" "$SHA"
  if [ "$(git -C "$PROJECT_DIR" rev-parse --abbrev-ref HEAD)" = "main" ]; then
    git -C "$PROJECT_DIR" merge -q --ff-only "$SHA" || die "main on the server has commits that are not on GitHub"
  else
    git -C "$PROJECT_DIR" checkout -q --detach "$SHA"
  fi
else
  # Untracked files (.env, media, .env.production.local) stay as they are
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/$SHA" | tar -xzf - --strip-components=1 -C "$PROJECT_DIR"
fi

# --- 4. Web client ---------------------------------------------------------------------
cp -a "$TMP/web/." "$WEB_ROOT/"
log "web client updated in $WEB_ROOT"

# --- 5. API -----------------------------------------------------------------------------
if $WITH_API; then
cd "$PROJECT_DIR"
HAS_BUILD=$("${COMPOSE[@]}" config --format json | python3 -c '
import json, sys; print("yes" if "build" in json.load(sys.stdin)["services"][sys.argv[1]] else "no")' "$SERVICE") \
  || die "cannot read the compose config"
if [ "$HAS_BUILD" = "yes" ]; then
  "${COMPOSE[@]}" up -d --build "$SERVICE"
else
  # The compose file pins a prebuilt image: keep the old one as :prev, rebuild the same name
  docker image inspect "$IMAGE" >/dev/null 2>&1 && docker tag "$IMAGE" "${IMAGE%%:*}:prev"
  docker build -t "$IMAGE" apps/api
  "${COMPOSE[@]}" up -d --force-recreate "$SERVICE"
fi
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:3000/ >/dev/null 2>&1; then API_OK=1; break; fi
  sleep 2
done
[ -n "${API_OK:-}" ] || { "${COMPOSE[@]}" logs --tail 40 "$SERVICE"; die "API did not answer after 60 seconds"; }
log "API is up"
else
  log "API left as it is (run with --with-api to rebuild it)"
fi

echo "$SHA" > "$STATE_DIR/deployed"

# --- 6. Repeat every 5 minutes ------------------------------------------------------
install_self
log "done: ${SHA:0:7} is live"
