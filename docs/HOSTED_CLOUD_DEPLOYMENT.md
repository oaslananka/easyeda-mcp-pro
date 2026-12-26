# Hosted Cloud deployment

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

The maintained adapter is
[`deploy/cloud/`](https://github.com/oaslananka/easyeda-mcp-pro/tree/main/deploy/cloud):
one Docker Compose file, host scripts and the steps to install the service or
move it to another host. No particular provider, machine or secret manager is
required. Local MCP remains account-free and does not need this service.

A Cloud change does not need a release: the **Deploy Cloud** workflow publishes
an image from `main`, and a host set up with `deploy/cloud/setup.sh` pulls and
applies it. Release evidence and registry publication still belong to releases.

The operator opened sign-up to the public on 2026-12-24. Independent-user,
ingress and supported-editor acceptance are still open. The credential exposure
described below was remediated the same day. Which release the service runs is recorded in the dated
[Remote Relay status](./REMOTE_RELAY_STATUS.md).

## Rules for any host

- Keep exactly **one** SQLite writer. Never run two Cloud instances against the
  same logical state, and never use `docker compose down -v`.
- Put HTTPS in front of the loopback port with a reverse proxy or tunnel that
  passes WebSocket upgrades. The ingress is a network path, not authorization:
  do not add a second login in front of `/`, `/cloud`, `/cloud/api/*`,
  `/assets/*`, `/mcp` or the OAuth callbacks. The application owns sign-in,
  pairing, scopes and approvals. An ingress that lists public paths one by one
  needs every file under `/assets/` too, including the Admin script.
- Inject secrets at **runtime** only. Never pass them as Docker build arguments;
  if you build an image yourself, check its history and environment for them
  before it takes traffic.
- After an install, move or update, check that anonymous `/cloud/api/me` and
  `/mcp` return 401, that OAuth discovery returns 200, and that sign-in, editor
  pairing and scoped approvals work. A healthy container or an owner login does
  **not** establish the independent-user and supported-editor acceptance still
  required by #850.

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

To enable it with the [Docker Compose adapter](https://github.com/oaslananka/easyeda-mcp-pro/tree/main/deploy/cloud):

1. Add `CLOUD_ADMIN_GOOGLE_EMAILS` to the secret source the deployment reads
   (the Doppler config by default).
2. Update the repository checkout on the host, so that
   `deploy/cloud/compose.yaml` passes the variable.
3. Deploy a build that contains the Admin tab.
   If that release already runs, recreate the container with
   `docker compose --env-file .env up -d --no-build --wait` instead, with the
   secrets in the environment or behind `doppler run`.
4. Sign out and sign in again with Google. Sessions created by an earlier
   server carry no sign-in provider and do not qualify.

An older server ignores suspension. The read-only rollback preflight therefore
refuses an automatic image rollback while any account is suspended. Restore or
delete suspended accounts deliberately before a planned downgrade.

## Optional billing service (not enabled by default)

`BILLING_SERVICE_URL` and `BILLING_SERVICE_TOKEN` connect a hosted installation
to a billing service. Billing is on only when both are set. Self-hosted
installations leave them empty; they then have no plans, no limits, no payment
pages and make no calls to such a service.

- Add both to the secret source the deployment reads. The address must be HTTPS.
  The token is a secret: keep it out of logs, issues and the repository.
- The service receives the internal account ID, and nothing about designs or
  tools. It answers with the plan that applies. Prices and limits are managed
  there and are not part of this repository.
- A plan limits how many different EasyEDA projects AI apps can work on per UTC
  month. The server counts a project when it sends the first request to the
  editor. A lower limit or an ended plan stops only additional projects.
- If the service does not answer, the last known plan applies for up to 72 hours,
  and after that no limit.
- Deleting an account does not cancel a plan. The workspace says so to an owner
  with an active plan.

Publish updated [terms](guide/hosted-terms.md) and
[privacy information](guide/privacy-and-support.md) before you turn this on for a
public service.

## Optional trusted ingress (not enabled by default)

The Compose adapter supports a deployment-private `CLOUD_TRUSTED_PROXY_IP`
setting after the ingress trust boundary has been accepted. Follow the
[deployment adapter instructions](https://github.com/oaslananka/easyeda-mcp-pro/tree/main/deploy/cloud#optional-trusted-ingress)
for the immediate-peer and single verified-client-header contract. Keep it
empty until real origin isolation, proxy header replacement, OAuth and WSS
have been verified. This does not satisfy the independent real-user gate.

## Historical credential exposure (remediated)

The first pilot build, on a since-retired build platform, embedded the Hosted
signing secret and the GitHub and Google OAuth client secrets in Docker image
history. A later check found none of them in the images that were inspected, and
no external use was established. All three were replaced on 2026-12-24
([#849](https://github.com/oaslananka/easyeda-mcp-pro/issues/849), #850):

- The operator created new GitHub and Google client secrets, signed in through
  both providers on the deployed service and then deleted the old secrets. Both
  providers still accept the stored credentials.
- The signing secret was replaced. With the service stopped and an
  integrity-checked backup taken, access and refresh grants, consents,
  verification records, sessions, signing keys and remembered-device records
  were deleted. Accounts were preserved.
- After the restart the published signing key identifier had changed, the
  service logged no errors and anonymous `/mcp` returned 401. A sign-in on the
  deployed service then succeeded.

Not verified during this recovery: a new consent from an AI client, editor
re-pairing, rejection of a captured old token and cross-account isolation. Never
print or paste secret values as evidence.

## Credential-incident recovery acceptance

Recovering from an exposed credential is not satisfied by replacing a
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
- Restrict the service to its owner until actual origin isolation and
  provider remediation are evidenced. Do not restore compromised authority as a rollback shortcut. No
  unattended destructive database reset is supplied by this test.

A fixture pass does not close the incident, establish actual provider-side
revocation, authorize a production change or satisfy #850 by itself.
