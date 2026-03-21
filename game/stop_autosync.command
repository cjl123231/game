#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .autosync.pid ]; then
  echo "No autosync pid file."
  exit 0
fi

PID="$(cat .autosync.pid)"
if kill -0 "$PID" 2>/dev/null; then
  kill "$PID"
  echo "Autosync stopped (pid $PID)"
else
  echo "Autosync process not running (pid $PID)"
fi

rm -f .autosync.pid
