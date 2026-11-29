import { NATIVE_A4 } from '../../fixtures/native-a4-sheet.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvSchema } from '../../../src/config/env.js';
import { registerSchematicLayoutTools } from '../../../src/tools/L2_schematic_layout.js';
import { ToolRegistry } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';

// A single component ('component-u1' / ref 'U1') placed inside the title
// block of the verified standard native A4 frame, so this component
// always yields exactly one TITLE_BLOCK_OVERLAP violation and one proposed
// position move.
const COMPONENT_ITEM = {
  primitiveId: 'component-u1',
  reference: 'U1',
  component_kind: 'part',
  x: 600,
  y: 100,
};
const BOUNDS_ITEM = {
  primitiveId: 'component-u1',
  bounds: { minX: 600, maxX: 640, minY: 80, maxY: 100 },
};

interface BridgeFixtureOptions {
  /** Every connectivity read taken after the first modifyPrimitive call reports the pin as disconnected. */
  breakConnectivityAfterWrite?: boolean;
  changeNoConnectAfterWrite?: boolean;
  overlappingPins?: 'before' | 'after';
  incompleteOccupancy?: boolean;
}

function buildBridgeMock(options: BridgeFixtureOptions = {}) {
  // stableConnectivityRead (src/live/readback.ts) calls readConnectivity
  // repeatedly until two *consecutive* reads match, so the fixture must key
  // off whether a write has actually happened yet -- not off a raw call
  // counter -- otherwise the pre-write "before" checkpoint never stabilizes
  // on a single consistent value.
  let writeHappened = false;
  return vi.fn(async (method: string, params: any) => {
    switch (method) {
      case 'schematic.getSheetInfo':
        return NATIVE_A4;
      case 'schematic.listComponents':
        return options.incompleteOccupancy
          ? {
              total: 2,
              items: [
                COMPONENT_ITEM,
                { ...COMPONENT_ITEM, primitiveId: 'unknown-blocker', reference: 'U2' },
              ],
            }
          : { total: 1, items: [COMPONENT_ITEM] };
      case 'schematic.primitiveBounds':
        return { items: [BOUNDS_ITEM] };
      case 'api.call':
        return {
          result: [
            {
              primitiveId: 'component-u1-pin1',
              pinNumber: '1',
              pinName: 'A',
              x: 600,
              y: 100,
              rotation: 0,
              noConnected: Boolean(options.changeNoConnectAfterWrite && writeHappened),
            },
            ...(options.overlappingPins
              ? [
                  {
                    primitiveId: 'component-u1-pin2',
                    pinNumber: '2',
                    pinName: 'B',
                    x: options.overlappingPins === 'before' || writeHappened ? 600 : 650,
                    y: 100,
                    rotation: 0,
                  },
                ]
              : []),
          ],
        };
      case 'schematic.listNets': {
        if (options.changeNoConnectAfterWrite) return [];
        const disconnected = options.breakConnectivityAfterWrite && writeHappened;
        return disconnected ? [] : [{ netName: 'NET1', nodes: [{ component: 'U1', pin: '1' }] }];
      }
      case 'system.inspectWires':
        return options.overlappingPins
          ? {
              total: 1,
              samples: [{ primitiveId: 'w1', line: [600, 100, 700, 100], net: 'NET1' }],
            }
          : { total: 0, samples: [] };
      case 'schematic.getPrimitiveSnapshot':
        return { primitiveId: params?.primitiveId, position: { x: 600, y: 100 } };
      case 'schematic.modifyPrimitive':
        writeHappened = true;
        return { ok: true };
      case 'schematic.restorePrimitiveSnapshot':
        return { ok: true };
      default:
        throw new Error(`Unexpected method ${method}`);
    }
  });
}

describe('easyeda_schematic_layout_autofix_apply', () => {
  let registry: ToolRegistry;

  beforeEach(() => {
    registry = new ToolRegistry();
    registerSchematicLayoutTools(registry, EnvSchema.parse({ NODE_ENV: 'test' }));
  });

  function makeContext(bridgeCall: ReturnType<typeof buildBridgeMock>): ToolContext {
    return {
      profile: 'pro',
      bridge: { connected: true, call: bridgeCall },
      config: { bridgeTimeoutMs: 1000, artifactDir: '.easyeda-mcp-pro/artifacts' },
      vendors: { lcsc: null, jlcpcb: null, mouser: null, digikey: null },
    };
  }

  it('is registered as confirmWrite:true, high risk', () => {
    const tool = registry.get('easyeda_schematic_layout_autofix_apply');
    expect(tool?.confirmWrite).toBe(true);
    expect(tool?.risk).toBe('high');
  });

  it('rejects a call missing confirmWrite:true via the input schema', () => {
    const tool = registry.get('easyeda_schematic_layout_autofix_apply');
    const parsed = tool?.inputSchema?.safeParse({ projectId: 'project-1' });
    expect(parsed?.success).toBe(false);
  });

  it('dryRun:true computes the preview without opening a transaction or writing', async () => {
    const bridgeCall = buildBridgeMock();
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')
      ?.handler(makeContext(bridgeCall), {
        projectId: 'project-dryrun',
        confirmWrite: true,
        dryRun: true,
      });

    expect(result).toMatchObject({
      dryRun: true,
      applied: false,
      batchesVerified: 0,
    });
    expect(result.violations).toHaveLength(1);
    expect(result.moves).toHaveLength(1);
    expect(bridgeCall).not.toHaveBeenCalledWith('schematic.modifyPrimitive', expect.anything());
    expect(bridgeCall).not.toHaveBeenCalledWith(
      'schematic.getPrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('reports known violations but refuses moves and apply when bystander bounds are unavailable', async () => {
    const bridgeCall = buildBridgeMock({ incompleteOccupancy: true });
    const preview = await registry
      .get('easyeda_schematic_layout_autofix')!
      .handler(makeContext(bridgeCall), {
        projectId: 'project-incomplete-preview',
      });
    expect(preview.unavailablePrimitiveIds).toEqual(['unknown-blocker']);
    expect(preview.violations).toHaveLength(1);
    expect(preview.moves).toEqual([]);
    expect(preview.report.remaining).toEqual([preview.violations[0].id]);
    expect(preview.report.skipped[0].reason).toMatch(/bounds.*unknown-blocker/i);
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')!
      .handler(makeContext(bridgeCall), {
        projectId: 'project-incomplete-apply',
        confirmWrite: true,
      });
    expect(result).toMatchObject({ applied: false, errorCode: 'AUTOFIX_APPLY_FAILED', moves: [] });
    expect(result.error).toMatch(/bounds.*unknown-blocker/i);
    expect(result.transactionState).toBeUndefined();
    expect(bridgeCall).not.toHaveBeenCalledWith('schematic.modifyPrimitive', expect.anything());
    expect(bridgeCall).not.toHaveBeenCalledWith(
      'schematic.getPrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('applies the move and commits when connectivity stays stable across the write batch', async () => {
    const bridgeCall = buildBridgeMock();
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')
      ?.handler(makeContext(bridgeCall), {
        projectId: 'project-apply-stable',
        confirmWrite: true,
      });

    expect(result.applied).toBe(true);
    expect(result.batchesVerified).toBe(1);
    expect(result.report.fixed).toHaveLength(1);
    expect(result.report.remaining).toEqual([]);
    expect(result.transactionState).toBe('committed');
    expect(result.errorCode).toBeUndefined();
    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.modifyPrimitive',
      expect.objectContaining({ primitiveId: 'component-u1' }),
    );
    expect(bridgeCall).not.toHaveBeenCalledWith(
      'schematic.restorePrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('rolls back and reports the failure when the move changes connectivity', async () => {
    const bridgeCall = buildBridgeMock({ breakConnectivityAfterWrite: true });
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')
      ?.handler(makeContext(bridgeCall), {
        projectId: 'project-apply-rollback',
        confirmWrite: true,
      });

    expect(result.applied).toBe(false);
    expect(result.errorCode).toBe('AUTOFIX_ROLLED_BACK');
    expect(result.connectivityDiff?.equal).toBe(false);
    // Rollback means nothing was actually fixed, regardless of what the
    // pre-apply preview proposed.
    expect(result.report.fixed).toEqual([]);
    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.restorePrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('rolls back when native NoConnected changes without a netlist change', async () => {
    const bridgeCall = buildBridgeMock({ changeNoConnectAfterWrite: true });
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')
      ?.handler(makeContext(bridgeCall), {
        projectId: 'project-apply-noconnect-rollback',
        confirmWrite: true,
      });
    expect(result).toMatchObject({
      applied: false,
      errorCode: 'AUTOFIX_ROLLED_BACK',
      connectivityDiff: {
        equal: false,
        pinNetMembership: [],
        noConnects: [
          expect.objectContaining({ after: expect.objectContaining({ pinNumber: '1' }) }),
        ],
      },
    });
    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.restorePrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('preserves ambiguous candidate identities through the read-only fingerprint schema', async () => {
    const bridgeCall = buildBridgeMock({ overlappingPins: 'before' });
    const tool = registry.get('easyeda_schematic_connectivity_fingerprint')!;
    const result = await tool.handler(makeContext(bridgeCall), {
      projectId: 'project-read-ambiguous',
    });
    const endpoint = result.normalized.wireEndpoints[0].endpoints[0];
    expect(endpoint.kind).toBe('unresolved');
    expect(endpoint.candidatePinIds).toHaveLength(2);
    expect(endpoint.candidatePinIds).toEqual([...endpoint.candidatePinIds].sort());
    const parsed = tool.outputSchema!.safeParse(result);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.normalized.wireEndpoints[0].endpoints[0]).toEqual(endpoint);
    expect(bridgeCall).not.toHaveBeenCalledWith('schematic.modifyPrimitive', expect.anything());
  });

  it('refuses an ambiguous baseline before opening a native write transaction', async () => {
    const bridgeCall = buildBridgeMock({ overlappingPins: 'before' });
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')
      ?.handler(makeContext(bridgeCall), {
        projectId: 'project-apply-ambiguous-baseline',
        confirmWrite: true,
      });
    expect(result).toMatchObject({ applied: false, errorCode: 'AUTOFIX_APPLY_FAILED' });
    expect(result.error).toMatch(/ambiguous/i);
    expect(result.transactionState).toBeUndefined();
    expect(bridgeCall).not.toHaveBeenCalledWith('schematic.modifyPrimitive', expect.anything());
    expect(bridgeCall).not.toHaveBeenCalledWith(
      'schematic.getPrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('rolls back when a write introduces another candidate at a previously unique endpoint', async () => {
    const bridgeCall = buildBridgeMock({ overlappingPins: 'after' });
    const tool = registry.get('easyeda_schematic_layout_autofix_apply')!;
    const result = await tool.handler(makeContext(bridgeCall), {
      projectId: 'project-apply-ambiguous-after',
      confirmWrite: true,
      dryRun: false,
    });
    expect(result).toMatchObject({
      applied: false,
      errorCode: 'AUTOFIX_ROLLED_BACK',
      connectivityDiff: {
        equal: false,
        pinNetMembership: [],
        wireEndpoints: [expect.anything()],
      },
    });
    const endpoint = result.connectivityDiff.wireEndpoints[0].after.endpoints[0];
    expect(endpoint).toMatchObject({
      kind: 'unresolved',
      candidatePinIds: expect.arrayContaining([expect.any(String), expect.any(String)]),
    });
    expect(endpoint.candidatePinIds).toHaveLength(2);
    // Structured MCP output must retain ambiguity rather than strip the evidence.
    const parsed = tool.outputSchema!.safeParse(result);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.connectivityDiff.wireEndpoints[0].after.endpoints[0]).toEqual(endpoint);
    expect(bridgeCall).toHaveBeenCalledWith(
      'schematic.restorePrimitiveSnapshot',
      expect.anything(),
    );
  });

  it('reports zero moves as applied:false without any modifyPrimitive calls', async () => {
    // An allowlist that excludes 'component' primitives leaves the
    // TITLE_BLOCK_OVERLAP violation detected but unresolvable.
    const bridgeCall = buildBridgeMock();
    const result = await registry
      .get('easyeda_schematic_layout_autofix_apply')
      ?.handler(makeContext(bridgeCall), {
        projectId: 'project-apply-nomoves',
        confirmWrite: true,
        allowlist: { primitiveTypes: ['text'], properties: ['position'] },
      });

    expect(result.moves).toEqual([]);
    expect(result.applied).toBe(false);
    expect(bridgeCall).not.toHaveBeenCalledWith('schematic.modifyPrimitive', expect.anything());
  });
});
