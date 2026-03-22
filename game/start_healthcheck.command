#!/bin/zsh
set -euo pipefail

cd "$(dirname "$0")"

if [ -f .healthcheck.pid ] && kill -0 "$(cat .healthcheck.pid)" 2>/dev/null; then
  echo "Healthcheck already running (pid $(cat .healthcheck.pid))"
  exit 0
fi

nohup ./healthcheck_daemon.sh >> healthcheck.log 2>&1 < /dev/null &
echo $! > .healthcheck.pid
sleep 0.4

if [ -f .healthcheck.pid ] && kill -0 "$(cat .healthcheck.pid)" 2>/dev/null; then
  echo "Healthcheck started (pid $(cat .healthcheck.pid))"
else
  echo "Healthcheck start failed. Check healthcheck.log"
  exit 1
fi
