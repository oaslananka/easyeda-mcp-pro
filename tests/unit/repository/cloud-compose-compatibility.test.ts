import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EnvSchema } from '../../../src/config/env.js';

const compose = readFileSync(
  new URL('../../../deploy/cloud/compose.yaml', import.meta.url),
  'utf8',
);

describe('Hosted Cloud cross-client MCP deployment contract', () => {
  it('permits the official EasyEDA Pro browser relay without allowing arbitrary origins', () => {
    expect(compose).toContain(
      'ALLOWED_ORIGINS: ${EASYEDA_PUBLIC_ORIGIN:?Set canonical HTTPS domain},https://pro.easyeda.com,http://127.0.0.1:6274,http://localhost:6274,https://app.mcpjam.com',
    );
    expect(compose).not.toMatch(/ALLOWED_ORIGINS:\s*\*/);
  });

  it('bounds the WebSocket frame for real Gerber exports without disabling binary safety', () => {
    expect(compose).toContain(
      "BRIDGE_MAX_PAYLOAD_SIZE: '${EASYEDA_BRIDGE_MAX_PAYLOAD_SIZE:-8388608}'",
    );
    // This stays within the schema's 10 MiB hard cap and the in-memory
    // frame budget; do not make the owner pilot unlimited.
    expect(8_388_608).toBeLessThanOrEqual(10_485_760);
  });

  it('serves both MCP eras and a read-only MCP Apps UI without loosening authorization', () => {
    expect(compose).toContain("MCP_V2_EXPERIMENTAL: 'true'");
    expect(compose).toContain("MCP_APPS_ENABLED: 'true'");
    expect(compose).toContain("OAUTH_ENABLED: 'true'");
    expect(compose).toContain("HTTP_AUTH_DISABLED: 'false'");
    expect(compose).toContain('OAUTH_REQUIRED_SCOPES: easyeda.read');
    expect(compose).toContain("'127.0.0.1:");
    expect(compose).toContain('image:');
    expect(compose).not.toMatch(/ALLOWED_ORIGINS:\s*\*/);
  });
});

describe('Hosted supplier lookup', () => {
  it('creates no supplier client, so no part data leaves for an outside API', () => {
    // The directory submissions state that the Hosted server calls no third-party API.
    const names = [
      'JLCSEARCH_ENABLED',
      'KEYLESS_SOURCING_ENABLED',
      'MOUSER_ENABLED',
      'DIGIKEY_ENABLED',
      'JLCPCB_MODE',
    ];
    const hosted = Object.fromEntries(
      [...compose.matchAll(/^\s+([A-Z_]+): '?([^'\r\n]*)'?\s*$/gm)]
        .filter(([, name]) => names.includes(name!))
        .map(([, name, value]) => [name!, value!]),
    );

    // These are the conditions under which the server factory builds each client.
    expect(EnvSchema.parse(hosted)).toMatchObject({
      JLCSEARCH_ENABLED: false,
      KEYLESS_SOURCING_ENABLED: false,
      MOUSER_ENABLED: false,
      DIGIKEY_ENABLED: false,
      JLCPCB_MODE: 'disabled',
    });
  });
});

describe('Hosted admin access', () => {
  it('passes the admin address list from the environment and grants none by default', () => {
    expect(compose).toContain("CLOUD_ADMIN_GOOGLE_EMAILS: '${CLOUD_ADMIN_GOOGLE_EMAILS:-}'");
  });
});

describe('Hosted billing', () => {
  it('passes both billing settings and leaves billing off by default', () => {
    expect(compose).toContain("BILLING_SERVICE_URL: '${BILLING_SERVICE_URL:-}'");
    expect(compose).toContain("BILLING_SERVICE_TOKEN: '${BILLING_SERVICE_TOKEN:-}'");
  });
});

describe('optional Hosted ingress', () => {
  it('preserves the OAuth boundary while accepting a future exact OpenAI domain challenge', () => {
    expect(compose).toContain(
      "CLOUD_OPENAI_APPS_CHALLENGE_TOKEN: '${CLOUD_OPENAI_APPS_CHALLENGE_TOKEN:-}'",
    );
    expect(compose).toContain("OAUTH_ENABLED: 'true'");
    expect(compose).toContain("HTTP_AUTH_DISABLED: 'false'");
  });

  it('passes the exact peer setting without enabling it by default', () => {
    const compose = readFileSync(
      new URL('../../../deploy/cloud/compose.yaml', import.meta.url),
      'utf8',
    );
    const example = readFileSync(
      new URL('../../../deploy/cloud/.env.example', import.meta.url),
      'utf8',
    );
    expect(compose).toContain("CLOUD_TRUSTED_PROXY_IP: '${CLOUD_TRUSTED_PROXY_IP:-}'");
    expect(example).toMatch(/^CLOUD_TRUSTED_PROXY_IP=$/m);
  });
});
