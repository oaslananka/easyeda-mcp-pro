/**
 * Every client-visible MCP tool schema change must be an intentional snapshot update.
 *
 * A dependency update (MCP SDK, Zod, schema helpers) can silently change the
 * JSON Schema the server publishes for its tools. Each profile's tool set and a
 * digest of every tool's input schema, output schema and annotations are
 * pinned in `__snapshots__/tool-schemas.snapshot.json`; review the change and
 * refresh it with `pnpm vitest run tests/unit/server/tool-schema-snapshot.test.ts -u`.
 */
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, it } from 'vitest';

const tsxCli = resolve('node_modules/tsx/dist/cli.mjs');
const PROFILES = ['core', 'pro', 'full', 'dev', 'experimental'] as const;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

function digest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(value ?? {})))
    .digest('hex');
}

interface ListedTool {
  name: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: unknown;
}

function serverEnv(profile: string, dataDir: string): Record<string, string> {
  return {
    ...getDefaultEnvironment(),
    TRANSPORT: 'stdio',
    MCP_BRIDGE_BACKEND: 'remote_relay',
    MCP_V2_EXPERIMENTAL: 'false',
    TOOL_PROFILE: profile,
    LOG_LEVEL: 'silent',
    DATA_DIR: dataDir,
  };
}

async function listTools(profile: string, dataDir: string): Promise<ListedTool[]> {
  const client = new Client({ name: 'tool-schema-snapshot', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [tsxCli, 'src/index.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
    env: serverEnv(profile, dataDir),
  });
  try {
    await client.connect(transport);
    const tools: ListedTool[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined);
      tools.push(...(page.tools as ListedTool[]));
      cursor = page.nextCursor;
    } while (cursor);
    return tools;
  } finally {
    await client.close();
  }
}

// Some MCP clients accept only one schema object as `items` and reject the
// whole tool list, not just the one tool, when an array is described as a tuple.
function tupleArrays(value: unknown, path: string): string[] {
  if (value === null || typeof value !== 'object') return [];
  const node = value as Record<string, unknown>;
  const own =
    'prefixItems' in node ||
    typeof node.items === 'boolean' ||
    (node.type === 'array' && !node.items)
      ? [path]
      : [];
  return own.concat(
    Object.entries(node).flatMap(([key, child]) => tupleArrays(child, `${path}/${key}`)),
  );
}

// The SDK client drops `$schema` while listing, so read what the server sends.
async function listWireTools(profile: string, dataDir: string): Promise<ListedTool[]> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [tsxCli, 'src/index.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
    env: serverEnv(profile, dataDir),
  });
  const replies = new Map<unknown, (result: unknown) => void>();
  transport.onmessage = (message) => {
    const reply = message as { id?: unknown; result?: unknown };
    replies.get(reply.id)?.(reply.result);
  };
  const request = (id: number, method: string, params: Record<string, unknown>) =>
    new Promise((done) => {
      replies.set(id, done);
      void transport.send({ jsonrpc: '2.0', id, method, params });
    });
  try {
    await transport.start();
    await request(1, 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'tool-schema-wire', version: '1.0.0' },
    });
    await transport.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    const page = (await request(2, 'tools/list', {})) as { tools: ListedTool[] };
    return page.tools;
  } finally {
    await transport.close();
  }
}

// A dialect declaration is a string; a tool field that happens to be named
// `$schema` is described by an object and is not one.
function declaredDialects(value: unknown, path: string): string[] {
  if (value === null || typeof value !== 'object') return [];
  const node = value as Record<string, unknown>;
  const own = typeof node['$schema'] === 'string' ? [path] : [];
  return own.concat(
    Object.entries(node).flatMap(([key, child]) => declaredDialects(child, `${path}/${key}`)),
  );
}

describe('MCP tool schema snapshot', () => {
  it('pins every profile tool set and tool schema', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'easyeda-mcp-tool-snapshot-'));
    try {
      const profiles: Record<string, { count: number; tools: string }> = {};
      const tools: Record<
        string,
        { inputSchema: string; outputSchema: string; annotations: string }
      > = {};
      const tuples = new Set<string>();
      for (const profile of PROFILES) {
        const listed = await listTools(profile, dataDir);
        const names = listed.map((tool) => tool.name).sort();
        expect(new Set(names).size, `${profile} has duplicate tool names`).toBe(names.length);
        profiles[profile] = { count: names.length, tools: digest(names) };
        for (const tool of listed) {
          for (const path of tupleArrays(tool.inputSchema, `${tool.name}/input`)) tuples.add(path);
          for (const path of tupleArrays(tool.outputSchema, `${tool.name}/output`))
            tuples.add(path);
          const entry = {
            inputSchema: digest(tool.inputSchema),
            outputSchema: digest(tool.outputSchema),
            annotations: digest(tool.annotations),
          };
          const previous = tools[tool.name];
          if (previous) expect(previous, `${tool.name} differs between profiles`).toEqual(entry);
          tools[tool.name] = entry;
        }
      }
      expect(profiles.core.count).toBeGreaterThan(0);
      expect([...tuples].sort(), 'arrays need a single `items` schema').toEqual([]);
      const snapshot = {
        schemaVersion: 1,
        profiles,
        tools: Object.fromEntries(
          Object.keys(tools)
            .sort()
            .map((name) => [name, tools[name]]),
        ),
      };
      await expect(`${JSON.stringify(snapshot, null, 2)}\n`).toMatchFileSnapshot(
        './__snapshots__/tool-schemas.snapshot.json',
      );
    } finally {
      await rm(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
    }
  }, 120_000);

  // The Gemini app fails before calling any tool when a schema declares a dialect.
  // MCP already reads an undeclared schema as JSON Schema 2020-12.
  it('publishes no schema dialect declaration', async () => {
    const dataDir = await mkdtemp(join(tmpdir(), 'easyeda-mcp-tool-wire-'));
    try {
      const listed = await listWireTools('experimental', dataDir);
      expect(listed.length).toBeGreaterThan(0);
      const declared = listed.flatMap((tool) => [
        ...declaredDialects(tool.inputSchema, `${tool.name}/input`),
        ...declaredDialects(tool.outputSchema, `${tool.name}/output`),
      ]);
      expect(declared).toEqual([]);
    } finally {
      await rm(dataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
    }
  }, 120_000);
});
