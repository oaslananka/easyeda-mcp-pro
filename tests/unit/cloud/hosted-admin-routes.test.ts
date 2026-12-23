import { afterEach, describe, expect, it } from 'vitest';
import { parseAdminEmails } from '../../../src/cloud/admin-access.js';
import { seedAccount, seedGrant, type SeedOptions } from './support/hosted-fixture.js';
import { ADMIN_EMAIL, startHostedServer } from './support/hosted-server.js';

type Server = Awaited<ReturnType<typeof startHostedServer>>;
let server: Server | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function start(owner: SeedOptions = {}, adminEmails?: string[]) {
  server = await startHostedServer(adminEmails);
  const cookie = seedAccount(server.db, 'owner', { email: ADMIN_EMAIL, ...owner });
  return { server, cookie };
}

function get(path: string, cookie?: string) {
  return fetch(server!.origin + path, { headers: cookie ? { cookie } : {} });
}

async function read<T = Record<string, any>>(path: string, cookie: string): Promise<T> {
  const response = await get('/cloud/api/admin' + path, cookie);
  expect(response.status, path).toBe(200);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return (await response.json()) as T;
}

/** A target account with a grant, an editor and tool calls. */
function seedTarget(target: Server) {
  const cookie = seedAccount(target.db, 'u1', { name: 'Target User' });
  seedGrant(target.db, 'u1');
  target.devices.issue('u1', 'sess_u1', '1.30.3', 'device-public-key-u1');
  for (let call = 0; call < 3; call += 1) target.usage.recordMcpCall('u1', true);
  return cookie;
}

const adminPaths = ['/overview', '/accounts', '/accounts/u1'].map(
  (path) => '/cloud/api/admin' + path,
);

/** Hidden means indistinguishable from a path that was never mounted. */
async function expectHidden(cookie?: string) {
  const unknown = (await get('/cloud/api/no-such-route', cookie)).status;
  expect(unknown).not.toBe(200);
  for (const path of adminPaths) {
    const response = await get(path, cookie);
    expect(response.status, path).toBe(unknown);
    expect(await response.text(), path).not.toContain('"accounts"');
  }
}

describe('Hosted admin identity', () => {
  it('reads a comma separated, case-insensitive address list', () => {
    expect(parseAdminEmails(' Owner@Example.test, ,b@example.test ')).toEqual(
      new Set(['owner@example.test', 'b@example.test']),
    );
    expect(parseAdminEmails(undefined).size).toBe(0);
    expect(parseAdminEmails(' , ').size).toBe(0);
  });

  it('answers the owner who signed in with Google', async () => {
    const { server, cookie } = await start();
    seedTarget(server);
    for (const path of adminPaths) expect((await get(path, cookie)).status, path).toBe(200);
  });

  it('hides admin routes from anonymous and ordinary visitors', async () => {
    const { server } = await start();
    const ordinary = seedTarget(server);
    await expectHidden();
    await expectHidden(ordinary);
  });

  it.each([
    ['a GitHub session with the admin email', { provider: 'github' as const }],
    ['a session without a recorded provider', { provider: null }],
    ['an unverified admin email', { verified: false }],
  ])('hides admin routes from %s', async (_who, options) => {
    const { server, cookie } = await start(options);
    seedTarget(server);
    await expectHidden(cookie);
  });

  it('hides admin routes from a suspended admin', async () => {
    const { server, cookie } = await start();
    seedTarget(server);
    server.db
      .prepare('UPDATE "hostedAccountStatus" SET "suspendedAt" = 1 WHERE "userId" = ?')
      .run('owner');
    await expectHidden(cookie);
  });

  it('has no admin when the address list is empty', async () => {
    const { server, cookie } = await start({}, []);
    seedTarget(server);
    await expectHidden(cookie);
  });
});

describe('Hosted admin page', () => {
  it('renders the Admin section for the owner only', async () => {
    const { server, cookie } = await start();
    const ordinary = seedTarget(server);
    for (const path of ['/cloud', '/']) {
      const html = await (await get(path, cookie)).text();
      expect(html).toContain('Service owner');
      expect(html).toContain('href="#admin-title"');
      expect(html).toContain('data-workspace-view="admin-title"');
      expect(html).toContain('/assets/easyeda-cloud-admin.js?v=');
      const other = await (await get(path, ordinary)).text();
      expect(other).not.toContain('admin-title');
      expect(other).not.toContain('easyeda-cloud-admin.js');
    }
    const script = await get('/assets/easyeda-cloud-admin.js');
    expect(script.status).toBe(200);
    expect(script.headers.get('content-type')).toContain('javascript');
  });

  it('marks an admin account as protected', async () => {
    const { server, cookie } = await start();
    seedTarget(server);
    expect(await read('/accounts/owner', cookie)).toMatchObject({ protected: true });
    expect(await read('/accounts/u1', cookie)).toMatchObject({ protected: false });
  });
});

describe('Hosted admin directory', () => {
  it('reports totals and one row per account', async () => {
    const { server, cookie } = await start();
    seedTarget(server);
    expect(await read('/overview', cookie)).toEqual({
      totals: { accounts: 2, editors: 1, callsThisMonth: 3, suspended: 0 },
      actions: [],
    });
    const list = await read('/accounts', cookie);
    expect(list).toMatchObject({ page: 1, pageSize: 25, total: 2 });
    expect(list.accounts.find((row: any) => row.id === 'u1')).toEqual({
      id: 'u1',
      name: 'Target User',
      email: 'u1@example.test',
      suspended: false,
      editors: 1,
      apps: 1,
      calls: 3,
      lastSignInAt: expect.any(String),
      createdAt: expect.any(String),
    });
  });

  it('searches literally and pages by 25', async () => {
    const { server, cookie } = await start();
    seedAccount(server.db, 'percent', { name: '100% sure' });
    seedAccount(server.db, 'under_score');
    for (let index = 0; index < 27; index += 1) seedAccount(server.db, `filler${index}`);
    const ids = async (query: string) =>
      (await read('/accounts' + query, cookie)).accounts.map((row: any) => row.id);
    expect(await ids('?search=%25')).toEqual(['percent']);
    expect(await ids('?search=_')).toEqual(['under_score']);
    expect(await ids('?search=%5C')).toEqual([]);
    expect(await ids('?search=filler26')).toEqual(['filler26']);
    const second = await read('/accounts?page=2', cookie);
    expect(second).toMatchObject({ page: 2, pageSize: 25, total: 30 });
    expect(second.accounts).toHaveLength(5);
    for (const page of ['0', '-1', 'abc', '1.5'])
      expect(await read('/accounts?page=' + page, cookie)).toMatchObject({ page: 1 });
  });

  it('shows one account without any secret', async () => {
    const { server, cookie } = await start();
    const targetCookie = seedTarget(server);
    const detail = await read('/accounts/u1', cookie);
    expect(detail).toMatchObject({
      id: 'u1',
      suspendedReason: null,
      emailVerified: true,
      providers: ['google'],
      sessions: [{ provider: 'google', ipAddress: null, userAgent: null }],
      clients: [{ clientId: 'client-a', name: 'client-a', scopes: ['easyeda.read'] }],
      editors: [{ sessionId: 'sess_u1', extensionVersion: '1.30.3', connected: false }],
      // Lifetime counts native relay outcomes; this target only made MCP calls.
      usage: { lifetime: { total: 0 }, monthly: { total: 3 } },
    });
    expect(detail.editors[0].deviceId).toEqual(expect.any(String));
    const body = JSON.stringify(detail);
    const hash = server.db
      .prepare('SELECT "credentialHash" FROM "hostedDeviceResume" WHERE "userId" = ?')
      .get('u1') as { credentialHash: string };
    for (const secretValue of [
      targetCookie,
      'test-u1',
      'refresh-u1',
      'access-u1',
      'device-public-key-u1',
      hash.credentialHash,
      'credentialHash',
      'accessToken',
      'publicKey',
    ])
      expect(body).not.toContain(secretValue);
  });

  it('lists only sessions that are still valid', async () => {
    const { server, cookie } = await start();
    seedTarget(server);
    server.db
      .prepare('UPDATE "session" SET "expiresAt" = ? WHERE "userId" = ?')
      .run(new Date(Date.now() - 1000).toISOString(), 'u1');
    expect((await read('/accounts/u1', cookie)).sessions).toEqual([]);
  });

  it('takes the last sign-in from a session when none was recorded', async () => {
    const { server, cookie } = await start();
    seedTarget(server);
    server.db.prepare('DELETE FROM "hostedAccountStatus" WHERE "userId" = ?').run('u1');
    const session = server.db
      .prepare('SELECT "createdAt" FROM "session" WHERE "userId" = ?')
      .get('u1') as { createdAt: string };
    expect((await read('/accounts/u1', cookie)).lastSignInAt).toBe(session.createdAt);
    server.db.prepare('DELETE FROM "session" WHERE "userId" = ?').run('u1');
    expect((await read('/accounts/u1', cookie)).lastSignInAt).toBeNull();
  });

  it('answers 404 for an unknown account', async () => {
    const { cookie } = await start();
    const response = await get('/cloud/api/admin/accounts/nobody', cookie);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });
});
