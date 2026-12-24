#!/usr/bin/env bash
# Prepares any Linux Docker host to run Hosted Cloud and to follow what the
# "Deploy Cloud" workflow publishes. Safe to run again.
#
#   bash deploy/cloud/setup.sh https://cloud.example.com   # new host
#   bash deploy/cloud/setup.sh                             # existing .env
set -Eeuo pipefail
umask 077

repository=ghcr.io/oaslananka/easyeda-mcp-pro
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
deploy_dir="${EASYEDA_DEPLOY_DIR:-$script_dir}"
unit_dir="${EASYEDA_UNIT_DIR:-/etc/systemd/system}"

fail() {
  echo "$1" >&2
  exit 2
}

for program in sudo docker git python3 curl flock systemctl; do
  command -v "$program" > /dev/null || fail "Missing dependency: $program"
done
sudo -n true 2> /dev/null || fail "This user needs passwordless sudo (sudo -n)."
cd "$deploy_dir"

setting() {
  sudo -n awk -F= -v key="$1" '$1 == key {print substr($0, index($0, "=") + 1)}' .env
}

if [[ ! -f .env ]]; then
  origin="${1:-}"
  [[ "$origin" =~ ^https://[^/]+$ ]] || fail "No .env yet: pass the public origin, such as https://cloud.example.com"
  output="$(sudo -n docker pull "$repository:cloud")" || fail "Run the Deploy Cloud workflow once, then retry."
  digest="$(sed -n 's/^Digest: //p' <<< "$output")"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "Docker reported no digest."
  printf 'EASYEDA_IMAGE=%s@%s\nEASYEDA_PUBLIC_ORIGIN=%s\n' "$repository" "$digest" "$origin" > .env
  if [[ -n "${EASYEDA_SECRET_SOURCE:-}" ]]; then
    printf 'EASYEDA_SECRET_SOURCE=%s\n' "$EASYEDA_SECRET_SOURCE" >> .env
  fi
fi

with_secrets=()
if [[ "$(setting EASYEDA_SECRET_SOURCE)" != env ]]; then
  command -v doppler > /dev/null || fail "Missing dependency: doppler"
  project="$(setting EASYEDA_DOPPLER_PROJECT)"
  config="$(setting EASYEDA_DOPPLER_CONFIG)"
  with_secrets=(doppler run -p "${project:-easyeda-mcp-pro}" -c "${config:-main}" --no-fallback --)
  "${with_secrets[@]}" true || fail "Doppler cannot read the secrets as this user; set its token first."
fi

if [[ -z "$(sudo -n docker ps -a --filter name=easyeda-cloud-cloud-1 --format '{{.Names}}')" ]]; then
  "${with_secrets[@]}" sudo -n -E docker compose --env-file .env up -d --no-build --wait
fi

sudo -n tee "$unit_dir/easyeda-cloud-follow.service" > /dev/null <<UNIT
[Unit]
Description=Apply the published EasyEDA Hosted Cloud image
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$(id -un)
ExecStart=/usr/bin/env bash "$script_dir/follow.sh"
UNIT
sudo -n tee "$unit_dir/easyeda-cloud-follow.timer" > /dev/null <<UNIT
[Unit]
Description=Check for a published EasyEDA Hosted Cloud image

[Timer]
OnBootSec=1min
OnUnitInactiveSec=1min

[Install]
WantedBy=timers.target
UNIT
# The units hold no secrets and systemd expects them world-readable.
sudo -n chmod 0644 "$unit_dir/easyeda-cloud-follow.service" "$unit_dir/easyeda-cloud-follow.timer"
sudo -n systemctl daemon-reload
sudo -n systemctl enable --now easyeda-cloud-follow.timer
echo "This host now follows Deploy Cloud. Log: journalctl -u easyeda-cloud-follow"
