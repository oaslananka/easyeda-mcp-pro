import type { DatabaseSync } from 'node:sqlite';

/**
 * Attached to Better Auth's user deletion in the SAME SQLite transaction.
 * Auth-owned account, session, consent and token rows use their provider
 * foreign keys. These app-owned tables have no owner FK, so they must be
 * removed explicitly when the user row disappears.
 *
 * This is not a backup/log/third-party retention policy.
 */
export function installHostedOwnerErasure(database: DatabaseSync): void {
  const foreignKeys = database.prepare('PRAGMA foreign_keys').get() as
    { foreign_keys: number } | undefined;
  if (foreignKeys?.foreign_keys !== 1) {
    throw new Error('Hosted account deletion requires SQLite foreign keys.');
  }

  // Recreated on every start, so a database with an older body also erases newer tables.
  database.exec(`
    BEGIN IMMEDIATE;
    DROP TRIGGER IF EXISTS "hostedOwnerErasure";
    CREATE TRIGGER "hostedOwnerErasure"
    AFTER DELETE ON "user"
    BEGIN
      DELETE FROM "hostedPendingMutation" WHERE "deviceId" IN (
        SELECT "deviceId" FROM "hostedDeviceResume" WHERE "userId" = OLD."id"
      );
      DELETE FROM "hostedSelectedDesign" WHERE "userId" = OLD."id";
      DELETE FROM "hostedSampleBoard" WHERE "userId" = OLD."id";
      DELETE FROM "hostedRoutineConsent" WHERE "userId" = OLD."id";
      DELETE FROM "hostedDeviceResume" WHERE "userId" = OLD."id";
      DELETE FROM "cloudClientRevocation" WHERE "userId" = OLD."id";
      DELETE FROM "cloudClientConsentRevision" WHERE "userId" = OLD."id";
      DELETE FROM "hosted_mcp_usage" WHERE "user_id" = OLD."id";
      DELETE FROM "hosted_mcp_call_usage_monthly" WHERE "user_id" = OLD."id";
      DELETE FROM "hosted_project_usage_monthly" WHERE "user_id" = OLD."id";
      DELETE FROM "hostedAccountStatus" WHERE "userId" = OLD."id";
      DELETE FROM "hostedSessionProvider" WHERE "userId" = OLD."id";
      DELETE FROM "verification" WHERE "identifier" = OLD."email";
      -- Pending OAuth codes name their account only inside the stored JSON.
      DELETE FROM "verification" WHERE CASE WHEN json_valid("value")
        THEN json_extract("value", '$.userId') = OLD."id" ELSE 0 END;
    END;
    COMMIT;
  `);
}
