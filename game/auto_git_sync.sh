#!/bin/zsh
set -euo pipefail

SRC_DIR="/Users/vic/.openclaw/workspace/game"
REPO_DIR="/Users/vic/Documents/claw/game"
PID_FILE="${SRC_DIR}/.autosync.pid"
LOG_FILE="${SRC_DIR}/autosync.log"
INTERVAL_SECONDS="${INTERVAL_SECONDS:-8}"

mkdir -p "${REPO_DIR}"
echo $$ > "${PID_FILE}"

sync_once() {
  rsync -a --delete \
    --exclude ".git/" \
    --exclude ".env" \
    --exclude ".server.pid" \
    --exclude ".autosync.pid" \
    --exclude "autosync.log" \
    --exclude "server.log" \
    --exclude "node_modules/" \
    "${SRC_DIR}/" "${REPO_DIR}/"

  if [ ! -d "${REPO_DIR}/.git" ]; then
    echo "[$(date '+%F %T')] skip: ${REPO_DIR} is not a git repo" >> "${LOG_FILE}"
    return
  fi

  if [ -z "$(git -C "${REPO_DIR}" status --porcelain)" ]; then
    return
  fi

  git -C "${REPO_DIR}" add -A
  git -C "${REPO_DIR}" commit -m "chore: auto sync $(date '+%F %T')" >> "${LOG_FILE}" 2>&1 || true

  if ! git -C "${REPO_DIR}" pull --rebase origin main >> "${LOG_FILE}" 2>&1; then
    echo "[$(date '+%F %T')] warning: pull --rebase failed, manual resolve needed" >> "${LOG_FILE}"
    return
  fi

  if ! git -C "${REPO_DIR}" push origin main >> "${LOG_FILE}" 2>&1; then
    echo "[$(date '+%F %T')] warning: push failed" >> "${LOG_FILE}"
    return
  fi

  echo "[$(date '+%F %T')] synced and pushed to origin/main" >> "${LOG_FILE}"
}

trap 'rm -f "${PID_FILE}"; exit 0' INT TERM

echo "[$(date '+%F %T')] autosync started (interval=${INTERVAL_SECONDS}s)" >> "${LOG_FILE}"
while true; do
  sync_once
  sleep "${INTERVAL_SECONDS}"
done
