import { DatabaseSync } from 'node:sqlite';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, it } from 'vitest';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';
import { createHostedAuth } from '../../../src/cloud/hosted-auth.js';
import { installHostedOwnerErasure } from '../../../src/cloud/owner-erasure.js';
import { HostedSampleBoardStore } from '../../../src/cloud/sample-editor.js';
import { HostedProjectUsageStore } from '../../../src/cloud/project-usage.js';
import { HostedUsageStore } from '../../../src/cloud/usage.js';

async function fixture() {
  const db = new DatabaseSync(':memory:');
  const auth = createHostedAuth({
    origin: 'http://127.0.0.1:3997',
    secret: '1234567890abcdef1234567890abcdef1234567890abcdef',
    database: db,
    github: { clientId: 'example-client', clientSecret: 'example-secret' },
    google: { clientId: 'example-client', clientSecret: 'example-secret' },
  });
  await (await getMigrations(auth.options)).runMigrations();
  await auth.ready();
  auth.installGrantProtection();
  new HostedUsageStore(db);
  new HostedDeviceResumeStore(db);
  new HostedSampleBoardStore(db);
  new HostedProjectUsageStore(db);
  installHostedOwnerErasure(db);
  installHostedOwnerErasure(db); // Restart-safe.
  return db;
}

function seedOwner(db: DatabaseSync, id: string) {
  const now = new Date().toISOString();
  new HostedSampleBoardStore(db).add(id);
  new HostedProjectUsageStore(db).add(id, '2026-12', 'shared-project', 5);
  db.prepare(
    'INSERT INTO "user" ("id","name","email","emailVerified","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
  ).run(id, id, id + '@example.test', 1, now, now);
  db.prepare(
    'INSERT INTO "session" ("id","expiresAt","token","createdAt","updatedAt","userId") VALUES (?,?,?,?,?,?)',
  ).run('session-' + id, now, 'fixture-token-' + id, now, now, id);
  db.prepare(
    'INSERT INTO "hostedDeviceResume" ("deviceId","userId","sessionId","credentialHash","extensionVersion","lastSeenAt","expiresAt") VALUES (?,?,?,?,?,?,?)',
  ).run('device-' + id, id, 'editor-' + id, 'hash-' + id, '1.29.1', 100, 100000);
  db.prepare(
    'INSERT INTO "hostedSelectedDesign" ("userId","deviceId","projectId","documentId","followActive") VALUES (?,?,?,?,?)',
  ).run(id, 'device-' + id, 'shared-project-name', 'document-' + id, 1);
  db.prepare(
    'INSERT INTO "hostedRoutineConsent" ("userId","clientId","consentEpoch","riskLevel") VALUES (?,?,?,?)',
  ).run(id, 'client-shared', 'epoch-' + id, 'write');
  db.prepare('INSERT INTO "hostedPendingMutation" ("deviceId","requestId") VALUES (?,?)').run(
    'device-' + id,
    'pending-' + id,
  );
  db.prepare(
    'INSERT INTO "cloudClientRevocation" ("userId","clientId","revokedAt") VALUES (?,?,?)',
  ).run(id, 'client-shared', 15);
  db.prepare(
    'INSERT INTO "cloudClientConsentRevision" ("userId","clientId","revision") VALUES (?,?,?)',
  ).run(id, 'client-shared', 2);
  db.prepare(
    'INSERT INTO hosted_mcp_usage (user_id,total,succeeded,failed,last_call_at) VALUES (?,?,?,?,?)',
  ).run(id, 10, 9, 1, now);
  db.prepare(
    'INSERT INTO hosted_mcp_call_usage_monthly (user_id,period,total,succeeded,failed,last_call_at) VALUES (?,?,?,?,?,?)',
  ).run(id, '2026-12', 10, 9, 1, now);
  db.prepare(
    'INSERT INTO "verification" ("id","identifier","value","expiresAt","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
  ).run('verification-' + id, id + '@example.test', 'fixture-' + id, now, now, now);
}

function seedAccountState(db: DatabaseSync, id: string) {
  db.prepare('INSERT INTO "hostedAccountStatus" ("userId","suspendedAt") VALUES (?,?)').run(id, 1);
  db.prepare(
    'INSERT INTO "hostedSessionProvider" ("sessionId","userId","provider") VALUES (?,?,?)',
  ).run('session-' + id, id, 'google');
}

function count(db: DatabaseSync, table: string, column: string, id: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS total FROM "' + table + '" WHERE "' + column + '" = ?')
    .get(id) as { total: number };
  return row.total;
}

describe('Hosted account removal SQLite lifecycle', () => {
  it('removes an owner and all application-owned records without touching a second owner or global OAuth keys', async () => {
    const db = await fixture();
    try {
      seedOwner(db, 'owner-a');
      seedOwner(db, 'owner-b');
      seedAccountState(db, 'owner-a');
      seedAccountState(db, 'owner-b');
      const globalKeysBefore = db.prepare('SELECT COUNT(*) AS total FROM "jwks"').get() as {
        total: number;
      };
      const globalResourcesBefore = db
        .prepare('SELECT COUNT(*) AS total FROM "oauthResource"')
        .get() as { total: number };
      expect(count(db, 'hostedRoutineConsent', 'userId', 'owner-a')).toBe(1);
      expect(db.prepare('DELETE FROM "user" WHERE "id" = ?').run('owner-a').changes).toBe(1);
      expect(count(db, 'user', 'id', 'owner-a')).toBe(0);
      expect(count(db, 'session', 'userId', 'owner-a')).toBe(0);
      for (const table of [
        'hostedDeviceResume',
        'hostedSelectedDesign',
        'hostedSampleBoard',
        'hostedRoutineConsent',
        'cloudClientRevocation',
        'cloudClientConsentRevision',
        'hostedAccountStatus',
        'hostedSessionProvider',
      ]) {
        expect(count(db, table, 'userId', 'owner-a'), table).toBe(0);
        expect(count(db, table, 'userId', 'owner-b'), table).toBe(1);
      }
      for (const table of [
        'hosted_mcp_usage',
        'hosted_mcp_call_usage_monthly',
        'hosted_project_usage_monthly',
      ]) {
        expect(count(db, table, 'user_id', 'owner-a'), table).toBe(0);
        expect(count(db, table, 'user_id', 'owner-b'), table).toBe(1);
      }
      expect(count(db, 'hostedPendingMutation', 'deviceId', 'device-owner-a')).toBe(0);
      expect(count(db, 'hostedPendingMutation', 'deviceId', 'device-owner-b')).toBe(1);
      expect(count(db, 'verification', 'identifier', 'owner-a@example.test')).toBe(0);
      expect(count(db, 'verification', 'identifier', 'owner-b@example.test')).toBe(1);
      expect(count(db, 'user', 'id', 'owner-b')).toBe(1);
      expect(count(db, 'session', 'userId', 'owner-b')).toBe(1);
      expect(db.prepare('SELECT COUNT(*) AS total FROM "jwks"').get()).toEqual(globalKeysBefore);
      expect(db.prepare('SELECT COUNT(*) AS total FROM "oauthResource"').get()).toEqual(
        globalResourcesBefore,
      );
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('cannot partially erase owner data when user deletion aborts', async () => {
    const db = await fixture();
    try {
      seedOwner(db, 'owner-a');
      db.exec(`
        CREATE TRIGGER "fixtureBlockOwnerDelete" BEFORE DELETE ON "user"
        WHEN OLD."id" = 'owner-a'
        BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;
      `);
      expect(() => db.prepare('DELETE FROM "user" WHERE "id" = ?').run('owner-a')).toThrow(
        'synthetic failure',
      );
      expect(count(db, 'user', 'id', 'owner-a')).toBe(1);
      expect(count(db, 'hostedDeviceResume', 'userId', 'owner-a')).toBe(1);
      expect(count(db, 'hostedRoutineConsent', 'userId', 'owner-a')).toBe(1);
      expect(count(db, 'hosted_mcp_usage', 'user_id', 'owner-a')).toBe(1);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('does not enable the deletion trigger without SQLite foreign keys', async () => {
    const db = await fixture();
    try {
      db.exec('DROP TRIGGER "hostedOwnerErasure"');
      db.exec('PRAGMA foreign_keys = OFF');
      expect(() => installHostedOwnerErasure(db)).toThrow('requires SQLite foreign keys');
      expect(
        db
          .prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE name='hostedOwnerErasure'")
          .get(),
      ).toEqual({ total: 0 });
    } finally {
      db.close();
    }
  });
});
