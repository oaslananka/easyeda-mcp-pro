import type { DatabaseSync } from 'node:sqlite';
import { HostedAccountStore, installAccountSchema, type SignInProvider } from './account-store.js';
import { parseTrustedProxyIp } from './trusted-ingress.js';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { mcp } from '@better-auth/mcp';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';

type ProviderCredentials = { clientId: string; clientSecret: string };

/** Only the explicitly enabled hosted service constructs an OAuth provider. Local MCP does not. */
export interface HostedAuthSettings {
  origin: string;
  secret: string;
  database: DatabaseSync;
  trustedProxyIp?: string;
  github: ProviderCredentials;
  google: ProviderCredentials;
}

function validHostedOrigin(origin: URL): boolean {
  const loopback =
    origin.hostname === '127.0.0.1' ||
    origin.hostname === 'localhost' ||
    origin.hostname === '[::1]';
  return (
    ['http:', 'https:'].includes(origin.protocol) &&
    (origin.protocol === 'https:' || loopback) &&
    origin.pathname === '/' &&
    !origin.username &&
    !origin.password &&
    !origin.search &&
    !origin.hash
  );
}

function validateHostedAuthSettings(settings: HostedAuthSettings): void {
  let origin: URL;
  try {
    origin = new URL(settings.origin);
  } catch {
    throw new Error('Hosted Cloud requires a canonical public HTTPS URL.');
  }
  if (!validHostedOrigin(origin)) {
    throw new Error('Hosted Cloud requires a public HTTPS origin (loopback HTTP only for tests).');
  }

  if (settings.secret.length < 32) {
    throw new Error('Hosted Cloud requires a strong, separately configured signing secret.');
  }

  for (const [provider, config] of [
    ['GitHub', settings.github],
    ['Google', settings.google],
  ] as const) {
    if (!config.clientId.trim() || !config.clientSecret.trim()) {
      throw new Error(`Hosted Cloud requires configured ${provider} OAuth credentials.`);
    }
  }
}

/**
 * OAuth 2.1 provider + social identity, reusing Node's built-in SQLite.
 * OAuth client consent and PKCE/CIMD remain owned by Better Auth: no duplicate token engine.
 * A separate HTTP adapter will mount this only when Cloud is explicitly enabled.
 */
export interface HostedAccessGrant {
  ownerId: string;
  clientId: string;
  scopes: string[];
  resource: string;
  issuedAt: number;
}

export function storedStringArray(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string') ? value : [];
  } catch {
    return [];
  }
}

/** Only a browser OAuth callback proves which provider signed this session in. */
function callbackProvider(
  context: { path?: string; params?: Record<string, unknown> } | null | undefined,
): SignInProvider | undefined {
  const id = context?.path === '/callback/:id' ? context.params?.['id'] : undefined;
  return id === 'google' || id === 'github' ? id : undefined;
}

function activeClientGrantEpoch(
  database: DatabaseSync,
  request: HostedAccessGrant,
): string | undefined {
  if (!request.ownerId || !request.clientId || !Number.isSafeInteger(request.issuedAt)) {
    return undefined;
  }
  try {
    if (new HostedAccountStore(database).isSuspended(request.ownerId)) return undefined;
    const revoked = database
      .prepare(
        'SELECT "revokedAt" FROM "cloudClientRevocation" WHERE "userId" = ? AND "clientId" = ?',
      )
      .get(request.ownerId, request.clientId) as { revokedAt?: number } | undefined;
    // JWT iat is second-resolution. Reject the whole revocation second;
    // a re-grant must mint a NEW token in a later second to regain access.
    if (typeof revoked?.revokedAt === 'number' && request.issuedAt <= revoked.revokedAt) {
      return undefined;
    }
    const revision = database
      .prepare(
        'SELECT "revision" FROM "cloudClientConsentRevision" WHERE "userId" = ? AND "clientId" = ?',
      )
      .get(request.ownerId, request.clientId) as { revision: number } | undefined;
    const grants = database
      .prepare(
        'SELECT "id", "scopes", "resources", "createdAt", "updatedAt" FROM "oauthConsent" WHERE "userId" = ? AND "clientId" = ?',
      )
      .all(request.ownerId, request.clientId) as Array<{
      id: string;
      scopes: unknown;
      resources?: unknown;
      createdAt: unknown;
      updatedAt: unknown;
    }>;
    const matching = grants.filter((grant) => {
      const createdAt = typeof grant.createdAt === 'string' ? Date.parse(grant.createdAt) : NaN;
      if (!Number.isFinite(createdAt) || request.issuedAt < Math.floor(createdAt / 1000)) {
        return false;
      }
      const allowedScopes = new Set(storedStringArray(grant.scopes));
      if (!request.scopes.every((scope) => allowedScopes.has(scope))) return false;
      const resources = grant.resources == null ? [] : storedStringArray(grant.resources);
      return resources.length === 0 || resources.includes(request.resource);
    });
    if (!matching.length) return undefined;
    // Bind reusable native consent to this verified OAuth grant generation,
    // not to a bearer token or a stable client ID alone. Refreshing the
    // same scope set does not alter the generation; revoking or replacing
    // consent does. Compare only non-secret database identifiers/metadata.
    const generation = matching
      .map((grant) =>
        JSON.stringify([
          grant.id,
          grant.createdAt,
          grant.updatedAt,
          storedStringArray(grant.scopes).sort(),
          storedStringArray(grant.resources).sort(),
        ]),
      )
      .sort();
    // This is a non-secret equality key, not a password, signature or
    // bearer. Owner/client are separately bound in the native grant store.
    return JSON.stringify([
      'consent-v1',
      request.resource,
      [...new Set(request.scopes)].sort(),
      revoked?.revokedAt ?? null,
      revision?.revision ?? 0,
      generation,
    ]);
  } catch {
    // No implicit permission on missing DB tables, closed database or storage errors.
    return undefined;
  }
}

/** A session lookup needs the cookie and nothing else from the request. */
export function sessionHeaders(req: { headers: { cookie?: string } }): Headers {
  const headers = new Headers();
  const cookie = req.headers.cookie;
  if (cookie) headers.set('cookie', cookie);
  return headers;
}

/** Deleting an account needs a sign-in at most this old. */
export const DELETE_SESSION_MAX_AGE_MS = 10 * 60_000;

/** The verified facts about the current web session. Never contains its token. */
export interface HostedSessionInfo {
  sessionId: string;
  userId: string;
  email: string;
  emailVerified: boolean;
  createdAt: number;
}

export interface HostedAuth {
  readonly origin: string;
  readonly trustedProxyIp?: string;
  readonly options: BetterAuthOptions;
  /** Install the grant-revocation ledger AFTER Better Auth schema migrations. */
  installGrantProtection(): void;
  /** Registered before the Hosted HTTP listener opens; stops live native grants first. */
  setOwnerDeletionHandler(handler: (userId: string) => void | Promise<void>): void;
  /** Deletion on an admin's behalf: the same revocation and erasure as self deletion. */
  deleteAccount(userId: string): Promise<void>;
  /** Called after signature verification on every protected Cloud request. */
  checkAccessGrant(request: HostedAccessGrant): boolean;
  /** Server-derived generation of a currently valid consent, not a JWT claim. */
  resolveAccessGrantEpoch?(request: HostedAccessGrant): string | undefined;
  handler(request: Request): Promise<Response>;
  getSessionUser(headers: Headers): Promise<{ id: string; name: string; email: string } | null>;
  getSessionInfo(headers: Headers): Promise<HostedSessionInfo | null>;
  verifySignedQuery(query: string): Promise<boolean>;
  /** Return only the signed-in user's recognized OAuth clients. */
  listClientConsents(
    headers: Headers,
  ): Promise<Array<{ id: string; clientId: string; name: string; scopes: string[] }>>;
  getClient(
    clientId: string,
    headers: Headers,
  ): Promise<{ name: string; redirectUri?: string } | null>;
}

// Gemini's client document lives on one Google origin and its signing keys on another.
const GEMINI_CLIENT_ORIGIN = 'https://accountlinking.google.com';
const GEMINI_CLIENT_KEYS =
  'https://www.gstatic.com/account-linking/.well-known/client-assertion-signature-verification-key.json';

/**
 * A client's keys must share its origin, because the server fetches whatever
 * address the document names. This admits exactly one published pair; it does
 * not make either origin trusted for redirects or cross-site requests.
 */
function isCrossOriginJwksUriAllowed(input: { clientId: string; jwksUri: string }): boolean {
  return (
    input.jwksUri === GEMINI_CLIENT_KEYS && new URL(input.clientId).origin === GEMINI_CLIENT_ORIGIN
  );
}

export function createHostedAuth(
  settings: HostedAuthSettings,
): HostedAuth & { ready(): Promise<void> } {
  validateHostedAuthSettings(settings);
  const trustedProxyIp = parseTrustedProxyIp(settings.trustedProxyIp);
  let revokeOwnerSessions: ((userId: string) => void | Promise<void>) | undefined;
  const accounts = new HostedAccountStore(settings.database);
  const deletionUnavailable = (message: string) => new APIError('SERVICE_UNAVAILABLE', { message });
  // Both deletion paths: nothing is removed unless editors and records can be.
  const revokeBeforeDeletion = async (userId: string) => {
    if (!revokeOwnerSessions) {
      throw deletionUnavailable('Account deletion is not available on this server.');
    }
    const trigger = settings.database
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = 'hostedOwnerErasure'",
      )
      .get();
    if (!trigger) throw deletionUnavailable('Account deletion protection is unavailable.');
    await revokeOwnerSessions(userId);
  };
  const provider = betterAuth({
    baseURL: settings.origin,
    secret: settings.secret,
    database: settings.database,
    disabledPaths: ['/token'],
    onAPIError: { errorURL: `${settings.origin}/sign-in-error` },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            if (accounts.isSuspended(session.userId)) {
              throw new APIError('FORBIDDEN', {
                code: 'ACCOUNT_SUSPENDED',
                message: 'This account is suspended.',
              });
            }
          },
          after: async (session, context) => {
            accounts.recordSignIn(session.id, session.userId, callbackProvider(context));
          },
        },
      },
    },
    user: {
      deleteUser: {
        enabled: true,
        beforeDelete: async (user, request) => {
          // The provider owns recent-session authentication and deletion. This
          // extra owner-specific gate forbids programmatic unbound deletion.
          if (
            !request ||
            request.headers.get('origin') !== settings.origin ||
            request.headers.get('x-easyeda-confirm-delete') !== 'DELETE MY CLOUD ACCOUNT'
          ) {
            throw new APIError('FORBIDDEN', { message: 'Delete from your Cloud workspace.' });
          }
          const verified = await provider.api.getSession({ headers: request.headers });
          if (verified?.user.id !== user.id) {
            throw new APIError('UNAUTHORIZED', { message: 'Sign in to delete your account.' });
          }
          const createdAt = new Date(verified.session.createdAt).getTime();
          const age = Date.now() - createdAt;
          if (!Number.isFinite(age) || age < 0 || age > DELETE_SESSION_MAX_AGE_MS) {
            throw new APIError('FORBIDDEN', {
              message: 'Sign out and sign in again before deleting your account.',
            });
          }
          await revokeBeforeDeletion(user.id);
        },
      },
    },
    socialProviders: {
      github: settings.github,
      google: settings.google,
    },
    plugins: [
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        loginPage: '/sign-in',
        consentPage: '/consent',
        resource: `${settings.origin}/mcp`,
        scopes: [
          'openid',
          'profile',
          'email',
          'offline_access',
          'easyeda.read',
          'easyeda.write',
          'easyeda.export',
          'easyeda.project_admin',
        ],
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: 'mcp-2026-07-28',
        isCrossOriginJwksUriAllowed,
      }),
    ],
  });
  // A suspended account has no web session, even while its cookie still exists.
  const activeSession = async (headers: Headers) => {
    const result = await provider.api.getSession({ headers });
    return result?.user && !accounts.isSuspended(result.user.id) ? result : null;
  };
  return {
    origin: settings.origin,
    trustedProxyIp,
    options: provider.options,
    // The OAuth plugin performs asynchronous initialization (including any
    // resource seeding). Await it after schema migrations so shutdown cannot
    // close the database while the provider is still initializing.
    async ready() {
      await provider.$context;
    },
    setOwnerDeletionHandler(handler) {
      revokeOwnerSessions = handler;
    },
    installGrantProtection() {
      installAccountSchema(settings.database);
      // A SQLite trigger survives process restarts and catches Better Auth's
      // own consent deletion, not only our browser's Revoke button.
      settings.database.exec(`
        CREATE TABLE IF NOT EXISTS "cloudClientRevocation" (
          "userId" TEXT NOT NULL,
          "clientId" TEXT NOT NULL,
          "revokedAt" INTEGER NOT NULL,
          PRIMARY KEY ("userId", "clientId")
        );
        CREATE TABLE IF NOT EXISTS "cloudClientConsentRevision" (
          "userId" TEXT NOT NULL, "clientId" TEXT NOT NULL,
          "revision" INTEGER NOT NULL,
          PRIMARY KEY ("userId", "clientId")
        );
        CREATE TRIGGER IF NOT EXISTS "cloudConsentRevisionInserted"
        AFTER INSERT ON "oauthConsent" WHEN NEW."userId" IS NOT NULL
        BEGIN
          INSERT INTO "cloudClientConsentRevision" VALUES (NEW."userId", NEW."clientId", 1)
          ON CONFLICT ("userId", "clientId") DO UPDATE SET "revision" = "revision" + 1;
        END;
        CREATE TRIGGER IF NOT EXISTS "cloudConsentRevisionUpdated"
        AFTER UPDATE ON "oauthConsent" WHEN OLD."userId" IS NOT NULL
        BEGIN
          INSERT INTO "cloudClientConsentRevision" VALUES (OLD."userId", OLD."clientId", 1)
          ON CONFLICT ("userId", "clientId") DO UPDATE SET "revision" = "revision" + 1;
        END;
        CREATE TRIGGER IF NOT EXISTS "cloudConsentRevisionMoved"
        AFTER UPDATE ON "oauthConsent"
        WHEN NEW."userId" IS NOT NULL AND
          (NEW."userId" IS NOT OLD."userId" OR NEW."clientId" IS NOT OLD."clientId")
        BEGIN
          INSERT INTO "cloudClientConsentRevision" VALUES (NEW."userId", NEW."clientId", 1)
          ON CONFLICT ("userId", "clientId") DO UPDATE SET "revision" = "revision" + 1;
        END;
        CREATE TRIGGER IF NOT EXISTS "cloudConsentRevisionDeleted"
        AFTER DELETE ON "oauthConsent" WHEN OLD."userId" IS NOT NULL
        BEGIN
          INSERT INTO "cloudClientConsentRevision" VALUES (OLD."userId", OLD."clientId", 1)
          ON CONFLICT ("userId", "clientId") DO UPDATE SET "revision" = "revision" + 1;
        END;
        CREATE TRIGGER IF NOT EXISTS "cloudConsentRemoved"
        AFTER DELETE ON "oauthConsent"
        WHEN OLD."userId" IS NOT NULL
        BEGIN
          INSERT INTO "cloudClientRevocation" ("userId", "clientId", "revokedAt")
          VALUES (OLD."userId", OLD."clientId", CAST(strftime('%s', 'now') AS INTEGER))
          ON CONFLICT ("userId", "clientId") DO UPDATE
          SET "revokedAt" = MAX("revokedAt", excluded."revokedAt");
        END;
      `);
    },
    async deleteAccount(userId) {
      await revokeBeforeDeletion(userId);
      const context = await provider.$context;
      await context.internalAdapter.deleteUser(userId);
    },
    checkAccessGrant: (request) => Boolean(activeClientGrantEpoch(settings.database, request)),
    resolveAccessGrantEpoch: (request) => activeClientGrantEpoch(settings.database, request),
    handler: provider.handler,
    async getSessionUser(headers) {
      const result = await activeSession(headers);
      return result
        ? { id: result.user.id, name: result.user.name, email: result.user.email }
        : null;
    },
    async getSessionInfo(headers) {
      const result = await activeSession(headers);
      return result
        ? {
            sessionId: result.session.id,
            userId: result.user.id,
            email: result.user.email,
            emailVerified: result.user.emailVerified,
            createdAt: new Date(result.session.createdAt).getTime(),
          }
        : null;
    },
    async verifySignedQuery(query) {
      if (!query || query.length > 8192) return false;
      return verifyOAuthQueryParams(query, settings.secret);
    },
    async listClientConsents(headers) {
      const consents = await provider.api.getOAuthConsents({ headers });
      return Promise.all(
        consents.map(async (consent) => {
          let name = 'Unrecognized MCP client';
          try {
            const client = await provider.api.getOAuthClientPublic({
              query: { client_id: consent.clientId },
              headers,
            });
            if (client?.client_name) name = client.client_name;
          } catch {
            // An unavailable client must not prevent the owner from revoking its consent.
          }
          return { id: consent.id, clientId: consent.clientId, name, scopes: consent.scopes };
        }),
      );
    },
    async getClient(clientId, headers) {
      try {
        const client = await provider.api.getOAuthClientPublic({
          query: { client_id: clientId },
          headers,
        });
        if (!client) return null;
        return {
          name: client.client_name || client.client_id,
          redirectUri: client.redirect_uris?.[0],
        };
      } catch {
        return null;
      }
    },
  };
}
