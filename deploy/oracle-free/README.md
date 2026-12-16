# Current owner-pilot deployment adapter (Oracle VM)

This directory is an **installation-specific example**, not the Hosted Cloud
product architecture or a requirement for other operators. The authorization
rollback preflight is shared in `scripts/hosted-cloud-rollback-preflight.py`;
a Docker host, another VPS or a local machine may use it with its own
deployment adapter.

This is an alternative **single-VM** deployment for the first-party EasyEDA
Cloud. It does not provision new infrastructure, change DNS, or enable public
access. [Hosted user acceptance #849](https://github.com/oaslananka/easyeda-mcp-pro/issues/849)
and [Cloud rollout #850](https://github.com/oaslananka/easyeda-mcp-pro/issues/850)
remain the production gates.

## Active owner pilot (2026-12-14)

The current owner-operated Oracle pilot uses the published **1.26.2**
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

Read the [current Hosted Cloud operator record](../../docs/HOSTED_CLOUD_DEPLOYMENT.md#current-oracle-ingress-and-credential-recovery-2026-12-14)
before changing DNS, Caddy, ingress, credentials or rollback procedures.
Keep the sole persistent SQLite writer. The protected post-retirement,
authenticated-encrypted backup is preferred if a database restore is
genuinely necessary: never roll back by resurrecting retired grants or
signing keys. The existing `update.sh` image-update path remains valid.

## Why Compose

The existing Oracle Always Free machine has Docker Compose. The owner-restricted
pilot uses an externally built image whose exact reviewed source SHA and Docker
image ID were verified on both hosts; **do not build on a 1 GB VM**.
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
Leave the now-separated shared Caddy hostname and all unrelated applications untouched.
Do not recreate the retired direct EasyEDA Caddy site during routine updates.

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
   personal CLI authentication to the Oracle VM, invent replacement OAuth
   credentials, or put secret values in Git, issues, logs, Actions, or the
   non-secret .env file. An authorized Doppler CLI session can inject
   runtime variables via `doppler run`. The owner-restricted Oracle pilot
   uses a config-scoped read-only service token rather than operator login.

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
single-VM deployment and its **already-authorized** Doppler access. The provider
of the Ubuntu VPS does not affect this command. No new VM, staging instance,
database, CI runner, or secret store is required.

First resolve the immutable Linux image digest from the published release
and pull it **on the deployment VPS** (building on a 1 GiB machine is not
supported):

```bash
sudo docker pull ghcr.io/oaslananka/easyeda-mcp-pro@sha256:<verified-64-hex-digest>
```

Then invoke the repository's update helper from the operator's working copy.
The second argument must be the same immutable GHCR digest:

```bash
bash deploy/oracle-free/update.sh \
  /home/ubuntu/services/easyeda-cloud \
  ghcr.io/oaslananka/easyeda-mcp-pro@sha256:<verified-64-hex-digest>
```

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

The current owner-operated VPS has a working authenticated Doppler CLI session.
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

Since 2026-11-16 the owner-restricted Cloud pilot has been served from this
Oracle VM via the existing Cloudflare hostname. The former VPS/Coolify
deployment and its dedicated data/image resources were decommissioned
([PR #1057](https://github.com/oaslananka/easyeda-mcp-pro/pull/1057)).
Do not rely on that retired deployment for recovery. Use the Oracle
single-VM rollback procedure above, with a previously verified immutable
image and the preserved Oracle volume.
A live 33-component PCB read and owner revocation from the browser editor
were verified on 2026-11-16. Native desktop notice/no-retry, independent-user
isolation, and authorized WRITE/export persistence remain public-release gates.
