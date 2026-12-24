import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { logMcpRequests } from '../../../../src/server/transports/mcp-request-log.js';

interface Entry {
  [key: string]: unknown;
}

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function serve(status: number): Promise<{ url: string; entries: Entry[] }> {
  const entries: Entry[] = [];
  const app = express();
  app.use('/mcp', logMcpRequests({ info: (entry: Entry) => entries.push(entry) }));
  app.use(express.json());
  app.all('/mcp', (_req, res) => void res.status(status).end());
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((done) => server.once('listening', () => done()));
  closers.push(() => new Promise<void>((done) => server.close(() => done())));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, entries };
}

describe('MCP request log', () => {
  it('records the request type and outcome without credentials or arguments', async () => {
    const { url, entries } = await serve(404);

    await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer secret-token-value',
        'mcp-session-id': 'secret-session-value',
        'mcp-protocol-version': '2025-11-25',
        'user-agent': 'Google',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'easyeda_health_check', arguments: { note: 'private design text' } },
      }),
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      http: 'POST',
      status: 404,
      rpc: 'tools/call',
      protocol: '2025-11-25',
      session: true,
      bearer: true,
      client: 'Google',
    });
    expect(entries[0]?.durationMs).toEqual(expect.any(Number));
    expect(JSON.stringify(entries)).not.toMatch(/secret|private design|health_check/);
  });

  it('never copies free text from the request into the log', async () => {
    const { url, entries } = await serve(401);

    await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'mcp-protocol-version': 'private words' },
      body: JSON.stringify([{ method: 'private words here' }, { method: 'ping' }]),
    });
    await fetch(url, { method: 'DELETE' });

    expect(entries[0]).toMatchObject({
      status: 401,
      rpc: 'other,ping',
      protocol: 'other',
      session: false,
      bearer: false,
    });
    expect(entries[1]).toMatchObject({ http: 'DELETE', rpc: undefined, protocol: undefined });
    expect(JSON.stringify(entries)).not.toContain('private');
  });
});
