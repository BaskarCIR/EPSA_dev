#!/usr/bin/env bash
# VPS GHCR backend deploy / health-rollback / image prune.
#
# Usage (on VPS, after scripts are synced to DEPLOY_SCRIPTS_DIR):
#   DEPLOY_PATH=/opt/epsa EPSA_GHCR_OWNER=org EPSA_TAG_SHA=sha-abc \
#   BUILD_API=true BUILD_REPORT=false BUILD_EXPORT=false \
#   bash backend.sh deploy
#
# Actions: deploy | health-rollback | prune-images | rollback-one-version
#
# env/epsa-images.history lists the image sets that passed the health check,
# oldest first: "<utc time> <api tag> <report tag> <export tag>". prune-images
# (run only after a passing health check) appends to it; pruning keeps what the
# recent entries use, and rollback-one-version steps back through it.
set -euo pipefail

ACTION="${1:?Usage: backend.sh <deploy|health-rollback|prune-images|rollback-one-version>}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/vps-common.sh
source "$SCRIPT_DIR/lib/vps-common.sh"
# shellcheck source=lib/backend-compose.sh
source "$SCRIPT_DIR/lib/backend-compose.sh"

DEPLOY_PATH="${DEPLOY_PATH:?DEPLOY_PATH is required}"
EPSA_GHCR_OWNER="${EPSA_GHCR_OWNER:?EPSA_GHCR_OWNER is required}"

BACKEND_SCALE="${BACKEND_SCALE:-backend=3}"
REPORT_SCALE="${REPORT_SCALE:-report-worker=4}"
EXPORT_SCALE="${EXPORT_SCALE:-export-worker=2}"
PRUNE_KEEP="${PRUNE_KEEP:-3}"

cd "$DEPLOY_PATH"

if [ ! -f "env/docker-compose.ghcr.override.yml" ]; then
  echo "ERROR: Missing env/docker-compose.ghcr.override.yml on VPS."
  exit 1
fi

COMPOSE=(docker compose -f docker-compose.yml -f env/docker-compose.ghcr.override.yml)
STATE_FILE="env/epsa-images.env"
ROLLBACK_FILE="env/epsa-images.env.rollback"
HISTORY_FILE="env/epsa-images.history"
HISTORY_MAX="${HISTORY_MAX:-20}"

load_state_defaults() {
  touch "$STATE_FILE"
  # shellcheck disable=SC1090
  source "$STATE_FILE" || true
  : "${EPSA_BACKEND_API_TAG:=main}"
  : "${EPSA_REPORT_WORKER_TAG:=main}"
  : "${EPSA_EXPORT_WORKER_TAG:=main}"
}

do_deploy() {
  ghcr_login_if_configured
  load_state_defaults

  cat > "$ROLLBACK_FILE" <<EOF
EPSA_BACKEND_API_TAG=${EPSA_BACKEND_API_TAG}
EPSA_REPORT_WORKER_TAG=${EPSA_REPORT_WORKER_TAG}
EPSA_EXPORT_WORKER_TAG=${EPSA_EXPORT_WORKER_TAG}
EOF

  PREV_BACKEND_API_TAG="$EPSA_BACKEND_API_TAG"
  PREV_REPORT_WORKER_TAG="$EPSA_REPORT_WORKER_TAG"
  PREV_EXPORT_WORKER_TAG="$EPSA_EXPORT_WORKER_TAG"

  DEPLOY_BACKEND_API_TAG="$PREV_BACKEND_API_TAG"
  DEPLOY_REPORT_WORKER_TAG="$PREV_REPORT_WORKER_TAG"
  DEPLOY_EXPORT_WORKER_TAG="$PREV_EXPORT_WORKER_TAG"

  EPSA_TAG_SHA="${EPSA_TAG_SHA:?EPSA_TAG_SHA is required for deploy}"
  BUILD_API="${BUILD_API:-false}"
  BUILD_REPORT="${BUILD_REPORT:-false}"
  BUILD_EXPORT="${BUILD_EXPORT:-false}"

  if [ "$BUILD_API" = "true" ]; then
    DEPLOY_BACKEND_API_TAG="$EPSA_TAG_SHA"
  fi
  if [ "$BUILD_REPORT" = "true" ]; then
    DEPLOY_REPORT_WORKER_TAG="$EPSA_TAG_SHA"
  fi
  if [ "$BUILD_EXPORT" = "true" ]; then
    DEPLOY_EXPORT_WORKER_TAG="$EPSA_TAG_SHA"
  fi

  echo "Deploy plan:"
  echo "  backend:       ${PREV_BACKEND_API_TAG} -> ${DEPLOY_BACKEND_API_TAG}"
  echo "  report-worker: ${PREV_REPORT_WORKER_TAG} -> ${DEPLOY_REPORT_WORKER_TAG}"
  echo "  export-worker: ${PREV_EXPORT_WORKER_TAG} -> ${DEPLOY_EXPORT_WORKER_TAG}"

  DEPLOY_FAILED=0
  deploy_service backend "$BACKEND_SCALE" "$DEPLOY_BACKEND_API_TAG" "$PREV_BACKEND_API_TAG" || DEPLOY_FAILED=1
  deploy_service report-worker "$REPORT_SCALE" "$DEPLOY_REPORT_WORKER_TAG" "$PREV_REPORT_WORKER_TAG" || DEPLOY_FAILED=1
  deploy_service export-worker "$EXPORT_SCALE" "$DEPLOY_EXPORT_WORKER_TAG" "$PREV_EXPORT_WORKER_TAG" || DEPLOY_FAILED=1

  write_image_state "$STATE_FILE"

  if [ "$DEPLOY_FAILED" -eq 1 ]; then
    echo "ERROR: One or more services failed deploy and were reverted."
    exit 1
  fi
}

do_health_rollback() {
  ghcr_login_if_configured

  if [ ! -f "$ROLLBACK_FILE" ]; then
    echo "ERROR: Missing $ROLLBACK_FILE; cannot roll back automatically."
    exit 1
  fi

  load_state_defaults
  CURRENT_BACKEND_API_TAG="$EPSA_BACKEND_API_TAG"
  CURRENT_REPORT_WORKER_TAG="$EPSA_REPORT_WORKER_TAG"
  CURRENT_EXPORT_WORKER_TAG="$EPSA_EXPORT_WORKER_TAG"

  # shellcheck disable=SC1090
  source "$ROLLBACK_FILE"
  PREV_BACKEND_API_TAG="$EPSA_BACKEND_API_TAG"
  PREV_REPORT_WORKER_TAG="$EPSA_REPORT_WORKER_TAG"
  PREV_EXPORT_WORKER_TAG="$EPSA_EXPORT_WORKER_TAG"

  DEPLOY_BACKEND_API_TAG="$CURRENT_BACKEND_API_TAG"
  DEPLOY_REPORT_WORKER_TAG="$CURRENT_REPORT_WORKER_TAG"
  DEPLOY_EXPORT_WORKER_TAG="$CURRENT_EXPORT_WORKER_TAG"

  echo "Health check failed. Reverting only services changed in this deploy."

  rollback_service_if_changed backend "$BACKEND_SCALE" "$CURRENT_BACKEND_API_TAG" "$PREV_BACKEND_API_TAG"
  rollback_service_if_changed report-worker "$REPORT_SCALE" "$CURRENT_REPORT_WORKER_TAG" "$PREV_REPORT_WORKER_TAG"
  rollback_service_if_changed export-worker "$EXPORT_SCALE" "$CURRENT_EXPORT_WORKER_TAG" "$PREV_EXPORT_WORKER_TAG"

  DEPLOY_BACKEND_API_TAG="$PREV_BACKEND_API_TAG"
  DEPLOY_REPORT_WORKER_TAG="$PREV_REPORT_WORKER_TAG"
  DEPLOY_EXPORT_WORKER_TAG="$PREV_EXPORT_WORKER_TAG"
  write_image_state "$STATE_FILE"

  echo "Health-check rollback complete."
}

# Value of KEY=... in an env-style state file, or empty.
state_file_tag() {
  sed -n "s/^$2=//p" "$1" 2>/dev/null | tail -n 1
}

# Image sets from the history, oldest first, without the timestamp column.
history_sets() {
  [ -f "$HISTORY_FILE" ] || return 0
  cut -d' ' -f2- "$HISTORY_FILE"
}

# Append the deployed image set to the history (callers run this only after a
# passing health check). Consecutive duplicates are skipped; the file is capped.
record_good_deploy() {
  load_state_defaults
  local current="${EPSA_BACKEND_API_TAG} ${EPSA_REPORT_WORKER_TAG} ${EPSA_EXPORT_WORKER_TAG}"
  local last
  last="$(history_sets | tail -n 1)"
  if [ "$last" != "$current" ]; then
    echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) ${current}" >> "$HISTORY_FILE"
    echo "Recorded healthy deploy: ${current}"
  fi
  local trimmed
  trimmed="$(tail -n "$HISTORY_MAX" "$HISTORY_FILE")"
  printf '%s\n' "$trimmed" > "$HISTORY_FILE"
}

do_prune_images() {
  record_good_deploy

  local history_count
  history_count="$(history_sets | wc -l | tr -d ' ')"

  # Keep: tags used by the last PRUNE_KEEP healthy deploys, the current and
  # rollback state, and any tag a container (running or stopped) still uses.
  # Images built by failed deploys are not in the history, so they go.
  prune_repo() {
    local repo="$1"
    local column="$2"   # 1=api 2=report 3=export within a history set
    local state_key="$3"

    local -A keep=()
    keep_tag() {
      if [ -n "$1" ]; then keep["$1"]=1; fi
    }
    local tag
    while read -r tag; do
      keep_tag "$tag"
    done < <(history_sets | tail -n "$PRUNE_KEEP" | cut -d' ' -f"$column")
    keep_tag "$(state_file_tag "$STATE_FILE" "$state_key")"
    keep_tag "$(state_file_tag "$ROLLBACK_FILE" "$state_key")"

    local tags_newest_first
    if ! tags_newest_first="$(docker_repo_tags_newest_first "$repo")"; then
      echo "ERROR: could not list images for $repo"
      return 1
    fi

    # Until the history covers PRUNE_KEEP deploys, also keep the newest builds,
    # as the old build-time rule did, so the first runs don't strip the VPS.
    if [ "$history_count" -lt "$PRUNE_KEEP" ]; then
      while read -r tag; do
        keep_tag "$tag"
      done < <(printf '%s\n' "$tags_newest_first" | head -n "$PRUNE_KEEP")
    fi

    echo "Pruning images for $repo (keeping: ${!keep[*]})"
    local ref err
    while read -r tag; do
      if [ -z "$tag" ] || [ -n "${keep[$tag]:-}" ]; then
        continue
      fi
      ref="${repo}:${tag}"
      if image_ref_in_use "$ref"; then
        echo "Skip image used by a container: $ref"
        continue
      fi
      echo "Removing $ref"
      if ! err="$(docker rmi "$ref" 2>&1)"; then
        echo "WARN: could not remove $ref: $err"
      fi
    done <<< "$tags_newest_first"
  }

  local failed=0
  prune_repo "ghcr.io/${EPSA_GHCR_OWNER}/epsa-backend-api" 1 EPSA_BACKEND_API_TAG || failed=1
  prune_repo "ghcr.io/${EPSA_GHCR_OWNER}/epsa-report-worker" 2 EPSA_REPORT_WORKER_TAG || failed=1
  prune_repo "ghcr.io/${EPSA_GHCR_OWNER}/epsa-export-worker" 3 EPSA_EXPORT_WORKER_TAG || failed=1

  # Re-pushed tags leave the old image untagged; docker skips any still in use.
  echo "Removing dangling images..."
  docker image prune -f || echo "WARN: docker image prune failed"

  if [ "$failed" -eq 1 ]; then
    echo "ERROR: pruning failed for one or more repositories."
    exit 1
  fi
}

do_rollback_one_version() {
  ghcr_login_if_configured
  load_state_defaults

  CURRENT_BACKEND_API_TAG="$EPSA_BACKEND_API_TAG"
  CURRENT_REPORT_WORKER_TAG="$EPSA_REPORT_WORKER_TAG"
  CURRENT_EXPORT_WORKER_TAG="$EPSA_EXPORT_WORKER_TAG"

  # Target: the healthy deploy before the one we are on. Step back from the
  # newest history entry matching the current state, so repeated runs keep
  # going back instead of flipping between two versions.
  local current="${CURRENT_BACKEND_API_TAG} ${CURRENT_REPORT_WORKER_TAG} ${CURRENT_EXPORT_WORKER_TAG}"
  local -a sets=()
  mapfile -t sets < <(history_sets)
  local start=$(( ${#sets[@]} - 1 ))
  local i
  for (( i = ${#sets[@]} - 1; i >= 0; i-- )); do
    if [ "${sets[$i]}" = "$current" ]; then
      start=$(( i - 1 ))
      break
    fi
  done

  local target="" target_index=-1
  for (( i = start; i >= 0; i-- )); do
    if [ "${sets[$i]}" != "$current" ]; then
      target="${sets[$i]}"
      target_index=$i
      break
    fi
  done

  if [ -n "$target" ]; then
    read -r API_TAG REPORT_TAG EXPORT_TAG <<< "$target"
    echo "Rolling back to the healthy deploy recorded as: ${target}"
  else
    # No usable history yet: fall back to the state saved before the last deploy.
    API_TAG="$(state_file_tag "$ROLLBACK_FILE" EPSA_BACKEND_API_TAG)"
    REPORT_TAG="$(state_file_tag "$ROLLBACK_FILE" EPSA_REPORT_WORKER_TAG)"
    EXPORT_TAG="$(state_file_tag "$ROLLBACK_FILE" EPSA_EXPORT_WORKER_TAG)"
    if [ -z "$API_TAG" ] || [ -z "$REPORT_TAG" ] || [ -z "$EXPORT_TAG" ] \
      || [ "${API_TAG} ${REPORT_TAG} ${EXPORT_TAG}" = "$current" ]; then
      echo "ERROR: no earlier healthy deploy to roll back to (history: ${#sets[@]} entries)."
      exit 1
    fi
    echo "No earlier entry in $HISTORY_FILE; using the state saved before the last deploy."
  fi

  DEPLOY_BACKEND_API_TAG="$API_TAG"
  DEPLOY_REPORT_WORKER_TAG="$REPORT_TAG"
  DEPLOY_EXPORT_WORKER_TAG="$EXPORT_TAG"

  rollback_service() {
    local service="$1"
    local scale="$2"
    local target_tag="$3"
    local current_tag="$4"

    if [ "$target_tag" = "$current_tag" ]; then
      echo "Skip ${service} (already on ${current_tag})"
      return 0
    fi

    echo "=== Rollback ${service}: ${current_tag} -> ${target_tag} ==="

    case "$service" in
      backend) DEPLOY_BACKEND_API_TAG="$target_tag" ;;
      report-worker) DEPLOY_REPORT_WORKER_TAG="$target_tag" ;;
      export-worker) DEPLOY_EXPORT_WORKER_TAG="$target_tag" ;;
    esac

    if ! run_compose pull "$service"; then
      echo "ERROR: pull failed for ${service}"
      exit 1
    fi

    if run_compose up -d --no-deps --scale "$scale" "$service"; then
      echo "OK: ${service} on ${target_tag}"
      return 0
    fi

    echo "ERROR: up failed for ${service}; restoring ${current_tag}"
    revert_service "$service" "$scale" "$current_tag" || return 1
    return 1
  }

  ROLLBACK_FAILED=0
  rollback_service backend "$BACKEND_SCALE" "$API_TAG" "$CURRENT_BACKEND_API_TAG" || ROLLBACK_FAILED=1
  rollback_service report-worker "$REPORT_SCALE" "$REPORT_TAG" "$CURRENT_REPORT_WORKER_TAG" || ROLLBACK_FAILED=1
  rollback_service export-worker "$EXPORT_SCALE" "$EXPORT_TAG" "$CURRENT_EXPORT_WORKER_TAG" || ROLLBACK_FAILED=1

  write_image_state "$STATE_FILE"
  cp -f "$STATE_FILE" "$ROLLBACK_FILE"

  if [ "$ROLLBACK_FAILED" -eq 1 ]; then
    echo "ERROR: One or more services failed rollback."
    exit 1
  fi

  # Drop the entries we rolled back past, so the next run goes one further.
  if [ "$target_index" -ge 0 ]; then
    local kept
    kept="$(head -n $(( target_index + 1 )) "$HISTORY_FILE")"
    printf '%s\n' "$kept" > "$HISTORY_FILE"
  fi
}

case "$ACTION" in
  deploy) do_deploy ;;
  health-rollback) do_health_rollback ;;
  prune-images) do_prune_images ;;
  rollback-one-version) do_rollback_one_version ;;
  *)
    echo "ERROR: unknown action '$ACTION'"
    exit 1
    ;;
esac
