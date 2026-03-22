#!/bin/zsh
set -uo pipefail

cd "$(dirname "$0")"

INTERVAL_SECONDS="${INTERVAL_SECONDS:-10}"
LOCAL_HEALTH_URL="${LOCAL_HEALTH_URL:-http://127.0.0.1:8787/api/status}"
PUBLIC_HEALTH_URL="${PUBLIC_HEALTH_URL:-https://agentsparty.party/api/status}"
SERVER_LOG="${SERVER_LOG:-server.log}"
HEALTH_LOG="${HEALTH_LOG:-healthcheck.log}"

log() {
  printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" | tee -a "$HEALTH_LOG" >/dev/null
}

local_ok() {
  curl -fsS --max-time 2 "$LOCAL_HEALTH_URL" >/dev/null 2>&1
}

public_ok() {
  curl -fsS --max-time 5 "$PUBLIC_HEALTH_URL" >/dev/null 2>&1
}

pid_running() {
  [ -f .server.pid ] && kill -0 "$(cat .server.pid)" 2>/dev/null
}

stop_server_if_known() {
  if [ -f .server.pid ]; then
    local pid
    pid="$(cat .server.pid)"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      sleep 1
    fi
    rm -f .server.pid
  fi
}

stop_server_by_port() {
  local pid
  pid="$(lsof -nP -iTCP:8787 -sTCP:LISTEN -t 2>/dev/null | head -n 1 || true)"
  if [ -n "${pid:-}" ]; then
    kill "$pid" 2>/dev/null || true
    sleep 1
  fi
}

start_server() {
  if pid_running; then
    return 0
  fi
  nohup node server.js >> "$SERVER_LOG" 2>&1 < /dev/null &
  echo $! > .server.pid
  sleep 1
}

recover() {
  log "Unhealthy detected. Restarting local game service..."
  stop_server_if_known
  stop_server_by_port
  start_server
  if local_ok; then
    log "Recovery success: local API is healthy."
  else
    log "Recovery attempted, local API still not healthy."
  fi
}

log "Healthcheck daemon started. interval=${INTERVAL_SECONDS}s"

while true; do
  if local_ok && public_ok; then
    :
  else
    recover
  fi
  sleep "$INTERVAL_SECONDS" || true
done
