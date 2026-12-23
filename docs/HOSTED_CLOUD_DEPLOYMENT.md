# Hosted Cloud deployment — portable architecture and current owner pilot

The Hosted Cloud service and its SQLite authorization rules are **provider-independent**.
It can be deployed on a suitable VPS, private server, Docker host or local machine,
subject to equivalent transport, identity, storage, backup and isolation safeguards.
The machine, reverse proxy, secret provider and current host below describe one
**operational installation**, not product requirements.

The reusable read-only rollback preflight (`scripts/hosted-cloud-rollback-preflight.py`)
accepts a trusted existing SQLite path. Hosts that do not use the current
Compose adapter must call this check before an older server image or executable
is restarted after a failed candidate upgrade; a passing check is necessary but
not proof of complete semantic downgrade compatibility.

> **Current status (2026-12-15):** The owner-restricted pilot runs on
> **Oracle Always Free** at https://easyeda-mcp-pro.oaslananka.dev.
> The previous VPS/Coolify application and its dedicated data/image resources
> have been decommissioned. **Do not use the historical Coolify deployment
> steps below to deploy or roll back this service.** General-public
> rollout remains HOLD pending separately verified independent-user,
> ingress and supported-editor gates. See
> [Remote Relay maturity](./REMOTE_RELAY_STATUS.md) for current boundaries.
> Local MCP remains account-free and does not require this service.
>
> The Oracle Compose deployment definition is under
> `deploy/oracle-free/`. The existing pilot uses
> one healthy Cloud container, the persistent Oracle SQLite volume
> `easyeda-cloud_cloud-data`, outbound-only Cloudflare Tunnel ingress, and a bounded
> `BRIDGE_MAX_PAYLOAD_SIZE=8388608` configuration. Preserve the sole
> SQLite writer and do not create another Cloud instance or add paid services.
> This is **not** a general-release or multi-user acceptance claim.

## Current owner-pilot deployment (2026-12-15)

The owner-only Cloud pilot now runs official stable **1.26.4**, source
7a74fc543855118357a77517f1ed3e03e8c61e79, pinned to
GHCR image sha256:ecbd072b1ec9a5b7f91fb104093fec615a4dacd08b713fa613d3814ef14b0056.
The same Compose service and SQLite volume were upgraded in place, with
fresh consistent backup, all 19 original tables and row counts preserved,
database and foreign-key integrity checks, one healthy writer and prior
rollback image retained. The existing signed-in owner workspace survived
the upgrade and shows the correct dark theme and scoped continuous consent.

[Actual installed 1.26.4 native owner acceptance](./evidence/easyeda-live/2026-12-15-easyeda-4.1.128-official-v1.26.4-hosted-owner-qa.json)
passed same-design cold recovery, routine write/export consent reuse, GUI
save/reopen and device revocation. **Public rollout remains HOLD** until
its independent-user/provider, other supported-platform and wider
security/ingress acceptance requirements are separately satisfied.

## Oracle ingress and credential recovery (2026-12-14, historical)

The **owner pilot** now runs the published Cloud **1.26.2** image pinned by
immutable GHCR digest through a dedicated Cloudflare Tunnel. See the
[deployment verification](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7699084655)
and [scoped native owner acceptance](https://github.com/oaslananka/easyeda-mcp-pro/issues/850#issuecomment-7699570642).
Public rollout #850 remains HOLD; the [canonical Remote Relay status](./REMOTE_RELAY_STATUS.md)
distinguishes observed results from remaining acceptance.

- Cloudflare DNS: proxied Tunnel route for
  `easyeda-mcp-pro.oaslananka.dev`, named `easyeda-cloud-oracle-850`.
  The published application's service address is
  `http://127.0.0.1:13000` on the existing Oracle VM.
- Cloudflared: a dedicated outbound connector on that VM, with no newly
  published origin port. Keep the connector's authentication token in the
  existing secret manager; never put it in Compose, Caddy, a shell transcript,
  issue, repository, or CI.
- The **EasyEDA-specific direct Caddy virtual host was retired**. The shared
  Caddy service and its unrelated hostname remain separate. Do not put the
  old direct EasyEDA site back during a normal image rollback. The original
  Caddy file is retained as a restricted recovery artifact only.
- The origin application still validates its canonical Host and its own
  OAuth, pairing, scopes and project-specific approvals. The tunnel is a
  network path, not an authorization grant. The existing Cloudflare Access
  settings were preserved: an anonymous public `/healthz` may redirect to
  Access login (302), while local loopback `/healthz` returns 200. Anonymous
  `/cloud/api/me` and `/mcp` return 401; public OAuth resource discovery
  returns 200. Do not turn off a zone-wide Access policy to force health
  probes to 200.
- The owner-approved recovery retired prior OAuth sessions, client grants,
  refresh credentials, remembered-device trust and the old signing key.
  Existing user identities, linked provider accounts, MCP registrations and
  historical usage were retained. **Users must sign in and consent again**.
  The GitHub and Google OAuth clients' old provider-side secrets were removed
  after owner callback tests with both replacement credentials succeeded.
- The original Doppler `easyeda-mcp-pro/main` values for the three runtime
  secrets now resolve to separately staged `*_NEXT` entries. Restarting
  Compose alone applies the current secret values; do not reinstate
  historical `*_PREVIOUS` values or old authorizations on rollback.
- Two restricted host-local, authenticated-encrypted SQLite recovery points
  (before and after the auth retirement) were restored and integrity-checked
  during maintenance. The **post-retirement** recovery point is the preferred
  rollback source because it does not reinstate old authority. Its encryption
  key is stored only in the authorized Doppler config; a Docker image
  rollback is **not** a database restore. Preserve the data volume and all
  recovery copies, never use `docker compose down -v`.

For a normal stable-image update, use the existing
[`deploy/oracle-free/update.sh`](https://github.com/oaslananka/easyeda-mcp-pro/blob/main/deploy/oracle-free/update.sh) with an
immutable published GHCR digest. It locks the single writer, backs up SQLite,
updates the same Compose service, verifies local health, and keeps an image
pin for rollback. After updating, independently re-check Tunnel connectivity,
Cloudflare Access behaviour, OAuth callbacks, the authorized user workspace,
selected project, native WebSocket pairing and scoped MCP approvals. A
healthy container or owner login does **not** establish the independent-user
and supported-editor acceptance still required by #850.

The 1.26.1 in-place upgrade created a new restricted, integrity-checked SQLite
backup and retained the 1.26.0 image for rollback. The same persistent volume,
single writer, loopback binding and Tunnel were preserved. Post-upgrade
integrity and foreign-key checks passed and account, client and session counts
matched the backup. The standard upgrade backup is access-restricted, not
application-encrypted; retain the separate authenticated-encrypted recovery
points. Compose warned that the existing volume was not created by Compose;
that is not a reason to recreate or delete it. An existing signed-in workspace
and the Linux EasyEDA Pro 4.1.128 / extension 1.26.1 native read, approved
write, export, cold restart, reselection and device-removal flow were verified
on a disposable project. Fresh OAuth callbacks were not repeated during this
upgrade, and the independent-user acceptance gate remains open.

The subsequent 1.26.2 in-place upgrade preserved the same persistent volume,
one SQLite writer and Compose configuration. A fresh restricted backup and live
database passed integrity and foreign-key checks, with matching table counts.
The previous 1.26.1 image remains available for rollback. Local health and
anonymous-access boundaries passed; the authenticated workspace remained
available. The exact 1.26.2 native/portal reference, same-name project isolation,
remembered-device recovery/revocation, same-window read boundary, controlled
process suspension, single TCP interruption, pending approval expiry and
approved write/CSV/save/restore evidence are recorded in the canonical status.
The timed user interruptions above are historical implementation behavior, not the target acceptance criteria. Fresh provider callbacks and independent-user acceptance remain open. Preserve existing encrypted recovery points and never restore retired
authority as part of a normal image rollback.

## Continuous-workflow migration and downgrade safeguards (1.26.4 deployed)

The 1.26.4 continuous-workflow release added a nullable public-key column and unique index to the
existing device table, plus separate selected-design, routine-consent,
pending-mutation and OAuth-consent-revision records. The existing bounded
bearer records are not silently promoted. Before the actual 1.26.4 owner-pilot update, the additive schema was
rehearsed with disposable SQLite; the live update took a fresh restricted
backup, verified integrity and retained its sole writer. Repeat the
checks for any subsequent upgrade or broader rollout. The new key handshake is
not supported by older Cloud servers; the candidate stops without falling
back to a persistent bearer when the server rejects that handshake.

An image rollback to 1.26.2 cannot authenticate remembered signing-key
devices or preserve continuous native consent. If rollback is needed after
enrollment, retire the new key associations and their selection/consent state
through an explicitly reviewed maintenance procedure before reverting the
server. The reusable `scripts/hosted-cloud-rollback-preflight.py` checks a supplied SQLite database **read-only**
before an image rollback. The existing Compose deployment adapter calls this
check before restoring an older image and refuses the downgrade when active
signed-device trust, candidate-only selection/consent/revision records, or
ambiguous native mutations remain. A missing/unreadable or invalid database
also blocks automatic rollback. In that case the candidate image pin and
pre-upgrade backup remain in place for an authorized, operator-reviewed
recovery; the old image is not automatically started. This conservative
preflight also applies to future image changes until backward compatibility
of the saved authorization state is separately verified. Do not silently
downgrade the device trust, restore older grants, remove schema columns in
place, or replay uncertain native mutations. Verify the current database and
revocation state, then pair afresh where necessary. A 15 Dec 2026 isolated
rehearsal using the tagged 1.26.2 store and candidate schema confirmed both
the additive migration and why a bare old-image rollback is not an adequate
authorization rollback; no production migration or rollback was performed.

## Admin access and account suspension

The Cloud workspace has an owner-only **Admin** tab. It exists only when
`CLOUD_ADMIN_GOOGLE_EMAILS` (comma-separated, case-insensitive) is set in the
runtime environment; keep the value in the secret manager, not in the
repository. A request is treated as an administrator only when all of the
following hold, checked on every request:

1. the current session was created by a **Google** sign-in (a GitHub session
   never qualifies, even with the same address);
2. the account email is verified and listed in the variable;
3. the account is not suspended.

With the variable empty or unset nobody is an administrator and the admin
routes behave as if they were not mounted. Administrators cannot change their
own or another administrator's account. See
[what the operator can see and do](guide/privacy-and-support.md#what-the-service-owner-can-see-and-do).

To enable it on the Oracle installation:

1. Add `CLOUD_ADMIN_GOOGLE_EMAILS` to the existing Doppler config.
2. Copy the updated `deploy/oracle-free/compose.yaml` into the deployment
   directory on the VM. The update helper uses that copy and does not refresh
   it from the repository.
3. Run the usual in-place update so the container is recreated with the value.
4. Sign out and sign in again with Google. Sessions created by an earlier
   server carry no sign-in provider and do not qualify.

An older server ignores suspension. The read-only rollback preflight therefore
refuses an automatic image rollback while any account is suspended. Restore or
delete suspended accounts deliberately before a planned downgrade.

## Optional trusted ingress (not enabled by default)

The Oracle deployment supports a deployment-private `CLOUD_TRUSTED_PROXY_IP`
setting after the ingress trust boundary has been accepted. Follow the
[Oracle deployment instructions](https://github.com/oaslananka/easyeda-mcp-pro/tree/main/deploy/oracle-free#optional-trusted-ingress)
for the immediate-peer and single verified-client-header contract. Keep it
empty until real origin isolation, proxy header replacement, OAuth and WSS
have been verified. This does not satisfy the independent real-user or
historical credential-remediation gates.

## Oracle image-secret check — 2026-11-17

Read-only operator inspection confirmed that the currently running Oracle
Cloud container has all three required Hosted OAuth secrets in its **runtime**
environment. Both locally retained EasyEDA Cloud application images were
checked for matches against those current values in full Docker image
history and image configuration; **zero matches** were found. No secret
values or image-history contents were emitted, and the current Cloud
container and persistent SQLite data were not changed.

This finding covers only the inspected **current Oracle images and current
secret values**. It does **not** prove that historically exposed Coolify
credentials were rotated, that all former builder caches or registries were
purged, or that old credential copies are inaccessible. Treat the original
2026-11-15 build-time exposure as an **open public-release gate**, not a
resolved incident. Check credential-rotation disposition before issue #850
is released; never print or paste secret values in evidence.

## Credential-incident recovery acceptance

The historical credential-exposure gate is not satisfied by replacing a
configuration value or rebuilding the image. Treat provider credentials
and the Hosted signing secret as separate recovery operations.

A synthetic, in-memory Better Auth OAuth rehearsal on published 1.26.0
demonstrates why a signing-secret-only change is insufficient: an existing
public JWT key can still validate an earlier token. The incident-recovery
regression test `tests/unit/cloud/hosted-credential-rotation.test.ts`
exercises retirement of prior authentication authority, preservation of
user identities and usage, and issuance of a new token only after fresh
explicit consent. It uses generated secrets, synthetic identities and
actual PKCE/consent handling; it is not a migration script or evidence of
production provider rotation.

Before an approved real incident-recovery maintenance window:

- Verify provider-side revocation/replacement of affected GitHub and Google
  credentials with evidence that contains no secret values. Inventory the
  affected signing material and all dependent credential stores.
- Define the exact deployed schema, single-writer outage, consistent
  encrypted backup, access restrictions, verified restore path and
  independently reviewed offline migration. Rehearse against a private
  disposable copy with synthetic credentials and no external traffic.
- Explicitly retire compromised signing keys and invalidate affected
  sessions, refresh/access grants, outstanding authorization codes and
  remembered-device trust. Preserve account identity, non-authentication
  data and ownership relationships. Recheck provider token storage and
  confidential-client credential compatibility separately; the synthetic
  fixture does not cover these real-provider cases.
- Verify new public key identity, actual GitHub and Google callbacks,
  new OAuth PKCE consent, denial of old credentials (including cached
  verifier keys and old tokens), native re-pairing/reselection, cross-user
  isolation, and database integrity. Users affected by a compromise may
  need to sign in and grant consent again; uninterrupted old-session
  validity is not a safe incident recovery requirement.
- Keep the service owner-restricted until actual origin isolation,
  provider remediation and independent-user acceptance are evidenced.
  Do not restore compromised authority as a rollback shortcut. No
  unattended destructive database reset is supplied by this test.

A fixture pass does not close the incident, establish actual provider-side
revocation, authorize a production change or satisfy #850 by itself.

## Historical Coolify deployment path — retired 2026-11-16

The following Coolify/Doppler instructions are retained for provenance and
historic security-incident context, **not as current operator runbook steps**.
The former path was: protected GitHub main → Coolify Dockerfile build →
Doppler runtime values.

- Public website: `https://easyeda-mcp-pro.oaslananka.dev/`
- Authenticated Streamable HTTP MCP: `https://easyeda-mcp-pro.oaslananka.dev/mcp`
- OAuth authorization metadata: `https://easyeda-mcp-pro.oaslananka.dev/.well-known/oauth-authorization-server/api/auth` (RFC 8414 issuer-path discovery).
- EasyEDA extension outbound secure relay: `wss://easyeda-mcp-pro.oaslananka.dev/remote/relay`
- Plain `http://` should redirect to HTTPS; it is **not** a valid public OAuth issuer.

Coolify owns the HTTPS domain, container, health check, immutable Git commit,
1-CPU/1-GiB resource limits, and persistent `/app/data` volume.
The container health probe must use **host `127.0.0.1`**, port `3000`,
path `/healthz`, and expect HTTP 200. Alpine BusyBox `wget` can resolve
`localhost` to IPv6 `::1` while this HTTP server listens on IPv4;
that combination fails the Coolify probe even when the app is running.
All application runtime settings below resolve from **one Doppler project/config**
through the existing Coolify secret-manager integration. Each Coolify production
variable is <code>&#123;&#123;vault.VARIABLE_NAME&#125;&#125;</code>, not a copied value.

## Coolify build-secret boundary (required)

**Doppler integration alone does not keep secrets out of a Docker image build.**
Coolify can mark runtime variables as build-time and forward their values
as Docker build arguments; this was observed in the 2026-11-15 owner-only pilot.
Never treat a healthy image or redacted application logs as evidence that
its build history is safe.

Before any Hosted Cloud build or public acceptance:

1. Mark **every Hosted Cloud environment variable** as **runtime-only**
   (`is_runtime=true`, `is_buildtime=false`) in **both normal and preview**
   Coolify variable sets. The Dockerfile and build scripts do not consume
   any of these settings during the build. In particular, never expose
   `CLOUD_AUTH_SECRET`, `CLOUD_GITHUB_CLIENT_SECRET`, or
   `CLOUD_GOOGLE_CLIENT_SECRET` to build arguments. Keep the existing
   <code>&#123;&#123;vault.KEY&#125;&#125;</code> Doppler references instead of copying credential values.
2. Enable Coolify's **Use Build Secrets (BuildKit)** and
   **redact all environment values in deployment logs** options. Confirm
   sensitive values are not injected via Docker `--build-arg`.
3. Inspect the exact new image **before** accepting traffic: compare the
   three running-container secret values against Docker's full image
   history and image environment **without printing either values or
   history**. Require each value at runtime and zero matches in the image.
   This checks image metadata, not every intermediate build cache layer.

**If this check fails:** stop the candidate, remove only demonstrably
unreferenced affected application images, assess local build cache and
registry exposure, and rotate the exposed credentials before public release.
Do not prune other projects' images, caches, containers, or volumes.

For a restart or rollback at the **same commit**, first verify that **neither**
Coolify variable set has build-time entries. In the 2026-11-16 owner pilot,
13 otherwise runtime-only values had mistakenly been marked build-time in
each set. Coolify consequently rebuilt an already-cached image, consuming
shared VPS resources. Clearing only those flags allowed the subsequent
same-commit deployment to reuse the existing image, with the persistent
`/app/data` volume unchanged. This avoids unnecessary builds; it does **not**
clear the separate historical OAuth secret exposure/rotation gate below.

### Cloud ingress: one user-facing login (2026-11-16)

The first pilot used a separate Cloudflare Access owner allowlist in front
of the application's existing GitHub/Google login. That broke the real
workspace because Cloudflare intercepted /cloud/api/* and attempted to
redirect browser fetches to its own login page.

The user-facing paths /, /cloud and /cloud/api/* now bypass **Cloudflare
Access**. The backend is the authorization boundary: anonymous /cloud
redirects to /sign-in, and anonymous /cloud/api/me, /cloud/api/clients,
/cloud/api/extensions, /cloud/api/usage and /cloud/api/pairing-code return
HTTP 401. The existing Cloudflare Tunnel and Access policy for the separate
/admin path are preserved. OAuth callbacks, MCP discovery and native WSS
remain accessible only through their own required token/pairing controls.

Any later ingress change must recheck anonymous requests, signed-in owner
and distinct-owner isolation, and keep the application authorization and
per-tool write/export gates independent from Cloudflare. A publicly
accessible sign-in page is **not** evidence that public production rollout
issue #850 or live WRITE acceptance is completed.

### Live build-secret proof and outstanding release risk (2026-11-15)

The bounded owner pilot on exact reviewed PR #1057 head `f1c9b70`
**passed** the checks above: all six OAuth secret environment entries
(regular and preview) are now `is_buildtime=false, is_runtime=true`;
Dockerfile build-argument injection is disabled, BuildKit secrets and
deployment-log redaction are enabled, and an inspected live candidate image
contained **none of the three current OAuth secret values** in its history
or image environment. Runtime credentials were present in the container.
No credential values were printed in the evidence. The app was subsequently
stopped, returned to its former `main` commit pin and remained
auto-deploy-disabled. See [issue #849 evidence](https://github.com/oaslananka/easyeda-mcp-pro/issues/849#issuecomment-6888075039).

**Release gate remains open:** the very first, earlier Coolify build had
embedded OAuth secret values in Docker image history. Removing known
unused images and producing a clean _new_ image does **not** establish
that no earlier build cache, registry or copies remain. Perform an
application-scoped exposure assessment and rotate affected credentials as
appropriate before a public launch; do not silently prune shared builder
cache or claim those earlier values were never exposed.

## What to add to Doppler (one time)

Use exactly the existing Doppler project **`easyeda-mcp-pro`** and its
**`main`** config. The owner manages all runtime settings and four
GitHub/Google OAuth credentials only in `main`; no other config is needed.
Coolify's existing EasyEDA secret-manager integration uses a **read-only
service token scoped to `easyeda-mcp-pro/main`**. All 18 production entries
reference that config directly. Do not create another Doppler config or
copy values into GitHub Actions or a second secret store.

| Doppler key                  | Value / requirement                                        |
| ---------------------------- | ---------------------------------------------------------- |
| `TRANSPORT`                  | `http`                                                     |
| `HTTP_HOST`                  | `0.0.0.0` (container interface, never public direct port)  |
| `MCP_BRIDGE_BACKEND`         | `remote_relay`                                             |
| `OAUTH_ENABLED`              | `true`                                                     |
| `MCP_V2_EXPERIMENTAL`        | `true` (legacy + stateless HTTP on the same URL)           |
| `MCP_APPS_ENABLED`           | `true` (read-only project review; headless tools retained) |
| `CLOUD_HOSTED_ENABLED`       | `true` **only at approved deployment**                     |
| `CLOUD_HOSTED_ORIGIN`        | `https://easyeda-mcp-pro.oaslananka.dev`                   |
| `ALLOWED_ORIGINS`            | `https://easyeda-mcp-pro.oaslananka.dev` (no wildcard)     |
| `OAUTH_ISSUER`               | `https://easyeda-mcp-pro.oaslananka.dev/api/auth`          |
| `OAUTH_AUDIENCE`             | `https://easyeda-mcp-pro.oaslananka.dev/mcp`               |
| `OAUTH_JWKS_URI`             | `https://easyeda-mcp-pro.oaslananka.dev/api/auth/jwks`     |
| `DATA_DIR`                   | `/app/data` (dedicated persistent Coolify volume)          |
| `CLOUD_AUTH_SECRET`          | Unique random secret, **32 characters minimum**            |
| `CLOUD_GITHUB_CLIENT_ID`     | GitHub OAuth application's client ID                       |
| `CLOUD_GITHUB_CLIENT_SECRET` | GitHub OAuth application's private secret                  |
| `CLOUD_GOOGLE_CLIENT_ID`     | Google OAuth web client's client ID                        |
| `CLOUD_GOOGLE_CLIENT_SECRET` | Google OAuth web client's private secret                   |

Do **not** paste OAuth secrets into issues, code, logs or a GitHub Actions
secret. Coolify resolves <code>&#123;&#123;vault.KEY&#125;&#125;</code> directly at deployment/restart;
updating Doppler alone does **not** hot-reload a running container.

Register these exact redirect URIs with the two identity providers:

- GitHub: `https://easyeda-mcp-pro.oaslananka.dev/api/auth/callback/github`
- Google: `https://easyeda-mcp-pro.oaslananka.dev/api/auth/callback/google`

GitHub and Google sign-in credentials are **not** MCP client OAuth tokens.

For hosted AI agents, enable `MCP_V2_EXPERIMENTAL=true` to accept both
MCP `2025-11-25` and `2026-07-28`. This enables neither write permissions
nor bypasses of OAuth/project selection. See
[AI clients and MCPJam acceptance](guide/cloud-ai-connectors.md).

MCP clients use this service's standard OAuth metadata/authorization flow.

## Historical first activation: owner-only acceptance

The real GitHub/Google callback, public MCP and WSS checks in #849 cannot
pass while the official service returns 503. This is a **bounded pre-release
acceptance exception**, not general availability, and uses the **same existing**
Coolify application and official domain. No staging service, extra database,
billable provider, auto-deploy or public release is required.

1. Require the exact PR candidate SHA with **all required CI checks passing**.
   Save the current Coolify application branch, pinned commit, ingress policy
   and running status as rollback inputs. Verify the existing read-only Doppler
   integration lists all required production keys and that /app/data is mounted.
   Never copy secret values out of Doppler or log them.
   Confirm the [build-secret boundary](#coolify-build-secret-boundary-required) above.
2. Keep **automatic and preview deployments disabled**. For this time-boxed
   acceptance only, manually select the reviewed PR branch and its **exact
   verified commit** in the existing application. The protected main branch
   remains the target for the eventual production deployment.
3. Initially, the pilot used a **temporary owner-only Cloudflare Access**
   allowlist restricted to this hostname; that arrangement has since been
   replaced by the application-owned sign-in boundary described above.
   Re-verify anonymous and signed-in user routes, the separate /admin gate,
   pairing, OAuth, client scopes and selected-project authorization after
   changing any Cloudflare rule. The two-login historical arrangement must
   not be reintroduced. Public production acceptance still requires the
   independent second-user isolation and native WRITE gates.
4. Start **one manual acceptance deployment**. Require healthy /healthz,
   TLS, protected /mcp, negative unauthorized and cross-owner requests,
   both real provider callbacks, and genuine owner-paired EasyEDA WSS with
   selected disposable project/document IDs and a read-only routed MCP call.
   A mocked response or invalid pairing-code rejection alone is insufficient.
   Record exact deployed SHA, observed outcomes and test-only access policy
   without publishing any tokens or raw project payloads.
5. On any failed check, stop the application, restore the prior branch/commit
   and ingress configuration, and keep #850 marked **HOLD**. Never report an
   acceptance activation as a successful production rollout. The first live
   design write remains separately subject to explicit owner approval.
6. Only after #849's real user journey and required approvals pass, mark the
   PR review-ready, merge it with normal required checks, re-pin the accepted
   **protected main SHA**, remove temporary owner-only constraints as
   appropriate, and follow the ordinary deployment steps below. Re-run
   external HTTPS, OAuth, MCP, WSS, revocation and rollback probes.

## Deploy once the live gates pass

1. Confirm Cloudflare's **authoritative nameservers** return a public DNS
   answer for the hostname and HTTPS/TLS reaches the correct Coolify proxy.
   Merely seeing a record in a dashboard does not prove propagation.
2. In Coolify, refresh the linked Doppler key list. Ensure all 18 variables
   are available through the **correct** service token/config and all production
   env entries reference <code>&#123;&#123;vault.KEY&#125;&#125;</code>. Missing secret keys must fail the
   deploy instead of falling back to hard-coded values.
3. After issue #849 live user acceptance, merge the reviewed change with
   all required checks. Pin Coolify's Git commit to that **exact accepted
   main SHA**. Keep automatic deployments and preview deployments off
   until this gate is satisfied.
4. Choose **Deploy once in Coolify**. Its Dockerfile build creates the
   `/app/data` mount location writable by the non-root `node` user. The named volume preserves
   the Better Auth SQLite database and owner pairing state across replacements.
5. Require a healthy `GET /healthz` on container port 3000, then verify
   public HTTPS, GitHub/Google callback, OAuth discovery, authenticated
   `/mcp`, WSS upgrade and the paired **real EasyEDA** extension read path.
   Do not expose or claim production until all acceptance gates pass.
6. For a failed deploy, keep the previous healthy revision, inspect
   **redacted** logs/health check and roll back to the previous verified
   immutable source SHA. Restart/redeploy to load later Doppler changes.

Local MCP remains the default and requires neither Cloud nor a login.
