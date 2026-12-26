import { NATIVE_A4 } from '../../fixtures/native-a4-sheet.js';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  ToolRegistry,
  ErrorCodes,
  remoteRiskForTool,
  projectSessionConsentEligible,
  hostedClientConsentSufficient,
  sideEffectForTool,
  getRequiredToolScopes,
  handleRegisteredToolCall,
} from '../../../src/tools/registry.js';
import { type ToolDefinition, type ToolContext } from '../../../src/tools/types.js';
import { registerBuiltinTools } from '../../../src/tools/register.js';
import { EnvSchema } from '../../../src/config/env.js';
import { checkRemoteScope, requiredScopeForRisk } from '../../../src/remote/scope.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import { REMOTE_RELAY_PROTOCOL_VERSION } from '../../../src/remote/protocol.js';
import { registeredOutputSchema, writePlanOutputSchema } from '../../../src/tools/transaction.js';
import {
  getGlobalMetricsCollector,
  resetGlobalMetricsCollector,
} from '../../../src/observability/index.js';

// ── Default test config ───────────────────────────────────────────────────

const TEST_CONFIG = EnvSchema.parse({ NODE_ENV: 'test' });

// ── Helpers ───────────────────────────────────────────────────────────────

function createMockTool(
  name: string,
  profile: 'core' | 'pro' | 'full' | 'dev' = 'core',
  overrides?: Partial<ToolDefinition>,
): ToolDefinition {
  return {
    name,
    title: name,
    description: `Test tool ${name}`,
    profile,
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    group: 'test',
    version: '1.0.0',
    annotations: { readOnlyHint: true },
    inputSchema: z.object({}),
    outputSchema: z.object({ ok: z.boolean() }),
    handler: async () => ({ ok: true }),
    ...overrides,
  };
}

/** Build a minimal mock MCP server that captures registered handlers. */
function mockMcpServer(): {
  server: Record<string, any>;
  handlers: Map<string, (input: unknown) => Promise<any>>;
} {
  const handlers = new Map<string, (input: unknown) => Promise<any>>();
  const server = {
    registerTool: (name: string, _definition: any, handler: (input: unknown) => Promise<any>) => {
      handlers.set(name, handler);
    },
  };
  return { server, handlers };
}

function mockContext(overrides?: Partial<ToolContext>): ToolContext {
  return {
    profile: 'core',
    bridge: { connected: false, call: vi.fn() },
    config: { bridgeTimeoutMs: 1000, artifactDir: '.easyeda-mcp-pro/artifacts' },
    vendors: {
      lcsc: null,
      jlcpcb: null,
      mouser: null,
      digikey: null,
    },
    ...overrides,
  };
}

function fingerprintReadFixture() {
  return vi.fn(async (method: string, input: unknown) => {
    switch (method) {
      case 'schematic.listComponents':
        return { total: 1, items: [{ primitiveId: 'comp-R1', reference: 'R1' }] };
      case 'api.call':
        expect(input).toEqual({
          path: 'SCH_PrimitiveComponent.getAllPinsByPrimitiveId',
          args: ['comp-R1'],
        });
        return { result: [{ primitiveId: 'pin-1', pinNumber: '1', x: 0, y: 0 }] };
      case 'schematic.listNets':
        return [{ netName: 'GND', nodes: [{ component: 'R1', pin: '1' }] }];
      case 'system.inspectWires':
        return { total: 0, samples: [] };
      default:
        throw new Error('Unexpected bridge method: ' + method);
    }
  });
}

// ── Required-field keys (every tool definition must have these) ────────────

const REQUIRED_TOOL_KEYS: (keyof ToolDefinition)[] = [
  'name',
  'title',
  'description',
  'profile',
  'evidence',
  'risk',
  'confirmWrite',
  'group',
  'version',
  'annotations',
  'inputSchema',
  'outputSchema',
  'handler',
];

// ── Tests ─────────────────────────────────────────────────────────────────

describe('ToolRegistry', () => {
  let registry: ToolRegistry;

  beforeEach(() => {
    registry = new ToolRegistry();
    resetGlobalMetricsCollector();
  });

  describe('basic operations', () => {
    it('should register and retrieve a tool', () => {
      const tool = createMockTool('test_tool');
      registry.register(tool);
      expect(registry.get('test_tool')).toBeDefined();
    });

    it('should throw on duplicate registration', () => {
      registry.register(createMockTool('dup_tool'));
      expect(() => registry.register(createMockTool('dup_tool'))).toThrow(/already registered/);
    });

    it('should return only core tools by default', () => {
      registry.register(createMockTool('core_tool', 'core'));
      registry.register(createMockTool('pro_tool', 'pro'));
      registry.register(createMockTool('full_tool', 'full'));

      const enabled = registry.getEnabledTools();
      expect(enabled).toHaveLength(1);
      expect(enabled[0]?.name).toBe('core_tool');
    });

    it('should include pro tools when profile is pro', () => {
      registry.register(createMockTool('core_tool', 'core'));
      registry.register(createMockTool('pro_tool', 'pro'));
      registry.setProfile('pro');

      const enabled = registry.getEnabledTools();
      expect(enabled).toHaveLength(2);
    });

    it('should return empty for unknown tool', () => {
      expect(registry.get('nonexistent')).toBeUndefined();
    });

    it('should return all tools', () => {
      registry.register(createMockTool('a', 'core'));
      registry.register(createMockTool('b', 'pro'));
      const all = registry.getAllTools();
      expect(all).toHaveLength(2);
    });
  });

  describe('MCP schema dialect compatibility', () => {
    it('publishes only MCP-compatible 2020-12/default schema dialects', async () => {
      const server = new McpServer({ name: 'schema-dialect-test', version: '1.0.0' });
      const client = new Client({ name: 'schema-dialect-client', version: '1.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

      registry.setProfile('dev');
      registerBuiltinTools(registry, TEST_CONFIG);
      registry.registerAllOnServer(server, mockContext({ profile: 'dev' }));

      try {
        await server.connect(serverTransport);
        await client.connect(clientTransport);

        const listed = await client.listTools();
        expect(listed.tools).toHaveLength(registry.getEnabledTools().length);
        expect(listed.tools.length).toBeGreaterThan(0);

        for (const tool of listed.tools) {
          const inputSchema = tool.inputSchema as Record<string, unknown>;
          const outputSchema = tool.outputSchema as Record<string, unknown> | undefined;

          const supportedDialects = [undefined, 'https://json-schema.org/draft/2020-12/schema'];

          expect(supportedDialects, `${tool.name} inputSchema dialect`).toContain(
            inputSchema.$schema,
          );
          expect(outputSchema, `${tool.name} outputSchema`).toBeDefined();
          expect(supportedDialects, `${tool.name} outputSchema dialect`).toContain(
            outputSchema?.$schema,
          );
        }
      } finally {
        await Promise.allSettled([client.close(), server.close()]);
      }
    });
  });

  describe('observability instrumentation', () => {
    it('records successful tool duration through registry wrapper', async () => {
      registry.register(createMockTool('observed_tool', 'core'));
      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('observed_tool')!({});
      const snapshot = getGlobalMetricsCollector().snapshot();

      expect(response.isError).toBeFalsy();
      expect(snapshot.byCategory.analysis.count).toBe(1);
      expect(snapshot.byCategory.analysis.ok).toBe(1);
    });

    it('records failed tool duration through registry wrapper', async () => {
      registry.register(
        createMockTool('observed_failure', 'core', {
          handler: async () => {
            throw new Error('boom');
          },
        }),
      );
      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('observed_failure')!({});
      const snapshot = getGlobalMetricsCollector().snapshot();

      expect(response.isError).toBe(true);
      expect(snapshot.byCategory.analysis.errors).toBe(1);
    });
  });

  describe('getToolDefinitions', () => {
    it('should return metadata for each enabled tool', () => {
      registry.register(createMockTool('tool_a', 'core'));
      registry.register(createMockTool('tool_b', 'pro'));
      registry.setProfile('pro');

      const defs = registry.getToolDefinitions();
      expect(defs).toHaveLength(2);
      for (const d of defs) {
        expect(d).toHaveProperty('name');
        expect(d).toHaveProperty('title');
        expect(d).toHaveProperty('description');
        expect(d).toHaveProperty('profile');
        expect(d).toHaveProperty('risk');
        expect(d).toHaveProperty('confirmWrite');
        expect(d).toHaveProperty('group');
        expect(d).toHaveProperty('version');
        expect(d).toHaveProperty('evidence');
        expect(d).toHaveProperty('annotations');
      }
    });
  });

  describe('getSummary', () => {
    it('should return correct summary snapshot', () => {
      registry.register(createMockTool('t1', 'core'));
      registry.register(createMockTool('t2', 'full'));

      const summary = registry.getSummary();
      expect(summary).toMatchObject({
        total: 2,
        enabled: 1, // core only by default
        profile: 'core',
      });
      expect(typeof summary.serverVersion).toBe('string');
    });
  });

  describe('confirmWrite gate (registry level)', () => {
    it('should reject confirmWrite=true tool when confirmWrite is not true in input', async () => {
      const mutableTool = createMockTool('mutable_tool', 'core', {
        confirmWrite: true,
        risk: 'high',
      });
      registry.register(mutableTool);

      const { server, handlers } = mockMcpServer();
      const ctx = mockContext();
      registry.registerAllOnServer(server as any, ctx);

      const handler = handlers.get('mutable_tool');
      expect(handler).toBeDefined();

      const response = await handler!({});
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain('ERR_CONFIRM_WRITE_REQUIRED');
      expect(response.content[0].text).toContain('confirmWrite=true');
    });

    it('allows an opt-in apply-mode tool to preview without confirmation but still gates apply', async () => {
      const handler = vi.fn(
        async (_ctx, input: { mode?: 'preview' | 'apply'; confirmWrite?: true }) => ({
          ok: true,
          mode: input.mode ?? 'preview',
        }),
      );
      const mutableTool = createMockTool('apply_mode_tool', 'core', {
        confirmWrite: true,
        confirmationPolicy: 'apply-mode',
        risk: 'high',
        inputSchema: z.object({
          mode: z.enum(['preview', 'apply']).default('preview'),
          confirmWrite: z.literal(true).optional(),
        }),
        outputSchema: z.object({ ok: z.boolean(), mode: z.enum(['preview', 'apply']) }),
        handler,
      });
      registry.register(mutableTool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());
      const registered = handlers.get('apply_mode_tool');
      expect(registered).toBeDefined();

      const preview = await registered!({ mode: 'preview' });
      expect(preview.isError).toBeFalsy();
      expect(preview.structuredContent).toMatchObject({ ok: true, mode: 'preview' });
      expect(handler).toHaveBeenCalledTimes(1);

      const blockedApply = await registered!({ mode: 'apply' });
      expect(blockedApply.isError).toBe(true);
      expect(blockedApply.content[0].text).toContain(ErrorCodes.CONFIRM_WRITE_REQUIRED);
      expect(handler).toHaveBeenCalledTimes(1);

      const apply = await registered!({ mode: 'apply', confirmWrite: true });
      expect(apply.isError).toBeFalsy();
      expect(apply.structuredContent).toMatchObject({ ok: true, mode: 'apply' });
      expect(handler).toHaveBeenCalledTimes(2);
    });

    it('should allow confirmWrite=true tool when input has confirmWrite: true', async () => {
      const mutableTool = createMockTool('mutable_tool', 'core', {
        confirmWrite: true,
        risk: 'high',
        outputSchema: z.object({ ok: z.boolean(), written: z.boolean() }),
        handler: async () => ({ ok: true, written: true }),
      });
      registry.register(mutableTool);

      const { server, handlers } = mockMcpServer();
      const ctx = mockContext();
      registry.registerAllOnServer(server as any, ctx);

      const handler = handlers.get('mutable_tool');
      expect(handler).toBeDefined();

      const response = await handler!({ confirmWrite: true });
      expect(response.isError).toBeFalsy();
      expect(response.structuredContent).toMatchObject({ ok: true, written: true });
    });

    it('should return a write transaction plan without executing the handler', async () => {
      const handler = vi.fn(async () => ({ ok: true, written: true }));
      const mutableTool = createMockTool('planned_tool', 'core', {
        confirmWrite: true,
        risk: 'high',
        inputSchema: z.object({
          name: z.string(),
          confirmWrite: z.literal(true),
        }),
        outputSchema: z.object({ ok: z.boolean(), written: z.boolean() }),
        handler,
      });
      registry.register(mutableTool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('planned_tool')!({ name: 'R1', writeMode: 'plan' });

      expect(handler).not.toHaveBeenCalled();
      expect(response.isError).toBeFalsy();
      expect(response.structuredContent).toMatchObject({
        success: true,
        transaction: {
          toolName: 'planned_tool',
          phase: 'plan',
          willApply: false,
          bridgeCallRequired: false,
          confirmWriteRequired: true,
          inputPreview: { name: 'R1' },
          nextStep: { writeMode: 'apply', confirmWrite: true },
        },
      });
    });

    it('should reject invalid writeMode before execution', async () => {
      const handler = vi.fn(async () => ({ ok: true, written: true }));
      const mutableTool = createMockTool('bad_write_mode', 'core', {
        confirmWrite: true,
        risk: 'high',
        outputSchema: z.object({ ok: z.boolean(), written: z.boolean() }),
        handler,
      });
      registry.register(mutableTool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('bad_write_mode')!({
        confirmWrite: true,
        writeMode: 'simulate',
      });

      expect(handler).not.toHaveBeenCalled();
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain(ErrorCodes.INVALID_INPUT);
      expect(response.content[0].text).toContain('writeMode');
    });

    it('should not block confirmWrite=false tools', async () => {
      const readOnlyTool = createMockTool('readonly_tool', 'core', {
        confirmWrite: false,
        handler: async () => ({ ok: true }),
      });
      registry.register(readOnlyTool);

      const { server, handlers } = mockMcpServer();
      const ctx = mockContext();
      registry.registerAllOnServer(server as any, ctx);

      const handler = handlers.get('readonly_tool');
      expect(handler).toBeDefined();

      const response = await handler!({});
      expect(response.isError).toBeFalsy();
    });
  });

  describe('image content', () => {
    it('appends an image content block when the tool defines imageContent', async () => {
      const tool = createMockTool('image_tool', 'core', {
        outputSchema: z.object({ ok: z.boolean(), image_base64: z.string().optional() }),
        handler: async () => ({ ok: true, image_base64: 'ZmFrZS1wbmctYnl0ZXM=' }),
        imageContent: (output) =>
          output.image_base64 ? [{ data: output.image_base64, mimeType: 'image/png' }] : [],
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('image_tool')!({});

      expect(response.isError).toBeFalsy();
      expect(response.content).toHaveLength(2);
      expect(response.content[0]).toMatchObject({ type: 'text' });
      expect(response.content[1]).toEqual({
        type: 'image',
        data: 'ZmFrZS1wbmctYnl0ZXM=',
        mimeType: 'image/png',
      });
    });

    it('omits imageContentOmitFields from structuredContent and the text block once an image block exists', async () => {
      const tool = createMockTool('deduped_image_tool', 'core', {
        outputSchema: z.object({
          ok: z.boolean(),
          image_base64: z.string().optional(),
          other: z.string(),
        }),
        handler: async () => ({ ok: true, image_base64: 'ZmFrZS1wbmctYnl0ZXM=', other: 'kept' }),
        imageContent: (output) =>
          output.image_base64 ? [{ data: output.image_base64, mimeType: 'image/png' }] : [],
        imageContentOmitFields: ['image_base64'],
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('deduped_image_tool')!({});

      // The image is still delivered exactly once, as its own content block...
      expect(response.content).toHaveLength(2);
      expect(response.content[1]).toEqual({
        type: 'image',
        data: 'ZmFrZS1wbmctYnl0ZXM=',
        mimeType: 'image/png',
      });
      // ...but is no longer duplicated into structuredContent or the JSON text block.
      expect(response.structuredContent).toEqual({ ok: true, other: 'kept' });
      expect(response.content[0].text).not.toContain('ZmFrZS1wbmctYnl0ZXM=');
      expect(response.content[0].text).toContain('kept');
    });

    it('does not add an image block when imageContent returns an empty array', async () => {
      const tool = createMockTool('no_image_tool', 'core', {
        outputSchema: z.object({ ok: z.boolean() }),
        handler: async () => ({ ok: true }),
        imageContent: () => [],
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('no_image_tool')!({});
      expect(response.content).toHaveLength(1);
    });

    it('does not add an image block for tools that omit imageContent entirely', async () => {
      const tool = createMockTool('plain_tool', 'core');
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('plain_tool')!({});
      expect(response.content).toHaveLength(1);
    });
  });

  describe('capability scope gate', () => {
    it.each(['schematic:read', 'easyeda:read', 'schematic:write', 'easyeda:write'])(
      'allows a real autofix preview with %s and only read bridge calls',
      async (scope) => {
        registry.setProfile('pro');
        registerBuiltinTools(registry, TEST_CONFIG);
        const call = vi.fn(async (method: string) => {
          switch (method) {
            case 'schematic.getSheetInfo':
              return NATIVE_A4;
            case 'schematic.listComponents':
              return {
                total: 1,
                items: [{ primitiveId: 'comp-R1', reference: 'R1', x: 600, y: 100 }],
              };
            case 'schematic.primitiveBounds':
              return {
                items: [
                  {
                    primitiveId: 'comp-R1',
                    bounds: { minX: 600, maxX: 640, minY: 80, maxY: 100 },
                  },
                ],
              };
            default:
              throw new Error('Unexpected bridge method: ' + method);
          }
        });
        const tool = registry.get('easyeda_schematic_layout_autofix')!;
        expect(remoteRiskForTool(tool)).toBe('read');
        const { server, handlers } = mockMcpServer();
        registry.registerAllOnServer(
          server as any,
          mockContext({
            profile: 'pro',
            bridge: { connected: true, call },
            config: { ...mockContext().config, TOOL_SCOPES: scope },
          }),
        );
        const result = await handlers.get(tool.name)!({ projectId: 'proj-1' });
        expect(result.isError, JSON.stringify(result.structuredContent)).toBeFalsy();
        expect(result.structuredContent).toMatchObject({
          mode: 'preview',
          requiresConfirmWrite: true,
          primitiveCount: 1,
          moves: [expect.objectContaining({ primitiveId: 'comp-R1', property: 'position' })],
        });
        expect(call.mock.calls.map(([method]) => method)).toEqual([
          'schematic.getSheetInfo',
          'schematic.listComponents',
          'schematic.primitiveBounds',
        ]);
      },
    );

    it.each(['pcb:read', 'project:write', 'api:read', 'workflows:read'])(
      'denies autofix preview for unrelated scope %s before RPCs',
      async (scope) => {
        registry.setProfile('pro');
        registerBuiltinTools(registry, TEST_CONFIG);
        const call = vi.fn();
        const result = await handleRegisteredToolCall(
          registry.get('easyeda_schematic_layout_autofix')!,
          mockContext({
            profile: 'pro',
            bridge: { connected: true, call },
            config: { ...mockContext().config, TOOL_SCOPES: scope },
          }),
          { projectId: 'proj-1' },
          undefined,
        );
        expect(result.structuredContent).toMatchObject({ errorCode: ErrorCodes.FORBIDDEN_SCOPE });
        expect(call).not.toHaveBeenCalled();
      },
    );

    it('does not widen the read-only preview exception to changed metadata or other workflows', () => {
      registry.setProfile('pro');
      registerBuiltinTools(registry, TEST_CONFIG);
      const tool = registry.get('easyeda_schematic_layout_autofix')!;
      expect(getRequiredToolScopes(tool)).toEqual([
        'schematic:read',
        'easyeda:read',
        'schematic:write',
      ]);
      for (const override of [
        { risk: 'medium' as const },
        { confirmWrite: true },
        { annotations: { readOnlyHint: false } },
        { sideEffect: 'design-mutation' as const },
        { name: 'unreviewed_workflow' },
      ]) {
        expect(getRequiredToolScopes({ ...tool, ...override })).toEqual(['schematic:write']);
      }
    });

    it.each(['schematic:read', 'easyeda:read', 'schematic:write', 'easyeda:write'])(
      'computes the real connectivity fingerprint using only read RPCs with %s',
      async (scope) => {
        registry.setProfile('pro');
        registerBuiltinTools(registry, TEST_CONFIG);
        const call = fingerprintReadFixture();
        const { server, handlers } = mockMcpServer();
        registry.registerAllOnServer(
          server as any,
          mockContext({
            profile: 'pro',
            bridge: { connected: true, call },
            config: { ...mockContext().config, TOOL_SCOPES: scope },
          }),
        );
        const name = 'easyeda_schematic_connectivity_fingerprint';
        const response = await handlers.get(name)!({ projectId: 'proj-1' });
        expect(response.isError, JSON.stringify(response.structuredContent)).toBeFalsy();
        expect(response.structuredContent).toMatchObject({
          componentCount: 1,
          netCount: 1,
          hash: expect.any(String),
          normalized: { pinNetMembership: expect.arrayContaining([expect.any(Object)]) },
        });
        expect(call.mock.calls.map(([method]) => method)).toEqual([
          'schematic.listComponents',
          'api.call',
          'schematic.listNets',
          'system.inspectWires',
        ]);
      },
    );

    it('discovers and invokes the read-only fingerprint through the MCP client', async () => {
      registry.setProfile('pro');
      registerBuiltinTools(registry, TEST_CONFIG);
      const server = new McpServer({ name: 'fingerprint-scope-test', version: '1.0.0' });
      const client = new Client({ name: 'fingerprint-scope-client', version: '1.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const call = fingerprintReadFixture();
      registry.registerAllOnServer(
        server,
        mockContext({
          profile: 'pro',
          bridge: { connected: true, call },
          config: { ...mockContext().config, TOOL_SCOPES: 'schematic:read' },
        }),
      );
      try {
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        const name = 'easyeda_schematic_connectivity_fingerprint';
        const listed = await client.listTools();
        expect(listed.tools.find((tool) => tool.name === name)?.annotations).toMatchObject({
          readOnlyHint: true,
          idempotentHint: true,
        });
        const result = await client.callTool({ name, arguments: { projectId: 'proj-1' } });
        expect(result.isError).toBeFalsy();
        expect(result.structuredContent).toMatchObject({ hash: expect.any(String) });
        expect(call).toHaveBeenCalledTimes(4);
      } finally {
        await Promise.allSettled([client.close(), server.close()]);
      }
    });

    it('still requires explicit confirmation for autofix apply with write scope', async () => {
      registry.setProfile('pro');
      registerBuiltinTools(registry, TEST_CONFIG);
      const call = vi.fn();
      const result = await handleRegisteredToolCall(
        registry.get('easyeda_schematic_layout_autofix_apply')!,
        mockContext({
          profile: 'pro',
          bridge: { connected: true, call },
          config: { ...mockContext().config, TOOL_SCOPES: 'schematic:write' },
        }),
        { projectId: 'proj-1' },
        undefined,
      );
      expect(result.structuredContent).toMatchObject({
        errorCode: ErrorCodes.CONFIRM_WRITE_REQUIRED,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it.each(['pcb:read', 'project:write', 'api:read', 'workflows:read'])(
      'denies unrelated scope %s before any fingerprint RPC',
      async (scope) => {
        registry.setProfile('pro');
        registerBuiltinTools(registry, TEST_CONFIG);
        const call = vi.fn();
        const { server, handlers } = mockMcpServer();
        registry.registerAllOnServer(
          server as any,
          mockContext({
            profile: 'pro',
            bridge: { connected: true, call },
            config: { ...mockContext().config, TOOL_SCOPES: scope },
          }),
        );
        const response = await handlers.get('easyeda_schematic_connectivity_fingerprint')!({
          projectId: 'proj-1',
        });
        expect(response.structuredContent).toMatchObject({ errorCode: ErrorCodes.FORBIDDEN_SCOPE });
        expect(call).not.toHaveBeenCalled();
      },
    );

    it.each(['schematic:read', 'easyeda:read'])(
      'does not grant autofix apply or transaction reservation to %s',
      async (scope) => {
        registry.setProfile('pro');
        registerBuiltinTools(registry, TEST_CONFIG);
        const call = vi.fn();
        const { server, handlers } = mockMcpServer();
        registry.registerAllOnServer(
          server as any,
          mockContext({
            profile: 'pro',
            bridge: { connected: true, call },
            config: { ...mockContext().config, TOOL_SCOPES: scope },
          }),
        );
        for (const name of [
          'easyeda_schematic_layout_autofix_apply',
          'easyeda_project_begin_transaction',
        ]) {
          const result = await handlers.get(name)!({ projectId: 'proj-1', confirmWrite: true });
          expect(result.structuredContent, name).toMatchObject({
            errorCode: ErrorCodes.FORBIDDEN_SCOPE,
          });
        }
        expect(call).not.toHaveBeenCalled();
      },
    );

    it('should allow all tools when TOOL_SCOPES is empty', async () => {
      const tool = createMockTool('scope_default_allow', 'core');
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const response = await handlers.get('scope_default_allow')!({});
      expect(response.isError).toBeFalsy();
      expect(response.structuredContent).toMatchObject({ ok: true });
    });

    it('should reject a tool when configured scopes do not include the required capability', async () => {
      const tool = createMockTool('scope_denied_write', 'core', {
        group: 'schematic',
        confirmWrite: true,
        risk: 'high',
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(
        server as any,
        mockContext({ config: { ...mockContext().config, TOOL_SCOPES: 'schematic:read' } }),
      );

      const response = await handlers.get('scope_denied_write')!({ confirmWrite: true });
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain(ErrorCodes.FORBIDDEN_SCOPE);
      expect(response.structuredContent).toMatchObject({
        errorCode: ErrorCodes.FORBIDDEN_SCOPE,
        details: { requiredScopes: ['schematic:write'] },
      });
    });

    it('should allow a tool when configured scopes include the required capability', async () => {
      const tool = createMockTool('scope_allowed_write', 'core', {
        group: 'schematic',
        confirmWrite: true,
        risk: 'high',
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(
        server as any,
        mockContext({ config: { ...mockContext().config, TOOL_SCOPES: 'schematic:write' } }),
      );

      const response = await handlers.get('scope_allowed_write')!({ confirmWrite: true });
      expect(response.isError).toBeFalsy();
      expect(response.structuredContent).toMatchObject({ ok: true });
    });
  });

  it('delivers an artifact-export approval error to a strict MCP client', async () => {
    const server = new McpServer({ name: 'artifact-export-test', version: '1.0.0' });
    const registered = new ToolRegistry();
    registered.register(
      createMockTool('approval_gated_export', 'core', {
        sideEffect: 'artifact-write',
        outputSchema: z.object({
          project_id: z.string(),
          format: z.string(),
          exported: z.boolean(),
        }),
        handler: async () => {
          throw new Error('Native export approval required');
        },
      }),
    );
    registered.registerAllOnServer(server, mockContext());
    const client = new Client({ name: 'strict-artifact-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const result = await client.callTool({ name: 'approval_gated_export', arguments: {} });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toMatchObject({
        errorCode: ErrorCodes.TOOL_EXECUTION,
        message: expect.stringContaining('Native export approval required'),
      });
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('advertises artifact-export approval errors without weakening successful result validation', () => {
    const exportTool = createMockTool('artifact_export_contract', 'core', {
      sideEffect: 'artifact-write',
      outputSchema: z.object({
        project_id: z.string(),
        format: z.string(),
        exported: z.boolean(),
      }),
    });
    const advertised = registeredOutputSchema(exportTool);
    const approvalError = {
      errorCode: ErrorCodes.REMOTE_RELAY,
      message: 'Remote approval required',
      details: { remoteCode: 'APPROVAL_REQUIRED', approvalId: 'appr_test' },
    };
    expect(advertised.safeParse(approvalError).success).toBe(true);
    expect(advertised.safeParse({ project_id: 'qa', format: 'csv', exported: true }).success).toBe(
      true,
    );
    expect(exportTool.outputSchema.safeParse(approvalError).success).toBe(false);
    expect(
      registeredOutputSchema(createMockTool('strict_read_contract')).safeParse(approvalError)
        .success,
    ).toBe(false);
  });

  describe('structured error codes', () => {
    it('should return ERR_INVALID_INPUT on ZodError', async () => {
      const tool = createMockTool('zod_fail', 'core', {
        inputSchema: z.object({ requiredField: z.string() }),
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const handler = handlers.get('zod_fail');
      expect(handler).toBeDefined();

      // Missing required field
      const response = await handler!({});
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain(ErrorCodes.INVALID_INPUT);
    });

    it('should return ERR_TOOL_OUTPUT_INVALID when handler result violates outputSchema', async () => {
      const tool = createMockTool('bad_output', 'core', {
        outputSchema: z.object({ ok: z.boolean() }),
        handler: async () => ({ ok: 'not-a-boolean' }) as never,
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const handler = handlers.get('bad_output');
      expect(handler).toBeDefined();

      const response = await handler!({});
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain(ErrorCodes.TOOL_OUTPUT_INVALID);
      expect(response.structuredContent).toMatchObject({
        errorCode: ErrorCodes.TOOL_OUTPUT_INVALID,
        details: { toolName: 'bad_output' },
      });
    });

    it('should return ERR_TOOL_EXECUTION on generic handler failure', async () => {
      const tool = createMockTool('fail_tool', 'core', {
        confirmWrite: false,
        handler: async () => {
          throw new Error('Something went wrong');
        },
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const handler = handlers.get('fail_tool');
      expect(handler).toBeDefined();

      const response = await handler!({});
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain(ErrorCodes.TOOL_EXECUTION);
    });

    it('should return ERR_BRIDGE_DISCONNECTED on bridge error', async () => {
      const tool = createMockTool('bridge_fail', 'core', {
        handler: async () => {
          throw new Error('Bridge not connected');
        },
      });
      registry.register(tool);

      const { server, handlers } = mockMcpServer();
      registry.registerAllOnServer(server as any, mockContext());

      const handler = handlers.get('bridge_fail');
      expect(handler).toBeDefined();

      const response = await handler!({});
      expect(response.isError).toBe(true);
      expect(response.content[0].text).toContain(ErrorCodes.BRIDGE_DISCONNECTED);
    });

    it('should have all error codes defined and non-empty', () => {
      const codes = Object.values(ErrorCodes);
      expect(codes.length).toBeGreaterThan(0);
      for (const code of codes) {
        expect(code).toMatch(/^ERR_/);
        expect(code.length).toBeGreaterThan(5);
      }
    });
  });

  describe('tool completeness guard (real tools)', () => {
    it('every registered built-in tool must have all required fields', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      const allTools = registry.getAllTools();

      expect(allTools.length).toBeGreaterThan(20); // sanity: at least 20 tools

      for (const tool of allTools) {
        for (const key of REQUIRED_TOOL_KEYS) {
          expect(tool).toHaveProperty(key);
          // String fields must be non-empty
          if (key === 'name' || key === 'title' || key === 'group') {
            expect((tool as any)[key]).toBeTruthy();
          }
          // version must be semver-like
          if (key === 'version') {
            expect(tool.version).toMatch(/^\d+\.\d+\.\d+$/);
          }
        }
        // confirmWrite must be boolean
        expect(typeof tool.confirmWrite).toBe('boolean');

        // group must be a known value
        expect([
          'diagnostics',
          'schematic',
          'bom',
          'drc-erc',
          'board',
          'export',
          'pcb-constraints',
          'pcb-write',
          'visual',
          'catalog',
          'library',
          'design-rules',
          'workflows',
          'simulation',
          'project',
        ]).toContain(tool.group);

        // profile must be valid
        expect(['core', 'pro', 'full', 'dev', 'experimental']).toContain(tool.profile);

        // risk must be valid
        expect(['low', 'medium', 'high']).toContain(tool.risk);
      }
    });

    it('every confirmWrite:true tool has risk medium or high', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      const allTools = registry.getAllTools();

      for (const tool of allTools) {
        if (tool.confirmWrite) {
          expect(['medium', 'high']).toContain(tool.risk);
        }
      }
    });
  });

  describe('directory annotation contract', () => {
    it('explicitly declares bounded versus external access for the full default catalog', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      for (const tool of registry.getAllTools()) {
        expect(typeof tool.annotations.readOnlyHint, tool.name).toBe('boolean');
        expect(typeof tool.annotations.openWorldHint, tool.name).toBe('boolean');
        expect(typeof tool.annotations.destructiveHint, tool.name).toBe('boolean');
      }
      for (const name of [
        'easyeda_bom_validate',
        'easyeda_bom_sourcing',
        'easyeda_bom_quality_report',
        'easyeda_schematic_search_device',
        'easyeda_catalog_verify_device',
        'easyeda_extension_call',
      ]) {
        expect(registry.get(name)?.annotations.openWorldHint, name).toBe(true);
      }
      for (const name of [
        'easyeda_health_check',
        'easyeda_api_read',
        'easyeda_bom_generate',
        'easyeda_schematic_components',
        'easyeda_pcb_components',
        'easyeda_project_list',
        'easyeda_simulate_transient',
      ]) {
        expect(registry.get(name)?.annotations.openWorldHint, name).toBe(false);
      }
    });

    it('requires explicit hints even for opt-in development tools and Cloud configuration', () => {
      const optionalConfig = EnvSchema.parse({
        NODE_ENV: 'test',
        MCP_BRIDGE_BACKEND: 'remote_relay',
        BRIDGE_RAW_EXEC_ENABLED: true,
        MCP_RAW_EXEC_EXPERIMENTAL: true,
        BRIDGE_HOT_SWAP_ENABLED: true,
      });
      registerBuiltinTools(registry, optionalConfig);
      expect(registry.get('easyeda_execute')).toBeDefined();
      expect(registry.get('easyeda_dev_hot_swap')).toBeDefined();
      for (const tool of registry.getAllTools()) {
        expect(typeof tool.annotations.readOnlyHint, tool.name).toBe('boolean');
        expect(typeof tool.annotations.destructiveHint, tool.name).toBe('boolean');
        expect(typeof tool.annotations.openWorldHint, tool.name).toBe('boolean');
      }
      expect(registry.get('easyeda_bom_export')?.annotations.destructiveHint).toBe(false);
    });

    it('publishes actual UI, destructive and external effects on the MCP wire', async () => {
      registry.setProfile('experimental');
      registerBuiltinTools(registry, TEST_CONFIG);
      const server = new McpServer({ name: 'directory-annotation-test', version: '1.0.0' });
      const client = new Client({ name: 'directory-annotation-client', version: '1.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      registry.registerAllOnServer(server, mockContext({ profile: 'experimental' }));
      try {
        await server.connect(serverTransport);
        await client.connect(clientTransport);
        const listed = await client.listTools();
        expect(listed.tools).toHaveLength(registry.getAllTools().length);
        for (const tool of listed.tools) {
          expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe('boolean');
          expect(typeof tool.annotations?.destructiveHint, tool.name).toBe('boolean');
          expect(typeof tool.annotations?.openWorldHint, tool.name).toBe('boolean');
        }
        const expected = {
          easyeda_run_self_test: [true, false, false],
          easyeda_canvas_capture: [true, false, false],
          easyeda_canvas_capture_region: [false, false, false],
          easyeda_canvas_locate: [false, false, false],
          easyeda_schematic_capture_full_page: [false, false, false],
          easyeda_schematic_validate_netlist: [false, false, false],
          easyeda_rule_check_summary: [false, false, false],
          easyeda_bom_sourcing: [true, false, true],
          easyeda_schematic_delete_primitive: [false, true, false],
          easyeda_schematic_modify_primitive: [false, true, false],
          easyeda_project_save: [false, true, false],
          easyeda_schematic_set_title_block: [false, true, false],
          easyeda_pcb_modify_component: [false, true, false],
          easyeda_pcb_export_route_context: [false, false, false],
          easyeda_extension_call: [false, true, true],
        };
        for (const [name, [readOnlyHint, destructiveHint, openWorldHint]] of Object.entries(
          expected,
        )) {
          expect(listed.tools.find((tool) => tool.name === name)?.annotations, name).toMatchObject({
            readOnlyHint,
            destructiveHint,
            openWorldHint,
          });
        }
      } finally {
        await Promise.allSettled([client.close(), server.close()]);
      }
    });

    it('keeps only previously reviewed native routine overwrites eligible while telling the host they overwrite', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      for (const name of [
        'easyeda_schematic_modify_primitive',
        'easyeda_schematic_set_pin_no_connect',
        'easyeda_schematic_set_title_block',
        'easyeda_project_save',
        'easyeda_pcb_modify_component',
      ]) {
        const tool = registry.get(name)!;
        expect(tool.annotations.destructiveHint, name).toBe(true);
        expect(projectSessionConsentEligible(tool), name).toBe(true);
        expect(projectSessionConsentEligible({ ...tool, risk: 'high' }), name).toBe(false);
        expect(
          projectSessionConsentEligible({ ...tool, sideEffect: 'external-action' }),
          name,
        ).toBe(false);
      }
      for (const name of [
        'easyeda_schematic_delete_primitive',
        'easyeda_pcb_delete_component',
        'easyeda_pcb_rebuild_copper',
        'easyeda_export_fabrication_package',
        'easyeda_library_update_device_metadata',
      ]) {
        expect(projectSessionConsentEligible(registry.get(name)!), name).toBe(false);
      }
    });

    it('requires the export boundary for additive DSN file creation', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      const tool = registry.get('easyeda_pcb_export_route_context')!;
      expect(sideEffectForTool(tool)).toBe('artifact-write');
      expect(remoteRiskForTool(tool)).toBe('export');
      expect(projectSessionConsentEligible(tool)).toBe(true);
    });
  });

  describe('operations the AI app permission already covers in Hosted Cloud', () => {
    const covered = (name: string, input: unknown = {}) => {
      const tool = registry.get(name);
      if (!tool) throw new Error(`Unknown tool: ${name}`);
      return hostedClientConsentSufficient(tool, input);
    };

    it('covers drawing, board work, view changes, checks and exports', () => {
      registerBuiltinTools(registry, { ...TEST_CONFIG, TOOL_PROFILE: 'full' });
      for (const name of [
        'easyeda_schematic_place_component',
        'easyeda_document_activate',
        'easyeda_project_open',
        'easyeda_project_begin_transaction',
        'easyeda_schematic_sync_to_pcb',
        'easyeda_pcb_import_from_schematic',
        'easyeda_pcb_add_via',
        'easyeda_pcb_set_board_outline',
        'easyeda_workflow_led_blinker',
        'easyeda_drc_run',
        'easyeda_export_gerbers',
      ]) {
        expect(covered(name), name).toBe(true);
      }
      expect(covered('easyeda_schematic_batch_write', { operations: [{ action: 'create' }] })).toBe(
        true,
      );
    });

    it('keeps the EasyEDA prompt for deletions, raw code and unreviewed tools', () => {
      registerBuiltinTools(registry, { ...TEST_CONFIG, TOOL_PROFILE: 'full' });
      for (const name of [
        'easyeda_schematic_delete_primitive',
        'easyeda_pcb_delete_component',
        'easyeda_api_call',
        'easyeda_project_close',
        'easyeda_library_update_device_metadata',
      ]) {
        expect(covered(name), name).toBe(false);
      }
      expect(
        covered('easyeda_schematic_batch_write', {
          operations: [{ action: 'create' }, { action: 'delete' }],
        }),
      ).toBe(false);
      const unreviewed = { ...registry.get('easyeda_schematic_add_text')!, name: 'easyeda_new' };
      expect(hostedClientConsentSufficient(unreviewed, {})).toBe(false);
    });

    it('lets a write permission update the PCB from the schematic without a dialog', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      const tool = registry.get('easyeda_pcb_import_from_schematic')!;
      expect(tool.profile).toBe('core');
      expect(remoteRiskForTool(tool)).toBe('write');
    });
  });

  describe('project-scoped native consent eligibility', () => {
    it('uses an explicit allowlist for routine design writes and local exports', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      const eligible = (name: string) => {
        const tool = registry.get(name);
        if (!tool) throw new Error(`Unknown tool: ${name}`);
        return projectSessionConsentEligible(tool);
      };
      for (const name of [
        'easyeda_schematic_add_text',
        'easyeda_schematic_add_wire',
        'easyeda_schematic_place_component',
        'easyeda_schematic_modify_primitive',
        'easyeda_project_save',
        'easyeda_pcb_add_text',
        'easyeda_pcb_add_track',
        'easyeda_pcb_modify_component',
        'easyeda_export_pdf',
        'easyeda_export_gerbers',
      ])
        expect(eligible(name), name).toBe(true);

      for (const name of [
        'easyeda_schematic_delete_primitive',
        'easyeda_schematic_batch_write',
        'easyeda_schematic_sync_to_pcb',
        'easyeda_pcb_add_via',
        'easyeda_pcb_delete_component',
        'easyeda_api_call',
      ])
        expect(eligible(name), name).toBe(false);

      expect(
        projectSessionConsentEligible(
          createMockTool('future_unknown_write', 'core', {
            risk: 'medium',
            confirmWrite: true,
          }),
        ),
      ).toBe(false);
      expect(
        projectSessionConsentEligible(
          createMockTool('external-action', 'core', {
            risk: 'medium',
            sideEffect: 'external-action',
            confirmWrite: true,
          }),
        ),
      ).toBe(false);
      expect(
        projectSessionConsentEligible(
          createMockTool('destructive-export', 'core', {
            risk: 'medium',
            sideEffect: 'artifact-write',
            annotations: { destructiveHint: true },
          }),
        ),
      ).toBe(false);
    });
  });

  describe('remote risk policy', () => {
    it('derives legacy side effects from confirmWrite when metadata is absent', () => {
      expect(sideEffectForTool(createMockTool('read'))).toBe('read-only');
      expect(
        sideEffectForTool(createMockTool('write', 'core', { confirmWrite: true, risk: 'medium' })),
      ).toBe('design-mutation');
    });

    it.each([
      {
        label: 'high-risk confirmWrite tool',
        tool: createMockTool('high_write', 'core', { risk: 'high', confirmWrite: true }),
        expected: 'destructive',
      },
      {
        label: 'medium-risk confirmWrite tool',
        tool: createMockTool('medium_write', 'core', { risk: 'medium', confirmWrite: true }),
        expected: 'write',
      },
      {
        label: 'low-risk read tool',
        tool: createMockTool('low_read', 'core', { risk: 'low', confirmWrite: false }),
        expected: 'read',
      },
      {
        label: 'high-risk export tool',
        tool: createMockTool('high_export', 'core', {
          group: 'export',
          risk: 'high',
          confirmWrite: true,
          sideEffect: 'artifact-write',
        }),
        expected: 'export',
      },
      {
        label: 'read-only tool in the export documentation group',
        tool: createMockTool('read_only_export_group', 'core', {
          group: 'export',
          risk: 'low',
          confirmWrite: false,
          sideEffect: 'read-only',
        }),
        expected: 'read',
      },
      {
        label: 'raw execution tool',
        tool: createMockTool('easyeda_execute', 'dev', {
          risk: 'low',
          confirmWrite: false,
        }),
        expected: 'destructive',
      },
      {
        label: 'medium-risk tool that declares it changes nothing',
        tool: createMockTool('medium_check', 'core', {
          risk: 'medium',
          confirmWrite: false,
          sideEffect: 'read-only',
        }),
        expected: 'read',
      },
      {
        label: 'medium-risk tool with an undeclared effect',
        tool: createMockTool('medium_silent', 'core', {
          risk: 'medium',
          confirmWrite: false,
          annotations: { readOnlyHint: false },
        }),
        expected: 'write',
      },
      {
        label: 'medium-risk tool that asks for write confirmation despite its hint',
        tool: createMockTool('medium_contradiction', 'core', {
          risk: 'medium',
          confirmWrite: true,
          annotations: { readOnlyHint: true },
        }),
        expected: 'write',
      },
    ] as const)('classifies $label as $expected', ({ tool, expected }) => {
      expect(remoteRiskForTool(tool)).toBe(expected);
    });

    it('needs only the read scope for every check that changes nothing', () => {
      registerBuiltinTools(registry, { ...TEST_CONFIG, TOOL_PROFILE: 'full' });
      for (const name of [
        'easyeda_drc_run',
        'easyeda_erc_run',
        'easyeda_post_write_qa',
        'easyeda_pcb_production_review',
        'easyeda_power_tree_analyze',
        'easyeda_semantic_erc_validate',
        'easyeda_bom_validate',
        'easyeda_bom_sourcing',
        'easyeda_bom_quality_report',
      ]) {
        const tool = registry.get(name)!;
        expect(requiredScopeForRisk(remoteRiskForTool(tool)), name).toBe('easyeda.read');
      }
      // Nothing that confirms, exports or mutates slipped into the read tier.
      for (const tool of registry.getAllTools())
        if (tool.confirmWrite || tool.annotations.destructiveHint)
          expect(remoteRiskForTool(tool), tool.name).not.toBe('read');
    });

    it('classifies ordinary PCB trace and reversible component moves as writes', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      for (const name of ['easyeda_pcb_add_track', 'easyeda_pcb_modify_component']) {
        const tool = registry.get(name);
        expect(tool, name).toBeDefined();
        expect(remoteRiskForTool(tool!), name).toBe('write');
        expect(requiredScopeForRisk(remoteRiskForTool(tool!)), name).toBe('easyeda.write');
      }
    });

    it('enumerates every built-in high-risk tool and classifies non-export tools as destructive', () => {
      registerBuiltinTools(registry, TEST_CONFIG);
      const highRiskTools = registry
        .getAllTools()
        .filter((tool) => tool.risk === 'high')
        .sort((left, right) => left.name.localeCompare(right.name));

      expect(highRiskTools.map((tool) => tool.name)).toEqual([
        'easyeda_api_call',
        'easyeda_extension_call',
        'easyeda_pcb_add_region',
        'easyeda_pcb_add_via',
        'easyeda_pcb_add_zone',
        'easyeda_pcb_autoroute',
        'easyeda_pcb_delete_component',
        'easyeda_pcb_floorplan',
        'easyeda_pcb_import_dxf_outline',
        'easyeda_pcb_place_batch',
        'easyeda_pcb_place_component',
        'easyeda_pcb_place_component_group',
        'easyeda_pcb_rebuild_copper',
        'easyeda_pcb_route_path_plan',
        'easyeda_pcb_set_board_outline',
        'easyeda_project_close',
        'easyeda_schematic_batch_write',
        'easyeda_schematic_layout_autofix_apply',
      ]);

      for (const tool of highRiskTools) {
        expect(tool.group).not.toBe('export');
        expect(remoteRiskForTool(tool), tool.name).toBe('destructive');
      }
    });

    it('requires project_admin and rejects write-only identity for high-risk tools', () => {
      const riskLevel = remoteRiskForTool(
        createMockTool('high_scope_tool', 'core', { risk: 'high', confirmWrite: true }),
      );

      expect(requiredScopeForRisk(riskLevel)).toBe('easyeda.project_admin');
      expect(checkRemoteScope({ userId: 'writer', scopes: ['easyeda.write'] }, riskLevel)).toEqual({
        ok: false,
        code: 'SCOPE_MISSING',
        message: 'Remote tool requires easyeda.project_admin.',
      });
      expect(
        checkRemoteScope({ userId: 'admin', scopes: ['easyeda.project_admin'] }, riskLevel),
      ).toEqual({ ok: true });
    });
  });

  // ── Original tests preserved below ──────────────────────────────────────

  it('should expose runtime inventory in core and generic API call in full profile', () => {
    registerBuiltinTools(registry, TEST_CONFIG);

    expect(registry.get('easyeda_api_inventory')).toBeDefined();
    expect(registry.get('easyeda_api_call')).toBeDefined();
    expect(registry.getEnabledTools().some((tool) => tool.name === 'easyeda_api_inventory')).toBe(
      true,
    );
    expect(registry.getEnabledTools().some((tool) => tool.name === 'easyeda_api_call')).toBe(false);

    registry.setProfile('full');
    expect(registry.getEnabledTools().some((tool) => tool.name === 'easyeda_api_call')).toBe(true);
  });

  it('exposes a lower-privilege API read tool without weakening the write tool', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const read = registry.get('easyeda_api_read');
    const write = registry.get('easyeda_api_call');
    expect(read).toMatchObject({
      profile: 'full',
      risk: 'low',
      sideEffect: 'read-only',
      confirmWrite: false,
      annotations: { readOnlyHint: true, destructiveHint: false },
    });
    expect(write).toMatchObject({
      risk: 'high',
      confirmWrite: true,
      annotations: { readOnlyHint: false, destructiveHint: true },
    });
    expect(remoteRiskForTool(read!)).toBe('read');
    expect(remoteRiskForTool(write!)).toBe('destructive');
    expect(getRequiredToolScopes(read!)).toEqual(['api:read']);
    expect(getRequiredToolScopes(write!)).toEqual(['api:write']);
    const hotSwap = registry.get('easyeda_dev_hot_swap');
    if (hotSwap) {
      expect(getRequiredToolScopes(hotSwap)).toEqual(['bridge:execute']);
    }
    const regression = registry.get('easyeda_live_write_regression');
    if (regression) {
      expect(getRequiredToolScopes(regression)).toEqual(['diagnostics:write']);
    }
    const mockDiagnosticsWrite = createMockTool('custom_diag_tool', 'core', {
      group: 'diagnostics',
      confirmWrite: true,
    });
    expect(getRequiredToolScopes(mockDiagnosticsWrite)).toEqual(['diagnostics:write']);
    const bridgeCall = vi.fn().mockResolvedValue({
      path: 'PCB_PrimitiveVia.getAll',
      result: [{ state: { PrimitiveId: 'via-a' } }],
    });
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    await expect(
      read?.handler(context, {
        path: 'PCB_PrimitiveVia.getAll',
        args: [],
      }),
    ).resolves.toMatchObject({ ok: true, result: [{ state: { PrimitiveId: 'via-a' } }] });
    expect(bridgeCall).toHaveBeenCalledWith('api.read', {
      path: 'PCB_PrimitiveVia.getAll',
      args: [],
    });
    await expect(
      read?.handler(context, {
        path: 'PCB_PrimitiveVia.create',
        args: [],
      }),
    ).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/allowlist/) });
    await expect(
      read?.handler(context, {
        path: 'PCB_PrimitiveVia.getAllAndDelete',
        args: [],
      }),
    ).resolves.toMatchObject({ ok: false, error: expect.stringMatching(/allowlist/) });
    // The MCP server rejects non-reviewed methods even when the bridge is mocked.
    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(write?.confirmWrite).toBe(true);
  });

  it('allows the specific audited #944 paths and preserves typed wrong-focus errors', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const read = registry.get('easyeda_api_read');
    const bridgeCall = vi.fn().mockResolvedValue({ result: [{ state: { PrimitiveId: 'pad' } }] });
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    const paths = [
      'PCB_PrimitivePad.getAll',
      'PCB_PrimitivePad.get',
      'PCB_PrimitivePad.getAllPrimitiveId',
      'PCB_PrimitiveVia.get',
      'PCB_PrimitiveVia.getAllPrimitiveId',
      'PCB_PrimitivePoured.getAllPrimitiveId',
      'SCH_PrimitiveWire.getAllPrimitiveId',
      'DMT_Board.getAllBoardsInfo',
      'DMT_Schematic.getCurrentSchematicPageInfo',
      'DMT_Schematic.getAllSchematicPagesInfo',
    ];
    for (const path of paths) {
      await expect(read?.handler(context, { path })).resolves.toMatchObject({ ok: true });
    }
    expect(bridgeCall).toHaveBeenCalledTimes(paths.length);
    for (const path of [
      'PCB_Drc.check',
      'PCB_PrimitivePad.modify',
      'DMT_Schematic.createSchematic',
      'PCB_PrimitivePad.getAllAndDelete',
    ]) {
      await expect(read?.handler(context, { path })).resolves.toMatchObject({ ok: false });
    }
    expect(bridgeCall).toHaveBeenCalledTimes(paths.length);
    bridgeCall.mockRejectedValueOnce(
      Object.assign(new Error('Cannot read PCB: focused document is Sheet A (type 1).'), {
        code: 'CONTEXT_UNAVAILABLE',
        data: { focusedName: 'Sheet A', focusedDocumentType: 1 },
      }),
    );
    await expect(
      read?.handler(context, { path: 'PCB_PrimitivePad.getAll' }),
    ).resolves.toMatchObject({
      ok: false,
      error_code: 'CONTEXT_UNAVAILABLE',
      details: { focusedName: 'Sheet A', focusedDocumentType: 1 },
    });
  });

  it('preserves the context error code without inventing invalid native detail objects', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const read = registry.get('easyeda_api_read');
    const bridgeCall = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('document unloaded'), {
          code: 'CONTEXT_UNAVAILABLE',
          data: null,
        }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error('document missing'), {
          code: 'CONTEXT_UNAVAILABLE',
          data: ['not an object'],
        }),
      )
      .mockRejectedValueOnce(
        Object.assign(new Error('native runtime crashed'), {
          code: 'NATIVE_ERROR',
          data: { internal: 'not public' },
        }),
      );
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    for (const expected of ['document unloaded', 'document missing']) {
      const result = await read?.handler(context, { path: 'PCB_PrimitivePad.getAll' });
      expect(result).toMatchObject({
        ok: false,
        error: expected,
        error_code: 'CONTEXT_UNAVAILABLE',
      });
      expect(result).not.toHaveProperty('details');
    }
    const unexpected = await read?.handler(context, { path: 'PCB_PrimitivePad.getAll' });
    expect(unexpected).toMatchObject({ ok: false, error: 'native runtime crashed' });
    expect(unexpected).not.toHaveProperty('error_code');
    expect(unexpected).not.toHaveProperty('details');
    expect(bridgeCall).toHaveBeenCalledTimes(3);
  });

  it('forwards reviewed aliases with compact defaults and explicit deep introspection', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_read');
    const bridgeCall = vi
      .fn()
      .mockResolvedValueOnce({ result: [{ state: { PrimitiveId: 'via-2' } }] })
      .mockResolvedValueOnce({
        path: 'dmt_Pcb.getCurrentPcbInfo',
        resolvedPath: 'eda.dmt_Pcb.getCurrentPcbInfo',
        result: { pcb: true },
      });
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    await expect(
      tool?.handler(context, { path: 'pcb_PrimitiveVia.getAll' }),
    ).resolves.toMatchObject({ ok: true, path: 'pcb_PrimitiveVia.getAll' });
    await expect(
      tool?.handler(context, {
        path: 'dmt_Pcb.getCurrentPcbInfo',
        args: [3, 'layer', true, null],
        maxDepth: 9,
        includeMethods: true,
      }),
    ).resolves.toMatchObject({
      ok: true,
      path: 'dmt_Pcb.getCurrentPcbInfo',
      resolvedPath: 'eda.dmt_Pcb.getCurrentPcbInfo',
      result: { pcb: true },
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(1, 'api.read', {
      path: 'pcb_PrimitiveVia.getAll',
      args: [],
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'api.read', {
      path: 'dmt_Pcb.getCurrentPcbInfo',
      args: [3, 'layer', true, null],
      maxDepth: 9,
      includeMethods: true,
    });
  });

  it('rejects non-reviewed native methods and malformed arguments before bridge invocation', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_read');
    const bridgeCall = vi.fn();
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    for (const path of [
      'DMT_Project.createProject',
      'DMT_Project.save',
      'PCB_PrimitiveVia.getState_Designator',
      'PCB_PrimitiveVia.getAllAndDelete',
      'SYS_Shell.exec',
    ]) {
      await expect(tool?.handler(context, { path, args: [] })).resolves.toMatchObject({
        ok: false,
      });
    }
    for (const args of [
      [{ nested: 'not scalar' }],
      [Number.NaN],
      [Infinity],
      Array.from({ length: 9 }, () => 'x'),
    ]) {
      await expect(
        tool?.handler(context, {
          path: 'PCB_PrimitiveVia.getAll',
          args,
        }),
      ).rejects.toBeDefined();
    }
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('returns explicit error for bridge failure without inventing a successful read', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_read');
    const bridgeCall = vi
      .fn()
      .mockRejectedValueOnce(new Error('native PCB focus unavailable'))
      .mockRejectedValueOnce('non-Error rejection');
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    await expect(
      tool?.handler(context, { path: 'PCB_PrimitiveVia.getAll' }),
    ).resolves.toMatchObject({ ok: false, error: 'native PCB focus unavailable' });
    await expect(
      tool?.handler(context, { path: 'PCB_PrimitiveVia.getAll' }),
    ).resolves.toMatchObject({ ok: false, error: 'non-Error rejection' });
    expect(bridgeCall).toHaveBeenCalledTimes(2);
  });

  it('forwards includeMethods only on explicit opt-in for the high-risk API tool', async () => {
    registry.setProfile('full');
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_call');
    const bridgeCall = vi.fn().mockResolvedValue({
      path: 'SCH_PrimitiveWire.getAll',
      result: [],
    });
    const context = mockContext({
      profile: 'full',
      bridge: { connected: true, call: bridgeCall } as ToolContext['bridge'],
    });
    await tool?.handler(context, { path: 'SCH_PrimitiveWire.getAll', confirmWrite: true });
    await tool?.handler(context, {
      path: 'SCH_PrimitiveWire.getAll',
      confirmWrite: true,
      maxDepth: 8,
      includeMethods: true,
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(1, 'api.call', {
      path: 'SCH_PrimitiveWire.getAll',
      args: [],
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'api.call', {
      path: 'SCH_PrimitiveWire.getAll',
      args: [],
      maxDepth: 8,
      includeMethods: true,
    });
  });

  it('should not register easyeda_execute by default even for dev profile', () => {
    registry.setProfile('dev');
    registerBuiltinTools(registry, TEST_CONFIG);

    expect(registry.get('easyeda_execute')).toBeUndefined();
    expect(registry.getEnabledTools().some((tool) => tool.name === 'easyeda_execute')).toBe(false);
  });

  it('should register easyeda_execute only when both raw execution gates are enabled', () => {
    const config = EnvSchema.parse({
      NODE_ENV: 'test',
      BRIDGE_RAW_EXEC_ENABLED: 'true',
      MCP_RAW_EXEC_EXPERIMENTAL: 'true',
    });

    registry.setProfile('dev');
    registerBuiltinTools(registry, config);

    expect(registry.get('easyeda_execute')).toBeDefined();
    expect(registry.getEnabledTools().some((tool) => tool.name === 'easyeda_execute')).toBe(true);
  });

  it('reports a create call of easyeda_api_call that returns nothing as a failure', async () => {
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_call');
    const bridgeCall = vi
      .fn()
      .mockResolvedValueOnce({ path: 'DMT_Project.createProject', result: null })
      .mockResolvedValueOnce({ path: 'DMT_Project.createProject', result: undefined })
      .mockResolvedValueOnce({ path: 'DMT_Project.getAllProjectsUuid', result: null })
      .mockResolvedValueOnce({ path: 'DMT_Schematic.createSchematic', result: 'sch-uuid' });
    const context = {
      profile: 'full',
      bridge: { connected: true, call: bridgeCall },
      config: { bridgeTimeoutMs: 1000, artifactDir: '.easyeda-mcp-pro/artifacts' },
    } as unknown as ToolContext;

    await expect(
      tool?.handler(context, {
        path: 'DMT_Project.createProject',
        args: ['x'],
        confirmWrite: true,
      }),
    ).resolves.toMatchObject({
      ok: false,
      path: 'DMT_Project.createProject',
      error: expect.stringMatching(/nothing was created/),
    });
    await expect(
      tool?.handler(context, {
        path: 'DMT_Project.createProject',
        args: ['x'],
        confirmWrite: true,
      }),
    ).resolves.toMatchObject({
      ok: false,
      path: 'DMT_Project.createProject',
      error: expect.stringMatching(/undefined.*nothing was created/),
    });
    await expect(
      tool?.handler(context, { path: 'DMT_Project.getAllProjectsUuid', args: [] }),
    ).resolves.toMatchObject({ ok: true, result: null });
    await expect(
      tool?.handler(context, {
        path: 'DMT_Schematic.createSchematic',
        args: [],
        confirmWrite: true,
      }),
    ).resolves.toMatchObject({ ok: true, result: 'sch-uuid' });
  });

  it('should require confirmation before generic API write calls reach the bridge', async () => {
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_call');
    const bridgeCall = vi.fn();
    const context: ToolContext = {
      profile: 'full',
      bridge: {
        connected: true,
        call: bridgeCall,
      },
      config: {
        bridgeTimeoutMs: 1000,
        artifactDir: '.easyeda-mcp-pro/artifacts',
      },
    } as unknown as ToolContext;

    const result = await tool?.handler(context, {
      path: 'SCH_PrimitiveWire.create',
      args: [],
      confirmWrite: false,
    });

    expect(result).toMatchObject({
      ok: false,
      path: 'SCH_PrimitiveWire.create',
      requires_confirmation: true,
    });
    expect(bridgeCall).not.toHaveBeenCalled();

    const projectResult = await tool?.handler(context, {
      path: 'DMT_Project.createProject',
      args: ['folder'],
      confirmWrite: false,
    });
    expect(projectResult).toMatchObject({
      ok: false,
      path: 'DMT_Project.createProject',
      requires_confirmation: true,
    });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('forwards an optional maxDepth of easyeda_api_call to the bridge', async () => {
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_api_call');
    const bridgeCall = vi.fn().mockResolvedValue({ path: 'PCB_Drc.check', result: [] });
    const context = {
      profile: 'full',
      bridge: { connected: true, call: bridgeCall },
      config: { bridgeTimeoutMs: 1000, artifactDir: '.easyeda-mcp-pro/artifacts' },
    } as unknown as ToolContext;

    await tool?.handler(context, { path: 'PCB_Drc.getCurrentRuleConfiguration', args: [] });
    await tool?.handler(context, {
      path: 'PCB_Drc.getCurrentRuleConfiguration',
      args: [],
      maxDepth: 10,
    });

    expect(bridgeCall).toHaveBeenNthCalledWith(1, 'api.call', {
      path: 'PCB_Drc.getCurrentRuleConfiguration',
      args: [],
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'api.call', {
      path: 'PCB_Drc.getCurrentRuleConfiguration',
      args: [],
      maxDepth: 10,
    });
  });

  it('should intercept "Bridge not connected" errors and return friendly error content', async () => {
    const tool = createMockTool('test_bridge_fail');
    tool.handler = async () => {
      throw new Error('Bridge not connected. Cannot call method "SCH_PrimitiveWire.getAll".');
    };
    registry.register(tool);

    let registeredHandler: ((input: unknown) => Promise<any>) | null = null;
    const mockMcpServer = {
      registerTool: (name: string, definition: any, handler: any) => {
        registeredHandler = handler;
      },
    } as unknown as any;

    const context: ToolContext = {
      profile: 'core',
      bridge: { connected: false, call: vi.fn() },
      config: { bridgeTimeoutMs: 1000, artifactDir: 'dir' },
    } as unknown as ToolContext;

    registry.registerAllOnServer(mockMcpServer, context);
    expect(registeredHandler).toBeDefined();

    const response = await registeredHandler!({});
    expect(response.isError).toBe(true);
    expect(response.content[0].text).toContain('Bridge connection failed');
    expect(response.content[0].text).toContain('EasyEDA Pro is not running');
  });
});

describe('registered output schema compatibility', () => {
  it('uses an open object schema for confirmWrite tools to avoid SDK union conversion crashes', () => {
    const tool = createMockTool('confirm_output_schema', 'core', { confirmWrite: true });
    const schema = registeredOutputSchema(tool);

    expect(schema.safeParse({ arbitrary: 'tool output' }).success).toBe(true);
    expect(schema.safeParse({ success: true, transaction: {} }).success).toBe(true);
  });

  it('keeps transaction plan schema strict for internal validation', () => {
    expect(writePlanOutputSchema.safeParse({ success: true, transaction: {} }).success).toBe(false);
  });
});

describe('ToolRegistry remote relay backend', () => {
  it('uses the real paired gateway with read scope and no approval for the fingerprint', async () => {
    const gateway = new RemoteGateway();
    gateway.requireExplicitProjectSelection();
    const identity = { userId: 'fingerprint-reader', scopes: ['easyeda.read'] as const };
    const call = fingerprintReadFixture();
    const session = gateway.registerExtension({
      connectionId: 'fingerprint-fixture',
      mode: 'hosted',
      extensionVersion: '1.24.5',
      activeProject: { projectId: 'proj-1', documentId: 'page-1', documentType: 'schematic' },
      dispatch: async (request) => {
        expect(request.riskLevel).toBe('read');
        expect(request.requiresApproval).toBe(false);
        return {
          protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
          type: 'tool_response',
          messageId: 'response-' + request.messageId,
          sessionId: request.sessionId,
          requestMessageId: request.messageId,
          timestamp: new Date().toISOString(),
          ok: true,
          result: await call(request.toolName, request.input),
          durationMs: 1,
        };
      },
    });
    const code = gateway.createPairingCode({ identity, sessionId: session.sessionId });
    expect(gateway.completePairing({ identity, code, sessionId: session.sessionId })).toBe(true);
    expect(gateway.selectPairedProject(identity, session.sessionId)).toBe(true);
    const registry = new ToolRegistry();
    registry.setProfile('pro');
    registerBuiltinTools(registry, TEST_CONFIG);
    const tool = registry.get('easyeda_schematic_connectivity_fingerprint')!;
    const ctx = mockContext({
      profile: 'pro',
      config: {
        ...mockContext().config,
        MCP_BRIDGE_BACKEND: 'remote_relay',
        TOOL_SCOPES: 'schematic:read',
      },
      remote: { gateway },
    });
    const input = { projectId: 'proj-1', remoteSessionId: session.sessionId };
    const authInfo = {
      clientId: 'fixture-client',
      scopes: ['easyeda:read'],
      extra: { sub: identity.userId },
    };
    const result = await handleRegisteredToolCall(tool, ctx, input, { authInfo });
    expect(result.structuredContent).toMatchObject({ hash: expect.any(String), componentCount: 1 });
    expect(call).toHaveBeenCalledTimes(4);
    const denied = await handleRegisteredToolCall(tool, ctx, input, {
      authInfo: { ...authInfo, scopes: ['easyeda:write'] },
    });
    expect(denied.isError).toBe(true);
    expect(denied.structuredContent).toMatchObject({
      errorCode: ErrorCodes.REMOTE_RELAY,
      details: { remoteCode: 'SCOPE_MISSING', status: 403 },
    });
    expect(call).toHaveBeenCalledTimes(4);
  });

  it('advertises relay session and approval controls in remote MCP tool schemas', async () => {
    const routeToolRequest = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_schema',
      toolName: 'schematic.getDocument',
      result: { ok: true },
      durationMs: 1,
    }));
    const domainHandler = vi.fn(async (ctx: ToolContext, input: { query: string }) => {
      await ctx.bridge.call('schematic.getDocument', input);
      return { ok: true };
    });
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_schema_tool', 'core', {
        inputSchema: z.object({ query: z.string() }),
        handler: domainHandler as ToolDefinition['handler'],
      }),
    );

    let registeredDefinition: { inputSchema: z.ZodType } | undefined;
    let registeredHandler:
      ((input: unknown, extra: unknown) => Promise<Record<string, unknown>>) | undefined;
    registry.registerAllOnServer(
      {
        registerTool: (
          _name: string,
          definition: { inputSchema: z.ZodType },
          handler: (input: unknown, extra: unknown) => Promise<Record<string, unknown>>,
        ) => {
          registeredDefinition = definition;
          registeredHandler = handler;
        },
      } as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: {
          gateway: {
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    const parsed = registeredDefinition?.inputSchema.parse({
      query: 'current',
      remoteSessionId: 'sess_schema',
      remoteApprovalId: 'appr_schema',
    }) as Record<string, unknown>;
    expect(parsed).toEqual({
      query: 'current',
      remoteSessionId: 'sess_schema',
      remoteApprovalId: 'appr_schema',
    });

    await registeredHandler?.(parsed, {
      authInfo: {
        clientId: 'client-schema',
        scopes: ['easyeda:read'],
        extra: { sub: 'user-schema' },
      },
    });

    expect(domainHandler).toHaveBeenCalledWith(expect.any(Object), { query: 'current' });
    expect(routeToolRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess_schema',
        input: { query: 'current' },
      }),
    );
    expect(routeToolRequest.mock.calls[0]?.[0]).not.toHaveProperty('approvalId');
  });

  it('keeps Remote Relay controls out of strict refined domain schemas', async () => {
    const domainHandler = vi.fn(async (_ctx, input: { mode: 'preview' | 'apply' }) => ({
      ok: true,
      mode: input.mode,
    }));
    const strictRefinedSchema = z
      .object({ mode: z.enum(['preview', 'apply']) })
      .strict()
      .refine((value) => value.mode.length > 0);
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_strict_refined', 'core', {
        inputSchema: strictRefinedSchema,
        outputSchema: z.object({ ok: z.boolean(), mode: z.enum(['preview', 'apply']) }),
        handler: domainHandler,
      }),
    );

    let registeredInput: z.ZodType | undefined;
    const { server, handlers } = mockMcpServer();
    const originalRegister = server.registerTool;
    server.registerTool = ((name: string, definition: any, handler: any) => {
      registeredInput = definition.inputSchema;
      return originalRegister(name, definition, handler);
    }) as typeof server.registerTool;
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: {
          gateway: {
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    const wireInput = {
      mode: 'preview' as const,
      remoteSessionId: 'sess_strict',
      remoteApprovalId: 'appr_strict',
    };
    const advertised = registeredInput?.safeParse(wireInput);
    expect(advertised?.success).toBe(true);

    const response = await handlers.get('remote_strict_refined')!(wireInput, {});
    expect(response.isError).toBeFalsy();
    expect(domainHandler).toHaveBeenCalledWith(expect.any(Object), { mode: 'preview' });
  });

  it('does not advertise Remote Relay controls in local bridge mode', () => {
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('local_schema_tool', 'core', {
        inputSchema: z.object({ query: z.string() }),
      }),
    );
    let registeredInput: z.ZodType | undefined;
    registry.registerAllOnServer(
      {
        registerTool: (_name: string, definition: { inputSchema: z.ZodType }) => {
          registeredInput = definition.inputSchema;
        },
      } as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'local_bridge',
        },
      }),
    );

    expect(registeredInput).toBeInstanceOf(z.ZodObject);
    expect((registeredInput as z.ZodObject).shape).not.toHaveProperty('remoteSessionId');
    expect((registeredInput as z.ZodObject).shape).not.toHaveProperty('remoteApprovalId');
  });
  it('routes bridge calls through RemoteGateway when MCP_BRIDGE_BACKEND=remote_relay', async () => {
    const routeToolRequest = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_1',
      toolName: 'schematic.listComponents',
      result: { ok: true },
      durationMs: 4,
    }));
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_read_tool', 'core', {
        inputSchema: z.object({ remoteSessionId: z.string().optional() }),
        handler: async (ctx) =>
          await ctx.bridge.call(
            'schematic.listComponents',
            { includeHidden: false },
            { timeoutMs: 123 },
          ),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: {
          gateway: {
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    const headers = new Map<string, string>([
      ['x-remote-user-id', 'user-a'],
      ['x-remote-scopes', 'easyeda.read'],
    ]);
    const response = await handlers.get('remote_read_tool')!(
      { remoteSessionId: 'sess_1' },
      { requestInfo: { headers } },
    );

    expect(response.isError).toBeFalsy();
    expect(routeToolRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess_1',
        toolName: 'schematic.listComponents',
        riskLevel: 'read',
        input: { includeHidden: false },
        deadlineMs: 123,
      }),
    );
    expect(routeToolRequest.mock.calls[0]?.[0].identity).toMatchObject({
      userId: 'user-a',
      scopes: ['easyeda.read'],
    });
  });

  it('classifies a high-risk confirmWrite tool as destructive for Remote Relay authorization', async () => {
    const authorizeToolInvocation = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_high_risk',
      grantId: 'grant_high_risk',
    }));
    const revokeInvocationGrant = vi.fn(() => true);
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_high_risk_tool', 'core', {
        risk: 'high',
        confirmWrite: true,
        inputSchema: z.object({ confirmWrite: z.literal(true) }),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: {
          gateway: {
            authorizeToolInvocation,
            revokeInvocationGrant,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    const response = await handlers.get('remote_high_risk_tool')!(
      {
        confirmWrite: true,
        remoteSessionId: 'sess_high_risk',
        remoteApprovalId: 'approval_high_risk',
      },
      {
        authInfo: {
          clientId: 'client-a',
          scopes: ['easyeda:write'],
          extra: { sub: 'user-a' },
        },
      },
    );

    expect(response.isError).toBeFalsy();
    expect(authorizeToolInvocation).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'remote_high_risk_tool',
        riskLevel: 'destructive',
        approvalId: 'approval_high_risk',
      }),
    );
    expect(revokeInvocationGrant).toHaveBeenCalledWith('grant_high_risk');
  });

  it('authorizes a risky MCP invocation once and reuses its private grant for every bridge call', async () => {
    const authorizeToolInvocation = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_2',
      grantId: 'grant_1',
      riskLevel: 'export' as const,
    }));
    const routeToolRequest = vi.fn(async (input: { toolName: string }) => ({
      ok: true as const,
      sessionId: 'sess_2',
      toolName: input.toolName,
      result: { ok: true },
      durationMs: 7,
    }));
    const revokeInvocationGrant = vi.fn(() => true);
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_export_tool', 'core', {
        group: 'export',
        risk: 'high',
        confirmWrite: true,
        sideEffect: 'artifact-write',
        inputSchema: z.object({ confirmWrite: z.boolean() }),
        handler: async (ctx) => {
          await ctx.bridge.call('board.prepareExport', { format: 'zip' });
          await ctx.bridge.call('board.exportGerbers', { format: 'zip' });
          return { ok: true };
        },
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: {
          gateway: {
            authorizeToolInvocation,
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
            revokeInvocationGrant,
          } as any,
        },
      }),
    );

    const response = await handlers.get('remote_export_tool')!(
      {
        confirmWrite: true,
        remoteSessionId: 'sess_2',
        remoteApprovalId: 'appr_1',
      },
      {
        authInfo: {
          clientId: 'client-a',
          scopes: ['easyeda:export'],
          extra: { sub: 'user-a' },
        },
      },
    );

    expect(response.isError).toBeFalsy();
    expect(authorizeToolInvocation).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess_2',
        toolName: 'remote_export_tool',
        riskLevel: 'export',
        input: { confirmWrite: true },
        approvalId: 'appr_1',
      }),
    );
    expect(routeToolRequest).toHaveBeenCalledTimes(2);
    expect(routeToolRequest).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        sessionId: 'sess_2',
        toolName: 'board.prepareExport',
        riskLevel: 'export',
        input: { format: 'zip' },
        grantId: 'grant_1',
      }),
    );
    expect(routeToolRequest).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        sessionId: 'sess_2',
        toolName: 'board.exportGerbers',
        grantId: 'grant_1',
      }),
    );
    expect(revokeInvocationGrant).toHaveBeenCalledWith('grant_1');
    expect(routeToolRequest.mock.calls[0]?.[0].identity).toMatchObject({
      userId: 'user-a',
      scopes: ['easyeda.export'],
    });
  });

  it('keeps every native call of an approved destructive invocation inside its grant', async () => {
    // The gateway rates this tool destructive by name, while its metadata says write.
    const gateway = new RemoteGateway();
    const dispatched: string[] = [];
    const session = gateway.registerExtension({
      connectionId: 'delete-fixture',
      mode: 'self_hosted',
      extensionVersion: '1.32.0',
      activeProject: { projectId: 'proj-1', documentId: 'page-1', documentType: 'schematic' },
      requestApproval: () => undefined,
      dispatch: async (request) => {
        dispatched.push(request.toolName);
        return {
          protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
          type: 'tool_response',
          messageId: `response-${request.messageId}`,
          sessionId: request.sessionId,
          requestMessageId: request.messageId,
          timestamp: new Date().toISOString(),
          ok: true,
          result: {},
          durationMs: 1,
        };
      },
    });
    const identity = { userId: 'user-a', scopes: ['easyeda.project_admin'] as const };
    const pairing = { identity: { ...identity, scopes: [...identity.scopes] } };
    const code = gateway.createPairingCode({ ...pairing, sessionId: session.sessionId });
    expect(gateway.completePairing({ ...pairing, code, sessionId: session.sessionId })).toBe(true);
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('easyeda_schematic_delete_primitive', 'core', {
        risk: 'medium',
        confirmWrite: true,
        inputSchema: z.object({ confirmWrite: z.literal(true) }),
        handler: async (ctx) => {
          await ctx.bridge.call('system.getStatus', {});
          await ctx.bridge.call('schematic.deletePrimitive', { primitiveIds: ['text-1'] });
          return { ok: true };
        },
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: { gateway },
      }),
    );
    const handler = handlers.get('easyeda_schematic_delete_primitive') as (
      input: unknown,
      extra: unknown,
    ) => Promise<any>;
    const extra = {
      authInfo: {
        clientId: 'client-a',
        scopes: ['easyeda.project_admin'],
        extra: { sub: 'user-a' },
      },
    };

    const pending = await handler({ confirmWrite: true }, extra);
    const approvalId = /appr_[\w-]+/.exec(JSON.stringify(pending))?.[0] as string;
    expect(
      gateway.resolveApprovalFromExtension({
        sessionId: session.sessionId,
        approvalId,
        result: 'approved',
      }),
    ).toBe(true);
    const response = await handler({ confirmWrite: true, remoteApprovalId: approvalId }, extra);

    expect(JSON.stringify(response)).not.toContain('APPROVAL_NOT_APPROVED');
    expect(response.isError).toBeFalsy();
    expect(dispatched).toEqual(['system.getStatus', 'schematic.deletePrimitive']);
  });

  it('uses the configured Remote Relay session id when request input omits one', async () => {
    const routeToolRequest = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_configured',
      toolName: 'schematic.getDocument',
      result: { ok: true },
      durationMs: 2,
    }));
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_configured_session_tool', 'core', {
        handler: async (ctx) => await ctx.bridge.call('schematic.getDocument'),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
          MCP_REMOTE_SESSION_ID: 'sess_configured',
        },
        remote: {
          gateway: {
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    const response = await handlers.get('remote_configured_session_tool')!({}, {});

    expect(response.isError).toBeFalsy();
    expect(routeToolRequest).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'sess_configured' }),
    );
  });

  it('surfaces Remote Relay routing failures as structured tool errors', async () => {
    const routeToolRequest = vi.fn(async () => ({
      ok: false as const,
      status: 424,
      code: 'SESSION_DISCONNECTED' as const,
      message: 'Paired EasyEDA extension is disconnected.',
    }));
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_failure_tool', 'core', {
        inputSchema: z.object({ remoteSessionId: z.string().optional() }),
        handler: async (ctx) => await ctx.bridge.call('schematic.getDocument'),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
        remote: {
          gateway: {
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    const response = await handlers.get('remote_failure_tool')!({ remoteSessionId: 'missing' });

    expect(response.isError).toBe(true);
    expect(response.structuredContent).toMatchObject({
      errorCode: ErrorCodes.REMOTE_RELAY,
      details: {
        toolName: 'remote_failure_tool',
        remoteCode: 'SESSION_DISCONNECTED',
        status: 424,
      },
    });
    expect(response.content[0].text).toContain('SESSION_DISCONNECTED');
  });

  it('surfaces a missing RemoteGateway when remote backend is enabled', async () => {
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_missing_gateway_tool', 'core', {
        handler: async (ctx) => await ctx.bridge.call('schematic.getDocument'),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
        },
      }),
    );

    const response = await handlers.get('remote_missing_gateway_tool')!({});

    expect(response.isError).toBe(true);
    expect(response.content[0].text).toContain('no RemoteGateway is configured');
  });

  it('accepts Remote Relay identity from OAuth client id when no subject claim exists', async () => {
    const routeToolRequest = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_client',
      toolName: 'schematic.getDocument',
      result: { ok: true },
      durationMs: 2,
    }));
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_client_identity_tool', 'core', {
        handler: async (ctx) => await ctx.bridge.call('schematic.getDocument'),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
          MCP_REMOTE_SESSION_ID: 'sess_client',
        },
        remote: {
          gateway: {
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    await handlers.get('remote_client_identity_tool')!(
      {},
      {
        authInfo: { clientId: 'client-only', scopes: ['easyeda:read'], extra: {} },
      },
    );

    expect(routeToolRequest.mock.calls[0]?.[0].identity).toMatchObject({
      userId: 'client-only',
      scopes: ['easyeda.read'],
    });
  });

  it('ignores non-scalar debug identity headers instead of stringifying objects', async () => {
    const routeToolRequest = vi.fn(async () => ({
      ok: true as const,
      sessionId: 'sess_headers',
      toolName: 'schematic.getDocument',
      result: { ok: true },
      durationMs: 2,
    }));
    const registry = new ToolRegistry();
    registry.register(
      createMockTool('remote_non_scalar_headers_tool', 'core', {
        handler: async (ctx) => await ctx.bridge.call('schematic.getDocument'),
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as any,
      mockContext({
        config: {
          bridgeTimeoutMs: 1000,
          artifactDir: '.easyeda-mcp-pro/artifacts',
          bridgeHost: '127.0.0.1',
          bridgePort: 49620,
          MCP_BRIDGE_BACKEND: 'remote_relay',
          MCP_REMOTE_SESSION_ID: 'sess_headers',
        },
        remote: {
          gateway: {
            routeToolRequest,
            captureFollowedSelection: () => undefined,
            usesSampleBoard: () => false,
          } as any,
        },
      }),
    );

    await handlers.get('remote_non_scalar_headers_tool')!(
      {},
      {
        requestInfo: { headers: { 'x-remote-user-id': { bad: 'object' } } },
      },
    );

    expect(routeToolRequest.mock.calls[0]?.[0].identity).toBeUndefined();
  });
});

describe('expected document guard input forwarding #946', () => {
  it('forwards a typed expected PCB UUID from the MCP schema to the bridge and exposes the checked target', async () => {
    const registry = new ToolRegistry();
    const bridgeCall = vi.fn(async (method: string) =>
      method === 'system.getStatus'
        ? { documentTargetGuard: true }
        : {
            primitiveIds: ['segment-1'],
            targetDocument: { uuid: 'pcb-copy', name: 'Copy', documentType: 'pcb' },
          },
    );
    registry.register(
      createMockTool('easyeda_pcb_add_track', 'core', {
        group: 'pcb-write',
        risk: 'high',
        confirmWrite: true,
        inputSchema: z.object({ confirmWrite: z.literal(true) }),
        outputSchema: z.object({ ok: z.boolean() }),
        handler: async (ctx) => {
          await ctx.bridge.call('schematic.listNets', { projectId: 'project-1' });
          await ctx.bridge.call('pcb.addTrack', { netName: 'GND', points: [] });
          return { ok: true };
        },
      }),
    );
    const tool = registry.get('easyeda_pcb_add_track')!;
    expect(
      tool.inputSchema.safeParse({ confirmWrite: true, expectedPcbUuid: 'pcb-copy' }).success,
    ).toBe(true);
    expect(tool.inputSchema.safeParse({ confirmWrite: true, expectedPcbUuid: '' }).success).toBe(
      false,
    );

    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as never,
      mockContext({ bridge: { connected: true, call: bridgeCall } }),
    );
    const result = await handlers.get('easyeda_pcb_add_track')!({
      confirmWrite: true,
      expectedPcbUuid: 'pcb-copy',
    });
    expect(result.isError).not.toBe(true);
    expect(bridgeCall).toHaveBeenCalledWith(
      'pcb.addTrack',
      {
        netName: 'GND',
        points: [],
        expectedPcbUuid: 'pcb-copy',
      },
      undefined,
    );
    expect(bridgeCall).toHaveBeenCalledWith('system.getStatus', {});
    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.listNets',
      { projectId: 'project-1' },
      undefined,
    );
    expect(result.structuredContent.targetDocument).toEqual({
      uuid: 'pcb-copy',
      name: 'Copy',
      documentType: 'pcb',
    });
  });
});

describe('stale extension guard compatibility #946', () => {
  it('rejects guarded writes if the connected extension does not advertise the guard', async () => {
    const registry = new ToolRegistry();
    const bridgeCall = vi.fn(async () => ({ capabilities: ['pcb.addTrack'] }));
    registry.register(
      createMockTool('easyeda_pcb_add_track', 'core', {
        confirmWrite: true,
        group: 'pcb-write',
        inputSchema: z.object({ confirmWrite: z.literal(true) }),
        handler: async (ctx) => {
          await ctx.bridge.call('pcb.addTrack', {});
          return { ok: true };
        },
      }),
    );
    const { server, handlers } = mockMcpServer();
    registry.registerAllOnServer(
      server as never,
      mockContext({ bridge: { connected: true, call: bridgeCall } }),
    );
    const result = await handlers.get('easyeda_pcb_add_track')!({
      expectedPcbUuid: 'copied-board',
      confirmWrite: true,
    });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('TARGET_DOCUMENT_GUARD_UNAVAILABLE');
    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(bridgeCall).toHaveBeenCalledWith('system.getStatus', {});
  });
});
