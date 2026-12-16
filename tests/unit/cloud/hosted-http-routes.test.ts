import { DatabaseSync } from 'node:sqlite';
import * as http from 'node:http';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, it } from 'vitest';
import { createHostedAuth } from '../../../src/cloud/hosted-auth.js';
import { createHttpTransport } from '../../../src/server/transports/http.js';
import { EnvSchema, detectUnknownEnvVars } from '../../../src/config/env.js';

describe('explicitly hosted HTTP auth', () => {
  it('serves provider OAuth discovery, resource metadata and secure sessions without local MCP sign-in', async () => {
    const database = new DatabaseSync(':memory:');
    const auth = createHostedAuth({
      origin: 'http://127.0.0.1:3996',
      secret: '1234567890abcdef1234567890abcdef1234567890abcdef',
      database,
      github: { clientId: 'fake-github', clientSecret: 'fake-secret' },
      google: { clientId: 'fake-google', clientSecret: 'fake-secret' },
    });
    const migration = await getMigrations(auth.options);
    await migration.runMigrations();
    await auth.ready();
    const config = EnvSchema.parse({
      NODE_ENV: 'test',
      TRANSPORT: 'http',
      HTTP_PORT: 3996,
      HTTP_HOST: '127.0.0.1',
      OAUTH_ENABLED: true,
      OAUTH_ISSUER: 'http://127.0.0.1:3996/api/auth',
      OAUTH_AUDIENCE: 'http://127.0.0.1:3996/mcp',
      OAUTH_JWKS_URI: 'http://127.0.0.1:3996/api/auth/jwks',
    });
    const transport = createHttpTransport(config, {
      hostedAuth: auth,
      openAiDomainChallengeToken: 'openai-verify=fixture-token-1234567890',
    });
    const server = http.createServer(transport.app);
    await new Promise<void>((resolve) => server.listen(3996, '127.0.0.1', resolve));
    try {
      // The container health probe has no bearer token, but MCP still must.
      const health = await fetch('http://127.0.0.1:3996/healthz');
      expect(health.status).toBe(200);
      await expect(health.json()).resolves.toMatchObject({ status: 'ok' });
      const readiness = await fetch('http://127.0.0.1:3996/readyz');
      expect(readiness.status).toBe(200);
      await expect(readiness.json()).resolves.toMatchObject({ status: 'ok' });
      const challenge = await fetch('http://127.0.0.1:3996/.well-known/openai-apps-challenge');
      expect(challenge.status).toBe(200);
      expect(challenge.headers.get('content-type')).toMatch(/^text\/plain/);
      expect(challenge.headers.get('cache-control')).toBe('no-store');
      expect(await challenge.text()).toBe('openai-verify=fixture-token-1234567890');
      const challengeHead = await fetch('http://127.0.0.1:3996/.well-known/openai-apps-challenge', {
        method: 'HEAD',
      });
      expect(challengeHead.status).toBe(200);
      expect(await challengeHead.text()).toBe('');
      const challengePost = await fetch('http://127.0.0.1:3996/.well-known/openai-apps-challenge', {
        method: 'POST',
      });
      expect(challengePost.status).not.toBe(200);

      const protectedMcp = await fetch('http://127.0.0.1:3996/mcp');
      expect(protectedMcp.status).toBe(401);
      const protectedSessions = await fetch('http://127.0.0.1:3996/remote/sessions');
      expect(protectedSessions.status).toBe(401);

      const metadata = await fetch(
        'http://127.0.0.1:3996/api/auth/.well-known/oauth-authorization-server',
      );
      expect(metadata.status).toBe(200);
      expect(metadata.headers.get('content-type')).toMatch(/application\/json/);
      await expect(metadata.json()).resolves.toMatchObject({
        client_id_metadata_document_supported: true,
        issuer: 'http://127.0.0.1:3996/api/auth',
        token_endpoint: 'http://127.0.0.1:3996/api/auth/oauth2/token',
      });

      // MCP clients first try the RFC 8414 issuer-inserted discovery path.
      const canonicalMetadata = await fetch(
        'http://127.0.0.1:3996/.well-known/oauth-authorization-server/api/auth',
      );
      expect(canonicalMetadata.status).toBe(200);
      expect(canonicalMetadata.headers.get('content-type')).toMatch(/application\/json/);
      await expect(canonicalMetadata.json()).resolves.toMatchObject({
        issuer: 'http://127.0.0.1:3996/api/auth',
        token_endpoint: 'http://127.0.0.1:3996/api/auth/oauth2/token',
        client_id_metadata_document_supported: true,
      });

      const resource = await fetch('http://127.0.0.1:3996/.well-known/oauth-protected-resource');
      expect(resource.status).toBe(200);
      await expect(resource.json()).resolves.toMatchObject({
        resource: 'http://127.0.0.1:3996/mcp',
        authorization_servers: ['http://127.0.0.1:3996/api/auth'],
      });

      const register = await fetch('http://127.0.0.1:3996/api/auth/oauth2/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      expect([403, 404]).toContain(register.status);

      const currentSession = await fetch('http://127.0.0.1:3996/api/auth/get-session');
      expect(currentSession.status).toBe(200);
      expect(await currentSession.json()).toBeNull();
      expect(metadata.headers.get('access-control-allow-origin')).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      database.close();
    }
  });

  it('accepts a private Hosted Cloud publisher challenge variable without making it public metadata', () => {
    expect(
      detectUnknownEnvVars({ CLOUD_OPENAI_APPS_CHALLENGE_TOKEN: 'fixture-token-12345678' }),
    ).toEqual([]);
  });

  it('fails closed without the provider token and rejects unsafe token content', async () => {
    const database = new DatabaseSync(':memory:');
    const auth = createHostedAuth({
      origin: 'http://127.0.0.1:3999',
      secret: '1234567890abcdef1234567890abcdef1234567890abcdef',
      database,
      github: { clientId: 'fake-github', clientSecret: 'fake-secret' },
      google: { clientId: 'fake-google', clientSecret: 'fake-secret' },
    });
    await (await getMigrations(auth.options)).runMigrations();
    await auth.ready();
    const config = EnvSchema.parse({
      NODE_ENV: 'test',
      TRANSPORT: 'http',
      HTTP_HOST: '127.0.0.1',
      OAUTH_ENABLED: true,
      OAUTH_ISSUER: 'http://127.0.0.1:3999/api/auth',
      OAUTH_AUDIENCE: 'http://127.0.0.1:3999/mcp',
      OAUTH_JWKS_URI: 'http://127.0.0.1:3999/api/auth/jwks',
    });
    for (const token of ['', 'short', 'bad\r\nheader: injected', 'bad\nstring']) {
      expect(() =>
        createHttpTransport(config, { hostedAuth: auth, openAiDomainChallengeToken: token }),
      ).toThrow(/OpenAI domain challenge token/i);
    }
    const transport = createHttpTransport(config, { hostedAuth: auth });
    const server = http.createServer(transport.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw Error('No listener');
      const base = 'http://127.0.0.1:' + addr.port;
      const missing = await fetch(base + '/.well-known/openai-apps-challenge');
      expect(missing.status).toBe(404);
      expect(missing.headers.get('cache-control')).toBe('no-store');
      expect((await fetch(base + '/mcp')).status).toBe(401);
      expect((await fetch(base + '/cloud/api/me')).status).toBe(401);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      database.close();
    }
  });

  it('refuses to enable hosted Cloud when MCP bearer-token authentication is disabled', async () => {
    const database = new DatabaseSync(':memory:');
    try {
      const auth = createHostedAuth({
        origin: 'http://127.0.0.1:3998',
        secret: '1234567890abcdef1234567890abcdef1234567890abcdef',
        database,
        github: { clientId: 'fake-github', clientSecret: 'fake-secret' },
        google: { clientId: 'fake-google', clientSecret: 'fake-secret' },
      });
      await auth.ready();
      const unsafe = EnvSchema.parse({
        NODE_ENV: 'test',
        TRANSPORT: 'http',
        HTTP_HOST: '127.0.0.1',
        HTTP_PORT: 3998,
        OAUTH_ENABLED: false,
      });
      expect(() => createHttpTransport(unsafe, { hostedAuth: auth })).toThrow(
        /Hosted Cloud requires OAuth bearer-token validation/,
      );
    } finally {
      database.close();
    }
  });

  it('does not silently mount an identity provider in existing no-account Local mode', async () => {
    const transport = createHttpTransport(EnvSchema.parse({ NODE_ENV: 'test', TRANSPORT: 'http' }));
    const server = http.createServer(transport.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('No HTTP address');
      expect(
        (await fetch(`http://127.0.0.1:${address.port}/.well-known/openai-apps-challenge`)).status,
      ).not.toBe(200);
      expect(
        (
          await fetch(
            `http://127.0.0.1:${address.port}/api/auth/.well-known/oauth-authorization-server`,
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await fetch(
            `http://127.0.0.1:${address.port}/.well-known/oauth-authorization-server/api/auth`,
          )
        ).status,
      ).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
