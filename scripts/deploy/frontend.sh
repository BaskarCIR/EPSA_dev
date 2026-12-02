#!/usr/bin/env bash
# VPS frontend backup / rollback. Run via: DEPLOY_PATH=/opt/epsa bash frontend.sh <backup|rollback>
set -euo pipefail

ACTION="${1:?Usage: frontend.sh <backup|rollback>}"
DEPLOY_PATH="${DEPLOY_PATH:?DEPLOY_PATH is required}"
BACKUP_BASE="$DEPLOY_PATH/backups/frontend"
TARGET="$DEPLOY_PATH/EPSA-Web-Client"
MAX_BACKUPS=3

do_backup() {
  local timestamp
  timestamp=$(date +%Y-%m-%d_%H%M%S)
  mkdir -p "$BACKUP_BASE"
  if [ -d "$TARGET" ]; then
    cp -a "$TARGET" "$BACKUP_BASE/$timestamp"
  fi
  cd "$BACKUP_BASE"
  ls -dt */ 2>/dev/null | tail -n +$((MAX_BACKUPS + 1)) | xargs -r rm -rf
}

do_rollback() {
  local latest
  latest=$(ls -dt "$BACKUP_BASE"/*/ 2>/dev/null | head -1)
  if [ -z "$latest" ]; then
    echo "ERROR: No backup found to rollback to"
    exit 1
  fi
  echo "Rolling back frontend from $latest"
  rsync -a --delete --exclude='home/' "$latest/" "$TARGET/"
}

case "$ACTION" in
  backup) do_backup ;;
  rollback) do_rollback ;;
  *)
    echo "ERROR: unknown action '$ACTION'. Use: backup, rollback"
    exit 1
    ;;
esac
