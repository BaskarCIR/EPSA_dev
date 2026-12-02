# Common VPS helpers (sourced or used by deploy scripts).

ghcr_login_if_configured() {
  if [ -n "${GHCR_USERNAME:-}" ] && [ -n "${GHCR_TOKEN:-}" ]; then
    echo "${GHCR_TOKEN}" | docker login ghcr.io -u "${GHCR_USERNAME}" --password-stdin
  fi
}

write_image_state() {
  local state_file="$1"
  cat > "$state_file" <<EOF
EPSA_BACKEND_API_TAG=${DEPLOY_BACKEND_API_TAG}
EPSA_REPORT_WORKER_TAG=${DEPLOY_REPORT_WORKER_TAG}
EPSA_EXPORT_WORKER_TAG=${DEPLOY_EXPORT_WORKER_TAG}
EOF
}

# Newest-first tags for a repository (CreatedAt has spaces — use tab-delimited parsing).
# Fails if docker itself fails, so callers don't mistake an error for "no images".
docker_repo_tags_newest_first() {
  local repo="$1"
  local listing
  listing="$(docker images "$repo" --format '{{.CreatedAt}}\t{{.Tag}}')" || return 1
  printf '%s\n' "$listing" \
    | awk -F'\t' '$2 != "<none>" && $2 != "" { print $0 }' \
    | sort -t $'\t' -k1,1r \
    | cut -f2
}

# True when any container, running or stopped, was created from this image ref.
# A stopped container still pins its image, and its service may be started again.
image_ref_in_use() {
  local ref="$1"
  [ -n "$(docker ps -a --filter "ancestor=${ref}" -q 2>/dev/null || true)" ]
}
