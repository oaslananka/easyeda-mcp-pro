import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { HostedSelectedDesign, HostedRoutineConsent } from '../remote/gateway.js';
import type { ManagedExtensionSession } from '../remote/session-router.js';

/** Hosted-only, owner-scoped device association, never a tool authorization. */
export class HostedDeviceResumeStore {
  private static readonly ttlMs = 24 * 60 * 60 * 1000;

  constructor(
    private readonly database: DatabaseSync,
    private readonly now: () => number = Date.now,
    private readonly isOwnerBlocked: (userId: string) => boolean = () => false,
  ) {
    database.exec(
      'CREATE TABLE IF NOT EXISTS "hostedDeviceResume" (' +
        '"deviceId" TEXT PRIMARY KEY, "userId" TEXT NOT NULL,' +
        '"sessionId" TEXT NOT NULL UNIQUE, "credentialHash" TEXT NOT NULL UNIQUE,' +
        '"extensionVersion" TEXT NOT NULL, "lastSeenAt" INTEGER NOT NULL,' +
        '"expiresAt" INTEGER NOT NULL, "revokedAt" INTEGER)',
    );
    const columns = database.prepare('PRAGMA table_info("hostedDeviceResume")').all();
    if (!columns.some((column) => column.name === 'publicKey')) {
      database.exec('ALTER TABLE "hostedDeviceResume" ADD COLUMN "publicKey" TEXT');
    }
    database.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS "hostedDeviceResumePublicKey" ON "hostedDeviceResume" ("publicKey")',
    );
    database.exec(
      'CREATE INDEX IF NOT EXISTS "hostedDeviceResumeOwner" ' +
        'ON "hostedDeviceResume" ("userId", "expiresAt")',
    );
    database.exec(`
      CREATE TABLE IF NOT EXISTS "hostedSelectedDesign" (
        "userId" TEXT PRIMARY KEY, "deviceId" TEXT NOT NULL,
        "projectId" TEXT NOT NULL, "documentId" TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS "hostedRoutineConsent" (
        "userId" TEXT NOT NULL, "clientId" TEXT NOT NULL,
        "consentEpoch" TEXT NOT NULL, "riskLevel" TEXT NOT NULL
          CHECK ("riskLevel" IN ('write','export')),
        PRIMARY KEY ("userId","clientId","riskLevel")
      );
      CREATE TABLE IF NOT EXISTS "hostedPendingMutation" (
        "deviceId" TEXT PRIMARY KEY, "requestId" TEXT NOT NULL
      );
      CREATE TRIGGER IF NOT EXISTS "hostedSelectionRemoved"
      AFTER DELETE ON "hostedSelectedDesign"
      BEGIN
        DELETE FROM "hostedRoutineConsent" WHERE "userId" = OLD."userId";
      END;
      CREATE TRIGGER IF NOT EXISTS "hostedSelectedDeviceRemoved"
      AFTER DELETE ON "hostedDeviceResume"
      BEGIN
        DELETE FROM "hostedSelectedDesign" WHERE "deviceId" = OLD."deviceId";
        DELETE FROM "hostedPendingMutation" WHERE "deviceId" = OLD."deviceId";
      END;
      CREATE TRIGGER IF NOT EXISTS "hostedSelectedDeviceRevoked"
      AFTER UPDATE OF "revokedAt" ON "hostedDeviceResume"
      WHEN NEW."revokedAt" IS NOT NULL
      BEGIN
        DELETE FROM "hostedSelectedDesign" WHERE "deviceId" = NEW."deviceId";
        DELETE FROM "hostedPendingMutation" WHERE "deviceId" = NEW."deviceId";
      END;
    `);
    const selectionColumns = database.prepare('PRAGMA table_info("hostedSelectedDesign")').all();
    if (!selectionColumns.some((column) => column.name === 'followActive')) {
      database.exec(
        'ALTER TABLE "hostedSelectedDesign" ADD COLUMN "followActive" INTEGER NOT NULL DEFAULT 0',
      );
    }
  }

  /** Selection is owner-wide, but pinned to one stable device and exact native UUID pair. */
  selectDesign(userId: string, sessionId: string, design: HostedSelectedDesign): boolean {
    if (!design.projectId || !design.documentId) return false;
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const device = this.database
        .prepare(
          'SELECT "deviceId" FROM "hostedDeviceResume" WHERE "userId" = ? AND "sessionId" = ? AND "revokedAt" IS NULL AND ("publicKey" IS NOT NULL OR "expiresAt" > ?)',
        )
        .get(userId, sessionId, this.now()) as { deviceId: string } | undefined;
      if (!device) {
        this.database.exec('ROLLBACK');
        return false;
      }
      // A deliberate new selection always starts a fresh authorization epoch.
      this.database.prepare('DELETE FROM "hostedSelectedDesign" WHERE "userId" = ?').run(userId);
      this.database
        .prepare(
          'INSERT INTO "hostedSelectedDesign" ("userId","deviceId","projectId","documentId","followActive") VALUES (?,?,?,?,?)',
        )
        .run(
          userId,
          device.deviceId,
          design.projectId,
          design.documentId,
          Number(design.followActive === true),
        );
      this.database.exec('COMMIT');
      return true;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  getSelectedDesign(userId: string, sessionId: string): HostedSelectedDesign | undefined {
    const row = this.database
      .prepare(
        'SELECT s."projectId", s."documentId", s."followActive" FROM "hostedSelectedDesign" s JOIN "hostedDeviceResume" d ON s."deviceId" = d."deviceId" AND s."userId" = d."userId" WHERE s."userId" = ? AND d."sessionId" = ? AND d."revokedAt" IS NULL AND (d."publicKey" IS NOT NULL OR d."expiresAt" > ?)',
      )
      .get(userId, sessionId, this.now()) as
      { projectId: string; documentId: string; followActive: number } | undefined;
    return (
      row && {
        projectId: row.projectId,
        documentId: row.documentId,
        ...(row.followActive === 1 ? { followActive: true } : {}),
      }
    );
  }

  /** Advance only a deliberately followed association, dropping old native
   * grants atomically. An unresolved mutation prevents automatic advance. */
  advanceFollowedDesign(userId: string, sessionId: string, design: HostedSelectedDesign): boolean {
    if (!design.projectId || !design.documentId) return false;
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = this.database
        .prepare(
          'UPDATE "hostedSelectedDesign" SET "projectId" = ?, "documentId" = ? WHERE "userId" = ? AND "followActive" = 1 AND "deviceId" IN (' +
            'SELECT d."deviceId" FROM "hostedDeviceResume" d WHERE d."userId" = ? AND d."sessionId" = ? AND d."revokedAt" IS NULL AND (d."publicKey" IS NOT NULL OR d."expiresAt" > ?) AND NOT EXISTS (SELECT 1 FROM "hostedPendingMutation" p WHERE p."deviceId" = d."deviceId"))',
        )
        .run(design.projectId, design.documentId, userId, userId, sessionId, this.now());
      if (result.changes === 1) {
        this.database.prepare('DELETE FROM "hostedRoutineConsent" WHERE "userId" = ?').run(userId);
      }
      this.database.exec('COMMIT');
      return result.changes === 1;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  clearSelectedDesign(userId: string, sessionId: string): void {
    // An old socket closing after rotation must never remove the new selection.
    this.database
      .prepare(
        'DELETE FROM "hostedSelectedDesign" WHERE "userId" = ? AND "deviceId" IN (SELECT "deviceId" FROM "hostedDeviceResume" WHERE "userId" = ? AND "sessionId" = ?)',
      )
      .run(userId, userId, sessionId);
  }

  hasRoutineConsent(userId: string, sessionId: string, consent: HostedRoutineConsent): boolean {
    return Boolean(
      this.database
        .prepare(
          'SELECT 1 FROM "hostedRoutineConsent" c JOIN "hostedSelectedDesign" s ON c."userId" = s."userId" JOIN "hostedDeviceResume" d ON s."deviceId" = d."deviceId" AND s."userId" = d."userId" WHERE c."userId" = ? AND d."sessionId" = ? AND d."revokedAt" IS NULL AND (d."publicKey" IS NOT NULL OR d."expiresAt" > ?) AND s."projectId" = ? AND s."documentId" = ? AND c."clientId" = ? AND c."consentEpoch" = ? AND c."riskLevel" = ?',
        )
        .get(
          userId,
          sessionId,
          this.now(),
          consent.projectId,
          consent.documentId,
          consent.clientId,
          consent.consentEpoch,
          consent.riskLevel,
        ),
    );
  }

  allowRoutineConsent(userId: string, sessionId: string, consent: HostedRoutineConsent): boolean {
    // Only a consumed native approval may call this. Conditional insertion
    // prevents a stale socket or changed design from persisting permission.
    const result = this.database
      .prepare(
        'INSERT INTO "hostedRoutineConsent" ("userId","clientId","consentEpoch","riskLevel") SELECT s."userId", ?, ?, ? FROM "hostedSelectedDesign" s JOIN "hostedDeviceResume" d ON s."deviceId" = d."deviceId" AND s."userId" = d."userId" WHERE s."userId" = ? AND d."sessionId" = ? AND d."revokedAt" IS NULL AND (d."publicKey" IS NOT NULL OR d."expiresAt" > ?) AND s."projectId" = ? AND s."documentId" = ? ON CONFLICT ("userId","clientId","riskLevel") DO UPDATE SET "consentEpoch" = excluded."consentEpoch"',
      )
      .run(
        consent.clientId,
        consent.consentEpoch,
        consent.riskLevel,
        userId,
        sessionId,
        this.now(),
        consent.projectId,
        consent.documentId,
      );
    return result.changes === 1;
  }

  markPendingMutation(userId: string, sessionId: string, requestId: string): boolean {
    // Record before sending the native request. A crash or interrupted
    // dispatch cannot silently reuse this selection on the next rotation.
    const result = this.database
      .prepare(
        'INSERT INTO "hostedPendingMutation" ("deviceId","requestId") SELECT d."deviceId", ? FROM "hostedDeviceResume" d JOIN "hostedSelectedDesign" s ON d."deviceId" = s."deviceId" AND d."userId" = s."userId" WHERE d."userId" = ? AND d."sessionId" = ? AND d."revokedAt" IS NULL AND (d."publicKey" IS NOT NULL OR d."expiresAt" > ?) ON CONFLICT ("deviceId") DO NOTHING',
      )
      .run(requestId, userId, sessionId, this.now());
    return result.changes === 1;
  }

  completePendingMutation(userId: string, sessionId: string, requestId: string): void {
    this.database
      .prepare(
        'DELETE FROM "hostedPendingMutation" WHERE "requestId" = ? AND "deviceId" IN (SELECT "deviceId" FROM "hostedDeviceResume" WHERE "userId" = ? AND "sessionId" = ?)',
      )
      .run(requestId, userId, sessionId);
  }

  /** A suspended owner's association stays untouched, and nothing new is bound. */
  private assertOwnerAllowed(userId: string): void {
    if (this.isOwnerBlocked(userId)) throw new Error('This account is not available.');
  }

  private newCredential(): string {
    return 'ers_' + randomBytes(32).toString('hex');
  }

  private hash(credential: string): string {
    return createHash('sha256').update(credential).digest('hex');
  }

  /** Only after separately authenticated, successful one-time owner pairing. */
  issue(userId: string, sessionId: string, extensionVersion: string, publicKey?: string): string {
    if (!userId || !sessionId || !extensionVersion) {
      throw new Error('A verified owner and session are required.');
    }
    this.assertOwnerAllowed(userId);
    const now = this.now();
    const credential = this.newCredential();
    this.database
      .prepare(
        'DELETE FROM "hostedDeviceResume" WHERE "publicKey" IS NULL AND ("expiresAt" <= ? OR "revokedAt" IS NOT NULL)',
      )
      .run(now);
    this.database
      .prepare(
        'INSERT INTO "hostedDeviceResume" ' +
          '("deviceId", "userId", "sessionId", "credentialHash", "extensionVersion", "lastSeenAt", "expiresAt", "publicKey") ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        randomUUID(),
        userId,
        sessionId,
        this.hash(credential),
        extensionVersion,
        now,
        now + HostedDeviceResumeStore.ttlMs,
        publicKey ?? null,
      );
    return credential;
  }

  /** Atomic rotation means a consumed credential cannot authenticate twice. */
  redeem(
    credential: string,
    nextSessionId: string,
    extensionVersion: string,
  ): { userId: string; previousSessionId: string; credential: string } | undefined {
    if (!/^ers_[a-f0-9]{64}$/.test(credential) || !nextSessionId || !extensionVersion) return;
    const now = this.now();
    const replacement = this.newCredential();
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.database
        .prepare(
          'SELECT "userId", "sessionId" FROM "hostedDeviceResume" ' +
            'WHERE "credentialHash" = ? AND "publicKey" IS NULL AND "expiresAt" > ? AND "revokedAt" IS NULL',
        )
        .get(this.hash(credential), now) as { userId: string; sessionId: string } | undefined;
      if (!previous) {
        this.database.exec('COMMIT');
        return undefined;
      }
      this.assertOwnerAllowed(previous.userId);
      const row = this.database
        .prepare(
          'UPDATE "hostedDeviceResume" ' +
            'SET "sessionId" = ?, "credentialHash" = ?, "extensionVersion" = ?, ' +
            '"lastSeenAt" = ?, "expiresAt" = ? ' +
            'WHERE "credentialHash" = ? AND "publicKey" IS NULL AND "expiresAt" > ? AND "revokedAt" IS NULL ' +
            'RETURNING "userId"',
        )
        .get(
          nextSessionId,
          this.hash(replacement),
          extensionVersion,
          now,
          now + HostedDeviceResumeStore.ttlMs,
          this.hash(credential),
          now,
        ) as { userId: string } | undefined;
      if (row) this.clearInterruptedMutation(row.userId, nextSessionId);
      this.database.exec('COMMIT');
      return row
        ? { userId: row.userId, previousSessionId: previous.sessionId, credential: replacement }
        : undefined;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  /** Called only after the gateway verifies a fresh socket-bound signature. */
  redeemKey(
    publicKey: string,
    nextSessionId: string,
    extensionVersion: string,
  ): { userId: string; previousSessionId: string } | undefined {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const previous = this.database
        .prepare(
          'SELECT "userId", "sessionId" FROM "hostedDeviceResume" WHERE "publicKey" = ? AND "revokedAt" IS NULL',
        )
        .get(publicKey) as { userId: string; sessionId: string } | undefined;
      if (!previous) {
        this.database.exec('COMMIT');
        return undefined;
      }
      this.assertOwnerAllowed(previous.userId);
      this.database
        .prepare(
          'UPDATE "hostedDeviceResume" SET "sessionId" = ?, "extensionVersion" = ?, "lastSeenAt" = ?, "expiresAt" = ? WHERE "publicKey" = ? AND "revokedAt" IS NULL',
        )
        .run(
          nextSessionId,
          extensionVersion,
          this.now(),
          this.now() + HostedDeviceResumeStore.ttlMs,
          publicKey,
        );
      this.clearInterruptedMutation(previous.userId, nextSessionId);
      this.database.exec('COMMIT');
      return { userId: previous.userId, previousSessionId: previous.sessionId };
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  private clearInterruptedMutation(userId: string, sessionId: string): void {
    // Still in the same atomic transaction as credential rotation.
    // A previous native write/export with no terminal response is
    // ambiguous; the owner must inspect and select the design again.
    this.database
      .prepare(
        'DELETE FROM "hostedSelectedDesign" WHERE "deviceId" IN (SELECT d."deviceId" FROM "hostedDeviceResume" d JOIN "hostedPendingMutation" p ON d."deviceId" = p."deviceId" WHERE d."userId" = ? AND d."sessionId" = ?)',
      )
      .run(userId, sessionId);
    this.database
      .prepare(
        'DELETE FROM "hostedPendingMutation" WHERE "deviceId" IN (SELECT "deviceId" FROM "hostedDeviceResume" WHERE "userId" = ? AND "sessionId" = ?)',
      )
      .run(userId, sessionId);
  }

  /** Persist offline devices so the owner can revoke them after a restart. */
  list(userId: string): ManagedExtensionSession[] {
    const now = this.now();
    const records = this.database
      .prepare(
        'SELECT "deviceId", "sessionId", "extensionVersion", "lastSeenAt", "expiresAt", "publicKey" ' +
          'FROM "hostedDeviceResume" WHERE "userId" = ? AND ("publicKey" IS NOT NULL OR "expiresAt" > ?) AND "revokedAt" IS NULL',
      )
      .all(userId, now) as Array<{
      deviceId: string;
      sessionId: string;
      extensionVersion: string;
      lastSeenAt: number;
      expiresAt: number;
      publicKey: string | null;
    }>;
    return records.map((row) => ({
      deviceId: row.deviceId,
      sessionId: row.sessionId,
      mode: 'hosted',
      extensionVersion: row.extensionVersion,
      connected: false,
      lastSeenAt: new Date(row.lastSeenAt),
      expiresAt: new Date(row.expiresAt),
      ...(row.publicKey ? { rememberedDevice: true } : {}),
    }));
  }

  /** Atomically revoke this owner's stable association and identify its current session. */
  revokeDevice(userId: string, deviceId: string): string | undefined {
    const row = this.database
      .prepare(
        'UPDATE "hostedDeviceResume" SET "revokedAt" = ? ' +
          'WHERE "userId" = ? AND "deviceId" = ? AND "revokedAt" IS NULL ' +
          'RETURNING "sessionId"',
      )
      .get(this.now(), userId, deviceId) as { sessionId: string } | undefined;
    return row?.sessionId;
  }

  revoke(userId: string, sessionId: string): boolean {
    const result = this.database
      .prepare(
        'UPDATE "hostedDeviceResume" SET "revokedAt" = ? ' +
          'WHERE "userId" = ? AND "sessionId" = ? AND "revokedAt" IS NULL',
      )
      .run(this.now(), userId, sessionId);
    return result.changes === 1;
  }
}
