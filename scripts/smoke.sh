#!/usr/bin/env bash
# Runs the image the way the platform does (read-only, no capabilities, in the
# socket's group) between a fake server and a fake panel, and checks what
# arrives. Usage: scripts/smoke.sh <image>
set -euo pipefail

IMAGE=${1:?usage: smoke.sh <image>}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
NODE_IMAGE=node:26.13.1-alpine
POSTGRES_IMAGE=${POSTGRES_IMAGE:-postgres:17-alpine}
GROUP=64710
NAME=panel-smoke-$$
TOKEN=tok_smoke_AAAAAAAAAAAAAAAAAAAAAAAA
fail=0

cleanup() {
  docker rm -f "$NAME-host" "$NAME-panel" "$NAME-agent" "$NAME-web" "$NAME-db" >/dev/null 2>&1 || true
  docker volume rm "$NAME-run" "$NAME-config" >/dev/null 2>&1 || true
  docker network rm "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# check <what> <command...> — records ok or FAIL and carries on.
check() {
  local what="$1"
  shift
  if "$@" >/dev/null 2>&1; then echo "ok   $what"; else echo "FAIL $what"; fail=1; fi
}
# wait_for <container> <text> [seconds]
wait_for() {
  local i
  for (( i = 0; i < ${3:-10} * 5; i++ )); do
    [[ "$(docker logs "$1" 2>&1)" == *"$2"* ]] && return 0
    sleep 0.2
  done
  return 1
}
logs() { docker logs "$1" 2>&1; }

docker network create "$NAME" >/dev/null
docker volume create "$NAME-run" >/dev/null
docker volume create "$NAME-config" >/dev/null

docker run -d --name "$NAME-panel" --network "$NAME" --network-alias quarantine-panel \
  -e TOKEN="$TOKEN" -v "$ROOT/scripts:/scripts:ro" "$NODE_IMAGE" node /scripts/fake-panel.mjs 8080 >/dev/null
# The fake server: its socket and panels.json with the owner, group and modes
# that `quarantine panel install` gives them.
docker run -d --name "$NAME-host" -v "$NAME-run:/run/quarantine-panel" -v "$NAME-config:/config" \
  -e PANELS="[{\"id\":\"0b6e2c1a-1111-4222-8333-444455556666\",\"panel\":\"https://panel.example.test\",\"url\":\"http://quarantine-panel:8080\",\"token\":\"$TOKEN\"}]" \
  -v "$ROOT/scripts:/scripts:ro" "$NODE_IMAGE" sh -c "
    printf '%s' \"\$PANELS\" > /config/panels.json
    chgrp $GROUP /config /config/panels.json /run/quarantine-panel
    chmod 750 /config /run/quarantine-panel; chmod 640 /config/panels.json
    node /scripts/fake-host.mjs /run/quarantine-panel/api.sock &
    until test -S /run/quarantine-panel/api.sock; do sleep 0.1; done
    chgrp $GROUP /run/quarantine-panel/api.sock && chmod 660 /run/quarantine-panel/api.sock && echo ready
    wait" >/dev/null
wait_for "$NAME-host" ready 30 || { logs "$NAME-host"; exit 1; }

run=(docker run -d --read-only --cap-drop ALL --security-opt no-new-privileges --memory 96m)
"${run[@]}" --name "$NAME-agent" --network "$NAME" --group-add "$GROUP" -e ROLE=agent \
  -v "$NAME-run:/run/quarantine-panel:ro" -v "$NAME-config:/config:ro" "$IMAGE" >/dev/null
docker run -d --name "$NAME-db" --network "$NAME" -e POSTGRES_PASSWORD=smoke "$POSTGRES_IMAGE" >/dev/null
for (( i = 0; i < 150; i++ )); do
  docker exec "$NAME-db" pg_isready -q -h 127.0.0.1 -U postgres && break
  sleep 0.2
done
"${run[@]}" --memory 256m --name "$NAME-web" --network "$NAME" -e ROLE=panel \
  -e DATABASE_HOST="$NAME-db" -e DATABASE_NAME=postgres -e DATABASE_USER=postgres -e DATABASE_PASSWORD=smoke \
  -e OIDC_ISSUER=https://auth.example.test -e OIDC_CLIENT_ID=c -e OIDC_PROJECT_ID=1 -e PANEL_URL=https://panel.example.test "$IMAGE" >/dev/null

check "the panel gets the status, with the token" \
  wait_for "$NAME-panel" "POST /agent/v1/status token=true dev components=3"
check "a request goes round" wait_for "$NAME-panel" "result 0b6e2c1a-1111-4222-8333-444455557777 ok=true people=7"
check "and nobody's name is in the agent's log" test "$(logs "$NAME-agent" | grep -ci 'qualisoft\|alice')" = 0
docker rm -f "$NAME-host" >/dev/null
check "without the server's answer it says so" wait_for "$NAME-panel" "token=true status_unavailable" 15
check "the problem is in the agent's log" wait_for "$NAME-agent" "could not read the status"
check "the agent's log has no warnings from Node" test "$(logs "$NAME-agent" | grep -ci warning)" = 0
check "the token is not in the agent's log" test "$(logs "$NAME-agent" | grep -c "$TOKEN")" = 0
echo "     agent memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME-agent")"
check "the agent was not killed for its memory" test "$(docker inspect -f '{{.State.Running}} {{.State.OOMKilled}}' "$NAME-agent")" = "true false"
SECONDS=0
docker stop "$NAME-agent" >/dev/null
check "the agent stops at once" test "$SECONDS" -lt 5
check "and cleanly" test "$(docker inspect -f '{{.State.ExitCode}}' "$NAME-agent")" = 0

# get <path> <status> — asks the real panel, without a login.
get() { [[ "$(docker exec "$NAME-web" wget -S -O /dev/null "http://127.0.0.1:8080$1" 2>&1)" == *"HTTP/1.1 $2"* ]]; }
check "the panel answers /healthz" get /healthz 200
check "its tables are there" docker exec "$NAME-db" psql -U postgres -tAc 'SELECT 1 FROM servers'
check "no login: no data" get /api/state 401
check "no login: the page says so" get / 200
check "no token: no work for an agent" get /agent/v1/next 401
check "setup gets a join code" bash -c "docker exec '$NAME-web' node join-code.ts | grep -Eq '^([A-Z2-9]{4}-){3}[A-Z2-9]{4}\$'"
# Other apps' logins can put 30 KB of cookies on every address of the domain.
check "a browser with many cookies gets in" \
  docker exec "$NAME-web" sh -c 'wget -O /dev/null --header "Cookie: x=$(head -c 40000 /dev/zero | tr "\0" a)" http://127.0.0.1:8080/'
check "a status without a token is refused" \
  bash -c "docker exec '$NAME-web' wget -S -O /dev/null --post-data '{}' http://127.0.0.1:8080/agent/v1/status 2>&1 | grep -q '1.1 401'"
echo "     panel memory: $(docker stats --no-stream --format '{{.MemUsage}}' "$NAME-web")"
check "no errors in the panel's log" test "$(logs "$NAME-web" | grep -ciE 'error|EROFS')" = 0
out="$(docker run --rm "$IMAGE" 2>&1)" && code=0 || code=$?
check "no ROLE: stops with a message" test "$code $out" = '1 ROLE must be "panel" or "agent", not ""'

if (( fail )); then
  for c in agent web panel; do echo "--- $c"; logs "$NAME-$c" | tail -20; done
  echo "smoke: FAILED"
  exit 1
fi
echo "smoke: all passed"
