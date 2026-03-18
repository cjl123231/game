#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"

if [ -f .server.pid ]; then
  PID="$(cat .server.pid)"
  if kill -0 "$PID" 2>/dev/null; then
    kill "$PID"
    echo "Stopped server (pid $PID)"
  else
    echo "No running server with pid $PID"
  fi
  rm -f .server.pid
else
  echo "No .server.pid found"
fi
