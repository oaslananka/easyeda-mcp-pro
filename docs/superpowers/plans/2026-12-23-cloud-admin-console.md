# Cloud Admin Console and Workspace Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the service owner an Admin tab in EasyEDA Cloud that can inspect, suspend and delete accounts, and move the workspace to the new sidebar layout.

**Architecture:** PR 1 changes only portal markup, script, styles and one read-only field on `/cloud/api/me`. PR 2 adds app-owned SQLite tables beside the Better Auth schema, enforces suspension on every path (sign-in, session, MCP grant, editor resume, pairing), and serves owner-only routes and a separate admin script.

**Tech Stack:** TypeScript, Express, Better Auth 1.7.31, `node:sqlite`, server-rendered HTML with external CSS/JS assets, Vitest, one Python preflight script.

**Spec:** [docs/superpowers/specs/2026-12-23-cloud-admin-console-design.md](../specs/2026-12-23-cloud-admin-console-design.md)

## Global Constraints

- Node `26.15.1`, pnpm `12.30.1`. No new dependencies.
- Admin means all of: session created by a Google sign-in; account email verified and listed in `CLOUD_ADMIN_GOOGLE_EMAILS` (comma-separated, case-insensitive); account not suspended. Checked on the server for every admin request.
- With the variable empty or unset there is no admin and admin routes answer as if they did not exist.
- The owner's address never appears in the repository or logs. Tests use `owner@example.test`.
- The admin surface never returns tokens, secrets, cookies or device public keys. No design content, tool names or tool arguments are collected.
- 25 accounts per page; last 20 admin actions; deletion needs the exact account email and a Google session younger than 10 minutes; all mutations require the Cloud `Origin`.
- No change to Local MCP, the public MCP tool surface or the relay protocol.
- Portal CSP stays as is: no inline script or style. User-controlled text is written with `textContent` only.
- Function complexity stays within `pnpm check:complexity`.
- Conventional Commits, no attribution lines. No push, PR, Doppler change or deployment without the owner's approval.
- Iterate with the targeted test and `pnpm verify:fast`; run `pnpm verify` before each PR. Run tests with `pnpm exec vitest run <file>`.

## Review Focus

1. Restoring a suspended account must not revive any OAuth token issued before or during the suspension (Task 4).
2. A pairing code created before suspension or deletion and typed into an editor afterwards must link nothing and create no device row (Task 5).
3. A paired editor that reconnects while suspended must keep its device key, so it works again after restore without a new code (Task 5).
4. Account names, emails and client names containing HTML show as plain text, and a search for `%` or `_` matches those characters literally (Tasks 6 and 8).
5. At 900 px and below, Account and Sign out stay reachable (Task 2).

## File map

| File                                  | Responsibility                                                          |
| ------------------------------------- | ----------------------------------------------------------------------- |
| `src/cloud/portal.ts`                 | Markup, portal routes, mounting admin routes                            |
| `src/cloud/portal-assets.ts`          | Workspace script and styles                                             |
| `src/cloud/hosted-auth.ts`            | Session info, suspension hooks, server-side deletion                    |
| `src/cloud/account-store.ts` (new)    | Account schema, suspension, sign-in provider, token and session removal |
| `src/cloud/owner-revocation.ts` (new) | One editor revocation path for self and admin deletion                  |
| `src/cloud/admin-access.ts` (new)     | Who is an admin                                                         |
| `src/cloud/admin-directory.ts` (new)  | Read-only account queries                                               |
| `src/cloud/admin-service.ts` (new)    | Admin actions and action log                                            |
| `src/cloud/admin-routes.ts` (new)     | `/cloud/api/admin/*`                                                    |
| `src/cloud/portal-admin.ts` (new)     | Admin view markup and `ADMIN_JS`                                        |

---

# PR 1: Workspace layout and Account page (branch `feat/cloud-admin-console`)

### Task 1: Sidebar navigation with Editors as home

**Files:** Modify `src/cloud/portal.ts`, `src/cloud/portal-assets.ts`. Test `tests/unit/cloud/hosted-portal.test.ts`.

**Interfaces:**

- Produces view ids `extensions-title` (home), `guided-choice`, `clients-title`, `usage-title`, `account-title`; hash aliases `#start` → `extensions-title` and `#pair-title` → `extensions-title` with `#pairing-setup` open.
- Keeps element ids used by the script: `nav-connect-device` (now a button-styled link in the Editors panel header, `href="#pair-title"`, text `Connect editor`), `nav-ai-connections`, `sign-out`, `account-name`, `monthly-meter`, `monthly-percent`, `monthly-count`, `monthly-reset`.

- [ ] **Step 1: Write the failing tests**

In `describe('Hosted Cloud workspace navigation')`, replace the existing test:

```ts
const nav = html.slice(html.indexOf('aria-label="Workspace navigation"'), html.indexOf('</nav>'));
expect([...nav.matchAll(/href="#([a-z-]+)"/g)].map((m) => m[1])).toEqual([
  'extensions-title',
  'guided-choice',
  'clients-title',
  'usage-title',
  'usage-title', // the monthly usage card
  'account-title',
]);
for (const label of ['Editors', 'AI setup', 'Connected AI apps', 'Usage'])
  expect(nav).toContain(label);
expect(nav).not.toContain('Overview');
expect(nav).toContain('id="sign-out"');
expect(nav).toContain('id="account-name"');
expect(html).toMatch(/data-workspace-view="extensions-title"[^>]*id="start"/);
expect(html).toContain('id="nav-connect-device"');
expect(html).toContain('>Connect editor</a>');
```

Add a `vm` test that runs `CLOUD_JS` with `data-page="account"` and a fake document whose `querySelectorAll('[data-workspace-view]')` returns one element per view id, then asserts for `window.location.hash`:

```ts
expect(visibleAt('')).toEqual(['extensions-title']);
expect(visibleAt('#start')).toEqual(['extensions-title']);
expect(visibleAt('#admin-title')).toEqual(['extensions-title']);
expect(visibleAt('#pair-title')).toEqual(['extensions-title']);
expect(element('pairing-setup').open).toBe(true); // after '#pair-title'
```

- [ ] **Step 2: Run** `pnpm exec vitest run tests/unit/cloud/hosted-portal.test.ts` — expected FAIL on the link list and `#start`.
- [ ] **Step 3: Implement.** Sidebar order: `Workspace` label, four links (Editors first with `aria-current="location"`), then the footer: usage card, user block (`<a class="nav-account" href="#account-title">` wrapping `<span id="account-name">`), Sign out button, Privacy and Help links, existing security line. Remove the header `.account-identity` block and the Sign out button in the account panel. The guided panel, editors panel and pairing panel all carry `data-workspace-view="extensions-title"`; the existing `data-ready` CSS keeps hiding the four steps once setup is complete. In the script, resolve aliases before matching views, default to `extensions-title`, and show `#workspace-grid` only for it. Headings: `Editors`, `AI setup`, `Connected AI apps` (also the clients panel `<h2>`).
- [ ] **Step 4: Run** the same command and `tests/unit/cloud/hosted-pairing-ui.test.ts` — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): make Editors the workspace home and simplify navigation`

### Task 2: Sidebar layout at every width

**Files:** Modify `src/cloud/portal-assets.ts`. Test `tests/unit/cloud/hosted-portal.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
it('never wraps the sidebar unevenly and keeps account controls on small screens', () => {
  expect(CLOUD_CSS).not.toMatch(/\.workspace-nav\{[^}]*flex-wrap:wrap/);
  expect(CLOUD_CSS).not.toContain('.workspace-nav-footer{display:none}');
  expect(CLOUD_CSS).toContain('.nav-usage,.nav-security{display:none}');
});
```

- [ ] **Step 2: Run** the portal test — expected FAIL.
- [ ] **Step 3: Implement.** Delete the older `.workspace-nav` rules inside the `max-width:1050px` and `640px` blocks (they cause the uneven wrap between 901 and 1050 px). Above 900 px the sidebar is one column. At 541–900 px the four links form one row of four; at 540 px and below, two columns. Section labels and the footer span the full row; at 900 px and below hide only the usage card and security line.
- [ ] **Step 4: Run** the portal test — expected PASS.
- [ ] **Step 5: Commit** `fix(cloud): keep the workspace sidebar even at every width`

### Task 3: Account page with visible deletion

**Files:** Modify `src/cloud/hosted-auth.ts`, `src/cloud/portal.ts`, `src/cloud/portal-assets.ts`. Test `tests/unit/cloud/hosted-owner-delete-flow.test.ts`, `tests/unit/cloud/hosted-portal.test.ts`.

**Interfaces:**

- Produces in `hosted-auth.ts`:

```ts
export const DELETE_SESSION_MAX_AGE_MS = 10 * 60_000; // beforeDelete uses it too
export interface HostedSessionInfo {
  sessionId: string; userId: string; email: string; emailVerified: boolean; createdAt: number;
}
// on HostedAuth
getSessionInfo(headers: Headers): Promise<HostedSessionInfo | null>;
```

- `GET /cloud/api/me` returns `{ user, canDeleteNow: boolean }`.
- New element ids: `account-delete-form`, `account-reauth-panel`, `account-reauth`.

- [ ] **Step 1: Write the failing tests**

Real provider (owner-delete-flow, using `setup`/`seed`):

```ts
const info = await auth.getSessionInfo(new Headers({ cookie: seed(db, 'aged', 11 * 60_000) }));
expect(info).toMatchObject({ sessionId: 's-aged', userId: 'aged', emailVerified: true });
expect(Date.now() - info!.createdAt).toBeGreaterThan(DELETE_SESSION_MAX_AGE_MS);
```

Portal (give `fakeProvider` a `getSessionInfo`; owner-a fresh, owner-b one hour old):

```ts
expect(await me('session=owner-a')).toMatchObject({ canDeleteNow: true });
expect(await me('session=owner-b')).toMatchObject({ canDeleteNow: false });
expect(html).not.toContain('<details class="account-danger"');
expect(html).toContain('id="account-reauth"');
```

Browser behaviour (`runWorkspace`):

```ts
// me → canDeleteNow:false
expect(get('account-reauth-panel').hidden).toBe(false);
expect(get('account-delete-form').hidden).toBe(true);
await get('account-reauth').dispatch('click');
expect(posted).toContain('/api/auth/sign-out');
expect(result.redirects).toEqual(['/sign-in']);
// me → canDeleteNow:true, delete-user → 403
expect(get('account-reauth-panel').hidden).toBe(false);
```

- [ ] **Step 2: Run** both files — expected FAIL.
- [ ] **Step 3: Implement.** Replace the `<details>` with `<section class="account-danger" id="account-delete-details">`, keeping the existing copy and ids. `canDeleteNow` is computed on the server from `createdAt`. "Sign in again" signs out, then goes to `/sign-in`.
- [ ] **Step 4: Run** both files — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): show account deletion and offer a fresh sign-in`

### PR 1 gate

- [ ] Run the portal locally with test data and check 1280, 1000, 700 and 375 px in a browser: no uneven sidebar, no horizontal page scroll, every destination opens, pairing panel opens from "Connect editor".
- [ ] Run `pnpm verify` — expected exit 0. Report any skipped or environment-blocked step.
- [ ] Ask the owner before pushing and opening the PR.

---

# PR 2: Admin and suspension (branch `feat/cloud-admin-suspension`, from PR 1)

### Task 4: Account state, suspension and sign-in provider

**Files:** Create `src/cloud/account-store.ts`, `tests/unit/cloud/support/hosted-fixture.ts`, `tests/unit/cloud/hosted-account-store.test.ts`. Modify `src/cloud/hosted-auth.ts`, `src/cloud/owner-erasure.ts`, `src/cloud/portal.ts`, `tests/unit/cloud/hosted-owner-erasure.test.ts`.

**Interfaces:**

- Produces:

```ts
export type SignInProvider = 'google' | 'github';
export function installAccountSchema(database: DatabaseSync): void; // needs Better Auth tables
export class HostedAccountStore {
  constructor(database: DatabaseSync, now?: () => number);
  isSuspended(userId: string): boolean;
  recordSignIn(sessionId: string, userId: string, provider: SignInProvider | undefined): void;
  sessionProvider(sessionId: string): SignInProvider | undefined;
  suspend(userId: string, reason?: string): void;
  restore(userId: string): void;
  signOutEverywhere(userId: string): void;
  revokeClient(userId: string, clientId: string): boolean;
}
```

- Fixture: `setupHosted()` (database, auth, stores, erasure, as in the delete-flow test) and `seedAccount(db, id, { email?, verified?, ageMs?, provider? }) → cookie`.

Schema:

```sql
CREATE TABLE IF NOT EXISTS "hostedAccountStatus" (
  "userId" TEXT PRIMARY KEY, "suspendedAt" INTEGER, "reason" TEXT, "lastSignInAt" INTEGER);
CREATE TABLE IF NOT EXISTS "hostedSessionProvider" (
  "sessionId" TEXT PRIMARY KEY, "userId" TEXT NOT NULL,
  "provider" TEXT NOT NULL CHECK ("provider" IN ('google','github')));
CREATE TABLE IF NOT EXISTS "hostedAdminAction" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT, "actorId" TEXT NOT NULL, "action" TEXT NOT NULL,
  "targetHash" TEXT NOT NULL, "reason" TEXT, "at" INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS "hostedSessionProviderRemoved" AFTER DELETE ON "session"
BEGIN DELETE FROM "hostedSessionProvider" WHERE "sessionId" = OLD."id"; END;
```

- [ ] **Step 1: Write the failing tests**

```ts
it('blocks every web and MCP path for a suspended account', async () => {
  // seed user 'u' with a consent row, a refresh token, an access token and a selected design
  const grant = {
    ownerId: 'u',
    clientId: 'c',
    scopes: ['easyeda.read'],
    resource: origin + '/mcp',
    issuedAt: nowSeconds,
  };
  expect(auth.checkAccessGrant(grant)).toBe(true);
  accounts.suspend('u', 'abuse');
  expect(auth.checkAccessGrant(grant)).toBe(false);
  expect(await auth.getSessionUser(headers(cookie))).toBeNull();
  expect(await auth.getSessionInfo(headers(cookie))).toBeNull();
  for (const table of [
    'session',
    'oauthAccessToken',
    'oauthRefreshToken',
    'hostedSelectedDesign',
    'hostedRoutineConsent',
  ])
    expect(count(db, table, 'userId', 'u')).toBe(0);
  expect(count(db, 'oauthConsent', 'userId', 'u')).toBe(1);
  expect(count(db, 'hostedDeviceResume', 'userId', 'u')).toBe(1);
});

it('does not revive old or interim tokens on restore', () => {
  accounts.suspend('u');
  insertRefreshToken(db, 'u'); // e.g. a code exchanged during the suspension
  accounts.restore('u');
  expect(auth.checkAccessGrant(grant)).toBe(false); // issued before
  expect(count(db, 'oauthRefreshToken', 'userId', 'u')).toBe(0);
  expect(auth.checkAccessGrant({ ...grant, issuedAt: nowSeconds + 5 })).toBe(true);
});
```

Real callback test (stub `fetch` for `oauth2.googleapis.com/token` with an unsigned `id_token` carrying `sub`, `email`, `email_verified`, `iss`, `aud`, `exp`; POST `/api/auth/sign-in/social`, then GET `/api/auth/callback/google?code=abc&state=…` with the returned cookies):

```ts
expect(accounts.sessionProvider(sessionId)).toBe('google');
// second sign-in after suspend
expect(done.status).toBe(302);
expect(done.headers.get('location')).toContain('/sign-in-error?error=ACCOUNT_SUSPENDED');
expect(count(db, 'session', 'userId', userId)).toBe(0);
```

Portal: `GET /sign-in-error?error=ACCOUNT_SUSPENDED` shows `This account is suspended.`; `GET /sign-in-error?error=<script>` returns the generic `Sign-in could not be completed.` and does not contain `<script>alert`.

Erasure: after `internalAdapter.deleteUser`, `hostedAccountStatus` and `hostedSessionProvider` hold no row for the user, **also on a database that already had the previous `hostedOwnerErasure` trigger**.

- [ ] **Step 2: Run** `pnpm exec vitest run tests/unit/cloud/hosted-account-store.test.ts tests/unit/cloud/hosted-owner-erasure.test.ts` — expected FAIL (module missing).
- [ ] **Step 3: Implement.**
  - `installGrantProtection()` calls `installAccountSchema`; `activeClientGrantEpoch` denies a suspended owner.
  - `suspend` runs in one `BEGIN IMMEDIATE` transaction: set status; delete the user's sessions, access and refresh tokens, `hostedSelectedDesign`, `hostedRoutineConsent`; upsert `cloudClientRevocation` (`revokedAt` in seconds) for every consented client. `restore` clears the status and repeats the token and revocation steps. `signOutEverywhere` does sessions, tokens and revocations only.
  - Better Auth options: `databaseHooks.session.create.before` throws `new APIError('FORBIDDEN', { code: 'ACCOUNT_SUSPENDED', message: 'This account is suspended.' })`; `after` calls `recordSignIn`, with a provider only when `context.path === '/callback/:id'` and `context.params.id` is `google` or `github` (every other path records none and so can never be admin); `onAPIError: { errorURL: `${origin}/sign-in-error` }`.
  - `installHostedOwnerErasure` drops and recreates the trigger and adds the two per-account tables. `hostedAdminAction` is deliberately not erased.
- [ ] **Step 4: Run** the two files plus `hosted-auth`, `hosted-owner-delete-flow`, `hosted-oauth-consent-flow` — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): add account suspension and record the sign-in provider`

### Task 5: Suspension and deletion on editors

**Files:** Create `src/cloud/owner-revocation.ts`. Modify `src/remote/gateway.ts`, `src/remote/session-router.ts`, `src/cloud/device-resume.ts`, `src/cloud/runtime.ts`, `src/index.ts`, `scripts/hosted-cloud-rollback-preflight.py`. Test `tests/unit/cloud/device-resume.test.ts`, `tests/unit/cloud/hosted-portal.test.ts`, `tests/unit/repository/hosted-cloud-rollback-preflight.test.ts`. Read `src/remote/AGENTS.md` first.

**Interfaces:**

- Consumes `HostedAccountStore.isSuspended`.
- Produces:

```ts
// session-router.ts
ownerSessionIds(userId: string): string[];
forgetPairings(userId: string): void;
// gateway.ts — closes live sockets and pending codes; keeps device associations
disconnectOwner(userId: string): void;
// device-resume.ts — issue, redeem and redeemKey throw for a blocked owner, mutating nothing
constructor(database: DatabaseSync, now?: () => number, isOwnerBlocked?: (userId: string) => boolean);
// owner-revocation.ts — revoke every association (throw if one fails), then disconnectOwner
export function revokeHostedOwner(gateway: RemoteGateway, userId: string): void;
```

- [ ] **Step 1: Write the failing tests**

```ts
it('refuses a blocked owner without losing the association', () => {
  let blocked = false;
  const store = new HostedDeviceResumeStore(db, Date.now, () => blocked);
  store.issue('u', 'sess_a', '1.30.3', 'key-1');
  blocked = true;
  expect(() => store.redeemKey('key-1', 'sess_b', '1.30.3')).toThrow();
  expect(store.list('u')[0]?.sessionId).toBe('sess_a');
  blocked = false;
  expect(store.redeemKey('key-1', 'sess_b', '1.30.3')).toEqual({
    userId: 'u',
    previousSessionId: 'sess_a',
  });
});
```

Gateway: after `disconnectOwner('u')`, `closeConnection` was called once, `notifyRevoked` never, the durable editor is still listed, and `registerExtension({ …, pairingCode: codeCreatedBefore })` returns a session with no `userId` and no new device row. After `revokeHostedOwner`, the same old code links nothing and no unrevoked row remains.

Relay (beside the existing resume tests): a blocked owner's signed reconnect receives `{ type: 'error', code: 'DEVICE_RESUME_UNAVAILABLE' }` and no `session_registered`. This matters: a `session_registered` with `paired: false` makes the extension discard its device key.

Rollback preflight:

```ts
makeDeviceTable();
db.exec('CREATE TABLE "hostedAccountStatus" ("userId" TEXT PRIMARY KEY,"suspendedAt" INTEGER)');
db.exec('INSERT INTO "hostedAccountStatus" VALUES (\'u\', NULL)');
expect(check().status).toBe(0);
db.exec('UPDATE "hostedAccountStatus" SET "suspendedAt" = 1');
expect(check().status).toBe(4);
```

- [ ] **Step 2: Run** the three files — expected FAIL. The preflight cases are skipped on Windows; run them in Linux (WSL or CI) and say which was used.
- [ ] **Step 3: Implement.** `disconnectOwner` closes each socket with the existing `closeConnection` (never `notifyRevoked`), calls `disconnect`, forgets the session, drops the selection and pending codes. `runtime.ts` creates the account store before the device store and passes `isSuspended`. `index.ts` sets the deletion handler to `revokeHostedOwner`. Add the literal query `SELECT 1 FROM "hostedAccountStatus" WHERE "suspendedAt" IS NOT NULL LIMIT 1` to the preflight.
- [ ] **Step 4: Run** the three files and `tests/unit/remote` — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): enforce suspension and deletion on paired editors`

### Task 6: Admin identity and read-only routes

**Files:** Create `src/cloud/admin-access.ts`, `admin-directory.ts`, `admin-routes.ts`. Modify `src/cloud/runtime.ts`, `portal.ts`, `src/server/transports/http.ts`, `src/index.ts`, `src/config/env.ts` (add `CLOUD_ADMIN_GOOGLE_EMAILS` to `KNOWN_NON_SCHEMA_ENV_VARS`). Test `tests/unit/cloud/hosted-admin-routes.test.ts`, `hosted-runtime.test.ts`.

**Interfaces:**

- Consumes `HostedAccountStore`, `HostedSessionInfo`, `HostedUsageStore`.
- Produces:

```ts
export function parseAdminEmails(raw: string | undefined): ReadonlySet<string>; // trimmed, lowercased
export function isAdminSession(
  s: HostedSessionInfo,
  accounts: HostedAccountStore,
  emails: ReadonlySet<string>,
): boolean;
export interface HostedAdminConfig {
  database: DatabaseSync;
  accounts: HostedAccountStore;
  usage: HostedUsageStore;
  adminEmails: ReadonlySet<string>;
  hashKey: string; // CLOUD_AUTH_SECRET
}
// HostedCloudRuntime.admin: HostedAdminConfig; createHttpTransport option hostedAdmin?: HostedAdminConfig
export function mountHostedAdmin(
  app: Express,
  auth: HostedAuth,
  gateway: RemoteGateway,
  admin: HostedAdminConfig,
): void;

export interface AdminAccountRow {
  id: string;
  name: string;
  email: string;
  suspended: boolean;
  editors: number;
  apps: number;
  calls: number /* current UTC month */;
  lastSignInAt: string | null;
  createdAt: string;
}
export class HostedAdminDirectory {
  constructor(admin: HostedAdminConfig, now?: () => number);
  totals(): { accounts: number; editors: number; callsThisMonth: number; suspended: number };
  list(
    search: string,
    page: number,
  ): { accounts: AdminAccountRow[]; page: number; pageSize: 25; total: number };
  detail(userId: string):
    | (AdminAccountRow & {
        suspendedReason: string | null;
        emailVerified: boolean;
        providers: string[];
        sessions: Array<{
          createdAt: string;
          expiresAt: string;
          userAgent: string | null;
          ipAddress: string | null;
          provider: string | null;
        }>;
        clients: Array<{ clientId: string; name: string; scopes: string[] }>;
        usage: { lifetime: HostedUsageTotals; monthly: HostedMonthlyUsage };
      })
    | undefined;
}
```

- Routes: `GET /cloud/api/admin/overview` → `{ totals, actions: [] }` (actions filled in Task 7); `GET /cloud/api/admin/accounts?search=&page=`; `GET /cloud/api/admin/accounts/:id` → detail plus `editors: [{ sessionId, deviceId?, extensionVersion, connected, lastSeenAt }]` from `gateway.listPairedExtensions`. All `Cache-Control: no-store`.

- [ ] **Step 1: Write the failing tests** (real auth + `createHttpTransport`, fixture from Task 4)

```ts
expect(parseAdminEmails(' Owner@Example.test, ,b@example.test ')).toEqual(new Set(['owner@example.test', 'b@example.test']));
expect(parseAdminEmails(undefined).size).toBe(0);

it.each(['anonymous', 'ordinary user', 'GitHub session with the admin email',
  'session without a recorded provider', 'unverified admin email', 'suspended admin'])(
  'hides admin routes from %s', async (who) => {
    for (const path of ['/overview', '/accounts', '/accounts/u1'])
      expect((await get(path, cookieFor(who))).status).toBe(404);
  });
it('has no admin when the variable is empty', …404 for a Google session with that email);
it('searches literally and pages by 25', async () => {
  expect((await list('%25')).accounts.map((a) => a.id)).toEqual(['percent-name']); // name "100% sure"
  expect((await list('_')).accounts.map((a) => a.id)).toEqual(['under_score']);
  expect(await list('', 2)).toMatchObject({ page: 2, pageSize: 25 }); // with 30 seeded
});
it('never returns secrets', async () => {
  const body = JSON.stringify(await detail('u1'));
  for (const secret of [sessionToken, refreshToken, devicePublicKey, 'credentialHash', 'accessToken'])
    expect(body).not.toContain(secret);
});
```

- [ ] **Step 2: Run** the two files — expected FAIL.
- [ ] **Step 3: Implement.** A non-admin request calls `next()` so it behaves like an unknown path. Search matches `id` exactly or `email`/`name` with `LIKE … ESCAPE '\'`. Select explicit columns only. A `page` that is not a positive integer is treated as 1; an unknown account id is 404.
- [ ] **Step 4: Run** the two files and `hosted-process-start`, `hosted-http-routes` — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): add owner-only account directory routes`

### Task 7: Admin actions

**Files:** Create `src/cloud/admin-service.ts`. Modify `src/cloud/admin-routes.ts`, `hosted-auth.ts`. Test `tests/unit/cloud/hosted-admin-actions.test.ts`.

**Interfaces:**

- Consumes Tasks 4–6.
- Produces:

```ts
// HostedAuth: runs the deletion handler, requires the erasure trigger, then internalAdapter.deleteUser
deleteAccount(userId: string): Promise<void>;
export type AdminAction = 'suspend' | 'restore' | 'sign-out' | 'revoke-app' | 'remove-editor' | 'delete';
export interface AdminActionEntry { at: number; action: AdminAction; actorId: string; target: string /* 12 hex */; reason: string | null }
export class AdminError extends Error {
  constructor(readonly status: 400 | 403 | 404, readonly code: 'NOT_FOUND' | 'ADMIN_TARGET' | 'CONFIRMATION_MISMATCH', message: string);
}
export class HostedAdminService {
  constructor(admin: HostedAdminConfig, auth: HostedAuth, gateway: RemoteGateway);
  suspend(actorId: string, targetId: string, reason?: string): void;
  restore(actorId: string, targetId: string): void;
  signOut(actorId: string, targetId: string): void;
  revokeClient(actorId: string, targetId: string, clientId: string): void;
  removeEditor(actorId: string, targetId: string, sessionId: string): void;
  deleteAccount(actorId: string, targetId: string, confirmEmail: string): Promise<void>;
  recentActions(limit?: number): AdminActionEntry[]; // default 20, newest first
}
```

- Routes, all `POST /cloud/api/admin/accounts/:id/…` → 204: `suspend` `{ reason? }` (≤200 chars, else 400), `restore`, `sign-out`, `revoke-app` `{ clientId }` (client ids can be URLs, hence the body), `remove-editor` `{ sessionId }`, `delete` `{ email }`. Errors are `{ code, message }`; a stale admin session on `delete` is 403 `FRESH_SIGN_IN_REQUIRED` (use `DELETE_SESSION_MAX_AGE_MS`).

- [ ] **Step 1: Write the failing tests**

```ts
it('refuses a foreign origin and changes nothing', …403 ORIGIN_MISMATCH, accounts.isSuspended('u1') === false);
it('suspends: signs the target out, closes its editor, logs a hashed target', …
  204; target '/cloud/api/me' → 401; closeConnection called once;
  expect(entry).toMatchObject({ action: 'suspend', actorId: 'owner', reason: 'abuse' });
  expect(entry.target).toMatch(/^[0-9a-f]{12}$/);
  expect(JSON.stringify(db.prepare('SELECT * FROM "hostedAdminAction"').all())).not.toContain('u1'));
it.each(['suspend', 'sign-out', 'delete'])('refuses %s on the owner or another admin', …403 ADMIN_TARGET);
it('deletes only with the exact email and a fresh sign-in', …
  wrong case → 400 CONFIRMATION_MISMATCH; 11-minute session → 403 FRESH_SIGN_IN_REQUIRED);
it('leaves no row keyed to a deleted account', async () => {
  // after 204, for every table that has a userId or user_id column:
  expect(count(db, table, column, 'u1')).toBe(0);
  expect(count(db, 'user', 'id', 'u1')).toBe(0);
  expect(service.recentActions()[0]?.action).toBe('delete');
});
it('keeps the account when an editor cannot be revoked', …revokePairedExtension returns false → 500, user row remains);
it('removes one app and one editor', …consent and tokens gone for that client only; that editor gone, the other stays);
```

- [ ] **Step 2: Run** the file — expected FAIL.
- [ ] **Step 3: Implement.** `suspend` is `accounts.suspend` followed by `gateway.disconnectOwner`; restore, sign-out and app revocation call the matching store method, editor removal `revokePairedExtension`. Every method first loads the target (404) and refuses the actor or any listed admin email (403). `targetHash` is HMAC-SHA256 of the user id keyed with `hashKey`; `target` is its first 12 characters. Log only after the action succeeds. `beforeDelete` and `deleteAccount` share one private "revoke editors and require the trigger" helper. Fill `actions` in the overview response.
- [ ] **Step 4: Run** the file and `hosted-owner-delete-flow` — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): add admin suspend, sign-out, revoke and delete actions`

### Task 8: Admin tab

**Files:** Create `src/cloud/portal-admin.ts`. Modify `src/cloud/portal.ts`, `portal-assets.ts`. Test `tests/unit/cloud/hosted-admin-ui.test.ts`, `hosted-admin-routes.test.ts`.

**Interfaces:**

- Consumes the routes of Tasks 6 and 7.
- Produces `ADMIN_MARKUP: string`, `ADMIN_JS: string`; asset `GET /assets/easyeda-cloud-admin.js?v=<hash>`; view id `admin-title`; element ids `admin-totals`, `admin-search`, `admin-accounts`, `admin-prev`, `admin-next`, `admin-detail`, `admin-delete-email`, `admin-delete-submit`, `admin-log`.

- [ ] **Step 1: Write the failing tests**

```ts
// admin page has the section, others do not
expect(adminHtml).toContain('Service owner');
expect(adminHtml).toContain('href="#admin-title"');
expect(userHtml).not.toContain('admin-title');
expect(userHtml).not.toContain('easyeda-cloud-admin.js');

expect(ADMIN_JS).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
// vm run with an account named '<img src=x onerror=alert(1)>'
expect(rowText).toContain('<img src=x onerror=alert(1)>');
// delete stays disabled until the typed value equals the account email
expect(element('admin-delete-submit').disabled).toBe(true);
// suspend, sign out, remove app and remove editor need a second click
await suspendButton.click();
expect(posted).toEqual([]);
await suspendButton.click();
expect(posted[0]).toBe('/cloud/api/admin/accounts/u1/suspend');
```

- [ ] **Step 2: Run** both files — expected FAIL.
- [ ] **Step 3: Implement.** `account(isAdmin)` adds a `Service owner` label and `Admin` link after Usage, the view section, and the second script tag. The admin script builds nodes with `createElement`/`textContent`, loads overview and accounts when the view is shown, debounces search, pages with Previous/Next, and reloads the detail after each action. Show server error messages in place (including the fresh-sign-in one). Add `admin-title` to the workspace destinations only when the element exists. Tables scroll inside their panel, never the page. Styles go in `CLOUD_CSS`.
- [ ] **Step 4: Run** both files and `hosted-portal` — expected PASS.
- [ ] **Step 5: Commit** `feat(cloud): add the owner Admin tab`

### Task 9: Configuration, documentation and PR 2 gate

**Files:** Modify `deploy/oracle-free/compose.yaml`, `docs/guide/privacy-and-support.md`, `docs/HOSTED_CLOUD_DEPLOYMENT.md`. Test `tests/unit/repository/oracle-hosted-mcp-compatibility.test.ts`.

- [ ] **Step 1: Write the failing test** `expect(compose).toContain("CLOUD_ADMIN_GOOGLE_EMAILS: '${CLOUD_ADMIN_GOOGLE_EMAILS:-}'")`
- [ ] **Step 2: Run** it — expected FAIL.
- [ ] **Step 3: Implement.** Add the Compose line. Privacy guide: a section stating what the operator can see (name, email, providers, sessions with IP and browser, AI apps and scopes, editors, call counts) and do (suspend, sign out, remove access, delete), that design content and tool arguments are not stored, and that the action log keeps a hashed account reference after deletion. Deployment guide: the variable, updating the VM's Compose copy by hand, signing in with Google again after deployment, and that rollback is blocked while an account is suspended.
- [ ] **Step 4: Run** `pnpm verify` — expected exit 0; then check the Admin tab with test accounts at 1280, 1000 and 375 px.
- [ ] **Step 5: Commit** `docs(cloud): document admin access and suspension`
- [ ] Ask the owner before pushing, opening the PR, adding the Doppler variable or deploying.
