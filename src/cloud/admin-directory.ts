import type { HostedAdminConfig } from './admin-access.js';
import { storedStringArray } from './hosted-auth.js';
import type { HostedMonthlyUsage, HostedUsageTotals } from './usage.js';

const PAGE_SIZE = 25;

export interface AdminAccountRow {
  id: string;
  name: string;
  email: string;
  suspended: boolean;
  editors: number;
  apps: number;
  /** MCP tool calls in the current UTC month. */
  calls: number;
  lastSignInAt: string | null;
  createdAt: string;
}

export interface AdminAccountDetail extends AdminAccountRow {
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
}

interface StoredAccount {
  id: string;
  name: string;
  email: string;
  emailVerified: number;
  createdAt: string | number;
  suspendedAt: number | null;
  reason: string | null;
  lastSignInAt: number | null;
  /** Newest session: the only evidence for sign-ins made before they were recorded. */
  lastSessionAt: string | number | null;
  editors: number;
  apps: number;
  calls: number;
}

/** An editor association that still exists: remembered, or not yet expired. */
const LINKED_EDITOR = 'd."revokedAt" IS NULL AND (d."publicKey" IS NOT NULL OR d."expiresAt" > ?)';

// Explicit columns only: no token, credential hash or device key is ever selected.
const ACCOUNT_SELECT = `
  SELECT u."id" AS id, u."name" AS name, u."email" AS email,
    u."emailVerified" AS emailVerified, u."createdAt" AS createdAt,
    s."suspendedAt" AS suspendedAt, s."reason" AS reason, s."lastSignInAt" AS lastSignInAt,
    (SELECT MAX(x."createdAt") FROM "session" x WHERE x."userId" = u."id") AS lastSessionAt,
    (SELECT COUNT(*) FROM "hostedDeviceResume" d WHERE d."userId" = u."id" AND ${LINKED_EDITOR}) AS editors,
    (SELECT COUNT(DISTINCT c."clientId") FROM "oauthConsent" c WHERE c."userId" = u."id") AS apps,
    COALESCE((SELECT m."total" FROM "hosted_mcp_call_usage_monthly" m
      WHERE m."user_id" = u."id" AND m."period" = ?), 0) AS calls
  FROM "user" u LEFT JOIN "hostedAccountStatus" s ON s."userId" = u."id"`;

const isoTime = (value: string | number): string => new Date(value).toISOString();

function accountRow(stored: StoredAccount): AdminAccountRow {
  const lastSignIn = stored.lastSignInAt ?? stored.lastSessionAt;
  return {
    id: stored.id,
    name: stored.name,
    email: stored.email,
    suspended: stored.suspendedAt !== null,
    editors: stored.editors,
    apps: stored.apps,
    calls: stored.calls,
    lastSignInAt: lastSignIn === null ? null : isoTime(lastSignIn),
    createdAt: isoTime(stored.createdAt),
  };
}

/** Read-only account queries behind the admin routes. */
export class HostedAdminDirectory {
  constructor(
    private readonly admin: HostedAdminConfig,
    private readonly now: () => number = Date.now,
  ) {}

  totals(): { accounts: number; editors: number; callsThisMonth: number; suspended: number } {
    return this.admin.database
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM "user") AS accounts,
          (SELECT COUNT(*) FROM "hostedDeviceResume" d
            JOIN "user" u ON u."id" = d."userId" WHERE ${LINKED_EDITOR}) AS editors,
          (SELECT COALESCE(SUM("total"), 0) FROM "hosted_mcp_call_usage_monthly"
            WHERE "period" = ?) AS callsThisMonth,
          (SELECT COUNT(*) FROM "hostedAccountStatus" s
            JOIN "user" u ON u."id" = s."userId" WHERE s."suspendedAt" IS NOT NULL) AS suspended`,
      )
      .get(this.now(), this.period()) as ReturnType<HostedAdminDirectory['totals']>;
  }

  list(
    search: string,
    page: number,
  ): { accounts: AdminAccountRow[]; page: number; pageSize: number; total: number } {
    const pattern = '%' + search.replace(/[\\%_]/g, '\\$&') + '%';
    const where = search
      ? ` WHERE u."id" = ? OR u."email" LIKE ? ESCAPE '\\' OR u."name" LIKE ? ESCAPE '\\'`
      : '';
    const filter = search ? [search, pattern, pattern] : [];
    const counted = this.admin.database
      .prepare('SELECT COUNT(*) AS total FROM "user" u' + where)
      .get(...filter) as { total: number };
    const rows = this.admin.database
      .prepare(ACCOUNT_SELECT + where + ' ORDER BY u."createdAt" DESC, u."id" LIMIT ? OFFSET ?')
      .all(
        this.now(),
        this.period(),
        ...filter,
        PAGE_SIZE,
        (page - 1) * PAGE_SIZE,
      ) as unknown as StoredAccount[];
    return { accounts: rows.map(accountRow), page, pageSize: PAGE_SIZE, total: counted.total };
  }

  detail(userId: string): AdminAccountDetail | undefined {
    const stored = this.admin.database
      .prepare(ACCOUNT_SELECT + ' WHERE u."id" = ?')
      .get(this.now(), this.period(), userId) as StoredAccount | undefined;
    if (!stored) return undefined;
    const observed = new Date(this.now());
    return {
      ...accountRow(stored),
      suspendedReason: stored.reason,
      emailVerified: Boolean(stored.emailVerified),
      providers: this.providers(userId),
      sessions: this.sessions(userId),
      clients: this.clients(userId),
      usage: {
        lifetime: this.admin.usage.totals(userId),
        monthly: this.admin.usage.monthly(userId, observed),
      },
    };
  }

  private period(): string {
    return new Date(this.now()).toISOString().slice(0, 7);
  }

  private providers(userId: string): string[] {
    const rows = this.admin.database
      .prepare(
        'SELECT DISTINCT "providerId" FROM "account" WHERE "userId" = ? ORDER BY "providerId"',
      )
      .all(userId) as Array<{ providerId: string }>;
    return rows.map((row) => row.providerId);
  }

  private sessions(userId: string): AdminAccountDetail['sessions'] {
    const rows = this.admin.database
      .prepare(
        'SELECT s."createdAt", s."expiresAt", s."userAgent", s."ipAddress", p."provider" ' +
          'FROM "session" s LEFT JOIN "hostedSessionProvider" p ON p."sessionId" = s."id" ' +
          'WHERE s."userId" = ? AND s."expiresAt" > ? ORDER BY s."createdAt" DESC LIMIT 50',
      )
      .all(userId, isoTime(this.now())) as Array<{
      createdAt: string | number;
      expiresAt: string | number;
      userAgent: string | null;
      ipAddress: string | null;
      provider: string | null;
    }>;
    return rows.map((row) => ({
      createdAt: isoTime(row.createdAt),
      expiresAt: isoTime(row.expiresAt),
      userAgent: row.userAgent || null,
      ipAddress: row.ipAddress || null,
      provider: row.provider,
    }));
  }

  private clients(userId: string): AdminAccountDetail['clients'] {
    const rows = this.admin.database
      .prepare(
        'SELECT c."clientId", o."name", c."scopes" FROM "oauthConsent" c ' +
          'LEFT JOIN "oauthClient" o ON o."clientId" = c."clientId" ' +
          'WHERE c."userId" = ? ORDER BY c."clientId"',
      )
      .all(userId) as Array<{ clientId: string; name: string | null; scopes: unknown }>;
    const clients = new Map<string, AdminAccountDetail['clients'][number]>();
    for (const row of rows) {
      const scopes = [
        ...(clients.get(row.clientId)?.scopes ?? []),
        ...storedStringArray(row.scopes),
      ];
      clients.set(row.clientId, {
        clientId: row.clientId,
        name: row.name || row.clientId,
        scopes: [...new Set(scopes)],
      });
    }
    return [...clients.values()];
  }
}
