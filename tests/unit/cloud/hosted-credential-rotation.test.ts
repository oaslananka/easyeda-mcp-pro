import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { testUtils } from 'better-auth/plugins';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { describe, expect, it } from 'vitest';
import { createHostedAuth, type HostedAuth } from '../../../src/cloud/hosted-auth.js';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';
import { HostedUsageStore } from '../../../src/cloud/usage.js';

const origin = 'http://127.0.0.1:3997';
const redirectUri = 'http://127.0.0.1/callback';
const resource = origin + '/mcp';
const scopes = 'easyeda.read easyeda.write offline_access';

async function open(database: DatabaseSync, secret: string) {
  const auth = createHostedAuth({
    origin,
    database,
    secret,
    github: { clientId: 'fixture-gh', clientSecret: 'fixture-only' },
    google: { clientId: 'fixture-google', clientSecret: 'fixture-only' },
  });
  await (await getMigrations(auth.options)).runMigrations();
  await auth.ready();
  auth.installGrantProtection();
  return auth;
}

async function fixture(database: DatabaseSync, secret: string) {
  return (await betterAuth({ baseURL: origin, secret, database, plugins: [testUtils()] }).$context)
    .test;
}

async function request(
  auth: HostedAuth,
  path: string,
  headers?: Headers,
  body?: Record<string, unknown> | URLSearchParams,
) {
  const h = new Headers(headers);
  const form = body instanceof URLSearchParams;
  if (body !== undefined) {
    h.set('origin', origin);
    h.set('content-type', form ? 'application/x-www-form-urlencoded' : 'application/json');
  }
  return auth.handler(
    new Request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: h,
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    }),
  );
}

async function register(auth: HostedAuth, headers: Headers) {
  const response = await request(auth, '/api/auth/oauth2/create-client', headers, {
    client_name: 'Rotation fixture',
    redirect_uris: [redirectUri],
    token_endpoint_auth_method: 'none',
    application_type: 'native',
    scope: scopes,
  });
  expect(response.status).toBe(201);
  const { client_id } = (await response.json()) as { client_id: string };
  expect(client_id).toBeTruthy();
  return client_id;
}

async function redirect(response: Response) {
  if (response.status === 302) {
    return new URL(response.headers.get('location')!, origin);
  }
  expect(response.status).toBe(200);
  return new URL(((await response.json()) as { url: string }).url, origin);
}

async function authorize(auth: HostedAuth, headers: Headers, clientId: string) {
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: scopes,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    state: randomBytes(8).toString('hex'),
    resource,
  });
  let callback = await redirect(
    await request(auth, '/api/auth/oauth2/authorize?' + query, headers),
  );
  if (callback.pathname === '/consent') {
    callback = await redirect(
      await request(auth, '/api/auth/oauth2/consent', headers, {
        accept: true,
        oauth_query: callback.search.slice(1),
      }),
    );
  }
  expect(callback.pathname).toBe('/callback');
  expect(callback.searchParams.get('state')).toBe(query.get('state'));
  const code = callback.searchParams.get('code');
  expect(code).toBeTruthy();
  return new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code: code!,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    resource,
  });
}

async function issue(auth: HostedAuth, headers: Headers, clientId: string) {
  const response = await request(
    auth,
    '/api/auth/oauth2/token',
    undefined,
    await authorize(auth, headers, clientId),
  );
  expect(response.status).toBe(200);
  const tokens = (await response.json()) as { access_token: string; refresh_token: string };
  expect(tokens.access_token).toBeTruthy();
  expect(tokens.refresh_token).toBeTruthy();
  return tokens;
}

async function jwks(auth: HostedAuth) {
  const response = await request(auth, '/api/auth/jwks');
  expect(response.status).toBe(200);
  return (await response.json()) as JSONWebKeySet;
}

async function verify(keys: JSONWebKeySet, token: string) {
  return jwtVerify(token, createLocalJWKSet(keys), {
    issuer: origin + '/api/auth',
    audience: resource,
  });
}

function counts(database: DatabaseSync) {
  const count = (table: string) =>
    (database.prepare('SELECT COUNT(*) AS n FROM "' + table + '"').get() as { n: number }).n;
  return {
    users: count('user'),
    clients: count('oauthClient'),
    accounts: count('account'),
    consents: count('oauthConsent'),
    refreshTokens: count('oauthRefreshToken'),
  };
}

/** Fixture-only incident rehearsal, never an operational migration. */
function resetFixtureAuthentication(database: DatabaseSync) {
  database.exec('BEGIN IMMEDIATE');
  try {
    database.exec(`
      DELETE FROM "oauthAccessToken";
      DELETE FROM "oauthRefreshToken";
      DELETE FROM "oauthConsent";
      DELETE FROM "verification";
      DELETE FROM "session";
      DELETE FROM "jwks";
      DELETE FROM "hostedDeviceResume";
    `);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

describe('Hosted credential incident recovery (in-memory synthetic identities)', () => {
  it('refreshes a valid access token without changing its native consent generation or browser login', async () => {
    const database = new DatabaseSync(':memory:');
    const secret = randomBytes(32).toString('hex');
    try {
      const auth = await open(database, secret);
      const f = await fixture(database, secret);
      const owner = await f.saveUser(
        f.createUser({ email: 'refresh@test.invalid', name: 'Refresh fixture' }),
      );
      const headers = await f.getAuthHeaders({ userId: owner.id });
      const clientId = await register(auth, headers);
      const initial = await issue(auth, headers, clientId);
      const initialClaims = (await verify(await jwks(auth), initial.access_token)).payload;
      const grant = {
        ownerId: owner.id,
        clientId,
        resource,
        scopes: scopes.split(' '),
        issuedAt: initialClaims.iat!,
      };
      const epoch = auth.resolveAccessGrantEpoch!(grant);
      expect(epoch).toMatch(/^\["consent-v1",/);
      const store = new HostedDeviceResumeStore(database);
      store.issue(owner.id, 'refresh-fixture-session', 'candidate');
      const design = { projectId: 'fixture-project', documentId: 'fixture-document' };
      expect(store.selectDesign(owner.id, 'refresh-fixture-session', design)).toBe(true);
      const consent = { ...design, clientId, consentEpoch: epoch!, riskLevel: 'write' as const };
      expect(store.allowRoutineConsent(owner.id, 'refresh-fixture-session', consent)).toBe(true);

      // Recreate the real provider on the same database and signing configuration.
      const restarted = await open(database, secret);
      expect((await restarted.getSessionUser(headers))?.id).toBe(owner.id);
      const response = await request(
        restarted,
        '/api/auth/oauth2/token',
        undefined,
        new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          refresh_token: initial.refresh_token,
          resource,
        }),
      );
      expect(response.status).toBe(200);
      const refreshed = (await response.json()) as { access_token: string; refresh_token: string };
      const claims = (await verify(await jwks(restarted), refreshed.access_token)).payload;
      expect(claims).toMatchObject({ sub: owner.id, azp: clientId });
      expect(restarted.resolveAccessGrantEpoch!({ ...grant, issuedAt: claims.iat! })).toBe(epoch);
      expect(store.hasRoutineConsent(owner.id, 'refresh-fixture-session', consent)).toBe(true);
      expect((await restarted.getSessionUser(headers))?.id).toBe(owner.id);
    } finally {
      database.close();
    }
  });

  it('keeps refreshed routine consent isolated by owner, client, scope and risk; revocation fails closed', async () => {
    const database = new DatabaseSync(':memory:');
    const secret = randomBytes(32).toString('hex');
    try {
      const auth = await open(database, secret);
      const f = await fixture(database, secret);
      const owner = await f.saveUser(
        f.createUser({ email: 'owner-boundary@test.invalid', name: 'Owner fixture' }),
      );
      const other = await f.saveUser(
        f.createUser({ email: 'other-boundary@test.invalid', name: 'Other fixture' }),
      );
      const ownerHeaders = await f.getAuthHeaders({ userId: owner.id });
      const otherHeaders = await f.getAuthHeaders({ userId: other.id });
      const ownerClient = await register(auth, ownerHeaders);
      const secondClient = await register(auth, ownerHeaders);
      const otherClient = await register(auth, otherHeaders);
      const ownerToken = await issue(auth, ownerHeaders, ownerClient);
      const secondToken = await issue(auth, ownerHeaders, secondClient);
      const otherToken = await issue(auth, otherHeaders, otherClient);
      const keys = await jwks(auth);
      const ownerClaims = (await verify(keys, ownerToken.access_token)).payload;
      const secondClaims = (await verify(keys, secondToken.access_token)).payload;
      const otherClaims = (await verify(keys, otherToken.access_token)).payload;
      expect(ownerClaims).toMatchObject({ sub: owner.id, azp: ownerClient });
      expect(secondClaims).toMatchObject({ sub: owner.id, azp: secondClient });
      expect(otherClaims).toMatchObject({ sub: other.id, azp: otherClient });

      const grant = {
        ownerId: owner.id,
        clientId: ownerClient,
        resource,
        scopes: scopes.split(' '),
        issuedAt: ownerClaims.iat!,
      };
      const ownerEpoch = auth.resolveAccessGrantEpoch!(grant);
      expect(ownerEpoch).toMatch(/^\["consent-v1",/);
      const device = new HostedDeviceResumeStore(database);
      device.issue(owner.id, 'owner-boundary-session', '1.26.4');
      const design = { projectId: 'fixture-project', documentId: 'fixture-page' };
      expect(device.selectDesign(owner.id, 'owner-boundary-session', design)).toBe(true);
      const writeConsent = {
        ...design,
        clientId: ownerClient,
        consentEpoch: ownerEpoch!,
        riskLevel: 'write' as const,
      };
      expect(device.allowRoutineConsent(owner.id, 'owner-boundary-session', writeConsent)).toBe(
        true,
      );
      expect(device.hasRoutineConsent(owner.id, 'owner-boundary-session', writeConsent)).toBe(true);
      expect(
        device.hasRoutineConsent(owner.id, 'owner-boundary-session', {
          ...writeConsent,
          clientId: secondClient,
        }),
      ).toBe(false);
      expect(
        device.hasRoutineConsent(owner.id, 'owner-boundary-session', {
          ...writeConsent,
          riskLevel: 'export',
        }),
      ).toBe(false);
      expect(device.hasRoutineConsent(other.id, 'owner-boundary-session', writeConsent)).toBe(
        false,
      );
      expect(auth.checkAccessGrant({ ...grant, scopes: ['easyeda.project_admin'] })).toBe(false);
      expect(auth.checkAccessGrant({ ...grant, ownerId: other.id })).toBe(false);

      // Real Better Auth refresh grant exchange across server restart, using
      // distinct fixture users/clients. No production tokens or accounts.
      const restarted = await open(database, secret);
      const refreshResponse = await request(
        restarted,
        '/api/auth/oauth2/token',
        undefined,
        new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: ownerClient,
          refresh_token: ownerToken.refresh_token,
          resource,
        }),
      );
      expect(refreshResponse.status).toBe(200);
      const refreshed = (await refreshResponse.json()) as { access_token: string };
      const refreshedClaims = (await verify(await jwks(restarted), refreshed.access_token)).payload;
      expect(refreshedClaims).toMatchObject({ sub: owner.id, azp: ownerClient });
      expect(restarted.checkAccessGrant({ ...grant, issuedAt: refreshedClaims.iat! })).toBe(true);
      expect(restarted.resolveAccessGrantEpoch!({ ...grant, issuedAt: refreshedClaims.iat! })).toBe(
        ownerEpoch,
      );
      expect(device.hasRoutineConsent(owner.id, 'owner-boundary-session', writeConsent)).toBe(true);

      // Consent removal changes the server-side grant generation even if a
      // previously minted JWT is cryptographically valid.
      expect(
        database
          .prepare('DELETE FROM "oauthConsent" WHERE "userId" = ? AND "clientId" = ?')
          .run(owner.id, ownerClient).changes,
      ).toBeGreaterThan(0);
      expect(restarted.checkAccessGrant(grant)).toBe(false);
      expect(restarted.checkAccessGrant({ ...grant, issuedAt: refreshedClaims.iat! })).toBe(false);
      expect(restarted.resolveAccessGrantEpoch!(grant)).toBeUndefined();

      // A different valid client and a different user's grant survive the
      // owner's explicit revocation, with no cross-account access.
      expect(
        restarted.checkAccessGrant({
          ...grant,
          clientId: secondClient,
          issuedAt: secondClaims.iat!,
        }),
      ).toBe(true);
      expect(
        restarted.checkAccessGrant({
          ...grant,
          ownerId: other.id,
          clientId: otherClient,
          issuedAt: otherClaims.iat!,
        }),
      ).toBe(true);
      expect((await restarted.getSessionUser(ownerHeaders))?.id).toBe(owner.id);
      expect((await restarted.getSessionUser(otherHeaders))?.id).toBe(other.id);
    } finally {
      database.close();
    }
  });

  it('requires key retirement and fresh consent, rather than assuming a secret-only change revokes existing authority', async () => {
    const database = new DatabaseSync(':memory:');
    const previousSecret = randomBytes(32).toString('hex');
    const nextSecret = randomBytes(32).toString('hex');
    try {
      const before = await open(database, previousSecret);
      const authFixture = await fixture(database, previousSecret);
      const owner = await authFixture.saveUser(
        authFixture.createUser({ email: 'owner@test.invalid', name: 'Owner fixture' }),
      );
      const other = await authFixture.saveUser(
        authFixture.createUser({ email: 'other@test.invalid', name: 'Other fixture' }),
      );
      const headers = await authFixture.getAuthHeaders({ userId: owner.id });
      const otherHeaders = await authFixture.getAuthHeaders({ userId: other.id });
      const clientId = await register(before, headers);
      const otherClientId = await register(before, otherHeaders);
      const oldTokens = await issue(before, headers, clientId);
      const otherTokens = await issue(before, otherHeaders, otherClientId);
      const oldKeys = await jwks(before);
      expect((await verify(oldKeys, oldTokens.access_token)).payload.sub).toBe(owner.id);
      expect((await verify(oldKeys, otherTokens.access_token)).payload.sub).toBe(other.id);
      expect((await before.getSessionUser(headers))?.id).toBe(owner.id);
      expect((await before.getSessionUser(otherHeaders))?.id).toBe(other.id);
      const unusedCode = await authorize(before, headers, clientId);
      const device = new HostedDeviceResumeStore(database).issue(
        owner.id,
        'fixture-old-device',
        '1.26.0',
      );
      const usage = new HostedUsageStore(database);
      database
        .prepare(
          'INSERT INTO hosted_mcp_usage(user_id,total,succeeded,failed,last_call_at) VALUES(?,?,?,?,?)',
        )
        .run(owner.id, 5, 4, 1, new Date().toISOString());
      const baseline = counts(database);
      expect(baseline.consents).toBe(2);
      expect(baseline.refreshTokens).toBeGreaterThanOrEqual(2);
      const usageBaseline = usage.totals(owner.id);

      // A configuration-only secret change does not retire previously issued JWTs.
      const secretOnly = await open(database, nextSecret);
      expect(await secretOnly.getSessionUser(headers)).toBeNull();
      expect((await verify(await jwks(secretOnly), oldTokens.access_token)).payload.sub).toBe(
        owner.id,
      );

      // In the fixture, all auth instances are idle. An actual incident reset
      // needs an approved offline, single-writer migration and verified backup.
      resetFixtureAuthentication(database);
      const after = await open(database, nextSecret);
      const keys = await jwks(after);
      await expect(verify(keys, oldTokens.access_token)).rejects.toThrow();
      await expect(verify(keys, otherTokens.access_token)).rejects.toThrow();
      expect(await after.getSessionUser(headers)).toBeNull();
      expect(await after.getSessionUser(otherHeaders)).toBeNull();
      expect(
        new HostedDeviceResumeStore(database).redeem(device, 'fixture-new-device', '1.26.0'),
      ).toBeUndefined();
      expect(counts(database)).toEqual({
        ...baseline,
        consents: 0,
        refreshTokens: 0,
      });
      expect(new HostedUsageStore(database).totals(owner.id)).toEqual(usageBaseline);
      const staleRefresh = await request(
        after,
        '/api/auth/oauth2/token',
        undefined,
        new URLSearchParams({
          grant_type: 'refresh_token',
          client_id: clientId,
          refresh_token: oldTokens.refresh_token,
          resource,
        }),
      );
      expect(staleRefresh.status).toBe(400);
      const staleCode = await request(after, '/api/auth/oauth2/token', undefined, unusedCode);
      expect(staleCode.status).toBe(400);
      expect(
        after.checkAccessGrant({
          ownerId: other.id,
          clientId: otherClientId,
          scopes: ['easyeda.read'],
          resource,
          issuedAt: Math.floor(Date.now() / 1000),
        }),
      ).toBe(false);

      // The revocation ledger rejects tokens minted in the revocation second.
      await delay(1100);
      const freshFixture = await fixture(database, nextSecret);
      const freshHeaders = await freshFixture.getAuthHeaders({ userId: owner.id });
      const fresh = await issue(after, freshHeaders, clientId);
      const { payload } = await verify(await jwks(after), fresh.access_token);
      expect(payload).toMatchObject({ sub: owner.id, azp: clientId });
      expect(
        after.checkAccessGrant({
          ownerId: owner.id,
          clientId,
          scopes: ['easyeda.read'],
          resource,
          issuedAt: payload.iat!,
        }),
      ).toBe(true);
      expect(database.prepare('PRAGMA integrity_check').get()).toMatchObject({
        integrity_check: 'ok',
      });
      expect(database.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally {
      database.close();
    }
  }, 20_000);
});
