import http from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { revokeHostedOwner } from '../../../../src/cloud/owner-revocation.js';
import { EnvSchema } from '../../../../src/config/env.js';
import { RemoteGateway } from '../../../../src/remote/gateway.js';
import { createHttpTransport } from '../../../../src/server/transports/http.js';
import { secret, setupHosted } from './hosted-fixture.js';

async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('No port');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return address.port;
}

export const ADMIN_EMAIL = 'owner@example.test';

/** The real HTTP transport with the real provider, on a loopback port. */
export async function startHostedServer(adminEmails: string[] = [ADMIN_EMAIL]) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const hosted = await setupHosted(origin);
  const gateway = new RemoteGateway({ resumeStore: hosted.devices });
  hosted.auth.setOwnerDeletionHandler((userId) => revokeHostedOwner(gateway, userId));
  const config = EnvSchema.parse({
    NODE_ENV: 'test',
    TRANSPORT: 'http',
    HTTP_HOST: '127.0.0.1',
    HTTP_PORT: port,
    OAUTH_ENABLED: true,
    OAUTH_ISSUER: `${origin}/api/auth`,
    OAUTH_AUDIENCE: `${origin}/mcp`,
    OAUTH_JWKS_URI: `${origin}/api/auth/jwks`,
  });
  const transport = createHttpTransport(config, {
    gateway,
    hostedAuth: hosted.auth,
    hostedUsage: hosted.usage,
    hostedAdmin: {
      database: hosted.db,
      accounts: hosted.accounts,
      usage: hosted.usage,
      adminEmails: new Set(adminEmails),
      hashKey: secret,
    },
  });
  const server = http.createServer(transport.app);
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const close = async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    hosted.db.close();
  };
  return { ...hosted, gateway, origin, close };
}
