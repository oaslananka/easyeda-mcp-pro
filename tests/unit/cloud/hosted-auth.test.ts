import { DatabaseSync } from 'node:sqlite';
import { getMigrations } from 'better-auth/db/migration';
import { describe, expect, it, vi } from 'vitest';
import { createHostedAuth, type HostedAuthSettings } from '../../../src/cloud/hosted-auth.js';

const { fetchClientMetadataResource } = vi.hoisted(() => ({
  fetchClientMetadataResource: vi.fn(),
}));
vi.mock('@better-auth/cimd/node', () => ({ fetchClientMetadataResource }));

// Gemini's client document and its signing keys are served from two Google origins.
const GEMINI_CLIENT = 'https://accountlinking.google.com/clientidmetadata/user_bound_provider/t';
const GOOGLE_KEYS =
  'https://www.gstatic.com/account-linking/.well-known/client-assertion-signature-verification-key.json';

/** Starts an authorization for a client that publishes its metadata at `clientId`. */
async function authorize(clientId: string, jwksUri: string) {
  const redirectUri = 'https://oauth-redirect.googleusercontent.com/r/fixture';
  fetchClientMetadataResource.mockImplementation(async () =>
    Response.json({
      client_id: clientId,
      client_name: 'Fixture client',
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: 'private_key_jwt',
      jwks_uri: jwksUri,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }),
  );
  const database = new DatabaseSync(':memory:');
  try {
    const auth = createHostedAuth(settings(database));
    await (await getMigrations(auth.options)).runMigrations();
    await auth.ready();
    const url = new URL('http://127.0.0.1:3997/api/auth/oauth2/authorize');
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'easyeda.read',
      state: 'fixture-state',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
      resource: 'http://127.0.0.1:3997/mcp',
    }).toString();
    const response = await auth.handler(new Request(url, { headers: { accept: 'text/html' } }));
    return {
      status: response.status,
      to: response.headers.get('location') ?? '',
      body: await response.text(),
    };
  } finally {
    database.close();
  }
}

function settings(database: DatabaseSync): HostedAuthSettings {
  return {
    origin: 'http://127.0.0.1:3997',
    secret: '1234567890abcdef1234567890abcdef1234567890abcdef',
    database,
    github: { clientId: 'github-client-for-tests', clientSecret: 'github-secret-for-tests' },
    google: { clientId: 'google-client-for-tests', clientSecret: 'google-secret-for-tests' },
  };
}

describe('Hosted Cloud OAuth provider (opt-in)', () => {
  it('uses the existing Node.js SQLite runtime for provider state and produces resource-bound CIMD discovery', async () => {
    const database = new DatabaseSync(':memory:');
    try {
      const auth = createHostedAuth(settings(database));
      const migrations = await getMigrations(auth.options);
      await migrations.runMigrations();
      await auth.ready();
      auth.installGrantProtection();
      auth.installGrantProtection(); // Restart-safe, idempotent initialization.
      const trigger = database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='trigger' AND name='cloudConsentRemoved'",
        )
        .get();
      expect(trigger).toMatchObject({ name: 'cloudConsentRemoved' });
      const tables = database
        .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
        .all()
        .map((row) => row.name);
      expect(tables).toEqual(
        expect.arrayContaining(['user', 'session', 'oauthClient', 'jwks', 'cloudClientRevocation']),
      );

      const issuer = await auth.handler(
        new Request('http://127.0.0.1:3997/api/auth/.well-known/oauth-authorization-server'),
      );
      expect(issuer.status).toBe(200);
      const metadata = (await issuer.json()) as Record<string, unknown>;
      expect(metadata).toMatchObject({
        issuer: 'http://127.0.0.1:3997/api/auth',
        token_endpoint: 'http://127.0.0.1:3997/api/auth/oauth2/token',
        client_id_metadata_document_supported: true,
        code_challenge_methods_supported: ['S256'],
      });
      expect(metadata).not.toHaveProperty('registration_endpoint');
      const resource = await auth.handler(
        new Request('http://127.0.0.1:3997/.well-known/oauth-protected-resource'),
      );
      expect(resource.status).toBe(200);
      await expect(resource.json()).resolves.toMatchObject({
        resource: 'http://127.0.0.1:3997/mcp',
        authorization_servers: ['http://127.0.0.1:3997/api/auth'],
      });
    } finally {
      database.close();
    }
  });

  it("asks Gemini's user to sign in although Google hosts its keys on another origin", async () => {
    const result = await authorize(GEMINI_CLIENT, GOOGLE_KEYS);
    expect(result.body).not.toContain('invalid_client_metadata');
    expect(result.status).toBe(302);
    expect(result.to).toContain('/sign-in');
  });

  it.each([
    ['another client naming Google keys', 'https://client.example/metadata', GOOGLE_KEYS],
    ['a lookalike client host', 'https://accountlinking.google.com.example/c', GOOGLE_KEYS],
    ['Google naming other keys', GEMINI_CLIENT, 'https://www.gstatic.com/other/keys.json'],
  ])('refuses cross-origin keys for %s', async (_name, clientId, jwksUri) => {
    const result = await authorize(clientId, jwksUri);
    expect(result.to).not.toContain('/sign-in?');
    expect(result.body + result.to).toContain('invalid_client_metadata');
  });

  it('rejects incomplete providers, insecure public URLs, and weak secrets instead of silently enabling Cloud', () => {
    const database = new DatabaseSync(':memory:');
    try {
      const valid = settings(database);
      for (const broken of [
        { ...valid, origin: 'http://cloud.example.com' },
        { ...valid, origin: 'https://example.com/unsafe-path' },
        { ...valid, origin: 'https://user:pass@example.com' },
        { ...valid, secret: 'short' },
        { ...valid, github: { ...valid.github, clientId: '' } },
        { ...valid, google: { ...valid.google, clientSecret: '' } },
      ]) {
        expect(() => createHostedAuth(broken)).toThrow(/Hosted Cloud/);
      }
    } finally {
      database.close();
    }
  });
});
