#!/usr/bin/env bash
# Applies the image that the "Deploy Cloud" workflow published, with update.sh.
# The host only pulls, so nothing needs inbound access to it and it can sit
# behind any tunnel or NAT. setup.sh runs this from a systemd timer.
set -Eeuo pipefail
umask 077

repository=ghcr.io/oaslananka/easyeda-mcp-pro
channel="$repository:cloud"

refuse() {
  echo "$1" >&2
  exit 2
}

main() {
  if [[ "${1:-}" == "--help" ]]; then
    echo "Usage: $0 [deploy-dir]"
    exit 0
  fi
  local script_dir repo_dir deploy_dir
  script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
  repo_dir="$(cd -- "$script_dir/../.." && pwd -P)"
  deploy_dir="$(cd -- "${1:-$script_dir}" && pwd -P)"

  exec 8> "$deploy_dir/.easyeda-cloud-follow.lock"
  flock -n 8 || exit 0

  # The backups hold account data, so they expire whether or not an image changed.
  expire_backups "$deploy_dir/backups" || echo "Could not delete expired backups." >&2

  local output digest image current
  output="$(sudo -n docker pull "$channel")" || refuse "Cannot pull $channel; has Deploy Cloud run yet?"
  digest="$(sed -n 's/^Digest: //p' <<< "$output")"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || refuse "Docker reported no digest for $channel."
  image="$repository@$digest"
  current="$(sudo -n awk -F= '$1 == "EASYEDA_IMAGE" {print $2}' "$deploy_dir/.env")"
  [[ "$image" != "$current" ]] || exit 0

  local failed="$deploy_dir/.cloud-follow-failed"
  if [[ -f "$failed" && "$(cat "$failed")" == "$image" ]]; then
    echo "Skipping $digest: applying it failed. Publish another image, or delete $failed." >&2
    exit 1
  fi

  sudo -n docker pull -q "$image" > /dev/null
  local revision deployed
  revision="$(label "$image")"
  deployed="$(label "$current")"
  git -C "$repo_dir" fetch --quiet origin main
  if [[ ! "$revision" =~ ^[0-9a-f]{40}$ ]] ||
    ! git -C "$repo_dir" merge-base --is-ancestor "$revision" FETCH_HEAD 2> /dev/null; then
    refuse "The published image was not built from a commit on main."
  fi
  git -C "$repo_dir" merge --quiet --ff-only FETCH_HEAD ||
    refuse "The checkout cannot be fast-forwarded to main."

  # update.sh guards its own rollback. A deliberate step back to an older (or
  # unknown) commit needs the same check before anything changes.
  if [[ ! "$deployed" =~ ^[0-9a-f]{40}$ ]] ||
    ! git -C "$repo_dir" merge-base --is-ancestor "$deployed" "$revision" 2> /dev/null; then
    local volume
    volume="$(sudo -n docker volume inspect easyeda-cloud_cloud-data --format '{{.Mountpoint}}')"
    sudo -n python3 "$repo_dir/scripts/hosted-cloud-rollback-preflight.py" "$volume/hosted-cloud.sqlite" ||
      refuse "Refusing to move to an older image: the stored Cloud state needs review."
  fi

  local before
  before="$(attempts "$deploy_dir")"
  if ! "$script_dir/update.sh" "$deploy_dir" "$image"; then
    # A new pin backup means the deployment was touched: do not repeat that.
    if [[ "$(attempts "$deploy_dir")" != "$before" ]]; then
      echo "$image" > "$failed"
    fi
    exit 1
  fi
  rm -f "$failed"
  echo "Deployed $revision."
}

# update.sh names its backups; anything else in the folder is the operator's.
expire_backups() {
  [[ -d "$1" ]] || return 0
  sudo -n find "$1" -maxdepth 1 -type f -name 'hosted-cloud-pre-upgrade-*.sqlite*' -mtime +29 -delete
}

label() {
  sudo -n docker image inspect "$1" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' 2> /dev/null || true
}

attempts() {
  find "$1" -maxdepth 1 -name '.env.pre-upgrade-*' | wc -l
}

# Parsed in full before running: the fast-forward above may replace this file.
main "$@"
exit
