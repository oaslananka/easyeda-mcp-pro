import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getMigrations } from 'better-auth/db/migration';
import { HostedAccountStore, type SignInProvider } from '../../../../src/cloud/account-store.js';
import { HostedDeviceResumeStore } from '../../../../src/cloud/device-resume.js';
import { createHostedAuth } from '../../../../src/cloud/hosted-auth.js';
import { installHostedOwnerErasure } from '../../../../src/cloud/owner-erasure.js';
import { HostedSampleBoardStore } from '../../../../src/cloud/sample-editor.js';
import { HostedProjectUsageStore } from '../../../../src/cloud/project-usage.js';
import { HostedUsageStore } from '../../../../src/cloud/usage.js';

export const origin = 'http://127.0.0.1:3997';
export const secret = '1234567890abcdef1234567890abcdef1234567890abcdef';
const provider = { clientId: 'fixture-id', clientSecret: 'fixture-secret' };

/** A real Hosted Cloud provider and its app-owned stores on an in-memory database. */
export async function setupHosted(baseURL = origin) {
  const db = new DatabaseSync(':memory:');
  const auth = createHostedAuth({
    origin: baseURL,
    secret,
    database: db,
    github: provider,
    google: provider,
  });
  await (await getMigrations(auth.options)).runMigrations();
  await auth.ready();
  auth.installGrantProtection();
  const usage = new HostedUsageStore(db);
  const devices = new HostedDeviceResumeStore(db);
  const accounts = new HostedAccountStore(db);
  new HostedSampleBoardStore(db);
  new HostedProjectUsageStore(db);
  installHostedOwnerErasure(db);
  return { db, auth, usage, devices, accounts };
}

export interface SeedOptions {
  email?: string;
  name?: string;
  verified?: boolean;
  ageMs?: number;
  /** null leaves the session without a recorded provider, like a pre-upgrade session. */
  provider?: SignInProvider | null;
}

/** Inserts a signed-in account and returns its session cookie. */
export function seedAccount(db: DatabaseSync, id: string, options: SeedOptions = {}): string {
  const created = new Date(Date.now() - (options.ageMs ?? 0)).toISOString();
  const expires = new Date(Date.now() + 3_600_000).toISOString();
  const signInProvider = options.provider === undefined ? 'google' : options.provider;
  db.prepare(
    'INSERT INTO "user" ("id","name","email","emailVerified","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
  ).run(
    id,
    options.name ?? id,
    options.email ?? id + '@example.test',
    Number(options.verified ?? true),
    created,
    created,
  );
  db.prepare(
    'INSERT INTO "session" ("id","expiresAt","token","createdAt","updatedAt","userId") VALUES (?,?,?,?,?,?)',
  ).run('s-' + id, expires, 'test-' + id, created, created, id);
  db.prepare(
    'INSERT INTO "account" ("id","accountId","providerId","userId","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
  ).run('a-' + id, 'social-' + id, signInProvider ?? 'google', id, created, created);
  new HostedAccountStore(db).recordSignIn('s-' + id, id, signInProvider ?? undefined);
  const token = 'test-' + id;
  const signature = createHmac('sha256', secret).update(token).digest('base64');
  return 'better-auth.session_token=' + encodeURIComponent(token + '.' + signature);
}

/** A consented MCP client with one refresh and one access token. */
export function seedGrant(db: DatabaseSync, userId: string, clientId = 'client-a'): void {
  const now = new Date().toISOString();
  const later = new Date(Date.now() + 3_600_000).toISOString();
  db.prepare(
    'INSERT OR IGNORE INTO "oauthClient" ("id","clientId","name","createdAt","updatedAt","redirectUris") VALUES (?,?,?,?,?,?)',
  ).run('reg-' + clientId, clientId, clientId, now, now, '["https://client.example.test/cb"]');
  db.prepare(
    'INSERT INTO "oauthConsent" ("id","clientId","userId","scopes","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
  ).run(`consent-${userId}-${clientId}`, clientId, userId, '["easyeda.read"]', now, now);
  insertTokens(db, userId, clientId, later);
}

export function insertTokens(
  db: DatabaseSync,
  userId: string,
  clientId = 'client-a',
  expiresAt = new Date(Date.now() + 3_600_000).toISOString(),
): void {
  const now = new Date().toISOString();
  const suffix = `${userId}-${clientId}-${Math.random().toString(36).slice(2)}`;
  db.prepare(
    'INSERT INTO "oauthRefreshToken" ("id","token","clientId","userId","expiresAt","createdAt","scopes") VALUES (?,?,?,?,?,?,?)',
  ).run('rt-' + suffix, 'refresh-' + suffix, clientId, userId, expiresAt, now, '["easyeda.read"]');
  db.prepare(
    'INSERT INTO "oauthAccessToken" ("id","token","clientId","userId","expiresAt","createdAt","scopes") VALUES (?,?,?,?,?,?,?)',
  ).run('at-' + suffix, 'access-' + suffix, clientId, userId, expiresAt, now, '["easyeda.read"]');
}

export function count(db: DatabaseSync, table: string, column: string, value: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS total FROM "' + table + '" WHERE "' + column + '" = ?')
    .get(value) as { total: number };
  return row.total;
}
