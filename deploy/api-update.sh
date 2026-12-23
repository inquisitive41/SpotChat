#!/usr/bin/env bash
# Updates the SpotChat API container from the image CI publishes to GHCR after a green main.
# Nothing is built on the server. The new container gets the same run options as the
# running one (network, restart policy, volumes, command), its env comes from ENV_FILE.
# If the new one does not answer on 127.0.0.1:3000, the previous container is put back.
#
# Install (as root):
#   curl -fsSL https://raw.githubusercontent.com/inquisitive41/SpotChat/main/deploy/api-update.sh -o /usr/local/bin/spotchat-api-update \
#     && chmod +x /usr/local/bin/spotchat-api-update \
#     && echo '*/5 * * * * root /usr/local/bin/spotchat-api-update >> /var/log/spotchat-api-update.log 2>&1' > /etc/cron.d/spotchat-api-update \
#     && /usr/local/bin/spotchat-api-update
set -euo pipefail

CONTAINER="${CONTAINER:-spotchat-api}"
IMAGE="${IMAGE:-ghcr.io/inquisitive41/spotchat/api:latest}"
ENV_FILE="${ENV_FILE:-/root/spotchat-api.env}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/}"
STATE_DIR="${STATE_DIR:-/var/lib/spotchat-api-update}"

log() { echo "[spotchat-api $(date '+%F %T')] $*"; }
die() { log "STOP: $*"; exit 1; }

exec 9>/tmp/spotchat-api-update.lock
flock -n 9 || exit 0

docker inspect "$CONTAINER" >/dev/null 2>&1 || die "container $CONTAINER not found"
[ -f "$ENV_FILE" ] || die "$ENV_FILE not found"

docker pull -q "$IMAGE" >/dev/null || die "cannot pull $IMAGE"
NEW_ID=$(docker image inspect "$IMAGE" --format '{{.Id}}')
OLD_ID=$(docker inspect "$CONTAINER" --format '{{.Image}}')
[ "$NEW_ID" = "$OLD_ID" ] && exit 0
# An image that already failed is not tried again every 5 minutes; a newer one will be
mkdir -p "$STATE_DIR"
[ "$NEW_ID" = "$(cat "$STATE_DIR/failed" 2>/dev/null || true)" ] && exit 0
REV=$(docker image inspect "$IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')

# Run options of the current container, so the new one runs exactly like it
mapfile -t RUN_OPTS < <(docker inspect "$CONTAINER" | python3 -c '
import json, sys
c = json.load(sys.stdin)[0]
h = c["HostConfig"]
opts = ["--network", h.get("NetworkMode") or "bridge"]
r = (h.get("RestartPolicy") or {}).get("Name")
if r and r != "no":
    opts += ["--restart", r]
for b in h.get("Binds") or []:
    opts += ["-v", b]
for port, binds in (h.get("PortBindings") or {}).items():
    for b in binds or []:
        opts += ["-p", ":".join(x for x in (b.get("HostIp"), b.get("HostPort"), port.split("/")[0]) if x)]
for line in opts:
    print(line)
')
mapfile -t OLD_CMD < <(docker inspect "$CONTAINER" --format '{{range .Config.Cmd}}{{println .}}{{end}}' | sed '/^$/d')
mapfile -t OLD_IMAGE_CMD < <(docker image inspect "$OLD_ID" --format '{{range .Config.Cmd}}{{println .}}{{end}}' | sed '/^$/d')
CMD=()
# Keep a command given to docker run; otherwise the new image's own command is used
[ "${OLD_CMD[*]}" != "${OLD_IMAGE_CMD[*]}" ] && CMD=("${OLD_CMD[@]}")

# Variables given to the old container besides ENV_FILE (for example -e MEDIA_DIR=/media) and
# besides the image defaults; written to a private file so values never show in the process list
TMP=$(mktemp -d)
chmod 700 "$TMP"
trap 'rm -rf "$TMP"' EXIT
docker inspect "$CONTAINER" --format '{{range .Config.Env}}{{println .}}{{end}}' > "$TMP/container.env"
docker image inspect "$OLD_ID" --format '{{range .Config.Env}}{{println .}}{{end}}' > "$TMP/image.env"
python3 - "$TMP/container.env" "$TMP/image.env" "$ENV_FILE" > "$TMP/extra.env" <<'PY'
import sys
def lines(path):
    with open(path) as f:
        return [l.rstrip("\n") for l in f if l.strip() and not l.lstrip().startswith("#")]
container, image = lines(sys.argv[1]), set(lines(sys.argv[2]))
file_keys = {l.split("=", 1)[0].strip() for l in lines(sys.argv[3]) if "=" in l}
for line in container:
    if line not in image and line.split("=", 1)[0] not in file_keys:
        print(line)
PY
chmod 600 "$TMP/extra.env"

BACKUP="$CONTAINER-bak-$(date +%Y%m%d-%H%M%S)"
log "updating $CONTAINER to ${REV:0:7} (${NEW_ID:7:12}); previous kept as $BACKUP"
docker stop "$CONTAINER" >/dev/null
docker rename "$CONTAINER" "$BACKUP"

restore() {
  log "new container failed, restoring $BACKUP"
  docker logs --tail 40 "$CONTAINER" 2>&1 || true
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  docker rename "$BACKUP" "$CONTAINER"
  docker start "$CONTAINER" >/dev/null
  echo "$NEW_ID" > "$STATE_DIR/failed"
  die "rolled back to the previous container"
}

docker run -d --name "$CONTAINER" "${RUN_OPTS[@]}" --env-file "$ENV_FILE" --env-file "$TMP/extra.env" "$IMAGE" "${CMD[@]}" >/dev/null || restore
for _ in $(seq 1 30); do
  if curl -fsS "$HEALTH_URL" >/dev/null 2>&1; then
    log "API is up on ${REV:0:7}"
    # Keep only the newest backup container, then drop images nothing uses any more
    docker ps -a --format '{{.Names}}' | grep -E "^$CONTAINER-bak-" | sort -r | tail -n +2 | xargs -r docker rm >/dev/null
    docker image prune -f >/dev/null
    exit 0
  fi
  sleep 2
done
restore
