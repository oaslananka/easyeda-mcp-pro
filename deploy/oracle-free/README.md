# Hosted Cloud single-VM Compose adapter

This directory is an **installation-specific example**, not the Hosted Cloud
product architecture or a requirement for other operators. The authorization
rollback preflight is shared in `scripts/hosted-cloud-rollback-preflight.py`;
a Docker host, another VPS or a local machine may use it with its own
deployment adapter. The directory name `oracle-free` is historical: it is kept
because deployed hosts and scripts refer to this path.

This is a **single-VM** deployment for the first-party EasyEDA Cloud. It does
not provision new infrastructure, change DNS, or enable public access.
[Hosted user acceptance #849](https://github.com/oaslananka/easyeda-mcp-pro/issues/849)
and [Cloud rollout #850](https://github.com/oaslananka/easyeda-mcp-pro/issues/850)
remain the production gates.

## Current deployment (2026-12-23)

The owner-restricted Cloud pilot runs on the host alias `vps`:

| Item              | Value                                                                     |
| ----------------- | ------------------------------------------------------------------------- |
| Compose directory | `/opt/apps/easyeda-mcp-pro/deploy/oracle-free`                            |
| Container         | `easyeda-cloud-cloud-1`                                                   |
| SQLite volume     | `easyeda-cloud_cloud-data`                                                |
| Release           | **1.31.0**                                                                |
| Image digest      | `sha256:34980405259bb4754edacf326a43ac093d885b5441b05d0b7d6de7f14ab342df` |

The stack on this host was started with `docker compose --env-file /dev/null`,
with `EASYEDA_IMAGE`, `EASYEDA_PUBLIC_ORIGIN` and `CLOUD_TRUSTED_PROXY_IP`
passed in the environment and secrets injected by `doppler run`, so the
directory had no `.env` and `update.sh` refused to run. The 1.31.0 upgrade was
therefore done by hand: digest pull, Compose configuration check, online SQLite
backup into `backups/`, then `docker compose up -d --no-build --wait`.

Ingress, DNS and tunnel configuration of this host, and what happened to the
earlier Oracle VM, are not recorded here. Re-verify them on the host before
changing any of them.

## Create the non-secret .env from a running container

`update.sh` keeps the image pin, and restores it on rollback, in a persistent
non-secret `.env` beside `compose.yaml`. A host that was started without one
needs this **one-time** step. It changes the host, so do it only with the
operator's approval. It copies three non-secret values from the running
container, never prints the container's environment, and refuses to overwrite
an existing `.env`. Run it from the Compose directory:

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
  printf 'EASYEDA_IMAGE=%s\nEASYEDA_PUBLIC_ORIGIN=%s\nCLOUD_TRUSTED_PROXY_IP=%s\n' \
    "$image" "$origin" "$proxy" > .env
)
```

Then check it by asking for the image that is already running. The script and
`scripts/hosted-cloud-rollback-preflight.py` must come from a revision that
includes this section:

```bash
bash update.sh . "$(sed -n 's/^EASYEDA_IMAGE=//p' .env)"
```

A matching `.env` ends with `Already running the requested immutable image;
nothing changed.` Any refusal means stop and compare the settings; do not edit
values until they pass.

## Why Compose

The deployment needs only Docker Compose on one machine. Use a published
release image pinned by digest; **do not build on a small VM**.
A public Hosted Cloud release is still subject to the rollout acceptance gates.

The Compose manifest limits memory, CPU, processes, logs and port exposure,
while keeping the SQLite database in a persistent Docker named volume.
The exact `https://pro.easyeda.com` Origin is included alongside the canonical
Cloud origin to support the real browser editor's WebSocket pairing. Do not use
`ALLOWED_ORIGINS=*`: unauthorized relay upgrades must remain rejected, and
the existing one-time pairing and owner grants still apply.
The owner pilot uses a bounded 8 MiB relay frame cap (binary results retain
a 60% margin) so small native zipped Gerber exports fit; exports that exceed
this cap must still fail closed. This does not relax OAuth, pairing or
per-action export approval.
Leave all unrelated applications and hostnames on the machine untouched.

## Optional OpenAI publisher-domain challenge

OpenAI's official Plugins Directory verifies the public MCP origin by
requesting its exact portal-issued token from
`/.well-known/openai-apps-challenge`. The Hosted Cloud release supports
the optional deployment setting `CLOUD_OPENAI_APPS_CHALLENGE_TOKEN` in
the existing Compose environment. **Leave it empty until OpenAI
actually issues a challenge.** In that state, the GET responds with 404,
and the normal OAuth-protected MCP and account URLs remain private.
When issued, add the exact ASCII token using the existing authorized
Doppler-to-Compose runtime injection; never commit it or fabricate one.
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
The ingress must replace `X-Forwarded-For` with exactly one verified client IP
and discard caller-supplied identity headers. Do not blindly trust a Cloudflare
header from an unauthenticated peer.

The app checks the immediate peer and the single IP before HTTP authentication
or WebSocket upgrade, uses that identity for rate limiting, and preserves
IPv6 subnet limiting and direct loopback health probes. With the option empty,
existing Local, self-hosted and Hosted behavior is unchanged. The option is
not an authentication grant and does not relax OAuth or pairing.

Validate the exact proxy configuration and verify separate client limits,
spoof rejection, direct-origin denial, health, OAuth and WSS from disposable
fixtures before an approved activation. Recheck the peer after network
recreation. Restore the prior proxy configuration and empty the option for
rollback; never change shared proxy rules for unrelated hosts.

## Prepare and start

1. Copy the Compose manifest and non-secret .env.example into a private
   deployment directory. Copy .env.example to .env, then chmod 600 .env.
2. Verify the **existing** Doppler project/config using a previously
   authorized operator machine (MSI or VPS). This command lists **names only**,
   never secret values:

       doppler secrets --only-names --project easyeda-mcp-pro --config main

   Confirm CLOUD_AUTH_SECRET, CLOUD_GITHUB_CLIENT_ID,
   CLOUD_GITHUB_CLIENT_SECRET, CLOUD_GOOGLE_CLIENT_ID and
   CLOUD_GOOGLE_CLIENT_SECRET are present. This was verified on both
   authenticated operator machines on 2026-11-14. The separate Ops Doppler
   reader may return 404 because it has different account permissions;
   that alone does not mean the secrets are missing.

   For an actual deployment, inject the existing values with a scoped
   read-only Doppler **service** credential. Do not copy an operator's
   personal CLI authentication to the deployment host, invent replacement OAuth
   credentials, or put secret values in Git, issues, logs, Actions, or the
   non-secret .env file. An authorized Doppler CLI session can inject
   runtime variables via `doppler run`.

3. With secrets injected into the process environment, run:

       docker compose --env-file .env config --quiet
       # Verify an existing reviewed image (or pull only if published).
       docker image inspect "$(docker compose --env-file .env config --images)"
       docker compose --env-file .env up -d --no-build --wait
       docker compose --env-file .env ps
       curl -fsS http://127.0.0.1:13000/healthz

4. Check unauthenticated MCP rejects missing bearer tokens. Confirm real
   OAuth callback, paired EasyEDA WSS, read-only MCP calls and revocation
   with genuine users before changing the public DNS/ingress. Both social
   providers must retain their exact registered callback origin.

## Repeatable in-place VPS upgrades

Once a stable release image has passed publication checks, use the existing
single-VM deployment and its **already-authorized** Doppler access. The VPS
provider does not affect this command. No new VM, staging instance,
database, CI runner, or secret store is required.

First resolve the immutable Linux image digest from the published release
and pull it **on the deployment VPS** (building on a 1 GiB machine is not
supported):

```bash
sudo docker pull ghcr.io/oaslananka/easyeda-mcp-pro@sha256:<verified-64-hex-digest>
```

Then invoke the repository's update helper on that host, from a repository
checkout. The second argument must be the same immutable GHCR digest:

```bash
bash deploy/oracle-free/update.sh \
  /opt/apps/easyeda-mcp-pro/deploy/oracle-free \
  ghcr.io/oaslananka/easyeda-mcp-pro@sha256:<verified-64-hex-digest>
```

It needs `sudo -n`, `docker`, an authorized `doppler`, `python3`, `curl`,
`flock` and write access to the deployment directory. Before it backs up or
changes anything, it refuses unless all of these hold:

- `.env` exists and pins one immutable GHCR digest.
- Exactly one container, `easyeda-cloud-cloud-1`, uses the SQLite volume.
- The pinned image is the running image.
- The image, `CLOUD_HOSTED_ORIGIN` and `CLOUD_TRUSTED_PROXY_IP` that Compose
  resolves match the running container. Exported `EASYEDA_*` or
  `CLOUD_TRUSTED_PROXY_IP` shell variables override `.env`, so unset stale ones.

A deliberate origin or proxy change is its own step: edit `.env`, apply it with
`docker compose --env-file .env up -d --no-build --wait` under `doppler run`,
verify it, and only then update the image.

The helper fails closed if the runtime secret-manager configuration is not
available or if another SQLite writer is detected. It validates Compose
without printing secrets, creates an independent consistent SQLite online
backup, retains the original non-secret image pin, and replaces the **same**
Compose container with no second database writer. It verifies exact running
image identity and local health, and attempts to restore the previous image
on failure **only when a read-only SQLite rollback preflight confirms no active
new signing-key associations, saved design selection, routine consent, pending
native mutation, or newer OAuth consent revisions**. The check fails closed if
the database cannot be read, is corrupt, or its device state is unknown. If
candidate-era authorization exists, the helper preserves the candidate image
pin and verified pre-upgrade backup but **does not** start the older image;
keep the service owner-restricted and use an explicit reviewed recovery to
retire the new trust before any downgrade. The helper never mutates the SQLite
database during the preflight and never blindly overwrites live data.

The `vps` deployment injects secrets with an authenticated `doppler run`.
For sustainable unattended operation, provision a **project/config-scoped
read-only Doppler service identity** through an authorized local provider
procedure. Never write credentials into `.env`, the repository, GitHub
Actions, copied shell commands, or logs. A CLI login by itself must not be
mistaken for that durable scoped service identity. No token transfer or
provider-specific account changes are part of the update helper.

After an update, separately verify public OAuth discovery, unauthenticated
401 responses, authenticated sign-in, editor reconnect/selection, real native
MCP operations and any outstanding release acceptance. A healthy container
does not close the Cloud real-user acceptance issue.

## Persistence and rollback

The named Docker volume cloud-data contains hosted-cloud.sqlite and other
runtime state. Preserve it across updates and reboots. **Never run
docker compose down -v or delete this volume.**

- Stop without data loss: docker compose --env-file .env stop.
- Roll back: change EASYEDA_IMAGE to a previously verified immutable digest;
  run docker compose up -d --wait while preserving the same volume.
- For a real data migration quiesce the previous SQLite writer, make a
  consistent SQLite online backup (including WAL activity), verify its
  restored contents, and switch public routing only after live acceptance.
  Do not permit two independent writers to the same logical state.
- Docker's restart policy restores the existing container after reboot,
  without an active Doppler CLI session. Updates require a new authorized
  secrets injection. Never perform broad Docker prunes.
- Resource limits are conservative; 1 GB RAM is **not** a production capacity
  guarantee. Measure CPU/RAM, WebSocket longevity and restart recovery.

## Historical Oracle pilot (2026-12-14)

The owner-operated Oracle pilot used the published **1.26.2**
image pinned by immutable GHCR digest, an **outbound-only Cloudflare Tunnel** named
`easyeda-cloud-oracle-850`, and the existing loopback binding
`127.0.0.1:13000`. The proxied DNS name is
`easyeda-mcp-pro.oaslananka.dev`. The previous direct EasyEDA Caddy site
was removed; leave unrelated Caddy hostnames alone.

GitHub, Google and Hosted signing credentials were rotated in the existing
Doppler `easyeda-mcp-pro/main` config. The owner-approved retirement of
old sessions, refresh tokens, MCP grants and remembered-device state
preserved user identities, linked social accounts and usage records. Old
provider-side client secrets were removed only after real owner callbacks
using their replacements. The 1.26.1 in-place update preserved the database
and existing authenticated workspace; a scoped Linux V4 owner-operated native
read, approved write, export and session-recovery workflow passed. See the
[deployment](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7692190931)
and [native acceptance](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7692784633)
records. **#850 remains HOLD** for independent-user and broader live acceptance;
this is not public availability or every-platform support.

Read the [Oracle ingress and recovery record](../../docs/HOSTED_CLOUD_DEPLOYMENT.md#oracle-ingress-and-credential-recovery-2026-12-14-historical)
before relying on any of it. The protected post-retirement,
authenticated-encrypted backup is preferred if a database restore is
genuinely necessary: never roll back by resurrecting retired grants or
signing keys.

From 2026-11-16 the pilot was served from an Oracle Always Free
VM via the existing Cloudflare hostname. The former VPS/Coolify
deployment and its dedicated data/image resources were decommissioned
([PR #1057](https://github.com/oaslananka/easyeda-mcp-pro/pull/1057)).
Do not rely on that retired deployment for recovery.
A live 33-component PCB read and owner revocation from the browser editor
were verified on 2026-11-16. Native desktop notice/no-retry, independent-user
isolation, and authorized WRITE/export persistence remain public-release gates.
