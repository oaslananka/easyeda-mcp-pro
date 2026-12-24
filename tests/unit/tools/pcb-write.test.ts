import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ToolRegistry, handleRegisteredToolCall } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';
import { registerPcbWriteTools } from '../../../src/tools/L1_pcb_write.js';
import { EnvSchema } from '../../../src/config/env.js';

const mmToPcbMil = (millimetres: number): number => millimetres / 0.0254;
import {
  getGlobalTransactionManager,
  resetGlobalTransactionManagerForTests,
} from '../../../src/transactions/manager.js';

describe('PCB Write Tools', () => {
  let registry: ToolRegistry;
  let context: ToolContext;
  let bridgeCall: any;

  beforeEach(() => {
    registry = new ToolRegistry();
    const config = EnvSchema.parse({ NODE_ENV: 'test' });
    registerPcbWriteTools(registry, config);
    resetGlobalTransactionManagerForTests();

    bridgeCall = vi.fn();

    context = {
      profile: 'full',
      bridge: {
        connected: true,
        call: vi.fn((method: string, params: unknown) =>
          method === 'api.call' &&
          (params as { path?: string })?.path === 'DMT_Project.getCurrentProjectInfo'
            ? Promise.resolve({ result: { uuid: 'project-uuid-1' } })
            : bridgeCall(method, params),
        ) as ToolContext['bridge']['call'],
      },
      config: {
        bridgeTimeoutMs: 1000,
        artifactDir: '.easyeda-mcp-pro/artifacts',
      },
      vendors: {
        lcsc: null,
        jlcpcb: null,
        mouser: null,
        digikey: null,
      },
    };
  });

  it('should register all 13 PCB write tools', () => {
    expect(registry.get('easyeda_pcb_place_component')).toBeDefined();
    expect(registry.get('easyeda_pcb_add_track')).toBeDefined();
    expect(registry.get('easyeda_pcb_add_region')).toBeDefined();
    expect(registry.get('easyeda_pcb_add_via')).toBeDefined();
    expect(registry.get('easyeda_pcb_add_zone')).toBeDefined();
    expect(registry.get('easyeda_pcb_rebuild_copper')).toBeDefined();
    expect(registry.get('easyeda_pcb_delete_component')).toBeDefined();
    expect(registry.get('easyeda_pcb_modify_component')).toBeDefined();
    expect(registry.get('easyeda_pcb_place_batch')).toBeDefined();
    expect(registry.get('easyeda_pcb_place_component_group')).toBeDefined();
    expect(registry.get('easyeda_pcb_route_path_plan')).toBeDefined();
    expect(registry.get('easyeda_pcb_add_text')).toBeDefined();
    expect(registry.get('easyeda_pcb_add_silkscreen_line')).toBeDefined();
  });

  it('easyeda_pcb_place_component_group rejects unverified component layers', () => {
    const tool = registry.get('easyeda_pcb_place_component_group');
    expect(
      tool?.inputSchema.safeParse({
        board: { widthMm: 100, heightMm: 80 },
        anchor: { x: 10, y: 10 },
        layer: 15,
        components: [{ ref: 'U1', widthMm: 10, heightMm: 10 }],
      }).success,
    ).toBe(false);
  });

  it('easyeda_pcb_place_component_group should preview without bridge calls', async () => {
    const tool = registry.get('easyeda_pcb_place_component_group');

    const result = await tool?.handler(context, {
      mode: 'preview',
      board: { widthMm: 60, heightMm: 40 },
      anchor: { x: 10, y: 10 },
      components: [{ ref: 'U1', primitiveId: 'p-u1', widthMm: 6, heightMm: 6 }],
    });

    expect(bridgeCall).not.toHaveBeenCalled();
    expect(result?.success).toBe(true);
    expect(result?.applied).toBe(false);
    expect(result?.operations[0].method).toBe('pcb.modifyComponent');
  });

  it('easyeda_pcb_place_component_group should block apply without confirmation', async () => {
    const tool = registry.get('easyeda_pcb_place_component_group');

    const result = await tool?.handler(context, {
      mode: 'apply',
      board: { widthMm: 60, heightMm: 40 },
      anchor: { x: 10, y: 10 },
      components: [{ ref: 'U1', primitiveId: 'p-u1', widthMm: 6, heightMm: 6 }],
    });

    expect(bridgeCall).not.toHaveBeenCalled();
    expect(result?.success).toBe(false);
    expect(result?.blocked).toBe(true);
    expect(result?.error).toContain('confirmWrite');
  });

  it('easyeda_pcb_place_component_group should apply valid placement with confirmation', async () => {
    const tool = registry.get('easyeda_pcb_place_component_group');
    bridgeCall.mockResolvedValue({ result: 'ok' });

    const result = await tool?.handler(context, {
      mode: 'apply',
      confirmWrite: true,
      board: { widthMm: 60, heightMm: 40 },
      anchor: { x: 10, y: 10 },
      components: [{ ref: 'U1', primitiveId: 'p-u1', widthMm: 6, heightMm: 6 }],
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.modifyComponent', {
      primitiveId: 'p-u1',
      property: { x: 10, y: 10, rotation: 0, layer: 1 },
    });
    expect(result?.success).toBe(true);
    expect(result?.applied).toBe(true);
  });

  it('easyeda_pcb_route_path_plan should preview without bridge calls', async () => {
    const tool = registry.get('easyeda_pcb_route_path_plan');

    const result = await tool?.handler(context, {
      mode: 'preview',
      netName: 'GND',
      layer: 1,
      widthMm: 0.4,
      waypoints: [
        { x: 0, y: 0 },
        { x: mmToPcbMil(10), y: 0 },
      ],
    });

    expect(bridgeCall).not.toHaveBeenCalled();
    expect(result?.success).toBe(true);
    expect(result?.path_length_mm).toBe(10);
  });

  it('easyeda_pcb_route_path_plan should apply native PCB coordinates with mm width converted to mil', async () => {
    const tool = registry.get('easyeda_pcb_route_path_plan');
    bridgeCall.mockResolvedValue({ result: 'track-native' });
    const waypoints = [
      { x: 4822.8, y: -2057.1 },
      { x: 4908.2, y: -2059.1 },
    ];

    expect(tool?.confirmationPolicy).toBe('apply-mode');

    const result = await tool?.handler(context, {
      mode: 'apply',
      confirmWrite: true,
      netName: 'U4-VSET2',
      layer: 1,
      widthMm: 0.2,
      board: {
        minX: 4448.8189,
        maxX: 7600.7493,
        minY: -2086.6141,
        maxY: -118.1102,
      },
      waypoints,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.addTrack', {
      points: waypoints,
      layer: 1,
      width: mmToPcbMil(0.2),
      netName: 'U4-VSET2',
    });
    expect(result?.path_length_mm).toBe(2.1698);
    expect(result?.success).toBe(true);
    expect(result?.applied).toBe(true);
  });

  it('easyeda_pcb_route_path_plan should block unsafe apply before bridge call', async () => {
    const tool = registry.get('easyeda_pcb_route_path_plan');

    const result = await tool?.handler(context, {
      mode: 'apply',
      confirmWrite: true,
      netName: '3V3',
      layer: 1,
      widthMm: 0.2,
      minWidthMm: 0.4,
      waypoints: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
    });

    expect(bridgeCall).not.toHaveBeenCalled();
    expect(result?.success).toBe(false);
    expect(result?.blocked).toBe(true);
    expect(result?.issues[0].code).toBe('LAYOUT_TRACE_WIDTH_TOO_SMALL');
  });

  it('easyeda_pcb_route_path_plan should apply valid path with confirmation', async () => {
    const tool = registry.get('easyeda_pcb_route_path_plan');
    bridgeCall.mockResolvedValue({ result: 'track-1' });

    const result = await tool?.handler(context, {
      mode: 'apply',
      confirmWrite: true,
      netName: 'GND',
      layer: 1,
      widthMm: 0.4,
      waypoints: [
        { x: 0, y: 0 },
        { x: mmToPcbMil(10), y: 0 },
      ],
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.addTrack', {
      points: [
        { x: 0, y: 0 },
        { x: mmToPcbMil(10), y: 0 },
      ],
      layer: 1,
      width: mmToPcbMil(0.4),
      netName: 'GND',
    });
    expect(result?.success).toBe(true);
    expect(result?.applied).toBe(true);
  });

  it('easyeda_pcb_place_component fails closed without calling the unsupported bridge method', async () => {
    const tool = registry.get('easyeda_pcb_place_component');

    const result = await tool?.handler(context, {
      footprint: 'SOIC-8',
      x: 10,
      y: 20,
      rotation: 90,
      layer: 1,
      confirmWrite: true,
    });

    expect(bridgeCall).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      success: false,
      not_available: true,
    });
    expect(result?.error).toContain('not supported');
    expect(result?.remediation).toContain('easyeda_schematic_sync_to_pcb');
  });

  it('easyeda_pcb_add_region should create a typed region and require matching read-back', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({
        total: 1,
        items: [
          { primitiveId: 'existing', layer: 1, ruleTypes: [2], regionName: 'old', locked: false },
        ],
      })
      .mockResolvedValueOnce({
        path: 'PCB_PrimitiveRegion.create',
        resolvedPath: 'eda.pcb_PrimitiveRegion.create',
        result: { state: { PrimitiveId: 'region-1' } },
      })
      .mockResolvedValueOnce({
        total: 2,
        items: [
          { primitiveId: 'existing', layer: 1, ruleTypes: [2], regionName: 'old', locked: false },
          {
            primitiveId: 'region-1',
            layer: 1,
            ruleTypes: [2, 5],
            regionName: 'keepout-a',
            lineWidth: 10,
            locked: false,
            polygonSource: ['R', 5000, 3000, 500, 300, 0, 0],
          },
        ],
      });

    const polygon = ['R', 5000, 3000, 500, 300, 0, 0];
    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS', 'NO_WIRES'],
      name: 'keepout-a',
      lineWidth: 10,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenNthCalledWith(1, 'pcb.listRegions', { limit: 200, offset: 0 });
    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'api.call', {
      path: 'PCB_PrimitiveRegion.create',
      args: [1, { $polygon: polygon }, [2, 5], 'keepout-a', 10, false],
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(3, 'pcb.listRegions', { limit: 200, offset: 0 });
    expect(result).toMatchObject({
      success: true,
      primitiveId: 'region-1',
      ruleType: ['NO_COMPONENTS', 'NO_WIRES'],
      ruleTypeValues: [2, 5],
      readBack: { primitiveId: 'region-1', regionName: 'keepout-a' },
    });
  });

  it('easyeda_pcb_add_region should accept omitted native RegionName when no name was requested', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 5000, 3000, 500, 300, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-unnamed' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-unnamed',
            layer: 1,
            ruleTypes: [2],
            lineWidth: 0.2,
            locked: false,
            polygonSource: polygon,
          },
        ],
      });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: true,
      primitiveId: 'region-unnamed',
      readBack: { primitiveId: 'region-unnamed', lineWidth: 0.2 },
    });
  });

  it('easyeda_pcb_add_region should roll back when requested name is omitted by persisted read-back', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 5000, 3000, 500, 300, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-name-dropped' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-name-dropped',
            layer: 1,
            ruleTypes: [2],
            lineWidth: 0.2,
            locked: false,
            polygonSource: polygon,
          },
        ],
      })
      .mockResolvedValueOnce({ deleted: ['region-name-dropped'], notFound: [] })
      .mockResolvedValueOnce({ total: 0, items: [] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      name: 'requested-name',
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      primitiveId: 'region-name-dropped',
      rolledBack: true,
    });
    expect(result?.error).toContain('read-back did not match');
  });

  it('easyeda_pcb_add_region should roll back when post-create read-back shape is invalid', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 5000, 3000, 500, 300, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({
        result: { state: { PrimitiveId: 'region-malformed-after-create' } },
      })
      .mockResolvedValueOnce({ total: 1, items: [{ primitiveId: 123 }] })
      .mockResolvedValueOnce({ deleted: ['region-malformed-after-create'], notFound: [] })
      .mockResolvedValueOnce({ total: 0, items: [] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      primitiveId: 'region-malformed-after-create',
      rolledBack: true,
    });
    expect(result?.error).toContain('persisted read-back failed');
    expect(result?.error).toContain('rolled back');
  });

  it('easyeda_pcb_add_region should stringify non-Error post-create read-back failures', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 5000, 3000, 500, 300, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({
        result: { state: { PrimitiveId: 'region-readback-non-error' } },
      })
      .mockRejectedValueOnce('read-back unavailable')
      .mockResolvedValueOnce({ deleted: ['region-readback-non-error'], notFound: [] })
      .mockResolvedValueOnce({ total: 0, items: [] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      primitiveId: 'region-readback-non-error',
      rolledBack: true,
    });
    expect(result?.error).toContain('read-back unavailable');
    expect(result?.error).toContain('rolled back');
  });

  it('easyeda_pcb_add_region should use the complex-polygon tag for multiple contours', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const contours = [
      ['R', 5000, 3000, 500, 300, 0, 0],
      ['R', 5100, 3100, 100, 100, 0, 0],
    ];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-complex' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-complex',
            layer: 1,
            ruleTypes: [6, 7, 8],
            regionName: '',
            locked: true,
            polygonSource: [
              ['R', 5000, 3000, 500, 300, 0, 0],
              ['R', 5100, 3100, 100, 100, 0, 0],
            ],
          },
        ],
      });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: contours,
      ruleType: ['NO_FILLS', 'NO_POURS', 'NO_INNER_ELECTRICAL_LAYERS'],
      locked: true,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenNthCalledWith(2, 'api.call', {
      path: 'PCB_PrimitiveRegion.create',
      args: [1, { $complexPolygon: contours }, [6, 7, 8], undefined, undefined, true],
    });
    expect(result?.success).toBe(true);
  });

  it('easyeda_pcb_add_region fails closed when read-back does not match', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-bad' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-bad',
            layer: 1,
            ruleTypes: [2],
            regionName: 'wrong-name',
            lineWidth: 10,
            locked: false,
            polygonSource: ['R', 5000, 3000, 500, 300, 0, 0],
          },
        ],
      })
      .mockResolvedValueOnce({ deleted: ['region-bad'], notFound: [] })
      .mockResolvedValueOnce({ total: 0, items: [] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 5000, 3000, 500, 300, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      name: 'expected-name',
      lineWidth: 10,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenNthCalledWith(4, 'pcb.deleteComponent', {
      primitiveIds: ['region-bad'],
    });
    expect(bridgeCall).toHaveBeenNthCalledWith(5, 'pcb.listRegions', { limit: 200, offset: 0 });
    expect(result).toMatchObject({ success: false, primitiveId: 'region-bad', rolledBack: true });
    expect(result?.error).toContain('read-back did not match');
    expect(result?.error).toContain('rolled back');
  });

  it('easyeda_pcb_add_region should identify a created region by baseline diff when create returns no id', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({
        total: 1,
        items: [
          { primitiveId: 'existing', layer: 1, ruleTypes: [2], regionName: 'old', locked: false },
        ],
      })
      .mockResolvedValueOnce({ result: null })
      .mockResolvedValueOnce({
        total: 2,
        items: [
          { primitiveId: 'existing', layer: 1, ruleTypes: [2], regionName: 'old', locked: false },
          {
            primitiveId: 'region-fallback',
            layer: 1,
            ruleTypes: [2],
            regionName: 'fallback',
            locked: false,
            polygonSource: ['R', 0, 0, 100, 100, 0, 0],
          },
        ],
      });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      name: 'fallback',
      confirmWrite: true,
    });

    expect(result).toMatchObject({ success: true, primitiveId: 'region-fallback' });
  });

  it('easyeda_pcb_add_region should fail closed on ambiguous read-back when create returns no id', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: null })
      .mockResolvedValueOnce({
        total: 2,
        items: [
          {
            primitiveId: 'region-a',
            layer: 1,
            ruleTypes: [2],
            regionName: 'a',
            locked: false,
            polygonSource: ['R', 0, 0, 100, 100, 0, 0],
          },
          {
            primitiveId: 'region-b',
            layer: 1,
            ruleTypes: [2],
            regionName: 'b',
            locked: false,
            polygonSource: ['R', 200, 0, 100, 100, 0, 0],
          },
        ],
      });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result?.success).toBe(false);
    expect(result?.error).toContain('without a unique matching');
    expect(bridgeCall).toHaveBeenCalledTimes(3);
  });

  it('easyeda_pcb_add_region should report rollback verification failure', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-stuck' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-stuck',
            layer: 1,
            ruleTypes: [2],
            regionName: 'wrong',
            locked: false,
            polygonSource: ['R', 0, 0, 100, 100, 0, 0],
          },
        ],
      })
      .mockResolvedValueOnce({ deleted: [] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      name: 'expected',
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      primitiveId: 'region-stuck',
      rolledBack: false,
    });
    expect(result?.error).toContain('rollback could not be verified');
  });

  it('easyeda_pcb_add_region should fail closed when rollback throws', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-throw' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-throw',
            layer: 1,
            ruleTypes: [2],
            regionName: 'wrong',
            locked: false,
            polygonSource: ['R', 0, 0, 100, 100, 0, 0],
          },
        ],
      })
      .mockRejectedValueOnce(new Error('delete failed'));

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      name: 'expected',
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      primitiveId: 'region-throw',
      rolledBack: false,
    });
    expect(result?.error).toContain('rollback could not be verified');
  });

  it('easyeda_pcb_add_region should fall back from a stale returned id to the unique newly added region', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 0, 0, 100, 100, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'stale-id' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'actual-id',
            layer: 1,
            ruleTypes: [2],
            regionName: '',
            locked: false,
            polygonSource: polygon,
          },
        ],
      });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({ success: true, primitiveId: 'actual-id' });
  });

  it('easyeda_pcb_add_region should treat missing list items as an empty baseline', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 0, 0, 100, 100, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-empty-baseline' } } })
      .mockResolvedValueOnce({
        items: [
          {
            primitiveId: 'region-empty-baseline',
            layer: 1,
            ruleTypes: [2],
            regionName: '',
            locked: false,
            polygonSource: polygon,
          },
        ],
      });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({ success: true, primitiveId: 'region-empty-baseline' });
  });

  it('easyeda_pcb_add_region should reject polygon read-back that differs from the requested source', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 0, 0, 100, 100, 0, 0];
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockResolvedValueOnce({ result: { state: { PrimitiveId: 'region-polygon-mismatch' } } })
      .mockResolvedValueOnce({
        total: 1,
        items: [
          {
            primitiveId: 'region-polygon-mismatch',
            layer: 1,
            ruleTypes: [2],
            regionName: '',
            locked: false,
            polygonSource: ['R', 0, 0, 200, 100, 0, 0],
          },
        ],
      })
      .mockResolvedValueOnce({ deleted: ['region-polygon-mismatch'] })
      .mockResolvedValueOnce({ total: 0, items: [] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon,
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      primitiveId: 'region-polygon-mismatch',
      rolledBack: true,
    });
    expect(result?.error).toContain('read-back did not match');
  });

  it('easyeda_pcb_add_region should fail closed on malformed region read-back', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall.mockResolvedValueOnce({ total: 1, items: [{ primitiveId: 123 }] });

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result?.success).toBe(false);
    expect(result?.error).toContain('unexpected shape');
    expect(bridgeCall).toHaveBeenCalledTimes(1);
  });

  it('easyeda_pcb_add_region should fail closed when the native create call throws', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockRejectedValueOnce(new Error('native create failed'));

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toEqual({ success: false, error: 'native create failed' });
  });

  it('easyeda_pcb_add_region should stringify non-Error native failures safely', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    bridgeCall
      .mockResolvedValueOnce({ total: 0, items: [] })
      .mockRejectedValueOnce('native failure');

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['NO_COMPONENTS'],
      confirmWrite: true,
    });

    expect(result).toEqual({ success: false, error: 'native failure' });
  });

  it('easyeda_pcb_add_region should validate every read-back field before success', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const polygon = ['R', 0, 0, 100, 100, 0, 0];
    const mismatches = [
      {
        layer: 2,
        ruleTypes: [2],
        regionName: 'expected',
        lineWidth: 10,
        locked: false,
        polygonSource: polygon,
      },
      {
        layer: 1,
        ruleTypes: [5],
        regionName: 'expected',
        lineWidth: 10,
        locked: false,
        polygonSource: polygon,
      },
      {
        layer: 1,
        ruleTypes: [2],
        regionName: 'expected',
        lineWidth: 11,
        locked: false,
        polygonSource: polygon,
      },
      {
        layer: 1,
        ruleTypes: [2],
        regionName: 'expected',
        lineWidth: 10,
        locked: true,
        polygonSource: polygon,
      },
    ];

    for (const [index, mismatch] of mismatches.entries()) {
      bridgeCall.mockReset();
      bridgeCall
        .mockResolvedValueOnce({ total: 0, items: [] })
        .mockResolvedValueOnce({ result: { state: { PrimitiveId: `region-${index}` } } })
        .mockResolvedValueOnce({
          total: 1,
          items: [{ primitiveId: `region-${index}`, ...mismatch }],
        })
        .mockResolvedValueOnce({ deleted: [`region-${index}`] })
        .mockResolvedValueOnce({ total: 0, items: [] });

      const result = await tool?.handler(context, {
        layer: 1,
        polygon,
        ruleType: ['NO_COMPONENTS'],
        name: 'expected',
        lineWidth: 10,
        confirmWrite: true,
      });
      expect(result).toMatchObject({ success: false, rolledBack: true });
    }
  });

  it('easyeda_pcb_add_region rejects layers outside TPCB_LayersOfRegion before any bridge call', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    for (const layer of [3, 13, 14, 45]) {
      const parsed = tool?.inputSchema.safeParse({
        layer,
        polygon: ['R', 0, 0, 100, 100, 0, 0],
        ruleType: ['NO_COMPONENTS'],
        confirmWrite: true,
      });
      expect(parsed?.success).toBe(false);
    }
    for (const layer of [1, 2, 12, 15, 44]) {
      const parsed = tool?.inputSchema.safeParse({
        layer,
        polygon: ['R', 0, 0, 100, 100, 0, 0],
        ruleType: ['NO_COMPONENTS'],
        confirmWrite: true,
      });
      expect(parsed?.success).toBe(true);
    }
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('easyeda_pcb_add_region rejects unsupported region rules before any bridge call', async () => {
    const tool = registry.get('easyeda_pcb_add_region');
    const parsed = tool?.inputSchema.safeParse({
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['FOLLOW_REGION_RULE'],
      confirmWrite: true,
    });
    expect(parsed?.success).toBe(false);

    const result = await tool?.handler(context, {
      layer: 1,
      polygon: ['R', 0, 0, 100, 100, 0, 0],
      ruleType: ['FOLLOW_REGION_RULE'],
      confirmWrite: true,
    });
    expect(result?.success).toBe(false);
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('easyeda_pcb_add_track should pass structured points and call bridge', async () => {
    const tool = registry.get('easyeda_pcb_add_track');
    bridgeCall.mockResolvedValue({ primitiveId: 'track-5678', primitiveIds: ['track-5678'] });

    const result = await tool?.handler(context, {
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      layer: 1,
      width: 0.254,
      netName: 'GND',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.addTrack', {
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ],
      layer: 1,
      width: 0.254,
      netName: 'GND',
    });
    expect(result).toEqual({
      success: true,
      primitiveId: 'track-5678',
      primitiveIds: ['track-5678'],
    });
  });

  it('easyeda_pcb_add_via should place a via', async () => {
    const tool = registry.get('easyeda_pcb_add_via');
    bridgeCall.mockResolvedValue('via-999');

    const result = await tool?.handler(context, {
      x: 15,
      y: 15,
      outerDiameter: 0.6,
      holeSize: 0.3,
      netName: 'VCC',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.addVia', {
      x: 15,
      y: 15,
      outerDiameter: 0.6,
      holeSize: 0.3,
      netName: 'VCC',
    });
    expect(result).toEqual({
      success: true,
      primitiveId: 'via-999',
    });
  });

  it('easyeda_pcb_rebuild_copper requires literal confirmation and copper-layer selectors', () => {
    const tool = registry.get('easyeda_pcb_rebuild_copper');

    expect(
      tool?.inputSchema.safeParse({
        pourIds: ['pour-1'],
        confirmWrite: false,
      }).success,
    ).toBe(false);
    expect(
      tool?.inputSchema.safeParse({
        layer: 12,
        confirmWrite: true,
      }).success,
    ).toBe(false);
    expect(
      tool?.inputSchema.safeParse({
        pourIds: ['pour-1', 'pour-1'],
        confirmWrite: true,
      }).success,
    ).toBe(false);
    expect(
      tool?.inputSchema.safeParse({
        net: 'GND',
        layer: 15,
        confirmWrite: true,
      }).success,
    ).toBe(true);
  });

  it('easyeda_pcb_rebuild_copper omits confirmation from the bridge call and returns verified results', async () => {
    const tool = registry.get('easyeda_pcb_rebuild_copper');
    bridgeCall.mockResolvedValue({
      success: true,
      matchedCount: 1,
      attemptedCount: 1,
      rebuiltCount: 1,
      noCopperCount: 0,
      transactionCovered: false,
      planeZonesSupported: false,
      results: [
        {
          pourId: 'pour-1',
          pouredId: 'poured-1',
          status: 'rebuilt',
          verified: true,
        },
      ],
    });

    const result = await tool?.handler(context, {
      pourIds: ['pour-1'],
      net: 'GND',
      layer: 1,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.rebuildCopper', {
      pourIds: ['pour-1'],
      net: 'GND',
      layer: 1,
    });
    expect(result).toMatchObject({
      success: true,
      rebuiltCount: 1,
      transactionCovered: false,
      planeZonesSupported: false,
    });
  });

  it('easyeda_pcb_rebuild_copper warns that timeout outcomes must be inspected before retry', async () => {
    const tool = registry.get('easyeda_pcb_rebuild_copper');
    bridgeCall.mockRejectedValue(
      new Error('Bridge method "pcb.rebuildCopper" timed out after 1000ms'),
    );

    const result = await tool?.handler(context, {
      net: 'GND',
      confirmWrite: true,
    });

    expect(result).toMatchObject({
      success: false,
      matchedCount: 0,
      attemptedCount: 0,
      rebuiltCount: 0,
      transactionCovered: false,
      planeZonesSupported: false,
      results: [],
    });
    expect(result?.error).toContain('write outcome is unknown');
    expect(result?.error).toContain('Inspect the active PCB before retrying');
  });

  it('easyeda_pcb_add_zone previews a strictly typed rectangle without a bridge call or confirmation', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const request = {
      mode: 'preview',
      rectangle: { x: 140, y: 140, width: 2780, height: 2000 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 2,
      lineWidth: 0.2,
      locked: false,
    };
    expect(tool?.confirmationPolicy).toBe('apply-mode');
    expect(tool?.confirmWrite).toBe(true);
    expect(tool?.inputSchema.safeParse(request).success).toBe(true);
    const first = await tool?.handler(context, request);
    const second = await tool?.handler(context, request);
    expect(bridgeCall).not.toHaveBeenCalled();
    expect(first).toEqual(second);
    expect(first).toMatchObject({
      success: true,
      mode: 'preview',
      applied: false,
      preview: {
        target: 'PCB_PrimitivePour.create',
        nativeArguments: { net: 'GND', layer: 2, polygonSource: ['R', 140, 140, 2780, 2000, 0, 0] },
      },
    });
    expect(tool?.outputSchema.safeParse(first).success).toBe(true);
  });

  it('easyeda_pcb_add_zone can inspect the live PCB during preview without writing', async () => {
    bridgeCall.mockResolvedValueOnce({
      runtimeVersion: '3.2.209',
      runtimeVerified: true,
      activePcb: true,
      nativeCapabilities: true,
      netVerified: true,
      layerVerified: true,
      boardGeometry: {
        status: 'intersection-confirmed',
        intersectionVerified: true,
        containmentVerified: true,
        outlineKind: 'rectangle',
        intersection: 'inside',
        outline: { x: 0, y: 0, width: 3149, height: 2362 },
      },
      readyToApply: false,
      blockers: [
        'board-outline-and-copper-topology-unverified',
        'apply-and-rollback-not-implemented',
      ],
    });
    const request = {
      mode: 'preview',
      inspectLive: true,
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    };
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, request);
    expect(bridgeCall).toHaveBeenCalledExactlyOnceWith('pcb.zonePreflight', {
      netName: 'GND',
      layer: 2,
      rectangle: request.rectangle,
    });
    expect(result).toMatchObject({
      success: true,
      mode: 'preview',
      applied: false,
      liveReadiness: {
        checked: true,
        runtimeVersion: '3.2.209',
        focusedPcbVerified: true,
        netVerified: true,
        layerVerified: true,
        boardContainmentVerified: true,
        readyToApply: false,
        blockers: expect.arrayContaining(['apply-and-rollback-not-implemented']),
      },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('verifies an explicitly selected PCB on live zone preview and reports its name', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const request = {
      mode: 'preview',
      inspectLive: true,
      expectedPcbUuid: 'pcb-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    };
    bridgeCall.mockResolvedValueOnce({
      runtimeVersion: '3.2.209',
      runtimeVerified: true,
      activePcb: true,
      nativeCapabilities: true,
      netVerified: true,
      layerVerified: true,
      boardGeometry: { containmentVerified: true },
      readyToApply: false,
      blockers: ['board-outline-and-copper-topology-unverified'],
      targetDocument: { uuid: 'pcb-expected', name: 'Verified Test PCB', documentType: 'pcb' },
    });
    expect(tool?.inputSchema.safeParse(request).success).toBe(true);
    const result = await tool?.handler(context, request);
    expect(bridgeCall).toHaveBeenCalledExactlyOnceWith('pcb.zonePreflight', {
      netName: 'GND',
      layer: 2,
      rectangle: request.rectangle,
      expectedPcbUuid: 'pcb-expected',
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      mode: 'preview',
      targetDocument: { uuid: 'pcb-expected', name: 'Verified Test PCB', documentType: 'pcb' },
      liveReadiness: {
        checked: true,
        focusedPcbVerified: true,
        readyToApply: false,
      },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it.each([
    ['different focused PCB', { uuid: 'pcb-other', name: 'Other', documentType: 'pcb' }],
    ['missing target evidence', undefined],
    ['wrong document type', { uuid: 'pcb-expected', name: 'Page', documentType: 'schematic' }],
  ])(
    'fails the live target check for %s without presenting stale readiness',
    async (_case, targetDocument) => {
      const tool = registry.get('easyeda_pcb_add_zone');
      bridgeCall.mockResolvedValueOnce({
        runtimeVersion: '3.2.209',
        runtimeVerified: true,
        activePcb: true,
        nativeCapabilities: true,
        netVerified: true,
        layerVerified: true,
        boardGeometry: { containmentVerified: true },
        readyToApply: false,
        blockers: [],
        ...(targetDocument === undefined ? {} : { targetDocument }),
      });
      const result = await tool?.handler(context, {
        mode: 'preview',
        inspectLive: true,
        expectedPcbUuid: 'pcb-expected',
        rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
        layer: 2,
        netName: 'GND',
        fillMethod: 'solid',
        preserveSilos: true,
        pourName: 'Z480_PREVIEW',
        pourPriority: 1,
        lineWidth: 0.2,
        locked: false,
      });
      expect(result).toMatchObject({
        success: true,
        applied: false,
        liveReadiness: {
          checked: false,
          focusedPcbVerified: false,
          readyToApply: false,
          blockers: expect.arrayContaining(['expected-focused-pcb-unverified']),
        },
      });
      expect(result).not.toHaveProperty('targetDocument');
      expect(tool?.outputSchema.safeParse(result).success).toBe(true);
      expect(bridgeCall).toHaveBeenCalledOnce();
    },
  );

  it('does not expose a mismatching native target or leak its error during live preview', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    bridgeCall.mockRejectedValueOnce(
      new Error('TARGET_DOCUMENT_MISMATCH: unexpected pcb-private-uuid and local file path'),
    );
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      expectedPcbUuid: 'pcb-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      liveReadiness: {
        checked: false,
        readyToApply: false,
        blockers: expect.arrayContaining(['expected-focused-pcb-unverified']),
      },
    });
    expect(JSON.stringify(result)).not.toContain('pcb-private-uuid');
    expect(JSON.stringify(result)).not.toContain('local file path');
    expect(bridgeCall).toHaveBeenCalledOnce();
  });

  it('does not reattach a different native PCB identity through the MCP registry wrapper', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    expect(tool).toBeDefined();
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'system.getStatus') return { documentTargetGuard: true };
      if (method === 'pcb.zonePreflight')
        return {
          runtimeVersion: '3.2.209',
          runtimeVerified: true,
          activePcb: true,
          nativeCapabilities: true,
          netVerified: true,
          layerVerified: true,
          boardGeometry: { containmentVerified: true },
          readyToApply: false,
          blockers: ['board-outline-and-copper-topology-unverified'],
          targetDocument: {
            uuid: 'secret-wrong-pcb',
            name: 'Other Board',
            documentType: 'pcb',
          },
        };
      return {};
    });
    const result = await handleRegisteredToolCall(
      tool!,
      context,
      {
        mode: 'preview',
        inspectLive: true,
        expectedPcbUuid: 'pcb-expected',
        rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
        layer: 2,
        netName: 'GND',
        fillMethod: 'solid',
        preserveSilos: true,
        pourName: 'Z480_PREVIEW',
        pourPriority: 1,
        lineWidth: 0.2,
        locked: false,
      },
      undefined,
    );
    expect(JSON.stringify(result)).not.toContain('secret-wrong-pcb');
    expect(JSON.stringify(result)).not.toContain('Other Board');
    expect(result.structuredContent).not.toHaveProperty('targetDocument');
    expect(bridgeCall).toHaveBeenCalledWith('system.getStatus', {});
  });

  it('binds native zone preview to the expected project as well as the selected PCB', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const request = {
      mode: 'preview',
      inspectLive: true,
      expectedPcbUuid: 'pcb-expected',
      expectedProjectUuid: 'project-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    };
    bridgeCall.mockResolvedValueOnce({
      runtimeVersion: '3.2.209',
      runtimeVerified: true,
      activePcb: true,
      nativeCapabilities: true,
      netVerified: true,
      layerVerified: true,
      boardGeometry: { containmentVerified: true },
      readyToApply: false,
      blockers: ['board-outline-and-copper-topology-unverified'],
      targetDocument: {
        uuid: 'pcb-expected',
        name: 'Intended PCB',
        documentType: 'pcb',
        projectUuid: 'project-expected',
      },
    });
    expect(tool?.inputSchema.safeParse(request).success).toBe(true);
    const result = await tool?.handler(context, request);
    expect(bridgeCall).toHaveBeenCalledExactlyOnceWith('pcb.zonePreflight', {
      netName: 'GND',
      layer: 2,
      rectangle: request.rectangle,
      expectedPcbUuid: 'pcb-expected',
      expectedProjectUuid: 'project-expected',
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      targetDocument: {
        uuid: 'pcb-expected',
        name: 'Intended PCB',
        documentType: 'pcb',
        projectUuid: 'project-expected',
      },
      liveReadiness: { checked: true, focusedPcbVerified: true, readyToApply: false },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it.each([
    ['wrong project', 'project-other'],
    ['missing project proof', undefined],
  ])('fails a project-bound zone preview for %s', async (_case, projectUuid) => {
    const tool = registry.get('easyeda_pcb_add_zone');
    bridgeCall.mockResolvedValueOnce({
      runtimeVersion: '3.2.209',
      runtimeVerified: true,
      activePcb: true,
      nativeCapabilities: true,
      netVerified: true,
      layerVerified: true,
      boardGeometry: { containmentVerified: true },
      readyToApply: false,
      blockers: [],
      targetDocument: {
        uuid: 'pcb-expected',
        name: 'PCB',
        documentType: 'pcb',
        ...(projectUuid ? { projectUuid } : {}),
      },
    });
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      expectedPcbUuid: 'pcb-expected',
      expectedProjectUuid: 'project-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      liveReadiness: {
        checked: false,
        readyToApply: false,
        blockers: expect.arrayContaining(['expected-focused-project-unverified']),
      },
    });
    expect(result).not.toHaveProperty('targetDocument');
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('reports a native project mismatch without leaking the native error', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    bridgeCall.mockRejectedValueOnce(
      new Error('TARGET_PROJECT_MISMATCH: wrong-private-project and local profile details'),
    );
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      expectedPcbUuid: 'pcb-expected',
      expectedProjectUuid: 'project-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      liveReadiness: {
        checked: false,
        readyToApply: false,
        blockers: expect.arrayContaining(['expected-focused-project-unverified']),
      },
    });
    expect(result).not.toHaveProperty('targetDocument');
    expect(JSON.stringify(result)).not.toContain('wrong-private-project');
    expect(JSON.stringify(result)).not.toContain('local profile details');
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('requires an explicit focused PCB when a project expectation is supplied', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      expectedProjectUuid: 'project-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({ success: false, applied: false });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('rejects a stale installed extension before any project-bound MCP operation', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'system.getStatus') return { documentTargetGuard: true };
      throw new Error('A native operation MUST NOT have been reached on the old extension');
    });
    const result = await handleRegisteredToolCall(
      tool!,
      context,
      {
        mode: 'preview',
        inspectLive: true,
        expectedPcbUuid: 'pcb-expected',
        expectedProjectUuid: 'project-expected',
        rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
        layer: 2,
        netName: 'GND',
        fillMethod: 'solid',
        preserveSilos: true,
        pourName: 'Z480_PREVIEW',
        pourPriority: 1,
        lineWidth: 0.2,
        locked: false,
      },
      undefined,
    );
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).toContain('TARGET_PROJECT_GUARD_UNAVAILABLE');
    expect(bridgeCall).toHaveBeenCalledExactlyOnceWith('system.getStatus', {});
  });

  it('does not reattach wrong-project evidence via the MCP registry wrapper', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'system.getStatus')
        return { documentTargetGuard: true, documentProjectGuard: true };
      if (method === 'pcb.zonePreflight')
        return {
          runtimeVersion: '3.2.209',
          runtimeVerified: true,
          activePcb: true,
          nativeCapabilities: true,
          netVerified: true,
          layerVerified: true,
          boardGeometry: { containmentVerified: true },
          readyToApply: false,
          blockers: [],
          targetDocument: {
            uuid: 'pcb-expected',
            name: 'PCB',
            documentType: 'pcb',
            projectUuid: 'wrong-private-project',
          },
        };
      return {};
    });
    const result = await handleRegisteredToolCall(
      tool!,
      context,
      {
        mode: 'preview',
        inspectLive: true,
        expectedPcbUuid: 'pcb-expected',
        expectedProjectUuid: 'project-expected',
        rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
        layer: 2,
        netName: 'GND',
        fillMethod: 'solid',
        preserveSilos: true,
        pourName: 'Z480_PREVIEW',
        pourPriority: 1,
        lineWidth: 0.2,
        locked: false,
      },
      undefined,
    );
    expect(JSON.stringify(result)).not.toContain('wrong-private-project');
    expect(result.structuredContent).not.toHaveProperty('targetDocument');
    expect(bridgeCall).toHaveBeenCalledWith('system.getStatus', {});
  });

  it('cannot convert explicit target selection and confirmWrite into an enabled zone apply', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'apply',
      confirmWrite: true,
      expectedPcbUuid: 'pcb-expected',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
    });
    expect(result).toMatchObject({ success: false, not_available: true });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('includes out-of-profile native settings in inspected preview blockers', async () => {
    bridgeCall.mockResolvedValueOnce({
      runtimeVersion: '3.2.209',
      runtimeVerified: true,
      activePcb: true,
      nativeCapabilities: true,
      netVerified: true,
      layerVerified: true,
      boardGeometry: { containmentVerified: true },
      readyToApply: false,
      blockers: ['apply-and-rollback-not-implemented'],
    });
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 2,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      preview: {
        nativeProfile: {
          observedInDisposableRuntime: false,
          blockers: ['native-priority-unsupported'],
        },
      },
      liveReadiness: {
        readyToApply: false,
        blockers: expect.arrayContaining([
          'native-priority-unsupported',
          'apply-and-rollback-not-implemented',
        ]),
      },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
    expect(bridgeCall).toHaveBeenCalledOnce();
  });

  it('easyeda_pcb_add_zone preview reports unavailable diagnostics without inventing write readiness', async () => {
    bridgeCall.mockRejectedValueOnce(new Error('disconnected'));
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      liveReadiness: {
        checked: false,
        readyToApply: false,
        blockers: expect.arrayContaining(['live-zone-preflight-unavailable']),
      },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
    expect(bridgeCall).toHaveBeenCalledOnce();
  });

  it('easyeda_pcb_add_zone rejects a false claim of readyToApply from live bridge evidence', async () => {
    bridgeCall.mockResolvedValueOnce({
      runtimeVersion: '3.2.209',
      runtimeVerified: true,
      activePcb: true,
      nativeCapabilities: true,
      netVerified: true,
      layerVerified: true,
      boardGeometry: { containmentVerified: true },
      readyToApply: true,
      blockers: [],
    });
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 1,
      lineWidth: 0.2,
      locked: false,
    });
    expect(result).toMatchObject({
      applied: false,
      liveReadiness: {
        checked: false,
        readyToApply: false,
        blockers: ['live-zone-preflight-unavailable'],
      },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('easyeda_pcb_add_zone skips live bridge probing when preview data is incomplete', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'preview',
      inspectLive: true,
      netName: 'GND',
      layer: 2,
    });
    expect(result).toMatchObject({ success: false, applied: false });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('easyeda_pcb_add_zone preview never reports supported native settings for unverified priorities', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'preview',
      rectangle: { x: 1400, y: -1200, width: 120, height: 80 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_PREVIEW',
      pourPriority: 5,
      lineWidth: 10,
      locked: false,
    });
    expect(result).toMatchObject({
      success: true,
      applied: false,
      preview: {
        nativeProfile: {
          observedInDisposableRuntime: false,
          blockers: expect.arrayContaining([
            'native-priority-unsupported',
            'native-line-width-unsupported',
          ]),
        },
      },
    });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('easyeda_pcb_add_zone preview rejects legacy points and missing native inputs', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const partial = {
      mode: 'preview',
      layer: 2,
      netName: 'GND',
    };
    const incomplete = await tool?.handler(context, partial);
    expect(incomplete).toMatchObject({ success: false, applied: false });
    expect(incomplete?.error).toContain('Invalid zone preview input');
    const legacy = await tool?.handler(context, {
      ...partial,
      points: [{ x: 0, y: 0 }],
    });
    expect(legacy).toMatchObject({ success: false, applied: false });
    expect(legacy?.error).toContain('Legacy points');
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('easyeda_pcb_add_zone rejects explicit apply even with complete input and confirmation', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');
    const result = await tool?.handler(context, {
      mode: 'apply',
      rectangle: { x: 140, y: 140, width: 2780, height: 2000 },
      layer: 2,
      netName: 'GND',
      fillMethod: 'solid',
      preserveSilos: true,
      pourName: 'Z480_APPLY',
      pourPriority: 2,
      lineWidth: 0.2,
      locked: false,
      confirmWrite: true,
    });
    expect(result).toMatchObject({ success: false, not_available: true });
    expect(bridgeCall).not.toHaveBeenCalled();
  });

  it('easyeda_pcb_add_zone should fail closed without calling the bridge', async () => {
    const tool = registry.get('easyeda_pcb_add_zone');

    const result = await tool?.handler(context, {
      points: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
        { x: 0, y: 20 },
      ],
      layer: 2,
      netName: 'GND',
      clearance: 0.5,
      confirmWrite: true,
    });

    expect(bridgeCall).not.toHaveBeenCalled();
    expect(result).toEqual({
      success: false,
      not_available: true,
      error: 'PCB copper-zone creation is not supported by the verified EasyEDA Pro runtime.',
      remediation:
        'Create or edit the copper zone in EasyEDA Pro manually until a supported runtime has a live-verified deterministic create/rebuild/associated-Poured read-back contract.',
    });
  });

  describe('PCB text and silkscreen write helpers', () => {
    it('adds PCB text and extracts primitive ids from string and object bridge responses', async () => {
      const textTool = registry.get('easyeda_pcb_add_text');
      const lineTool = registry.get('easyeda_pcb_add_silkscreen_line');
      bridgeCall.mockResolvedValueOnce({ result: 'text-1' }).mockResolvedValueOnce('line-1');

      const textResult = await textTool?.handler(context, {
        layer: 3,
        x: 100,
        y: 200,
        text: 'REF**',
        fontFamily: 'NotoSansMonoCJKsc-Regular',
        fontSize: 1.2,
        lineWidth: 0.15,
        alignMode: 1,
        rotation: 90,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: true,
        confirmWrite: true,
      });
      const lineResult = await lineTool?.handler(context, {
        layer: 3,
        startX: 0,
        startY: 0,
        endX: 10,
        endY: 0,
        lineWidth: 0.2,
        confirmWrite: true,
      });

      expect(bridgeCall).toHaveBeenNthCalledWith(1, 'pcb.addText', {
        layer: 3,
        x: 100,
        y: 200,
        text: 'REF**',
        fontFamily: 'NotoSansMonoCJKsc-Regular',
        fontSize: 1.2,
        lineWidth: 0.15,
        alignMode: 1,
        rotation: 90,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: true,
      });
      expect(bridgeCall).toHaveBeenNthCalledWith(2, 'pcb.addSilkscreenLine', {
        layer: 3,
        startX: 0,
        startY: 0,
        endX: 10,
        endY: 0,
        lineWidth: 0.2,
      });
      expect(textResult).toEqual({ success: true, primitiveId: 'text-1' });
      expect(lineResult).toEqual({ success: true, primitiveId: 'line-1' });
    });

    it('extracts PCB helper primitive ids from primitiveId object responses', async () => {
      const textTool = registry.get('easyeda_pcb_add_text');
      const lineTool = registry.get('easyeda_pcb_add_silkscreen_line');
      bridgeCall.mockResolvedValueOnce({ primitiveId: 'text-primitive' }).mockResolvedValueOnce({
        result: 'line-result',
      });

      await expect(
        textTool?.handler(context, { layer: 3, x: 1, y: 2, text: 'T', confirmWrite: true }),
      ).resolves.toEqual({ success: true, primitiveId: 'text-primitive' });
      await expect(
        lineTool?.handler(context, {
          layer: 3,
          startX: 0,
          startY: 0,
          endX: 2,
          endY: 2,
          confirmWrite: true,
        }),
      ).resolves.toEqual({ success: true, primitiveId: 'line-result' });
    });

    it('reports non-Error bridge failures from PCB text helpers', async () => {
      const tool = registry.get('easyeda_pcb_add_text');
      bridgeCall.mockRejectedValue('font missing');

      const result = await tool?.handler(context, {
        layer: 3,
        x: 1,
        y: 2,
        text: 'BAD',
        confirmWrite: true,
      });

      expect(result).toEqual({ success: false, error: 'font missing' });
    });

    it('returns undefined when a PCB helper response has no primitive id fields', async () => {
      const tool = registry.get('easyeda_pcb_add_text');
      bridgeCall.mockResolvedValue({});

      const result = await tool?.handler(context, {
        layer: 3,
        x: 1,
        y: 2,
        text: 'NOID',
        confirmWrite: true,
      });

      expect(result).toEqual({ success: true, primitiveId: undefined });
    });

    it('reports Error bridge failures from PCB silkscreen helpers', async () => {
      const tool = registry.get('easyeda_pcb_add_silkscreen_line');
      bridgeCall.mockRejectedValue(new Error('no pcb tab'));

      const result = await tool?.handler(context, {
        layer: 3,
        startX: 0,
        startY: 0,
        endX: 1,
        endY: 1,
        confirmWrite: true,
      });

      expect(result).toEqual({ success: false, error: 'no pcb tab' });
    });
  });

  it('easyeda_pcb_delete_component should call bridge delete', async () => {
    const tool = registry.get('easyeda_pcb_delete_component');
    bridgeCall.mockResolvedValue({
      success: true,
      deletedCount: 2,
      deleted: ['comp-1', 'comp-2'],
      notFound: [],
    });

    const result = await tool?.handler(context, {
      primitiveIds: ['comp-1', 'comp-2'],
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.deleteComponent', {
      primitiveIds: ['comp-1', 'comp-2'],
    });
    expect(result).toEqual({
      success: true,
      deletedCount: 2,
      deleted: ['comp-1', 'comp-2'],
      notFound: [],
    });
  });

  it('easyeda_pcb_delete_component reports notFound ids instead of claiming success', async () => {
    const tool = registry.get('easyeda_pcb_delete_component');
    bridgeCall.mockResolvedValue({
      success: false,
      deletedCount: 1,
      deleted: ['comp-1'],
      notFound: ['bogus-id'],
    });

    const result = await tool?.handler(context, {
      primitiveIds: ['comp-1', 'bogus-id'],
      confirmWrite: true,
    });

    expect(result).toEqual({
      success: false,
      deletedCount: 1,
      deleted: ['comp-1'],
      notFound: ['bogus-id'],
    });
  });

  it('easyeda_pcb_delete_component should report bridge errors instead of throwing', async () => {
    const tool = registry.get('easyeda_pcb_delete_component');
    bridgeCall.mockRejectedValue(new Error('Bridge not connected'));

    const result = await tool?.handler(context, {
      primitiveIds: ['comp-1'],
      confirmWrite: true,
    });

    expect(result).toEqual({ success: false, error: 'Bridge not connected' });
  });

  it('scopes PCB component reads to the current project UUID without writing in preview', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockResolvedValue({
      total: 1,
      items: [{ primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false }],
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'preview',
      xMil: 15,
    });

    expect(context.bridge.call).toHaveBeenCalledWith('api.call', {
      path: 'DMT_Project.getCurrentProjectInfo',
      args: [],
    });
    expect(bridgeCall).toHaveBeenCalledWith('pcb.listComponents', {
      projectId: 'project-uuid-1',
    });
    expect(result).toMatchObject({ success: true, applied: false, mode: 'preview' });
    expect(bridgeCall).not.toHaveBeenCalledWith('pcb.modifyComponent', expect.anything());
  });

  it.each([{ result: null }, { result: {} }, { result: { uuid: '   ' } }])(
    'fails closed without a focused PCB UUID (%j)',
    async (response) => {
      const tool = registry.get('easyeda_pcb_modify_component');
      context.bridge.call = vi.fn(async () => response) as typeof context.bridge.call;

      const result = await tool?.handler(context, {
        primitiveId: 'comp-1',
        mode: 'apply',
        xMil: 15,
        confirmWrite: true,
      });

      expect(result).toMatchObject({ success: false, applied: false });
      expect(result?.error).toContain('Focused PCB project UUID');
      expect(bridgeCall).not.toHaveBeenCalled();
    },
  );

  it('preserves scoped bridge refusal without attempting a write', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockRejectedValue(new Error('PCB project identity mismatch'));

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      xMil: 15,
      confirmWrite: true,
    });

    expect(result).toMatchObject({ success: false, applied: false });
    expect(result?.error).toContain('PCB project identity mismatch');
    expect(bridgeCall).not.toHaveBeenCalledWith('pcb.modifyComponent', expect.anything());
  });

  it('easyeda_pcb_modify_component rejects the legacy unrestricted property bag', () => {
    const tool = registry.get('easyeda_pcb_modify_component');

    expect(
      tool?.inputSchema.safeParse({
        primitiveId: 'comp-1',
        property: { x: 50, manufacturer: 'unsafe-side-channel' },
        mode: 'preview',
      }).success,
    ).toBe(false);
  });

  it('easyeda_pcb_modify_component rejects an empty transform request', () => {
    const tool = registry.get('easyeda_pcb_modify_component');

    expect(
      tool?.inputSchema.safeParse({
        primitiveId: 'comp-1',
        mode: 'preview',
      }).success,
    ).toBe(false);
  });

  it('easyeda_pcb_modify_component previews a typed top-to-bottom transform without mutation', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockResolvedValue({
      total: 1,
      items: [
        {
          primitiveId: 'comp-1',
          designator: 'U1',
          x: 10,
          y: 20,
          rotation: -90,
          layer: 1,
          locked: false,
        },
      ],
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'preview',
      side: 'bottom',
      xMil: 15,
    });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(bridgeCall).toHaveBeenCalledWith('pcb.listComponents', { projectId: 'project-uuid-1' });
    expect(bridgeCall).not.toHaveBeenCalledWith('pcb.modifyComponent', expect.anything());
    expect(result).toMatchObject({
      success: true,
      mode: 'preview',
      applied: false,
      no_op: false,
      mirror_supported: false,
      before: { side: 'top', layer: 1, xMil: 10, yMil: 20, rotationDeg: 270 },
      planned: { side: 'bottom', layer: 2, xMil: 15, yMil: 20, rotationDeg: 270 },
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('easyeda_pcb_modify_component blocks apply without explicit confirmation', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockResolvedValue({
      total: 1,
      items: [{ primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false }],
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
    });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ success: false, applied: false });
    expect(result?.error).toContain('confirmWrite=true');
  });

  it('easyeda_pcb_modify_component applies and read-back verifies a typed side transform', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    let state = {
      primitiveId: 'comp-1',
      designator: 'U1',
      x: 10,
      y: 20,
      rotation: -90,
      layer: 1,
      locked: false,
    };
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
      if (method === 'pcb.modifyComponent') {
        state = {
          ...state,
          ...params.property,
          rotation: params.property.rotation ?? state.rotation,
        };
        return { primitiveId: state.primitiveId };
      }
      throw new Error(`unexpected method ${method}`);
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      xMil: 15,
      rotationDeg: -90,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.modifyComponent', {
      primitiveId: 'comp-1',
      property: { layer: 2, x: 15 },
    });
    expect(result).toMatchObject({
      success: true,
      mode: 'apply',
      applied: true,
      rolled_back: false,
      transaction_state: 'committed',
      after: { side: 'bottom', layer: 2, xMil: 15, yMil: 20, rotationDeg: 270 },
    });
    const transactionId = result?.transaction_id;
    expect(transactionId).toBeTruthy();
    expect(getGlobalTransactionManager().get(transactionId!).operations[0]?.target.type).toBe(
      'pcb-primitive',
    );
  });

  it('easyeda_pcb_modify_component applies and verifies a bottom-to-top transition', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    let state = {
      primitiveId: 'comp-1',
      designator: 'U1',
      x: 10,
      y: 20,
      rotation: 270,
      layer: 2,
      locked: false,
    };
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
      if (method === 'pcb.modifyComponent') {
        state = { ...state, ...params.property };
        return { primitiveId: state.primitiveId };
      }
      throw new Error(`unexpected method ${method}`);
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'top',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledWith('pcb.modifyComponent', {
      primitiveId: 'comp-1',
      property: { layer: 1 },
    });
    expect(result).toMatchObject({
      success: true,
      applied: true,
      after: { side: 'top', layer: 1, xMil: 10, yMil: 20, rotationDeg: 270 },
      transaction_state: 'committed',
    });
  });

  it('easyeda_pcb_modify_component treats an already-matching transform as an idempotent no-op', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockResolvedValue({
      total: 1,
      items: [{ primitiveId: 'comp-1', x: 10, y: 20, rotation: 270, layer: 2, locked: false }],
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      rotationDeg: -90,
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ success: true, applied: false, no_op: true });
  });

  it('easyeda_pcb_modify_component rejects an unsupported component layer before mutation', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockResolvedValue({
      total: 1,
      items: [{ primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 12, locked: false }],
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ success: false, applied: false });
    expect(result?.error).toContain('complete supported transform state');
  });

  it('easyeda_pcb_modify_component fails closed when the component cannot be read back', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    bridgeCall.mockResolvedValue({ total: 0 });

    const result = await tool?.handler(context, {
      primitiveId: 'missing',
      mode: 'apply',
      side: 'bottom',
      confirmWrite: true,
    });

    expect(bridgeCall).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ success: false, applied: false });
    expect(result?.error).toContain('was not found');
  });

  it('easyeda_pcb_modify_component restores a partial write when the bridge throws after mutation', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    let state = { primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false };
    let modifyCount = 0;
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
      if (method === 'pcb.modifyComponent') {
        modifyCount += 1;
        state = { ...state, ...params.property };
        if (modifyCount === 1) throw new Error('connection lost after native write');
        return { primitiveId: state.primitiveId };
      }
      throw new Error(`unexpected method ${method}`);
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      xMil: 15,
      confirmWrite: true,
    });

    expect(modifyCount).toBe(2);
    expect(state).toMatchObject({ layer: 1, x: 10, y: 20, rotation: 0, locked: false });
    expect(result).toMatchObject({
      success: false,
      applied: false,
      rolled_back: true,
      transaction_state: 'rolled-back',
      restored: {
        side: 'top',
        layer: 1,
        xMil: 10,
        yMil: 20,
        rotationDeg: 0,
        locked: false,
      },
    });
    expect(result?.error).toContain('connection lost after native write');
  });

  it('easyeda_pcb_modify_component retries rollback when automatic compensation cannot be verified', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    let state = { primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false };
    let modifyCount = 0;
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
      if (method === 'pcb.modifyComponent') {
        modifyCount += 1;
        if (modifyCount === 1) {
          state = { ...state, ...params.property };
          throw new Error('connection lost after native write');
        }
        if (modifyCount === 2) throw new Error('automatic compensation unavailable');
        state = { ...state, ...params.property };
        return { primitiveId: state.primitiveId };
      }
      throw new Error(`unexpected method ${method}`);
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      xMil: 15,
      confirmWrite: true,
    });

    expect(modifyCount).toBe(3);
    expect(state).toMatchObject({ layer: 1, x: 10, y: 20, rotation: 0, locked: false });
    expect(result).toMatchObject({
      success: false,
      applied: false,
      rolled_back: true,
      transaction_state: 'rolled-back',
      restored: { side: 'top', layer: 1, xMil: 10, yMil: 20, rotationDeg: 0, locked: false },
    });
    expect(result?.error).toContain('connection lost after native write');
  });

  it('easyeda_pcb_modify_component reports fail-closed state when explicit rollback also fails', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    let state = { primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false };
    let modifyCount = 0;
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
      if (method === 'pcb.modifyComponent') {
        modifyCount += 1;
        if (modifyCount === 1) {
          state = { ...state, ...params.property };
          throw new Error('connection lost after native write');
        }
        throw new Error('rollback transport unavailable');
      }
      throw new Error(`unexpected method ${method}`);
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      xMil: 15,
      confirmWrite: true,
    });

    expect(modifyCount).toBe(3);
    expect(state).toMatchObject({ layer: 2, x: 15, y: 20, rotation: 0, locked: false });
    expect(result).toMatchObject({
      success: false,
      applied: false,
      rolled_back: false,
      transaction_state: 'failed',
    });
    expect(result?.error).toContain('connection lost after native write');
    expect(result?.error).toContain('rollback failed');
  });

  it('easyeda_pcb_modify_component rolls back when native success cannot be proven by read-back', async () => {
    const tool = registry.get('easyeda_pcb_modify_component');
    let state = { primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false };
    let modifyCount = 0;
    bridgeCall.mockImplementation(async (method: string, params: any) => {
      if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
      if (method === 'pcb.modifyComponent') {
        modifyCount += 1;
        if (modifyCount === 1) state = { ...state, x: params.property.x ?? state.x, layer: 1 };
        else state = { ...state, ...params.property };
        return { primitiveId: state.primitiveId };
      }
      throw new Error(`unexpected method ${method}`);
    });

    const result = await tool?.handler(context, {
      primitiveId: 'comp-1',
      mode: 'apply',
      side: 'bottom',
      xMil: 15,
      confirmWrite: true,
    });

    expect(modifyCount).toBe(2);
    expect(state).toMatchObject({ layer: 1, x: 10, y: 20, rotation: 0, locked: false });
    expect(result).toMatchObject({
      success: false,
      applied: false,
      rolled_back: true,
      transaction_state: 'rolled-back',
      restored: { side: 'top', layer: 1, xMil: 10, yMil: 20, rotationDeg: 0, locked: false },
    });
    expect(result?.error).toContain('read-back');
  });

  describe('pinning a strict tool to one PCB', () => {
    const transform = { primitiveId: 'comp-1', xMil: 15 };

    it.each([
      ['easyeda_pcb_modify_component', { ...transform, mode: 'apply' }],
      [
        'easyeda_pcb_place_batch',
        { mode: 'apply', placements: [{ primitiveId: 'comp-1', x: 15, y: 20 }] },
      ],
    ])('%s accepts expectedPcbUuid and checks it on every PCB call', async (name, input) => {
      let state = { primitiveId: 'comp-1', x: 10, y: 20, rotation: 0, layer: 1, locked: false };
      bridgeCall.mockImplementation(async (method: string, params: any) => {
        if (method === 'system.getStatus') return { documentTargetGuard: true };
        if (method === 'pcb.listComponents') return { total: 1, items: [{ ...state }] };
        state = { ...state, ...params.property };
        return { primitiveId: state.primitiveId };
      });
      const response = await handleRegisteredToolCall(
        registry.get(name)!,
        context,
        {
          ...input,
          expectedPcbUuid: 'pcb-uuid-1',
          confirmWrite: true,
        },
        {},
      );

      expect(response.isError, JSON.stringify(response.content)).toBeFalsy();
      expect(response.structuredContent).toMatchObject({ success: true });
      const native = bridgeCall.mock.calls.filter(([method]: [string]) =>
        method.startsWith('pcb.'),
      );
      expect(native.map(([method]: [string]) => method)).toContain('pcb.modifyComponent');
      for (const [method, params] of native) {
        expect(params, method).toMatchObject({ expectedPcbUuid: 'pcb-uuid-1' });
      }
    });
  });
});
