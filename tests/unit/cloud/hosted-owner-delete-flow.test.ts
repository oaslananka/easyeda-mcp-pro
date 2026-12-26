import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, it } from 'vitest';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';
import { createHostedAuth, DELETE_SESSION_MAX_AGE_MS } from '../../../src/cloud/hosted-auth.js';
import { installHostedOwnerErasure } from '../../../src/cloud/owner-erasure.js';
import { HostedSampleBoardStore } from '../../../src/cloud/sample-editor.js';
import { HostedProjectUsageStore } from '../../../src/cloud/project-usage.js';
import { HostedUsageStore } from '../../../src/cloud/usage.js';

const origin = 'http://127.0.0.1:3997';
const secret = '1234567890abcdef1234567890abcdef1234567890abcdef';

async function setup() {
  const db = new DatabaseSync(':memory:');
  const auth = createHostedAuth({
    origin,
    secret,
    database: db,
    github: { clientId: 'fixture-id', clientSecret: 'fixture-secret' },
    google: { clientId: 'fixture-id', clientSecret: 'fixture-secret' },
  });
  await (await getMigrations(auth.options)).runMigrations();
  await auth.ready();
  auth.installGrantProtection();
  new HostedUsageStore(db);
  new HostedDeviceResumeStore(db);
  new HostedSampleBoardStore(db);
  new HostedProjectUsageStore(db);
  installHostedOwnerErasure(db);
  return { db, auth };
}

function seed(db: DatabaseSync, id: string, ageMs = 0) {
  const created = new Date(Date.now() - ageMs).toISOString();
  const expires = new Date(Date.now() + 3_600_000).toISOString();
  const token = 'test-' + id;
  db.prepare(
    'INSERT INTO "user" ("id","name","email","emailVerified","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
  ).run(id, id, id + '@example.test', 1, created, created);
  db.prepare(
    'INSERT INTO "session" ("id","expiresAt","token","createdAt","updatedAt","userId") VALUES (?,?,?,?,?,?)',
  ).run('s-' + id, expires, token, created, created, id);
  db.prepare(
    'INSERT INTO "hostedDeviceResume" ("deviceId","userId","sessionId","credentialHash","extensionVersion","lastSeenAt","expiresAt") VALUES (?,?,?,?,?,?,?)',
  ).run('d-' + id, id, 'editor-' + id, 'h-' + id, '1.29.1', Date.now(), Date.now() + 100000);
  db.prepare(
    'INSERT INTO hosted_mcp_usage (user_id,total,succeeded,failed,last_call_at) VALUES (?,?,?,?,?)',
  ).run(id, 2, 2, 0, created);
  const signed = token + '.' + createHmac('sha256', secret).update(token).digest('base64');
  return 'better-auth.session_token=' + encodeURIComponent(signed);
}

async function attemptDelete(
  auth: Awaited<ReturnType<typeof setup>>['auth'],
  cookie: string,
  requestOrigin = origin,
  confirmed = true,
) {
  return auth.handler(
    new Request(origin + '/api/auth/delete-user', {
      method: 'POST',
      headers: {
        cookie,
        origin: requestOrigin,
        'content-type': 'application/json',
        ...(confirmed ? { 'x-easyeda-confirm-delete': 'DELETE MY CLOUD ACCOUNT' } : {}),
      },
      body: '{}',
    }),
  );
}

function count(db: DatabaseSync, table: string, key: string, id: string) {
  return (
    db.prepare('SELECT COUNT(*) AS total FROM "' + table + '" WHERE "' + key + '" = ?').get(id) as {
      total: number;
    }
  ).total;
}

describe('Hosted owner deletion through verified Better Auth session', () => {
  it('reports the verified session age so the page can ask for a fresh sign-in', async () => {
    const { db, auth } = await setup();
    try {
      const cookie = seed(db, 'aged', 11 * 60_000);
      const info = await auth.getSessionInfo(new Headers({ cookie }));
      expect(info).toMatchObject({
        sessionId: 's-aged',
        userId: 'aged',
        email: 'aged@example.test',
        emailVerified: true,
      });
      expect(Date.now() - (info?.createdAt ?? 0)).toBeGreaterThan(DELETE_SESSION_MAX_AGE_MS);
      expect(await auth.getSessionInfo(new Headers())).toBeNull();
    } finally {
      db.close();
    }
  });

  it('deletes only the recent signed-in owner after revocation, and invalidates the old session', async () => {
    const { db, auth } = await setup();
    try {
      const cookie = seed(db, 'owner-a');
      const otherCookie = seed(db, 'owner-b');
      for (const owner of ['owner-a', 'owner-b']) {
        db.prepare('INSERT INTO "hostedAccountStatus" ("userId","lastSignInAt") VALUES (?,?)').run(
          owner,
          1,
        );
        db.prepare(
          'INSERT INTO "hostedSessionProvider" ("sessionId","userId","provider") VALUES (?,?,?)',
        ).run('s-' + owner, owner, 'google');
      }
      const now = new Date().toISOString();
      // A third-party shared client must keep the other owner's consent.
      db.prepare(
        'INSERT INTO "oauthClient" ("id","clientId","createdAt","updatedAt","redirectUris") VALUES (?,?,?,?,?)',
      ).run(
        'shared-registration',
        'shared-client',
        now,
        now,
        '["https://client.example.test/callback"]',
      );
      for (const owner of ['owner-a', 'owner-b']) {
        db.prepare(
          'INSERT INTO "oauthConsent" ("id","clientId","userId","scopes","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
        ).run('consent-' + owner, 'shared-client', owner, '["easyeda.read"]', now, now);
      }
      const accessRequest = (ownerId: string) => ({
        ownerId,
        clientId: 'shared-client',
        scopes: ['easyeda.read'],
        resource: origin + '/mcp',
        issuedAt: Math.floor(Date.now() / 1000) + 1,
      });
      expect(auth.resolveAccessGrantEpoch?.(accessRequest('owner-a'))).toBeTruthy();
      const otherEpoch = auth.resolveAccessGrantEpoch?.(accessRequest('owner-b'));
      expect(otherEpoch).toBeTruthy();
      const revoked: string[] = [];
      auth.setOwnerDeletionHandler((owner) => {
        revoked.push(owner);
      });
      const response = await attemptDelete(auth, cookie);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ success: true });
      expect(revoked).toEqual(['owner-a']);
      expect(count(db, 'user', 'id', 'owner-a')).toBe(0);
      expect(count(db, 'session', 'userId', 'owner-a')).toBe(0);
      expect(count(db, 'hostedDeviceResume', 'userId', 'owner-a')).toBe(0);
      expect(count(db, 'hosted_mcp_usage', 'user_id', 'owner-a')).toBe(0);
      // Already issued MCP bearer grants cannot regain access on deletion.
      expect(auth.resolveAccessGrantEpoch?.(accessRequest('owner-a'))).toBeUndefined();
      expect(auth.resolveAccessGrantEpoch?.(accessRequest('owner-b'))).toBe(otherEpoch);
      expect(count(db, 'oauthConsent', 'userId', 'owner-a')).toBe(0);
      expect(count(db, 'oauthConsent', 'userId', 'owner-b')).toBe(1);
      expect(count(db, 'oauthClient', 'clientId', 'shared-client')).toBe(1);
      // Consent deletion emits a revocation event before owner cleanup.
      expect(count(db, 'cloudClientRevocation', 'userId', 'owner-a')).toBe(0);
      expect(count(db, 'user', 'id', 'owner-b')).toBe(1);
      expect(count(db, 'hostedDeviceResume', 'userId', 'owner-b')).toBe(1);
      expect(await auth.getSessionUser(new Headers({ cookie }))).toBeNull();
      expect(await auth.getSessionUser(new Headers({ cookie: otherCookie }))).toMatchObject({
        id: 'owner-b',
      });
      for (const table of ['hostedAccountStatus', 'hostedSessionProvider']) {
        expect(
          db.prepare(`SELECT "userId" FROM "${table}" ORDER BY "userId"`).all(),
          table,
        ).toEqual([{ userId: 'owner-b' }]);
      }
    } finally {
      db.close();
    }
  });

  it('rejects a session older than ten minutes without revoking anything', async () => {
    const { db, auth } = await setup();
    try {
      const cookie = seed(db, 'owner-a', 12 * 60_000);
      let revocations = 0;
      auth.setOwnerDeletionHandler(() => {
        revocations++;
      });
      const response = await attemptDelete(auth, cookie);
      expect(response.status).toBe(403);
      expect(revocations).toBe(0);
      expect(count(db, 'user', 'id', 'owner-a')).toBe(1);
      expect(count(db, 'hostedDeviceResume', 'userId', 'owner-a')).toBe(1);
    } finally {
      db.close();
    }
  });

  it('never removes an account when revoking its live native session fails', async () => {
    const { db, auth } = await setup();
    try {
      const cookie = seed(db, 'owner-a');
      auth.setOwnerDeletionHandler(() => {
        throw new Error('fixture revoke failure');
      });
      const attempt = await attemptDelete(auth, cookie).catch(() => null);
      expect(attempt?.status ?? 500).toBeGreaterThanOrEqual(400);
      expect(count(db, 'user', 'id', 'owner-a')).toBe(1);
      expect(count(db, 'session', 'userId', 'owner-a')).toBe(1);
      expect(count(db, 'hostedDeviceResume', 'userId', 'owner-a')).toBe(1);
    } finally {
      db.close();
    }
  });

  it('fails closed for a missing native revoke handler, invalid cookie or foreign origin', async () => {
    const { db, auth } = await setup();
    try {
      const cookie = seed(db, 'owner-a');
      expect((await attemptDelete(auth, cookie)).status).toBe(503);
      expect((await attemptDelete(auth, cookie, 'https://other.example.test')).status).not.toBe(
        200,
      );
      expect((await attemptDelete(auth, 'better-auth.session_token=forged')).status).not.toBe(200);
      auth.setOwnerDeletionHandler(() => undefined);
      expect((await attemptDelete(auth, cookie, origin, false)).status).toBe(403);
      expect(count(db, 'user', 'id', 'owner-a')).toBe(1);
    } finally {
      db.close();
    }
  });
});
