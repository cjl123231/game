#!/bin/zsh
set -euo pipefail
cd "$(dirname "$0")"

if [ -f .autosync.pid ] && kill -0 "$(cat .autosync.pid)" 2>/dev/null; then
  echo "Autosync already running (pid $(cat .autosync.pid))"
  exit 0
fi

nohup ./auto_git_sync.sh >/dev/null 2>&1 < /dev/null &
sleep 0.4

if [ -f .autosync.pid ] && kill -0 "$(cat .autosync.pid)" 2>/dev/null; then
  echo "Autosync started (pid $(cat .autosync.pid))"
else
  echo "Autosync start failed. Check autosync.log"
  exit 1
fi
