# Hosted Cloud admin console and workspace redesign

Status: approved by the owner and implemented. Date: 2026-12-23. Current operator behaviour is described in `docs/HOSTED_CLOUD_DEPLOYMENT.md`.

## Intent

The service owner signs in to EasyEDA Cloud with Google and gets an **Admin** tab:
see every account, suspend or restore it, sign it out, remove its AI apps and
editors, and delete it. Nobody else sees the tab or can call its routes. Users can
delete their own account without hunting for the control. The workspace takes the
SSH MCP Pro dashboard layout and stays dark.

## Goals

- Owner-only account administration inside the Cloud workspace.
- Suspension that takes effect immediately on every path into the service.
- A visible self-service account deletion (the deletion itself already exists).
- Navigation and layout in the SSH MCP Pro style, with **editors** in the place of
  SSH's devices.

## Non-goals and anti-goals

- No impersonation, role management UI, billing, or per-call activity feed.
- No new collection of design content, tool names or tool arguments.
- The admin surface never returns tokens, secrets, cookies or device public keys.
- No change to Local MCP, the public MCP tool surface, or the relay protocol.
- Failure modes we will not accept: a non-owner reaching admin data; a suspended
  account keeping any working access; a deleted account leaving owned rows.

## State before this change

- `src/cloud/portal.ts` serves a dark sidebar workspace with Overview, Editors,
  Connect editor, AI connections, AI clients, Usage and Account. Its navigation
  wraps unevenly at around 1000 px width.
- Sign-in is GitHub or Google through Better Auth; data lives in one SQLite file.
- There is no admin, role or suspension concept.
- Self-deletion exists (`/api/auth/delete-user`, `src/cloud/owner-erasure.ts`)
  behind a collapsed panel; it needs a session younger than 10 minutes.

## Approaches

| Approach                                                   | Trade-off                                                                                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **A. Small admin module modelled on SSH MCP Pro** (chosen) | Only the operations listed here; we own the code and tests.                                                                      |
| B. Better Auth `admin` plugin                              | Ready ban and remove, but adds impersonation and other endpoints, and editors, grants and relay sessions still need custom code. |
| C. Separate admin site behind Cloudflare Access            | Second lock, but not a tab in the workspace, and Access already broke in-page API calls once.                                    |

The owner delegated the choice; A was taken.

## Who is an admin

All of the following, checked on the server for **every** admin request:

1. The current session was created by a **Google** sign-in.
2. The account email is verified and is in `CLOUD_ADMIN_GOOGLE_EMAILS`
   (comma-separated, case-insensitive).
3. The account is not suspended.

A GitHub session never qualifies, even for the same email address. This avoids
granting admin through account linking. Sessions created before this change carry
no provider and never qualify, so the owner signs in once again after deployment. With the variable empty or unset there is
no admin and the admin routes answer as if they did not exist. The address is
runtime configuration from Doppler and never appears in the repository or logs.

## Admin tab

- Totals: accounts, linked editors, tool calls this month, suspended accounts.
- Account list: search by email, name or ID; 25 per page; status, editors, AI
  apps, calls, last sign-in, joined.
- Account detail: sign-in providers, active sessions (time, browser, IP when
  stored), AI apps with their scopes, editors (bridge version, last seen,
  connected), lifetime and monthly call counts.
- Actions: suspend (optional reason) or restore; sign out everywhere; remove one
  AI app's access; remove one editor; delete permanently.
- The last 20 admin actions.

The owner cannot act on their own account or on another admin account. Deletion
needs the account email typed exactly and a Google session younger than
10 minutes. All mutations require the Cloud `Origin`, as other portal mutations do.

## Suspension

Suspension blocks and preserves; deletion erases. A deleted person can sign up
again, so **suspend is the way to block someone**.

| Path                                 | Effect                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| New sign-in                          | Refused with a plain message.                                                         |
| Existing web sessions and portal API | Sessions removed; portal treats the user as signed out.                               |
| MCP requests                         | The access-grant check fails, so bearer tokens stop working at once.                  |
| OAuth refresh                        | Refresh and access token records removed.                                             |
| Paired editors                       | Live relay connections closed; resume and new pairing refused. Associations are kept. |

After restore, the user signs in again and AI apps may need to reconnect.
Editor approvals are not carried over. A native operation already sent to an
editor cannot be recalled.

## Deletion

Admin deletion and self-deletion share one path: close and revoke the account's
live editor connections, refuse if that fails, then delete the user row so foreign
keys and the erasure trigger remove owned rows in the same transaction. Every new
per-account table is added to that trigger. The trigger is created with
`IF NOT EXISTS`, so existing databases need it dropped and recreated.

The admin action log keeps actor, action, time, reason and a non-reversible hash
of the target, so it survives deletion without retaining the person's data.

## Workspace layout

Sidebar:

- **Workspace:** Editors (home), AI setup, Connected AI apps, Usage.
- **Service owner:** Admin (only for admins).
- **Bottom:** monthly call meter; user block that opens Account; Sign out,
  Privacy, Help.

Editors takes over Overview: the four setup steps show there until complete, and
"Connect editor" is a button on that page that opens the existing pairing panel.
AI setup is the current "AI connections"; Connected AI apps is the current "AI
clients". Account shows the delete panel open, with a "Sign in again" button when
the session is too old. The sidebar must not wrap unevenly at any width.
Existing portal behaviour (pairing, design selection, approvals, CSP with no
inline script) is unchanged.

## Data and configuration

- New app-owned SQLite tables: account status (suspended at, reason, last
  sign-in), session sign-in provider, admin action log. Better Auth tables are not
  altered.
- `scripts/hosted-cloud-rollback-preflight.py` refuses an automatic image rollback
  while any account is suspended, because an older image would ignore it.
- `deploy/oracle-free/compose.yaml` passes `CLOUD_ADMIN_GOOGLE_EMAILS`. The update
  script does not copy the Compose file, so the copy on the VM is updated by hand.
- The VM reads Doppler through its own session; no GitHub Actions Doppler token is
  needed.
- `docs/guide/privacy-and-support.md` states what the service operator can see and
  do; `docs/HOSTED_CLOUD_DEPLOYMENT.md` documents the variable.

## Delivery

1. **Workspace layout and Account page.** No new server authority.
2. **Admin and suspension**, including the Admin tab in that layout.

Layout goes first so the Admin tab is built once.

## Verification

- Admin routes: anonymous, ordinary user, GitHub session with the admin email,
  unverified email, empty configuration and foreign `Origin` are all refused.
- Suspension: each row of the table above has a negative test.
- Deletion: no row keyed to the account remains in any table.
- Rollback preflight blocks with a suspended account.
- Layout checked in a browser at desktop, 1000 px and mobile widths.
- `pnpm verify` before each pull request.

Deployment, adding the Doppler variable and any check against the live service
need the owner's approval.

## Left to the builder

To confirm against Better Auth 1.7.31 while planning: how to record the sign-in
provider of a session, whether sessions store IP and user agent, and the safest
server-side user deletion call. If the provider of a session cannot be recorded
reliably, stop and ask; do not fall back to email alone.
