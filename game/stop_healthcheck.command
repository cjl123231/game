#!/bin/zsh
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .healthcheck.pid ]; then
  echo "No healthcheck pid file."
  exit 0
fi

PID="$(cat .healthcheck.pid)"
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  echo "Healthcheck stopped (pid $PID)"
else
  echo "Healthcheck process not running (pid $PID)"
fi

rm -f .healthcheck.pid
