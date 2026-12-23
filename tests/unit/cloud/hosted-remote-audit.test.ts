import * as http from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import type { HostedAuth } from '../../../src/cloud/hosted-auth.js';
import { EnvSchema } from '../../../src/config/env.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import type { RemoteAuditEvent } from '../../../src/remote/observability.js';
import { REMOTE_RELAY_PROTOCOL_VERSION } from '../../../src/remote/protocol.js';
import { createHttpTransport } from '../../../src/server/transports/http.js';

const issuer = 'http://127.0.0.1/api/auth';
const audience = 'http://127.0.0.1/mcp';

async function listen(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing port');
  return `http://127.0.0.1:${address.port}`;
}

const close = (server: http.Server) =>
  new Promise<void>((resolve) => server.close(() => resolve()));

/** The real HTTP transport in Hosted Cloud mode with signed OAuth access tokens. */
async function withHostedGateway(
  run: (context: {
    baseUrl: string;
    gateway: RemoteGateway;
    bearer: (userId: string, scope?: string) => Promise<Record<string, string>>;
  }) => Promise<void>,
): Promise<void> {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA', { extractable: true });
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'audit-test-key';
  const jwks = http.createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  const jwksUrl = await listen(jwks);
  const hostedAuth: HostedAuth = {
    origin: 'https://easyeda-mcp-pro.oaslananka.dev',
    options: {},
    listClientConsents: async () => [],
    installGrantProtection: () => undefined,
    checkAccessGrant: () => true, // Real grants are covered by the provider integration tests.
    handler: async () => new Response(null, { status: 404 }),
  };
  const gateway = new RemoteGateway();
  const transport = createHttpTransport(
    EnvSchema.parse({
      TRANSPORT: 'http',
      NODE_ENV: 'test',
      HTTP_HOST: '127.0.0.1',
      OAUTH_ENABLED: true,
      OAUTH_ISSUER: issuer,
      OAUTH_AUDIENCE: audience,
      OAUTH_JWKS_URI: `${jwksUrl}/jwks`,
    }),
    { gateway, hostedAuth },
  );
  const server = http.createServer(transport.app);
  const baseUrl = await listen(server);
  const bearer = async (userId: string, scope = 'easyeda.read easyeda.project_admin') => {
    const token = await new SignJWT({ sub: userId, scope, azp: `client-of-${userId}` })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'at+jwt', kid: 'audit-test-key' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    return { Authorization: `Bearer ${token}` };
  };
  try {
    await run({ baseUrl, gateway, bearer });
  } finally {
    await close(server);
    await close(jwks);
  }
}

/** Pairs one owner with an extension and runs one tool call through the gateway. */
async function useGateway(
  baseUrl: string,
  gateway: RemoteGateway,
  userId: string,
  headers: Record<string, string>,
): Promise<string> {
  const session = gateway.registerExtension({
    connectionId: `device-${userId}`,
    mode: 'hosted',
    extensionVersion: '1.15.4',
    activeProject: {
      projectId: `project-${userId}`,
      documentId: `document-${userId}`,
      projectName: `Demo-${userId}`,
      documentType: 'pcb',
    },
    dispatch: async (request) => ({
      protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
      type: 'tool_response' as const,
      messageId: `result-${request.messageId}`,
      sessionId: request.sessionId,
      requestMessageId: request.messageId,
      timestamp: new Date().toISOString(),
      ok: true,
      result: {},
      durationMs: 1,
    }),
  });
  const identity = { userId, scopes: ['easyeda.read'] as const };
  const code = gateway.createPairingCode({ identity, sessionId: session.sessionId });
  expect(gateway.completePairing({ identity, code, sessionId: session.sessionId })).toBe(true);
  expect(gateway.selectPairedProject(identity, session.sessionId)).toBe(true);
  const call = await fetch(`${baseUrl}/remote/tool-requests`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      sessionId: session.sessionId,
      toolName: 'easyeda_pcb_read',
      riskLevel: 'read',
    }),
  });
  expect(call.status).toBe(200);
  return session.sessionId;
}

async function readAudit(
  baseUrl: string,
  headers: Record<string, string>,
): Promise<RemoteAuditEvent[]> {
  const response = await fetch(`${baseUrl}/remote/audit`, { headers });
  expect(response.status).toBe(200);
  return ((await response.json()) as { events: RemoteAuditEvent[] }).events;
}

describe('Hosted Cloud /remote/audit owner isolation', () => {
  it('returns each owner only their own events', async () => {
    await withHostedGateway(async ({ baseUrl, gateway, bearer }) => {
      const ownerA = await bearer('owner-a');
      const ownerB = await bearer('owner-b');
      const sessionA = await useGateway(baseUrl, gateway, 'owner-a', ownerA);
      const sessionB = await useGateway(baseUrl, gateway, 'owner-b', ownerB);

      for (const [userId, headers, own, foreign] of [
        ['owner-a', ownerA, sessionA, sessionB],
        ['owner-b', ownerB, sessionB, sessionA],
      ] as const) {
        const events = await readAudit(baseUrl, headers);
        expect(events.map((event) => event.event)).toEqual([
          'remote.session.paired',
          'remote.tool.requested',
          'remote.tool.dispatched',
          'remote.tool.completed',
        ]);
        // Ownerless events (e.g. session registration) are withheld too.
        expect(events.every((event) => event.userId === userId)).toBe(true);
        expect(events.every((event) => event.sessionId === own)).toBe(true);
        expect(JSON.stringify(events)).not.toContain(foreign);
      }
    });
  });

  it('applies the result limit after the owner filter', async () => {
    await withHostedGateway(async ({ baseUrl, gateway, bearer }) => {
      gateway.audit.record({ event: 'remote.tool.completed', mode: 'hosted', userId: 'owner-a' });
      for (let index = 0; index < 150; index += 1) {
        gateway.audit.record({ event: 'remote.tool.completed', mode: 'hosted', userId: 'owner-b' });
      }

      await expect(readAudit(baseUrl, await bearer('owner-a'))).resolves.toHaveLength(1);
      await expect(readAudit(baseUrl, await bearer('owner-b'))).resolves.toHaveLength(100);
    });
  });

  it('still requires the project admin scope', async () => {
    await withHostedGateway(async ({ baseUrl, bearer }) => {
      const response = await fetch(`${baseUrl}/remote/audit`, {
        headers: await bearer('owner-a', 'easyeda.read easyeda.write easyeda.export'),
      });
      expect(response.status).toBe(403);
      expect((await fetch(`${baseUrl}/remote/audit`)).status).toBe(401);
    });
  });
});

describe('Self-hosted /remote/audit', () => {
  it('keeps the gateway-wide view for the operator', async () => {
    const gateway = new RemoteGateway();
    const transport = createHttpTransport(
      EnvSchema.parse({ TRANSPORT: 'http', NODE_ENV: 'test', HTTP_HOST: '127.0.0.1' }),
      { gateway },
    );
    const server = http.createServer(transport.app);
    const baseUrl = await listen(server);
    try {
      gateway.audit.record({ event: 'remote.session.registered', mode: 'self_hosted' });
      gateway.audit.record({
        event: 'remote.session.paired',
        mode: 'self_hosted',
        userId: 'member',
      });

      const events = await readAudit(baseUrl, {
        'x-remote-user-id': 'operator',
        'x-remote-scopes': 'easyeda.project_admin',
      });
      expect(events.map((event) => event.userId)).toEqual([undefined, 'member']);
    } finally {
      await close(server);
    }
  });
});
