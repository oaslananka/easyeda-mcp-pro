#!/usr/bin/env bash
# In-place Hosted Cloud update on any Linux host running the Compose stack.
# Secrets reach Compose through the environment (Doppler by default, or the
# caller's own with EASYEDA_SECRET_SOURCE=env); none are written to disk.
set -Eeuo pipefail
umask 077

usage() {
  echo "Usage: $0 <existing-deploy-dir> <ghcr.io/oaslananka/easyeda-mcp-pro@sha256:64-hex-digest>"
}

if [[ "${1:-}" == "--help" ]]; then usage; exit 0; fi
if [[ $# -ne 2 ]]; then usage >&2; exit 2; fi

deploy_dir="$1"
image="$2"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
rollback_guard="$script_dir/../../scripts/hosted-cloud-rollback-preflight.py"
if [[ ! -r "$rollback_guard" ]]; then
  echo "Missing read-only Cloud rollback preflight; refusing update." >&2
  exit 2
fi
immutable_image='^ghcr\.io/oaslananka/easyeda-mcp-pro@sha256:[0-9a-f]{64}$'
if [[ ! "$image" =~ $immutable_image ]]; then
  echo "Provide an immutable EasyEDA MCP Pro GHCR digest, not a moving tag." >&2
  exit 2
fi
if [[ ! -d "$deploy_dir" ]]; then
  echo "The existing deployment directory does not exist." >&2
  exit 2
fi
cd "$deploy_dir"
for program in sudo docker python3 curl flock; do
  command -v "$program" >/dev/null || { echo "Missing dependency: $program" >&2; exit 2; }
done
exec 9> .easyeda-cloud-update.lock
flock -n 9 || { echo "Another Cloud update is already running." >&2; exit 2; }
if ! sudo -n test -r .env; then
  echo "Cannot read the non-secret .env here (sudo -n); see deploy/cloud/README.md." >&2
  exit 2
fi
sudo -n test -r compose.yaml

setting() {
  sudo -n awk -F= -v key="$1" '$1 == key {print substr($0, index($0, "=") + 1)}' .env
}

secret_source="$(setting EASYEDA_SECRET_SOURCE)"
case "${secret_source:-doppler}" in
  doppler)
    command -v doppler >/dev/null || { echo "Missing dependency: doppler" >&2; exit 2; }
    project="$(setting EASYEDA_DOPPLER_PROJECT)"
    config="$(setting EASYEDA_DOPPLER_CONFIG)"
    with_secrets=(doppler run -p "${project:-easyeda-mcp-pro}" -c "${config:-main}" --no-fallback --)
    ;;
  env) with_secrets=() ;;
  *)
    echo "EASYEDA_SECRET_SOURCE in .env must be doppler or env." >&2
    exit 2
    ;;
esac

compose() {
  "${with_secrets[@]}" sudo -n -E docker compose --env-file .env "$@"
}

current_pin="$(setting EASYEDA_IMAGE)"
if [[ ! "$current_pin" =~ $immutable_image ]]; then
  echo "Existing .env must pin EASYEDA_IMAGE to one immutable GHCR digest." >&2
  exit 2
fi
mapfile -t writers < <(sudo -n docker ps --filter volume=easyeda-cloud_cloud-data --format '{{.Names}}')
if [[ ${#writers[@]} -ne 1 || "${writers[0]}" != "easyeda-cloud-cloud-1" ]]; then
  echo "Expected precisely one existing Cloud SQLite writer; refusing update." >&2
  exit 2
fi

target_id="$(sudo -n docker image inspect "$image" --format '{{.Id}}')"
running_id="$(sudo -n docker inspect easyeda-cloud-cloud-1 --format '{{.Image}}')"
pinned_id="$(sudo -n docker image inspect "$current_pin" --format '{{.Id}}')" || pinned_id=""
if [[ "$pinned_id" != "$running_id" ]]; then
  echo "Deployment pin and running image disagree; investigate before retry." >&2
  exit 2
fi

# Where the running container publishes its HTTP port; health is checked there.
address="$(sudo -n docker port easyeda-cloud-cloud-1 3000/tcp | head -n 1)"

# What Compose resolves from .env and the caller's environment must reproduce
# the running container, or recreating it would change settings silently. Only
# the names of differing settings are printed; neither document is stored.
if ! {
  sudo -n docker inspect easyeda-cloud-cloud-1 --format '{{json .Config.Env}}'
  compose config --format json
} | python3 -I -c '
import json
import sys

running = dict(entry.split("=", 1) for entry in json.loads(sys.stdin.readline()))
service = json.load(sys.stdin)["services"]["cloud"]
drift = [] if service["image"] == sys.argv[1] else ["EASYEDA_IMAGE"]
for name in ("CLOUD_HOSTED_ORIGIN", "CLOUD_TRUSTED_PROXY_IP"):
    if (service["environment"].get(name) or "") != running.get(name, ""):
        drift.append(name)
port = service["ports"][0]
if port["host_ip"] + ":" + str(port["published"]) != sys.argv[2]:
    drift.append("EASYEDA_HOST_PORT")
if drift:
    sys.exit("Differs from the running deployment: " + ", ".join(drift))
' "$current_pin" "$address"; then
  echo "Compose settings could not be matched to the running container; refusing update." >&2
  exit 2
fi
if [[ "$current_pin" == "$image" ]]; then
  echo "Already running the requested immutable image; nothing changed."
  exit 0
fi

# Fail before writing anything if the pinned candidate cannot resolve secret
# settings and the existing Compose schema. Its output stays quiet.
EASYEDA_IMAGE="$image" compose config --quiet

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
env_backup=".env.pre-upgrade-${stamp}"
sudo -n cp -p .env "$env_backup"
sudo -n python3 - "$PWD" "$stamp" <<'PY'
from pathlib import Path
import os
import sqlite3
import subprocess
import sys

os.umask(0o077)
root = Path(sys.argv[1])
stamp = sys.argv[2]
volume = subprocess.check_output(
    ["docker", "volume", "inspect", "easyeda-cloud_cloud-data", "--format", "{{.Mountpoint}}"],
    text=True,
).strip()
source = Path(volume) / "hosted-cloud.sqlite"
assert source.is_file(), "Hosted Cloud SQLite file is missing"
backup_dir = root / "backups"
backup_dir.mkdir(mode=0o700, exist_ok=True)
target = backup_dir / f"hosted-cloud-pre-upgrade-{stamp}.sqlite"
assert not target.exists(), "Backup name conflict"
with sqlite3.connect(f"file:{source}?mode=ro", uri=True, timeout=10) as live:
    with sqlite3.connect(target, timeout=10) as copy:
        live.backup(copy)
with sqlite3.connect(f"file:{target}?mode=ro", uri=True) as checked:
    assert checked.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
print("Consistent SQLite backup created and independently integrity-checked.")
PY

# The persistent .env contains only image/origin/port settings, never secrets.
sudo -n python3 - "$PWD/.env" "$current_pin" "$image" <<'PY'
from pathlib import Path
import os
import sys
import tempfile

path = Path(sys.argv[1])
old, new = sys.argv[2:]
content = path.read_text()
old_line = "EASYEDA_IMAGE=" + old
assert content.splitlines().count(old_line) == 1, "Image pin changed concurrently"
updated = content.replace(old_line, "EASYEDA_IMAGE=" + new, 1)
with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as temp:
    os.fchmod(temp.fileno(), 0o600)
    temp.write(updated)
    name = temp.name
os.replace(name, path)
PY

rollback() {
  trap - ERR
  echo "Upgrade failed; checking persistent Cloud state before restoring an older image." >&2
  # The existing volume must be inspected *before* replacing the image pin.
  # New P-256 associations/selection/consent cannot be interpreted securely by
  # 1.26.2. A failed check leaves the candidate pin untouched for an explicit,
  # reviewed recovery; it must never silently downgrade new authorization.
  local volume_root
  if ! volume_root="$(sudo -n docker volume inspect easyeda-cloud_cloud-data --format '{{.Mountpoint}}')"; then
    echo "Cannot inspect Cloud volume; automatic rollback refused." >&2
    exit 1
  fi
  if ! sudo -n python3 "$rollback_guard" "$volume_root/hosted-cloud.sqlite"; then
    echo "Automatic rollback refused; keep the service owner-restricted and " >&2
    echo "review the persisted device, consent and pending-mutation state offline." >&2
    echo "The candidate image pin and consistent pre-upgrade backup were preserved." >&2
    exit 1
  fi
  echo "Rollback preflight passed; restoring previous immutable image pin." >&2
  sudo -n cp -p "$env_backup" .env
  if ! compose up -d --no-build --wait; then
    echo "Rollback failed; use the verified SQLite backup and previous image for recovery." >&2
  fi
  exit 1
}
trap rollback ERR
compose up -d --no-build --wait
new_id="$(sudo -n docker inspect easyeda-cloud-cloud-1 --format '{{.Image}}')"
[[ "$new_id" == "$target_id" ]]
curl --fail --silent --show-error --max-time 10 \
  "http://$address/healthz" > /dev/null
mapfile -t writers < <(sudo -n docker ps --filter volume=easyeda-cloud_cloud-data --format '{{.Names}}')
[[ ${#writers[@]} -eq 1 && "${writers[0]}" == "easyeda-cloud-cloud-1" ]]
trap - ERR
echo "In-place update successful; immutable image verified, one SQLite writer, local health OK."
echo "Next: verify public OAuth, authenticated workspace and editor reconnection."
