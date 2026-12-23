import type { DatabaseSync } from 'node:sqlite';
import type { HostedAccountStore } from './account-store.js';
import type { HostedSessionInfo } from './hosted-auth.js';
import type { HostedUsageStore } from './usage.js';

export interface HostedAdminConfig {
  database: DatabaseSync;
  accounts: HostedAccountStore;
  usage: HostedUsageStore;
  adminEmails: ReadonlySet<string>;
  /** Keys the account hashes in the admin action log. */
  hashKey: string;
}

/** Comma separated addresses from deployment configuration, never from the repository. */
export function parseAdminEmails(raw: string | undefined): ReadonlySet<string> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Admin is a verified, listed address on a session that Google itself signed in. */
export function isAdminSession(
  session: HostedSessionInfo,
  accounts: HostedAccountStore,
  emails: ReadonlySet<string>,
): boolean {
  return (
    session.emailVerified &&
    emails.has(session.email.toLowerCase()) &&
    accounts.sessionProvider(session.sessionId) === 'google' &&
    !accounts.isSuspended(session.userId)
  );
}
