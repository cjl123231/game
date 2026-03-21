#!/bin/zsh
set -euo pipefail

cd "$(dirname "$0")"

BRANCH="$(git branch --show-current)"
if [[ -z "${BRANCH}" ]]; then
  echo "Not a git repository branch."
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  COMMIT_MSG="${1:-chore: sync local update $(date '+%Y-%m-%d %H:%M:%S')}"
  git add -A
  git commit -m "${COMMIT_MSG}"
  git push origin "${BRANCH}"
  echo "Git sync complete: origin/${BRANCH}"
else
  echo "No local changes to commit. Git is already up to date."
fi

# Restart local origin service for Cloudflare Tunnel
if [[ -f ".server.pid" ]]; then
  OLD_PID="$(cat .server.pid || true)"
  if [[ -n "${OLD_PID}" ]] && kill -0 "${OLD_PID}" 2>/dev/null; then
    kill "${OLD_PID}" || true
    sleep 1
  fi
  rm -f .server.pid
fi

nohup node server.js > server.log 2>&1 &
echo $! > .server.pid
echo "Local service restarted on :8787 (pid $(cat .server.pid))"

sleep 1
echo "Local check:"
curl -sS -I -m 8 http://127.0.0.1:8787 | head -n 1

echo "Domain check:"
curl -sS -I -m 12 https://agentsparty.party | head -n 1

echo "Deploy sync done."
