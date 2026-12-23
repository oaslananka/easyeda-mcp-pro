import type { DatabaseSync } from 'node:sqlite';

export type SignInProvider = 'google' | 'github';

/**
 * App-owned account state beside the Better Auth schema. Run after the Better
 * Auth migrations: one trigger follows its "session" table.
 */
export function installAccountSchema(database: DatabaseSync): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS "hostedAccountStatus" (
      "userId" TEXT PRIMARY KEY, "suspendedAt" INTEGER, "reason" TEXT, "lastSignInAt" INTEGER
    );
    CREATE TABLE IF NOT EXISTS "hostedSessionProvider" (
      "sessionId" TEXT PRIMARY KEY, "userId" TEXT NOT NULL,
      "provider" TEXT NOT NULL CHECK ("provider" IN ('google','github'))
    );
    CREATE TABLE IF NOT EXISTS "hostedAdminAction" (
      "id" INTEGER PRIMARY KEY AUTOINCREMENT, "actorId" TEXT NOT NULL, "action" TEXT NOT NULL,
      "targetHash" TEXT NOT NULL, "reason" TEXT, "at" INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS "hostedSessionProviderRemoved" AFTER DELETE ON "session"
    BEGIN
      DELETE FROM "hostedSessionProvider" WHERE "sessionId" = OLD."id";
    END;
  `);
}

/** Suspension, sign-in provider and the removal of web and MCP access. */
export class HostedAccountStore {
  constructor(
    private readonly database: DatabaseSync,
    private readonly now: () => number = Date.now,
  ) {}

  isSuspended(userId: string): boolean {
    return Boolean(
      this.database
        .prepare(
          'SELECT 1 FROM "hostedAccountStatus" WHERE "userId" = ? AND "suspendedAt" IS NOT NULL',
        )
        .get(userId),
    );
  }

  recordSignIn(sessionId: string, userId: string, provider: SignInProvider | undefined): void {
    this.database
      .prepare(
        'INSERT INTO "hostedAccountStatus" ("userId","lastSignInAt") VALUES (?,?) ' +
          'ON CONFLICT ("userId") DO UPDATE SET "lastSignInAt" = excluded."lastSignInAt"',
      )
      .run(userId, this.now());
    if (!provider) return;
    this.database
      .prepare(
        'INSERT OR REPLACE INTO "hostedSessionProvider" ("sessionId","userId","provider") VALUES (?,?,?)',
      )
      .run(sessionId, userId, provider);
  }

  sessionProvider(sessionId: string): SignInProvider | undefined {
    const row = this.database
      .prepare('SELECT "provider" FROM "hostedSessionProvider" WHERE "sessionId" = ?')
      .get(sessionId) as { provider: SignInProvider } | undefined;
    return row?.provider;
  }

  /** Editor associations and consents stay, so a restore needs no new pairing. */
  suspend(userId: string, reason?: string): void {
    this.transaction(() => {
      this.database
        .prepare(
          'INSERT INTO "hostedAccountStatus" ("userId","suspendedAt","reason") VALUES (?,?,?) ' +
            'ON CONFLICT ("userId") DO UPDATE SET "suspendedAt" = excluded."suspendedAt", "reason" = excluded."reason"',
        )
        .run(userId, this.now(), reason ?? null);
      this.removeAccess(userId);
      this.deleteOwned('hostedSelectedDesign', userId);
      this.deleteOwned('hostedRoutineConsent', userId);
    });
  }

  restore(userId: string): void {
    this.transaction(() => {
      this.database
        .prepare(
          'UPDATE "hostedAccountStatus" SET "suspendedAt" = NULL, "reason" = NULL WHERE "userId" = ?',
        )
        .run(userId);
      // Again: a code issued before the suspension may have been exchanged during it.
      this.removeTokens(userId);
    });
  }

  signOutEverywhere(userId: string): void {
    this.transaction(() => {
      this.removeAccess(userId);
    });
  }

  revokeClient(userId: string, clientId: string): boolean {
    return this.transaction(() => {
      // The consent trigger records the revocation for already issued JWTs.
      const removed = this.database
        .prepare('DELETE FROM "oauthConsent" WHERE "userId" = ? AND "clientId" = ?')
        .run(userId, clientId);
      for (const table of ['oauthAccessToken', 'oauthRefreshToken']) {
        this.database
          .prepare(`DELETE FROM "${table}" WHERE "userId" = ? AND "clientId" = ?`)
          .run(userId, clientId);
      }
      return Number(removed.changes) > 0;
    });
  }

  private removeAccess(userId: string): void {
    this.deleteOwned('session', userId);
    this.removeTokens(userId);
  }

  private removeTokens(userId: string): void {
    this.deleteOwned('oauthAccessToken', userId);
    this.deleteOwned('oauthRefreshToken', userId);
    // JWT access tokens outlive their rows: reject everything issued until now.
    this.database
      .prepare(
        'INSERT INTO "cloudClientRevocation" ("userId","clientId","revokedAt") ' +
          'SELECT DISTINCT "userId", "clientId", ? FROM "oauthConsent" WHERE "userId" = ? ' +
          'ON CONFLICT ("userId","clientId") DO UPDATE SET "revokedAt" = MAX("revokedAt", excluded."revokedAt")',
      )
      .run(Math.floor(this.now() / 1000), userId);
  }

  private deleteOwned(table: string, userId: string): void {
    this.database.prepare(`DELETE FROM "${table}" WHERE "userId" = ?`).run(userId);
  }

  private transaction<T>(work: () => T): T {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}
