import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { EnvSchema, detectUnknownEnvVars } from '../../../src/config/env.js';
import { createHostedAuth } from '../../../src/cloud/hosted-auth.js';
import { parseHostedCloudSettings } from '../../../src/cloud/runtime.js';
import { createHttpTransport } from '../../../src/server/transports/http.js';
import { mountTrustedIngress } from '../../../src/cloud/trusted-ingress.js';

const origin = 'http://127.0.0.1:3997';
const config = EnvSchema.parse({
  NODE_ENV: 'test',
  TRANSPORT: 'http',
  HTTP_HOST: '127.0.0.1',
  MCP_BRIDGE_BACKEND: 'remote_relay',
  OAUTH_ENABLED: true,
  OAUTH_ISSUER: origin + '/api/auth',
  OAUTH_AUDIENCE: origin + '/mcp',
  OAUTH_JWKS_URI: origin + '/api/auth/jwks',
  HTTP_RATE_LIMIT_MAX: 2,
});
const env = {
  CLOUD_HOSTED_ENABLED: 'true',
  CLOUD_HOSTED_ORIGIN: origin,
  CLOUD_AUTH_SECRET: 'fixture-only-secret-fixture-only-secret',
  CLOUD_GITHUB_CLIENT_ID: 'fake-github',
  CLOUD_GITHUB_CLIENT_SECRET: 'fake-secret',
  CLOUD_GOOGLE_CLIENT_ID: 'fake-google',
  CLOUD_GOOGLE_CLIENT_SECRET: 'fake-secret',
};

describe('Hosted trusted ingress', () => {
  it('is deployment-private, opt-in and validates an exact IPv4 peer', () => {
    expect(parseHostedCloudSettings(config, env)?.trustedProxyIp).toBeUndefined();
    expect(
      parseHostedCloudSettings(config, { ...env, CLOUD_TRUSTED_PROXY_IP: '127.0.0.1' })
        ?.trustedProxyIp,
    ).toBe('127.0.0.1');
    expect(detectUnknownEnvVars({ CLOUD_TRUSTED_PROXY_IP: '127.0.0.1' })).toEqual([]);
    for (const ip of ['true', '0.0.0.0', '127.0.0.0/8', '::1', '127.0.0.1,127.0.0.2']) {
      expect(() =>
        parseHostedCloudSettings(config, { ...env, CLOUD_TRUSTED_PROXY_IP: ip }),
      ).toThrow(/proxy/i);
    }
    expect(
      parseHostedCloudSettings(config, {
        ...env,
        CLOUD_HOSTED_ENABLED: 'false',
        CLOUD_TRUSTED_PROXY_IP: '127.0.0.1',
      }),
    ).toBeUndefined();
  });

  async function withServer(peer: string, run: (base: string) => Promise<void>) {
    const database = new DatabaseSync(':memory:');
    const auth = createHostedAuth({
      origin,
      secret: env.CLOUD_AUTH_SECRET,
      database,
      trustedProxyIp: peer,
      github: { clientId: 'fake-github', clientSecret: 'fake-secret' },
      google: { clientId: 'fake-google', clientSecret: 'fake-secret' },
    });
    await (await getMigrations(auth.options)).runMigrations();
    await auth.ready();
    const transport = createHttpTransport(config, { hostedAuth: auth });
    const server = createServer(transport.app);
    transport.gateway.attachWebSocketServer(server, config, origin, peer);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw Error('no listener');
      await run('http://127.0.0.1:' + address.port);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      database.close();
    }
  }

  it("answers the host's own health check behind a Docker gateway ingress", () => {
    // A published port reaches the container from the gateway, not from loopback.
    let ingress: ((req: unknown, res: unknown, next: () => void) => void) | undefined;
    mountTrustedIngress(
      { set: () => undefined, use: (handler: typeof ingress) => (ingress = handler) } as never,
      { trustedProxyIp: '172.18.0.1', origin },
    );
    const run = (url: string, peer: string) => {
      let outcome = 0;
      const res = { status: (code: number) => ({ json: () => (outcome = code) }) };
      const req = { method: 'GET', url, headers: {}, socket: { remoteAddress: peer } };
      ingress?.(req, res, () => (outcome = 200));
      return outcome;
    };
    expect(run('/healthz', '::ffff:172.18.0.1')).toBe(200);
    expect(run('/readyz', '172.18.0.1')).toBe(200);
    expect(run('/mcp', '172.18.0.1')).toBe(400);
    expect(run('/healthz', '172.18.0.9')).toBe(403);
  });

  it('keeps separate client budgets while rejecting a missing or unusable identity', async () => {
    await withServer('127.0.0.1', async (base) => {
      const call = (ip?: string) =>
        fetch(base + '/mcp', { headers: ip ? { 'x-forwarded-for': ip } : {} });
      expect((await call()).status).toBe(400);
      expect((await call('192.0.2.2, unknown')).status).toBe(400);
      expect((await call('192.0.2.2')).status).toBe(401);
      expect((await call('192.0.2.2')).status).toBe(401);
      expect((await call('192.0.2.2')).status).toBe(429);
      expect((await call('192.0.2.3')).status).toBe(401);
      expect((await fetch(base + '/healthz')).status).toBe(200);
    });
  });

  it('counts the hop the trusted proxy appended, not the entries a caller sent', async () => {
    await withServer('127.0.0.1', async (base) => {
      const call = (ip: string) => fetch(base + '/mcp', { headers: { 'x-forwarded-for': ip } });
      expect((await call('198.51.100.1, 192.0.2.2')).status).toBe(401);
      expect((await call('198.51.100.2, 192.0.2.2')).status).toBe(401);
      expect((await call('198.51.100.3, 192.0.2.2')).status).toBe(429);
    });
  });

  it('gives each bearer token its own budget behind one shared address', async () => {
    await withServer('127.0.0.1', async (base) => {
      const call = (token: string) =>
        fetch(base + '/mcp', {
          headers: { 'x-forwarded-for': '192.0.2.2', authorization: `Bearer ${token}` },
        });
      expect((await call('first')).status).toBe(401);
      expect((await call('first')).status).toBe(401);
      expect((await call('first')).status).toBe(429);
      expect((await call('second')).status).toBe(401);
    });
  });

  it('gives a bearer token no budget of its own outside /mcp', async () => {
    await withServer('127.0.0.1', async (base) => {
      const call = (token: string) =>
        fetch(base + '/api/auth/jwks', {
          headers: { 'x-forwarded-for': '192.0.2.2', authorization: `Bearer ${token}` },
        });
      expect((await call('first')).status).not.toBe(429);
      expect((await call('second')).status).not.toBe(429);
      expect((await call('third')).status).toBe(429);
    });
  });

  it('caps one address that keeps changing its token', async () => {
    await withServer('127.0.0.1', async (base) => {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 21; attempt++) {
        const response = await fetch(base + '/mcp', {
          headers: { 'x-forwarded-for': '192.0.2.2', authorization: `Bearer made-up-${attempt}` },
        });
        statuses.push(response.status);
      }
      expect(statuses.slice(0, 20)).not.toContain(429);
      expect(statuses[20]).toBe(429);
    });
  });

  it('normalizes IPv4-mapped addresses and preserves IPv6 subnet limits', async () => {
    await withServer('127.0.0.1', async (base) => {
      const call = (ip: string) => fetch(base + '/mcp', { headers: { 'x-forwarded-for': ip } });
      expect((await call('192.0.2.2')).status).toBe(401);
      expect((await call('::ffff:c000:202')).status).toBe(401);
      expect((await call('::ffff:192.0.2.2')).status).toBe(429);
      expect((await call('2001:db8:1::1')).status).toBe(401);
      expect((await call('2001:0db8:0001:0:0:0:0:1')).status).toBe(401);
      expect((await call('2001:db8:1::2')).status).toBe(429);
      expect((await call('2001:db8:2::1')).status).toBe(401);
      expect((await call('fe80::1%eth0')).status).toBe(400);
    });
  });

  it('rejects untrusted direct HTTP and WS peers even with an asserted IP', async () => {
    await withServer('192.0.2.100', async (base) => {
      expect(
        (await fetch(base + '/mcp', { headers: { 'x-forwarded-for': '192.0.2.2' } })).status,
      ).toBe(403);
      expect((await fetch(base + '/healthz')).status).toBe(200);
      expect(await upgrade(base, '192.0.2.2')).toBe(403);
    });
  });

  it('applies the same admission identity to WebSocket upgrades', async () => {
    await withServer('127.0.0.1', async (base) => {
      expect(await upgrade(base)).toBe(400);
      expect(await upgrade(base, '192.0.2.2, unknown')).toBe(400);
      expect(await upgrade(base, '192.0.2.2')).toBe(101);
      expect(await upgrade(base, '192.0.2.2')).toBe(101);
      expect(await upgrade(base, '192.0.2.2')).toBe(429);
      expect(await upgrade(base, '192.0.2.3')).toBe(101);
    });
  });
});

async function upgrade(base: string, ip?: string): Promise<number> {
  return await new Promise((resolve, reject) => {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/remote/relay', {
      headers: { Host: '127.0.0.1:3997', ...(ip ? { 'x-forwarded-for': ip } : {}) },
    });
    ws.once('open', () => {
      ws.once('close', () => resolve(101));
      ws.close();
    });
    ws.once('unexpected-response', (_req, res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    ws.once('error', reject);
  });
}
