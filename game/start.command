#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"

# Start server in background (detached)
if [ -f .server.pid ] && kill -0 "$(cat .server.pid)" 2>/dev/null; then
  echo "Server already running (pid $(cat .server.pid))"
else
  nohup node server.js > server.log 2>&1 &
  echo $! > .server.pid
  echo "Started server (pid $(cat .server.pid))"
fi

# Wait until ready (up to 3s)
for i in {1..30}; do
  if curl -fsS http://localhost:8787 >/dev/null 2>&1; then
    break
  fi
  sleep 0.1
done

open "http://localhost:8787"
