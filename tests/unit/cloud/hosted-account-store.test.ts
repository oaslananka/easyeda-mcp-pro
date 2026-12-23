import { afterEach, describe, expect, it, vi } from 'vitest';
import { installHostedOwnerErasure } from '../../../src/cloud/owner-erasure.js';
import {
  count,
  insertTokens,
  origin,
  seedAccount,
  seedGrant,
  setupHosted,
} from './support/hosted-fixture.js';

const headers = (cookie: string) => new Headers({ cookie });
const nowSeconds = () => Math.floor(Date.now() / 1000);
const grantFor = (ownerId: string, issuedAt = nowSeconds(), clientId = 'client-a') => ({
  ownerId,
  clientId,
  scopes: ['easyeda.read'],
  resource: origin + '/mcp',
  issuedAt,
});

afterEach(() => vi.unstubAllGlobals());

function seedEditor(db: Awaited<ReturnType<typeof setupHosted>>['db'], userId: string) {
  db.prepare(
    'INSERT INTO "hostedDeviceResume" ("deviceId","userId","sessionId","credentialHash","extensionVersion","lastSeenAt","expiresAt","publicKey") VALUES (?,?,?,?,?,?,?,?)',
  ).run('d-' + userId, userId, 'sess_' + userId, 'h-' + userId, '1.30.3', 1, 1, 'key-' + userId);
  db.prepare(
    'INSERT INTO "hostedSelectedDesign" ("userId","deviceId","projectId","documentId") VALUES (?,?,?,?)',
  ).run(userId, 'd-' + userId, 'p', 'doc');
  db.prepare(
    'INSERT INTO "hostedRoutineConsent" ("userId","clientId","consentEpoch","riskLevel") VALUES (?,?,?,?)',
  ).run(userId, 'client-a', 'epoch', 'write');
}

describe('Hosted account suspension', () => {
  it('blocks every web and MCP path for a suspended account', async () => {
    const { db, auth, accounts } = await setupHosted();
    try {
      const cookie = seedAccount(db, 'u');
      const otherCookie = seedAccount(db, 'other');
      seedGrant(db, 'u');
      seedGrant(db, 'other');
      seedEditor(db, 'u');
      const grant = grantFor('u');
      expect(auth.checkAccessGrant(grant)).toBe(true);

      accounts.suspend('u', 'abuse');

      expect(accounts.isSuspended('u')).toBe(true);
      expect(auth.checkAccessGrant(grant)).toBe(false);
      expect(auth.checkAccessGrant(grantFor('u', nowSeconds() + 5))).toBe(false);
      expect(await auth.getSessionUser(headers(cookie))).toBeNull();
      expect(await auth.getSessionInfo(headers(cookie))).toBeNull();
      for (const table of [
        'session',
        'oauthAccessToken',
        'oauthRefreshToken',
        'hostedSelectedDesign',
        'hostedRoutineConsent',
        'hostedSessionProvider',
      ])
        expect(count(db, table, 'userId', 'u'), table).toBe(0);
      expect(count(db, 'oauthConsent', 'userId', 'u')).toBe(1);
      expect(count(db, 'hostedDeviceResume', 'userId', 'u')).toBe(1);
      expect(auth.checkAccessGrant(grantFor('other'))).toBe(true);
      expect(await auth.getSessionUser(headers(otherCookie))).toMatchObject({ id: 'other' });
    } finally {
      db.close();
    }
  });

  it('refuses a surviving session cookie of a suspended account', async () => {
    const { db, auth, accounts } = await setupHosted();
    try {
      const cookie = seedAccount(db, 'u');
      db.prepare('UPDATE "hostedAccountStatus" SET "suspendedAt" = ? WHERE "userId" = ?').run(
        Date.now(),
        'u',
      );
      expect(await auth.getSessionUser(headers(cookie))).toBeNull();
      expect(await auth.getSessionInfo(headers(cookie))).toBeNull();
      expect(accounts.isSuspended('u')).toBe(true);
    } finally {
      db.close();
    }
  });

  it('does not revive old or interim tokens on restore', async () => {
    const { db, auth, accounts } = await setupHosted();
    try {
      seedAccount(db, 'u');
      seedGrant(db, 'u');
      const old = grantFor('u');
      accounts.suspend('u');
      insertTokens(db, 'u'); // e.g. a code exchanged during the suspension
      accounts.restore('u');
      expect(accounts.isSuspended('u')).toBe(false);
      expect(auth.checkAccessGrant(old)).toBe(false);
      expect(count(db, 'oauthRefreshToken', 'userId', 'u')).toBe(0);
      expect(count(db, 'oauthAccessToken', 'userId', 'u')).toBe(0);
      expect(auth.checkAccessGrant(grantFor('u', nowSeconds() + 5))).toBe(true);
    } finally {
      db.close();
    }
  });

  it('signs out everywhere without suspending or unlinking editors', async () => {
    const { db, auth, accounts } = await setupHosted();
    try {
      const cookie = seedAccount(db, 'u');
      seedGrant(db, 'u');
      seedEditor(db, 'u');
      const old = grantFor('u');
      accounts.signOutEverywhere('u');
      expect(accounts.isSuspended('u')).toBe(false);
      expect(await auth.getSessionUser(headers(cookie))).toBeNull();
      expect(auth.checkAccessGrant(old)).toBe(false);
      expect(count(db, 'oauthRefreshToken', 'userId', 'u')).toBe(0);
      expect(count(db, 'hostedSelectedDesign', 'userId', 'u')).toBe(1);
      expect(count(db, 'hostedDeviceResume', 'userId', 'u')).toBe(1);
    } finally {
      db.close();
    }
  });

  it('removes one AI app and leaves the others', async () => {
    const { db, auth, accounts } = await setupHosted();
    try {
      seedAccount(db, 'u');
      seedGrant(db, 'u', 'client-a');
      seedGrant(db, 'u', 'client-b');
      expect(accounts.revokeClient('u', 'client-a')).toBe(true);
      expect(accounts.revokeClient('u', 'client-a')).toBe(false);
      expect(auth.checkAccessGrant(grantFor('u', nowSeconds(), 'client-a'))).toBe(false);
      expect(auth.checkAccessGrant(grantFor('u', nowSeconds(), 'client-b'))).toBe(true);
      expect(count(db, 'oauthRefreshToken', 'clientId', 'client-a')).toBe(0);
      expect(count(db, 'oauthAccessToken', 'clientId', 'client-a')).toBe(0);
      expect(count(db, 'oauthRefreshToken', 'clientId', 'client-b')).toBe(1);
    } finally {
      db.close();
    }
  });

  it('erases account state on deletion, also over the previous trigger', async () => {
    const { db, accounts } = await setupHosted();
    try {
      seedAccount(db, 'u');
      accounts.suspend('u');
      seedAccount(db, 'v');
      db.exec('DROP TRIGGER "hostedOwnerErasure"');
      db.exec('CREATE TRIGGER "hostedOwnerErasure" AFTER DELETE ON "user" BEGIN SELECT 1; END');
      installHostedOwnerErasure(db);
      db.prepare('DELETE FROM "user" WHERE "id" IN (?, ?)').run('u', 'v');
      for (const id of ['u', 'v']) {
        expect(count(db, 'hostedAccountStatus', 'userId', id)).toBe(0);
        expect(count(db, 'hostedSessionProvider', 'userId', id)).toBe(0);
      }
    } finally {
      db.close();
    }
  });
});

describe('Hosted sign-in provider', () => {
  function stubGoogle(email: string) {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const idToken = `${part({ alg: 'RS256' })}.${part({
      sub: 'google-1',
      email,
      email_verified: true,
      name: 'Owner',
      iss: 'https://accounts.google.com',
      aud: 'fixture-id',
      exp: nowSeconds() + 600,
    })}.signature`;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith('https://oauth2.googleapis.com/token'))
        throw new Error('Unexpected provider request: ' + url);
      return new Response(
        JSON.stringify({
          access_token: 'fixture',
          id_token: idToken,
          token_type: 'Bearer',
          expires_in: 600,
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    });
  }

  async function signInWithGoogle(auth: Awaited<ReturnType<typeof setupHosted>>['auth']) {
    const start = await auth.handler(
      new Request(origin + '/api/auth/sign-in/social', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'google', callbackURL: '/cloud' }),
      }),
    );
    const { url } = (await start.json()) as { url: string };
    const state = new URL(url).searchParams.get('state') ?? '';
    const cookie = start.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    return auth.handler(
      new Request(`${origin}/api/auth/callback/google?code=abc&state=${state}`, {
        headers: { cookie },
      }),
    );
  }

  it('records Google for a real callback and refuses a suspended sign-in', async () => {
    const { db, auth, accounts } = await setupHosted();
    try {
      stubGoogle('owner@example.test');
      expect((await signInWithGoogle(auth)).headers.get('location')).toBe('/cloud');
      const session = db.prepare('SELECT "id","userId" FROM "session"').get() as {
        id: string;
        userId: string;
      };
      expect(accounts.sessionProvider(session.id)).toBe('google');
      expect(
        db
          .prepare('SELECT "lastSignInAt" FROM "hostedAccountStatus" WHERE "userId" = ?')
          .get(session.userId),
      ).toMatchObject({ lastSignInAt: expect.any(Number) });

      accounts.suspend(session.userId);
      const refused = await signInWithGoogle(auth);
      expect(refused.status).toBe(302);
      expect(refused.headers.get('location')).toContain('/sign-in-error?error=ACCOUNT_SUSPENDED');
      expect(count(db, 'session', 'userId', session.userId)).toBe(0);
    } finally {
      db.close();
    }
  });
});
