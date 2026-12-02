# Shared docker compose helpers for GHCR backend deploy (sourced, not executed).
# Expects: COMPOSE, DEPLOY_*_TAG vars, EPSA_GHCR_OWNER.

run_compose() {
  EPSA_GHCR_OWNER="${EPSA_GHCR_OWNER}" \
  EPSA_BACKEND_API_TAG="${DEPLOY_BACKEND_API_TAG}" \
  EPSA_REPORT_WORKER_TAG="${DEPLOY_REPORT_WORKER_TAG}" \
  EPSA_EXPORT_WORKER_TAG="${DEPLOY_EXPORT_WORKER_TAG}" \
    "${COMPOSE[@]}" "$@"
}

remove_service_containers() {
  local service="$1"
  mapfile -t ids < <("${COMPOSE[@]}" ps -aq "$service" 2>/dev/null || true)
  if [ "${#ids[@]}" -gt 0 ]; then
    echo "Removing containers for ${service}: ${ids[*]}"
    docker rm -f "${ids[@]}" || true
  fi
}

revert_service() {
  local service="$1"
  local scale="$2"
  local prev_tag="$3"

  case "$service" in
    backend) DEPLOY_BACKEND_API_TAG="$prev_tag" ;;
    report-worker) DEPLOY_REPORT_WORKER_TAG="$prev_tag" ;;
    export-worker) DEPLOY_EXPORT_WORKER_TAG="$prev_tag" ;;
    *)
      echo "ERROR: unknown service $service"
      return 1
      ;;
  esac

  echo "Reverting ${service} to tag ${prev_tag}"
  remove_service_containers "$service"

  if ! run_compose pull "$service"; then
    echo "ERROR: pull failed while reverting ${service}"
    return 1
  fi
  if ! run_compose up -d --no-deps --scale "$scale" "$service"; then
    echo "ERROR: revert up failed for ${service}"
    return 1
  fi
  echo "Reverted ${service} to ${prev_tag}"
}

deploy_service() {
  local service="$1"
  local scale="$2"
  local new_tag="$3"
  local prev_tag="$4"

  if [ "$new_tag" = "$prev_tag" ]; then
    echo "Skip ${service} (tag unchanged: ${prev_tag})"
    return 0
  fi

  echo "=== Deploy ${service}: ${prev_tag} -> ${new_tag} ==="

  if ! run_compose pull "$service"; then
    echo "ERROR: pull failed for ${service}"
    return 1
  fi

  if run_compose up -d --no-deps --scale "$scale" "$service"; then
    echo "OK: ${service} is on ${new_tag}"
    return 0
  fi

  echo "ERROR: up failed for ${service} (may be partial); reverting this service only"
  if ! revert_service "$service" "$scale" "$prev_tag"; then
    echo "ERROR: could not revert ${service}"
    return 1
  fi
  return 1
}

rollback_service_if_changed() {
  local service="$1"
  local scale="$2"
  local current_tag="$3"
  local prev_tag="$4"

  if [ "$current_tag" = "$prev_tag" ]; then
    echo "Skip ${service} (unchanged)"
    return 0
  fi

  revert_service "$service" "$scale" "$prev_tag"
}
