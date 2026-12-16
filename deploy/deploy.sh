#!/usr/bin/env bash
# Runs ON THE SERVER, called over SSH by the pipeline:
#
#   deploy.sh <image> [registry-user]     (registry token, if any, on stdin)
#
# 1. pull the new image   2. restart the app with it   3. wait until it is healthy
# 4. if it is not healthy, go back to the previous release and fail the pipeline
set -Eeuo pipefail
cd "$(dirname "$(readlink -f "$0")")"

IMAGE=${1:?usage: deploy.sh <image> [registry-user]}
REGISTRY_USER=${2:-}
STATE_FILE=.deployed_image
COMPOSE=(docker compose -f compose.yaml)

log() { printf '[deploy] %s\n' "$*"; }

# Log in to the registry for this deploy only, so no credential stays on the server.
registry=${IMAGE%%/*}
if [[ -n $REGISTRY_USER ]]; then
  token=
  IFS= read -r token || true
  if [[ -n $token ]]; then
    printf '%s' "$token" | docker login "$registry" -u "$REGISTRY_USER" --password-stdin >/dev/null
    trap 'docker logout "$registry" >/dev/null 2>&1 || true' EXIT
  fi
  unset token
fi

previous=$(cat "$STATE_FILE" 2>/dev/null || true)

release() {
  export APP_IMAGE=$1
  "${COMPOSE[@]}" up -d --remove-orphans --wait --wait-timeout 90 &&
    "${COMPOSE[@]}" exec -T web node -e \
      "fetch('http://127.0.0.1:3000/readyz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
}

log "pulling $IMAGE"
APP_IMAGE=$IMAGE "${COMPOSE[@]}" pull

log "releasing $IMAGE (previous: ${previous:-none})"
if release "$IMAGE"; then
  printf '%s\n' "$IMAGE" >"$STATE_FILE"
  log "deployed $IMAGE"
else
  log "new release is not healthy, last logs:"
  "${COMPOSE[@]}" logs --tail 50 web || true
  if [[ -n $previous && $previous != "$IMAGE" ]]; then
    log "rolling back to $previous"
    release "$previous" && log "rollback succeeded" || log "ROLLBACK FAILED, check the server"
  fi
  exit 1
fi

# Keep the current and previous images (for rollback), delete older ones.
repo=${IMAGE%:*}
docker image ls "$repo" --format '{{.Repository}}:{{.Tag}}' |
  grep -vxF -e "$IMAGE" -e "${previous:-$IMAGE}" |
  xargs -r docker image rm >/dev/null 2>&1 || true

"${COMPOSE[@]}" ps
