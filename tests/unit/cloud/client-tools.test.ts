import type { McpServer } from '@modelcontextprotocol/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { hostedClientTools } from '../../../src/cloud/client-tools.js';
import { EnvSchema } from '../../../src/config/env.js';
import { registerBuiltinTools } from '../../../src/tools/register.js';
import { ToolRegistry } from '../../../src/tools/registry.js';
import type { ToolContext } from '../../../src/tools/types.js';

const GEMINI_CLIENT = 'https://accountlinking.google.com/clientidmetadata/user_bound_provider/t';

describe('tool list of a signed-in AI app', () => {
  it('gives Gemini a short list of tools that exist and never change the design', () => {
    const registry = new ToolRegistry();
    registry.setProfile('core');
    registerBuiltinTools(registry, EnvSchema.parse({ NODE_ENV: 'test' }));
    const names = [...(hostedClientTools(GEMINI_CLIENT) ?? [])];

    expect(names.length).toBeGreaterThanOrEqual(10);
    expect(names.length).toBeLessThanOrEqual(20);
    const enabled = new Map(registry.getEnabledTools().map((tool) => [tool.name, tool]));
    for (const name of names) {
      expect(enabled.has(name), name).toBe(true);
      expect(enabled.get(name)?.confirmWrite, name).toBe(false);
      expect(enabled.get(name)?.sideEffect, name).not.toBe('design-mutation');
    }
  });

  it('lets only the short list leave the project ID out', () => {
    const config = EnvSchema.parse({ NODE_ENV: 'test' });
    const registry = new ToolRegistry();
    registry.setProfile('core');
    registerBuiltinTools(registry, config);
    const needProject = (only?: ReadonlySet<string>) => {
      const names: string[] = [];
      const registerTool = (name: string, { inputSchema }: { inputSchema: z.ZodType }) => {
        const { required } = z.toJSONSchema(inputSchema, { io: 'input' });
        if (required?.includes('projectId')) names.push(name);
      };
      registry.registerAllOnServer(
        { registerTool } as unknown as McpServer,
        { config: { ...config, MCP_BRIDGE_BACKEND: 'remote_relay' } } as unknown as ToolContext,
        undefined,
        only,
      );
      return names;
    };

    expect(needProject(hostedClientTools(GEMINI_CLIENT))).toEqual([]);
    expect(needProject()).toContain('easyeda_board_dimensions');
  });

  it.each([
    undefined,
    '',
    'client-app',
    'https://claude.ai/oauth/mcp-oauth-client-metadata',
    'https://accountlinking.google.com.example/c',
    'http://accountlinking.google.com/c',
  ])('gives %s every tool', (clientId) => {
    expect(hostedClientTools(clientId)).toBeUndefined();
  });
});
