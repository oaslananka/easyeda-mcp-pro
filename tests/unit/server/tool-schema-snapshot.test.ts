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

async function listTools(profile: string, dataDir: string): Promise<ListedTool[]> {
  const client = new Client({ name: 'tool-schema-snapshot', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [tsxCli, 'src/index.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
    env: {
      ...getDefaultEnvironment(),
      TRANSPORT: 'stdio',
      MCP_BRIDGE_BACKEND: 'remote_relay',
      MCP_V2_EXPERIMENTAL: 'false',
      TOOL_PROFILE: profile,
      LOG_LEVEL: 'silent',
      DATA_DIR: dataDir,
    },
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
});
