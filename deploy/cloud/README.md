# Hosted Cloud with Docker Compose

Runs the Hosted Cloud service on any Linux machine with Docker: a VPS from any
provider, a private server or a machine at home. Nothing here depends on where
it runs, so the host can be changed at any time.

This is one deployment adapter, not the only possible one. The authorization
rollback preflight it uses, `scripts/hosted-cloud-rollback-preflight.py`, is
shared with any other adapter. It does not provision infrastructure, change DNS
or enable public access.
[Hosted user acceptance #849](https://github.com/oaslananka/easyeda-mcp-pro/issues/849)
and [Cloud rollout #850](https://github.com/oaslananka/easyeda-mcp-pro/issues/850)
remain the production gates.

## What you need

- Docker Engine with the Compose plugin. The container is limited to 560 MB and
  one CPU; a 1 GB machine is enough to run it, but **do not build on it**.
- For updates: `bash`, `sudo -n`, `python3`, `curl`, `flock` and a checkout of
  this repository on the host.
- An HTTPS hostname whose reverse proxy or tunnel forwards to
  `127.0.0.1:13000`, including WebSocket upgrades.
- GitHub and Google OAuth applications with the redirect URIs
  `<origin>/api/auth/callback/github` and `<origin>/api/auth/callback/google`.
- Five secrets: `CLOUD_AUTH_SECRET` (random, at least 32 characters),
  `CLOUD_GITHUB_CLIENT_ID`, `CLOUD_GITHUB_CLIENT_SECRET`,
  `CLOUD_GOOGLE_CLIENT_ID` and `CLOUD_GOOGLE_CLIENT_SECRET`.

## Deploy without a release

This is the normal way to ship a Cloud change. No version, npm package or
extension is published.

1. Once per host, from a checkout of this repository:

   ```bash
   bash deploy/cloud/setup.sh https://cloud.example.com
   ```

2. To deploy, run the **Deploy Cloud** workflow on `main` (Actions tab, or
   `gh workflow run deploy-cloud.yml`).

The workflow builds the image from `main` and publishes it as
`ghcr.io/oaslananka/easyeda-mcp-pro:cloud`. A systemd timer on the host checks
that tag every minute, brings the checkout up to `main` and applies a new image
with `update.sh`, so all of its checks, the backup and the rollback still hold.
Nothing connects to the host: GitHub holds no server address or key, and the
host can be a VPS or a machine at home behind a tunnel.

The same timer deletes the database backups that `update.sh` wrote to
`backups/` once they are 30 days old. Because a backup is only taken before an
upgrade, a host that was not deployed for 30 days keeps none. A host without the
timer has to delete them itself.

The host needs Docker, `git`, `sudo -n` and a Doppler token that can read the
five secrets (or `EASYEDA_SECRET_SOURCE=env`). `setup.sh` starts the service
when it is not running and only adds the timer when it already is.

- To go back, run the workflow with the older commit as `ref`. The host applies
  it only if the [rollback preflight](#persistence-and-rollback) passes.
- An image that failed to apply is not retried. Read
  `journalctl -u easyeda-cloud-follow`, then deploy a fix.
- To stop following: `sudo systemctl disable --now easyeda-cloud-follow.timer`.
- Repository variables: `CLOUD_PUBLIC_ORIGIN` makes the workflow wait until
  that origin serves the new commit; `CLOUD_IMAGE_PLATFORMS` (default
  `linux/amd64`) adds `linux/arm64` for an ARM host.

Anyone who can change `main` or push this package decides what the host runs,
with its secrets. Keep both protected.

## Install by hand

```bash
git clone https://github.com/oaslananka/easyeda-mcp-pro.git
cd easyeda-mcp-pro/deploy/cloud
cp .env.example .env
chmod 600 .env
```

In `.env`, set `EASYEDA_IMAGE` to a published release pinned by digest
(`ghcr.io/oaslananka/easyeda-mcp-pro@sha256:...`) and `EASYEDA_PUBLIC_ORIGIN`
to your HTTPS origin. `.env` holds no secrets.

Secrets reach Compose through the environment. Choose where they come from in
`.env`:

| Setting                   | Default           | Meaning                                                              |
| ------------------------- | ----------------- | -------------------------------------------------------------------- |
| `EASYEDA_SECRET_SOURCE`   | `doppler`         | `env` uses the variables already in your shell (any secret manager). |
| `EASYEDA_DOPPLER_PROJECT` | `easyeda-mcp-pro` | Doppler project.                                                     |
| `EASYEDA_DOPPLER_CONFIG`  | `main`            | Doppler config.                                                      |
| `EASYEDA_HOST_PORT`       | `13000`           | Loopback port for the reverse proxy.                                 |

Then start it, with the five secrets in the environment or behind
`doppler run`:

```bash
docker compose --env-file .env up -d --no-build --wait
curl -fsS http://127.0.0.1:13000/healthz
```

Use a scoped, read-only secret-manager credential on the host, not a personal
login. Never put secret values in `.env`, Git, issues, logs or Actions.

## Update

Pull the new release by digest on the host, then run the update script from the
repository checkout with the same digest:

```bash
sudo docker pull ghcr.io/oaslananka/easyeda-mcp-pro@sha256:<verified-64-hex-digest>
```

```bash
bash deploy/cloud/update.sh deploy/cloud ghcr.io/oaslananka/easyeda-mcp-pro@sha256:<verified-64-hex-digest>
```

Before it backs up or changes anything, it refuses unless all of these hold:

- `.env` exists and pins one immutable GHCR digest.
- Exactly one container, `easyeda-cloud-cloud-1`, uses the SQLite volume.
- The pinned image is the running image.
- The image, `CLOUD_HOSTED_ORIGIN`, `CLOUD_TRUSTED_PROXY_IP` and the published
  port that Compose resolves match the running container. Exported `EASYEDA_*`
  or `CLOUD_TRUSTED_PROXY_IP` shell variables override `.env`, so unset stale
  ones.

A deliberate origin, port or proxy change is its own step: edit `.env`, apply it
with `docker compose --env-file .env up -d --no-build --wait`, verify it, and
only then update the image.

The script then takes a consistent SQLite online backup into `backups/`, checks
its integrity, replaces the **same** container and verifies the running image
and local health. On failure it restores the previous image **only when a
read-only SQLite rollback preflight confirms no active new signing-key
associations, saved design selection, routine consent, pending native mutation,
suspended account or newer OAuth consent revisions**. The check fails closed if the database
cannot be read, is corrupt or has an unknown device state. It then keeps the
candidate pin and the backup and does not start the older image; keep the
service owner-restricted and use an explicit reviewed recovery.

## Create the non-secret .env from a running container

`update.sh` keeps the image pin, and restores it on rollback, in `.env`. A stack
that was started without one needs this **one-time** step. It copies four
non-secret values from the running container, never prints the container's
environment and refuses to overwrite an existing `.env`. Run it from
`deploy/cloud`:

```bash
(
  set -euo pipefail
  umask 077
  set -o noclobber
  setting() {
    sudo docker inspect easyeda-cloud-cloud-1 --format '{{range .Config.Env}}{{println .}}{{end}}' |
      sed -n "s/^$1=//p"
  }
  image="$(sudo docker inspect easyeda-cloud-cloud-1 --format '{{.Config.Image}}')"
  origin="$(setting CLOUD_HOSTED_ORIGIN)"
  proxy="$(setting CLOUD_TRUSTED_PROXY_IP)"
  port="$(sudo docker port easyeda-cloud-cloud-1 3000/tcp | sed -n '1s/.*://p')"
  printf 'EASYEDA_IMAGE=%s\nEASYEDA_PUBLIC_ORIGIN=%s\nCLOUD_TRUSTED_PROXY_IP=%s\nEASYEDA_HOST_PORT=%s\n' \
    "$image" "$origin" "$proxy" "$port" > .env
)
```

Add `EASYEDA_SECRET_SOURCE=env` to the new file if the host does not use
Doppler. Then run `update.sh` with the digest that is already running. A matching `.env`
ends with `Already running the requested immutable image; nothing changed.` Any
refusal means stop and compare the settings.

## Move to another host

On the new host, `setup.sh` replaces the install steps; copy the data as below
before pointing traffic at it, and disable the old host's timer.

The data is the Docker volume `easyeda-cloud_cloud-data`. Move it with the
writer stopped, keep the same `CLOUD_AUTH_SECRET` and public origin, and never
let both hosts serve at once. The archive holds user data: keep it mode 600,
copy it over an encrypted channel and delete it once the new host is verified.

On the old host, from `deploy/cloud`:

```bash
image="$(sudo docker inspect easyeda-cloud-cloud-1 --format '{{.Config.Image}}')"
sudo docker stop easyeda-cloud-cloud-1
(umask 077; sudo docker run --rm --user root --entrypoint tar \
  -v easyeda-cloud_cloud-data:/data:ro "$image" -czf - -C /data . > cloud-data.tgz)
```

On the new host, after the install steps up to (not including) the first start,
with `.env`, the archive and the secrets in place:

```bash
docker compose --env-file .env create
image="$(docker compose --env-file .env config --images)"
docker run --rm -i --user root --entrypoint tar \
  -v easyeda-cloud_cloud-data:/data "$image" -xzf - -C /data < cloud-data.tgz
docker compose --env-file .env up -d --no-build --wait
```

Point DNS or the tunnel at the new host, run the checks in the
[deployment guide](../../docs/HOSTED_CLOUD_DEPLOYMENT.md#rules-for-any-host),
and leave the old container stopped until they pass.

## Security notes

The Compose manifest limits memory, CPU, processes, logs and port exposure and
keeps SQLite in a named volume. The exact `https://pro.easyeda.com` Origin is
allowed beside your own for the browser editor's WebSocket pairing. Do not use
`ALLOWED_ORIGINS=*`: unauthorized relay upgrades must stay rejected. The
bounded 8 MiB relay frame (binary results keep a 60% margin) fits small zipped
Gerber exports; larger exports fail closed. None of this relaxes OAuth, pairing
or per-action export approval.

## Optional OpenAI publisher-domain challenge

OpenAI's official Plugins Directory verifies the public MCP origin by
requesting its exact portal-issued token from
`/.well-known/openai-apps-challenge`. The Hosted Cloud release supports
the optional deployment setting `CLOUD_OPENAI_APPS_CHALLENGE_TOKEN` in
the existing Compose environment. **Leave it empty until OpenAI
actually issues a challenge.** In that state, the GET responds with 404,
and the normal OAuth-protected MCP and account URLs remain private.
When issued, add the exact ASCII token using the existing authorized
runtime secret injection; never commit it or fabricate one.
A bounded in-place container restart/redeployment will be required after
setting it. Check HTTP 200, `text/plain`, `Cache-Control: no-store` and
exact token match through public HTTPS, while independently confirming
anonymous MCP/account 401, OAuth discovery, health and session continuity.

This endpoint does not verify identity by itself: the OpenAI portal must
read it and explicitly mark the domain verified. It is not an invitation
to disable proxy, authentication, user isolation or owner-only rollout.

## Optional trusted ingress

Leave `CLOUD_TRUSTED_PROXY_IP` empty until the ingress trust boundary passes
owner acceptance. A proxied DNS record or strict TLS by itself does not
authenticate the originating proxy.

When enabling this option, restrict the Cloud origin to its authorized ingress
and ensure only that ingress can reach the backend (including other containers
and local processes). Verify the immediate IPv4 peer as observed by the
application; in Docker it may be the host gateway, not the public edge address.
Set the option to that single exact IPv4 address, never a CIDR or wildcard.
The last `X-Forwarded-For` entry must be the client address the ingress itself
verified. It may replace the header or append to it, as a Cloudflare Tunnel
does; earlier entries are caller-supplied and are ignored. Do not blindly trust a
Cloudflare header from an unauthenticated peer.

Until this option is set, every visitor shares the proxy's address and therefore
one request budget. `/mcp` requests that carry a bearer token are limited per
token, because AI apps reach the service from a few shared addresses; one address
may use at most ten times `HTTP_RATE_LIMIT_MAX` a minute.

The app checks the immediate peer and that address before HTTP authentication
or WebSocket upgrade, uses that identity for rate limiting, and preserves
IPv6 subnet limiting. `/healthz` and `/readyz` also answer without
`X-Forwarded-For` from loopback and from the trusted peer itself, which is how
the update script's health check reaches the container. With the option empty,
existing Local, self-hosted and Hosted behavior is unchanged. The option is
not an authentication grant and does not relax OAuth or pairing.

Validate the exact proxy configuration and verify separate client limits,
spoof rejection, direct-origin denial, health, OAuth and WSS from disposable
fixtures before an approved activation. Recheck the peer after network
recreation. Restore the prior proxy configuration and empty the option for
rollback; never change shared proxy rules for unrelated hosts.

## Persistence and rollback

The named volume holds `hosted-cloud.sqlite` and other runtime state. Preserve
it across updates and reboots. **Never run `docker compose down -v`, delete the
volume or prune broadly.**

- Stop without data loss: `sudo docker stop easyeda-cloud-cloud-1`.
- Roll back by hand only after the rollback preflight passes: set
  `EASYEDA_IMAGE` to the previous verified digest and start the same volume.
- Docker's restart policy restores the container after a reboot without a
  secret-manager session. Recreating it needs the secrets again.
- Never restore retired grants or signing keys from an old backup.
- The resource limits are conservative and are **not** a capacity guarantee.
