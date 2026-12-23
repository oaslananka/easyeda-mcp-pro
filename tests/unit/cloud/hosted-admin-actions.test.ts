import { afterEach, describe, expect, it, vi } from 'vitest';
import { count, seedAccount, seedGrant } from './support/hosted-fixture.js';
import { ADMIN_EMAIL, startHostedServer } from './support/hosted-server.js';

type Server = Awaited<ReturnType<typeof startHostedServer>>;
let server: Server | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await server?.close();
  server = undefined;
});

const second = 'second@example.test';

async function start(ownerAgeMs = 0) {
  server = await startHostedServer([ADMIN_EMAIL, second]);
  const owner = seedAccount(server.db, 'owner', { email: ADMIN_EMAIL, ageMs: ownerAgeMs });
  seedAccount(server.db, 'second', { email: second });
  const target = seedAccount(server.db, 'u1', { email: 'u1@example.test' });
  seedGrant(server.db, 'u1', 'client-a');
  seedGrant(server.db, 'u1', 'https://client.example.test/meta');
  return { server, owner, target };
}

function post(
  path: string,
  cookie: string,
  body?: unknown,
  requestOrigin: string | null = server!.origin,
) {
  return fetch(server!.origin + '/cloud/api/admin/accounts/' + path, {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'application/json',
      ...(requestOrigin ? { origin: requestOrigin } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
}

async function refused(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ code });
}

async function overview(cookie: string) {
  const response = await fetch(server!.origin + '/cloud/api/admin/overview', {
    headers: { cookie },
  });
  return (await response.json()) as { actions: Array<Record<string, any>> };
}

/** A connected, remembered editor of u1. */
function liveEditor(target: Server, key: string) {
  const identity = { userId: 'u1', scopes: ['easyeda.read'] as const };
  const closeConnection = vi.fn();
  const session = target.gateway.registerExtension({
    connectionId: 'conn-' + key,
    mode: 'hosted',
    extensionVersion: '1.30.3',
    dispatch: async () => {
      throw new Error('not used');
    },
    closeConnection,
    pairingCode: target.gateway.createPairingCode({ identity }),
  });
  target.devices.issue('u1', session.sessionId, '1.30.3', key);
  return { sessionId: session.sessionId, closeConnection, identity };
}

const userStatus = async (cookie: string) =>
  (await fetch(server!.origin + '/cloud/api/me', { headers: { cookie } })).status;

describe('Hosted admin actions', () => {
  it('refuses a foreign or missing origin and changes nothing', async () => {
    const { server, owner } = await start();
    for (const requestOrigin of ['http://localhost:9', null]) {
      await refused(await post('u1/suspend', owner, {}, requestOrigin), 403, 'ORIGIN_MISMATCH');
    }
    expect(server.accounts.isSuspended('u1')).toBe(false);
    expect((await overview(owner)).actions).toEqual([]);
  });

  it('is not there for a signed-in account that is not an admin', async () => {
    const { server, target } = await start();
    const response = await post('second/suspend', target);
    expect([204, 403]).not.toContain(response.status);
    expect(server.accounts.isSuspended('second')).toBe(false);
  });

  it('suspends, cuts the editor and logs a hashed target', async () => {
    const { server, owner, target } = await start();
    const editor = liveEditor(server, 'key-1');
    expect(await userStatus(target)).toBe(200);
    expect((await post('u1/suspend', owner, { reason: 'abuse' })).status).toBe(204);
    expect(await userStatus(target)).toBe(401);
    expect(editor.closeConnection).toHaveBeenCalledTimes(1);
    const [entry] = (await overview(owner)).actions;
    expect(entry).toMatchObject({ action: 'suspend', actorId: 'owner', reason: 'abuse' });
    expect(entry?.target).toMatch(/^[0-9a-f]{12}$/);
    const stored = server.db.prepare('SELECT * FROM "hostedAdminAction"').all();
    expect(JSON.stringify(stored)).not.toContain('u1');

    expect((await post('u1/restore', owner)).status).toBe(204);
    expect(server.accounts.isSuspended('u1')).toBe(false);
    expect((await overview(owner)).actions.map((action) => action.action)).toEqual([
      'restore',
      'suspend',
    ]);
  });

  it('signs an account out everywhere', async () => {
    const { server, owner, target } = await start();
    expect((await post('u1/sign-out', owner)).status).toBe(204);
    expect(await userStatus(target)).toBe(401);
    expect(server.accounts.isSuspended('u1')).toBe(false);
    expect(count(server.db, 'oauthRefreshToken', 'userId', 'u1')).toBe(0);
  });

  it.each(['suspend', 'sign-out', 'delete', 'restore', 'revoke-app', 'remove-editor'])(
    'refuses %s on the owner or another admin',
    async (action) => {
      const { server, owner } = await start();
      const body = { email: second, clientId: 'client-a', sessionId: 'sess_x' };
      for (const id of ['owner', 'second'])
        await refused(await post(`${id}/${action}`, owner, body), 403, 'ADMIN_TARGET');
      expect(count(server.db, 'user', 'id', 'second')).toBe(1);
      expect(server.accounts.isSuspended('second')).toBe(false);
    },
  );

  it('answers 404 for an unknown account, app or editor', async () => {
    const { owner } = await start();
    await refused(await post('nobody/suspend', owner), 404, 'NOT_FOUND');
    await refused(await post('u1/revoke-app', owner, { clientId: 'none' }), 404, 'NOT_FOUND');
    await refused(await post('u1/remove-editor', owner, { sessionId: 'none' }), 404, 'NOT_FOUND');
    expect((await overview(owner)).actions).toEqual([]);
  });

  it('rejects malformed input', async () => {
    const { server, owner } = await start();
    await refused(await post('u1/suspend', owner, { reason: 'x'.repeat(201) }), 400, 'BAD_REQUEST');
    await refused(await post('u1/suspend', owner, { reason: 5 }), 400, 'BAD_REQUEST');
    await refused(await post('u1/revoke-app', owner), 400, 'BAD_REQUEST');
    await refused(await post('u1/remove-editor', owner), 400, 'BAD_REQUEST');
    await refused(await post('u1/delete', owner), 400, 'BAD_REQUEST');
    expect(server.accounts.isSuspended('u1')).toBe(false);
  });

  it('removes one app and one editor and leaves the others', async () => {
    const { server, owner } = await start();
    const first = liveEditor(server, 'key-1');
    const other = liveEditor(server, 'key-2');
    const clientId = 'https://client.example.test/meta';
    expect((await post('u1/revoke-app', owner, { clientId })).status).toBe(204);
    expect(count(server.db, 'oauthConsent', 'clientId', clientId)).toBe(0);
    expect(count(server.db, 'oauthRefreshToken', 'clientId', clientId)).toBe(0);
    expect(count(server.db, 'oauthConsent', 'clientId', 'client-a')).toBe(1);
    expect(count(server.db, 'oauthRefreshToken', 'clientId', 'client-a')).toBe(1);
    expect((await post('u1/remove-editor', owner, { sessionId: first.sessionId })).status).toBe(
      204,
    );
    expect(
      server.gateway.listPairedExtensions(first.identity).map((editor) => editor.sessionId),
    ).toEqual([other.sessionId]);
  });

  it('removes an editor that reconnected since the account was opened', async () => {
    const { server, owner } = await start();
    const editor = liveEditor(server, 'key-1');
    const [seen] = server.gateway.listPairedExtensions(editor.identity);
    server.devices.redeemKey('key-1', 'sess_rotated', '1.30.3');
    await refused(await post('u1/remove-editor', owner, { deviceId: 'none' }), 404, 'NOT_FOUND');
    expect((await post('u1/remove-editor', owner, { deviceId: seen!.deviceId })).status).toBe(204);
    expect(server.devices.list('u1')).toEqual([]);
  });

  it('deletes only with the exact email and a fresh sign-in', async () => {
    const { server, owner } = await start();
    await refused(
      await post('u1/delete', owner, { email: 'U1@example.test' }),
      400,
      'CONFIRMATION_MISMATCH',
    );
    server.db
      .prepare('UPDATE "session" SET "createdAt" = ? WHERE "userId" = ?')
      .run(new Date(Date.now() - 11 * 60_000).toISOString(), 'owner');
    await refused(
      await post('u1/delete', owner, { email: 'u1@example.test' }),
      403,
      'FRESH_SIGN_IN_REQUIRED',
    );
    expect(count(server.db, 'user', 'id', 'u1')).toBe(1);
  });

  it('leaves no row keyed to a deleted account', async () => {
    const { server, owner } = await start();
    liveEditor(server, 'key-1');
    server.usage.recordMcpCall('u1', true);
    // Pending OAuth codes name their account inside the stored JSON only.
    const pending = server.db.prepare(
      'INSERT INTO "verification" ("id","identifier","value","expiresAt","createdAt","updatedAt") VALUES (?,?,?,?,?,?)',
    );
    const later = new Date(Date.now() + 60_000).toISOString();
    for (const [id, value] of [
      ['code-u1', JSON.stringify({ type: 'authorization_code', userId: 'u1' })],
      ['code-other', JSON.stringify({ type: 'authorization_code', userId: 'second' })],
      ['not-json', 'plain state'],
    ])
      pending.run(id!, id!, value!, later, later, later);
    expect((await post('u1/delete', owner, { email: 'u1@example.test' })).status).toBe(204);
    expect(count(server.db, 'user', 'id', 'u1')).toBe(0);
    const tables = server.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    let checked = 0;
    for (const { name } of tables) {
      const columns = server.db.prepare(`PRAGMA table_info("${name}")`).all();
      for (const column of columns) {
        if (column.name !== 'userId' && column.name !== 'user_id') continue;
        expect(count(server.db, name, String(column.name), 'u1'), name).toBe(0);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(8);
    expect(server.db.prepare('SELECT "id" FROM "verification" ORDER BY "id"').all()).toEqual([
      { id: 'code-other' },
      { id: 'not-json' },
    ]);
    expect((await overview(owner)).actions[0]).toMatchObject({ action: 'delete' });
  });

  it('keeps the account when an editor cannot be revoked', async () => {
    const { server, owner } = await start();
    liveEditor(server, 'key-1');
    vi.spyOn(server.gateway, 'revokePairedExtension').mockReturnValue(false);
    expect((await post('u1/delete', owner, { email: 'u1@example.test' })).status).toBe(500);
    expect(count(server.db, 'user', 'id', 'u1')).toBe(1);
    expect((await overview(owner)).actions).toEqual([]);
  });
});
