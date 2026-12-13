import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ToolRegistry } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';
import { registerPcbPlacementContextTools } from '../../../src/tools/L1_pcb_placement_context.js';

const TOOL = 'easyeda_pcb_placement_context';
const PROJECT = 'proj-123';
const PCB = 'pcb-456';
const GUARD = { expectedPcbUuid: PCB, expectedProjectUuid: PROJECT };
const TARGET = {
  widthMm: 50,
  heightMm: 40,
  hasOutline: true,
  targetDocument: { uuid: PCB, name: 'PCB1', documentType: 'pcb', projectUuid: PROJECT },
};
const OUTLINE = [
  {
    primitiveId: 'outline1',
    layer: 11,
    polygon: { polygon: ['R', 0, 0, 1968.504, 1574.803, 0, 0] },
  },
];

interface Part {
  primitiveId: string;
  designator: string;
  footprintName: string;
  x: number;
  y: number;
  rotation: number;
  layer: number;
  locked: boolean;
}

function part(index: number): Part {
  return {
    primitiveId: `c${index}`,
    designator: `C${index}`,
    footprintName: 'C0805',
    x: 100 + index,
    y: -100,
    rotation: 0,
    layer: 1,
    locked: false,
  };
}

function padsOf(id: string) {
  return [
    {
      primitiveId: `${id}e1`,
      parentComponentPrimitiveId: id,
      padNumber: '1',
      net: 'VCC',
      x: 60,
      y: -100,
      hole: null,
    },
    {
      primitiveId: `${id}e2`,
      parentComponentPrimitiveId: id,
      padNumber: '2',
      net: 'GND',
      x: 140,
      y: -100,
      hole: null,
    },
  ];
}

type Call = { method: string; params: Record<string, any> };
type Reply = unknown | Error | ((call: Call, seen: number) => unknown);

describe('easyeda_pcb_placement_context', () => {
  let registry: ToolRegistry;
  let context: ToolContext;
  let parts: Part[];
  let overrides: Map<string, Reply>;
  let calls: Call[];

  /** Replies are keyed by bridge method, or by native path for api.call. */
  function answer(call: Call): unknown {
    const { method, params } = call;
    const key = method === 'api.call' ? String(params.path) : method;
    const seen = calls.filter(
      (c) => (c.method === 'api.call' ? c.params.path : c.method) === key,
    ).length;
    if (overrides.has(key)) {
      const reply = overrides.get(key);
      if (reply instanceof Error) throw reply;
      return typeof reply === 'function' ? reply(call, seen) : reply;
    }
    if (key === 'board.getDimensions') return TARGET;
    if (key === 'pcb.listComponents') {
      return {
        total: parts.length,
        items: parts.slice(params.offset, params.offset + params.limit),
      };
    }
    if (key === 'PCB_Primitive.getPrimitivesBBox') {
      return { result: { minX: 50, minY: -130, maxX: 150, maxY: -70 } };
    }
    if (key === 'PCB_PrimitiveComponent.getAllPinsByPrimitiveId') {
      return { result: padsOf(String(params.args[0])) };
    }
    if (key === 'PCB_PrimitivePolyline.getAll') return { result: OUTLINE };
    if (key === 'PCB_Document.getRatlines') {
      return {
        result: {
          items: [{ net: 'VCC', startId: 'c1e1', endId: 'c2e1', length: 100 }],
          hasMore: false,
          nextCursor: null,
          total: 1,
        },
      };
    }
    throw new Error(`unexpected bridge call ${key}`);
  }

  const run = (input: Record<string, unknown> = {}) =>
    registry.get(TOOL)!.handler(context, {
      projectId: PROJECT,
      expectedPcbUuid: PCB,
      ...input,
    }) as Promise<Record<string, any>>;
  const paths = () => calls.map((c) => (c.method === 'api.call' ? c.params.path : c.method));

  beforeEach(() => {
    registry = new ToolRegistry();
    registerPcbPlacementContextTools(registry);
    parts = [part(1), part(2)];
    overrides = new Map();
    calls = [];
    const bridgeCall = vi.fn(async (method: string, params: Record<string, any>) => {
      const call = { method, params };
      try {
        return answer(call);
      } finally {
        calls.push(call);
      }
    });
    context = {
      profile: 'pro',
      bridge: { connected: true, call: bridgeCall },
      config: { bridgeTimeoutMs: 1000 },
    } as unknown as ToolContext;
  });

  it('is a read-only pro tool that requires the expected PCB', () => {
    const tool = registry.get(TOOL)!;
    expect(tool.profile).toBe('pro');
    expect(tool.sideEffect).toBe('read-only');
    expect(tool.confirmWrite).toBe(false);
    expect(tool.annotations.readOnlyHint).toBe(true);
    expect(tool.inputSchema.safeParse({ projectId: PROJECT }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ projectId: PROJECT, expectedPcbUuid: PCB }).success).toBe(
      true,
    );
    expect(
      tool.inputSchema.safeParse({ projectId: PROJECT, expectedPcbUuid: PCB, maxComponents: 1001 })
        .success,
    ).toBe(false);
  });

  it('returns components, nets, outline, ratlines and a summary for the focused PCB', async () => {
    const result = await run();
    expect(result).toMatchObject({
      project_id: PROJECT,
      pcb_uuid: PCB,
      success: true,
      status: 'ok',
      unit: 'mil',
      axes: { x: 'right', y: 'up', rotation: 'counter-clockwise' },
      outline: { status: 'verified', shape: 'rectangle', width_mm: 50, height_mm: 40 },
      ratlines: {
        status: 'ok',
        total: 1,
        items: [{ net: 'VCC', from: 'C1.1', to: 'C2.1', length_mm: 2.54 }],
      },
      summary: {
        component_count: 2,
        pad_count: 4,
        unconnected_pad_count: 0,
        net_count: 2,
        components_inside_outline: 2,
        ratline_total_mm: 2.54,
      },
    });
    expect(result.components[0]).toMatchObject({
      primitive_id: 'c1',
      designator: 'C1',
      side: 'top',
      bounds: { min_x: 50, min_y: -130, max_x: 150, max_y: -70 },
      width_mm: 2.54,
      inside_outline: true,
    });
    expect(result.components[0].pads).toHaveLength(2);
    expect(result.nets.map((net: { name: string }) => net.name)).toEqual(['GND', 'VCC']);
    expect(registry.get(TOOL)!.outputSchema.safeParse(result).success).toBe(true);
  });

  it('names the expected PCB and project on every bridge call', async () => {
    await run();
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.params).toMatchObject(GUARD);
    expect(paths()).toEqual([
      'board.getDimensions',
      'pcb.listComponents',
      'PCB_PrimitivePolyline.getAll',
      'PCB_Primitive.getPrimitivesBBox',
      'PCB_PrimitiveComponent.getAllPinsByPrimitiveId',
      'PCB_Primitive.getPrimitivesBBox',
      'PCB_PrimitiveComponent.getAllPinsByPrimitiveId',
      'PCB_Document.getRatlines',
      'board.getDimensions',
      'pcb.listComponents',
    ]);
  });

  it('reads nothing more when the focused document is another PCB', async () => {
    overrides.set('board.getDimensions', {
      ...TARGET,
      targetDocument: { ...TARGET.targetDocument, uuid: 'other-pcb' },
    });
    const result = await run();
    expect(result).toMatchObject({
      success: false,
      status: 'target_unverified',
      failed_step: 'target',
    });
    expect(result).not.toHaveProperty('components');
    expect(paths()).toEqual(['board.getDimensions']);
    expect(registry.get(TOOL)!.outputSchema.safeParse(result).success).toBe(true);
  });

  it('reports an unverified target when the guarded dimensions read is refused', async () => {
    overrides.set('board.getDimensions', new Error('focused document mismatch'));
    expect(await run()).toMatchObject({
      status: 'target_unverified',
      failed_step: 'target',
      error: 'focused document mismatch',
    });
  });

  it('reports an unverified target for another project or a malformed reply', async () => {
    overrides.set('board.getDimensions', {
      ...TARGET,
      targetDocument: { ...TARGET.targetDocument, projectUuid: 'other-project' },
    });
    expect((await run()).status).toBe('target_unverified');
    overrides.set('board.getDimensions', { widthMm: 50 });
    expect((await run()).status).toBe('target_unverified');
  });

  it('refuses a board with more components than maxComponents', async () => {
    const result = await run({ maxComponents: 1 });
    expect(result).toMatchObject({
      success: false,
      status: 'too_many_components',
      failed_step: 'components',
    });
    expect(result.error).toContain('2 components');
    expect(paths()).not.toContain('PCB_Primitive.getPrimitivesBBox');
  });

  it('pages through a large component list', async () => {
    parts = Array.from({ length: 150 }, (_, index) => part(index + 1));
    const result = await run({ includeRatlines: false });
    expect(result.status).toBe('ok');
    expect(result.components).toHaveLength(150);
    expect(result).not.toHaveProperty('ratlines');
    expect(paths()).not.toContain('PCB_Document.getRatlines');
    const offsets = calls
      .filter((c) => c.method === 'pcb.listComponents')
      .map((c) => c.params.offset);
    expect(offsets).toEqual([0, 100, 0]);
  });

  it('reports a change when the component count moves between pages', async () => {
    parts = Array.from({ length: 150 }, (_, index) => part(index + 1));
    overrides.set('pcb.listComponents', (call: Call) => ({
      total: call.params.offset === 0 ? 150 : 151,
      items: parts.slice(call.params.offset, call.params.offset + call.params.limit),
    }));
    expect(await run()).toMatchObject({ status: 'changed_during_read', failed_step: 'components' });
  });

  it.each([
    ['a malformed list', { components: [] }],
    ['a short list', { total: 3, items: [part(1)] }],
    ['an empty page below the total', { total: 2, items: [] }],
    ['a repeated component', { total: 2, items: [part(1), part(1)] }],
    ['a component without a position', { total: 1, items: [{ ...part(1), x: undefined }] }],
  ])('fails closed on %s', async (_label, reply) => {
    overrides.set('pcb.listComponents', (call: Call) =>
      call.params.offset === 0
        ? reply
        : { total: (reply as { total?: number }).total ?? 0, items: [] },
    );
    const result = await run();
    expect(result).toMatchObject({
      success: false,
      status: 'read_failed',
      failed_step: 'components',
    });
    expect(result).not.toHaveProperty('components');
  });

  it('fails closed when a component has no bounding box', async () => {
    overrides.set('PCB_Primitive.getPrimitivesBBox', { result: null });
    const result = await run();
    expect(result).toMatchObject({ status: 'read_failed', failed_step: 'bounds' });
    expect(result.error).toContain('C1');
  });

  it('fails closed when the pads of a component cannot be read', async () => {
    overrides.set('PCB_PrimitiveComponent.getAllPinsByPrimitiveId', {
      result: [{ padNumber: '1' }],
    });
    const result = await run();
    expect(result).toMatchObject({ status: 'read_failed', failed_step: 'pads' });
    expect(result).not.toHaveProperty('components');
  });

  it('names an unnamed component by its primitive id in errors', async () => {
    parts = [{ ...part(1), designator: '' }];
    overrides.set('PCB_Primitive.getPrimitivesBBox', { result: null });
    expect((await run()).error).toContain('c1');
  });

  it('fails closed when the outline read is refused', async () => {
    overrides.set('PCB_PrimitivePolyline.getAll', new Error('CONTEXT_UNAVAILABLE'));
    expect(await run()).toMatchObject({
      status: 'read_failed',
      failed_step: 'outline',
      error: 'CONTEXT_UNAVAILABLE',
    });
  });

  it('reports a native read that throws without naming a step', async () => {
    overrides.set('PCB_Primitive.getPrimitivesBBox', () => {
      throw 'bridge timeout';
    });
    const result = await run();
    expect(result).toMatchObject({
      success: false,
      status: 'read_failed',
      error: 'bridge timeout',
    });
    expect(result).not.toHaveProperty('failed_step');
  });

  it('keeps the context when the outline position cannot be verified', async () => {
    overrides.set('PCB_PrimitivePolyline.getAll', { result: [] });
    const result = await run();
    expect(result.status).toBe('ok');
    expect(result.outline).toEqual({ status: 'unverified', primitive_ids: [] });
    expect(result.components[0]).not.toHaveProperty('inside_outline');
  });

  it('keeps the context when ratlines are not available', async () => {
    overrides.set('PCB_Document.getRatlines', new Error('getRatlines is not a function'));
    const result = await run();
    expect(result.status).toBe('ok');
    expect(result.ratlines).toEqual({ status: 'unavailable' });
    expect(result.summary).not.toHaveProperty('ratline_total_mm');
  });

  it('follows the ratline cursor across pages', async () => {
    const item = (start: string) => ({ net: 'VCC', startId: start, endId: 'c2e1', length: 100 });
    overrides.set('PCB_Document.getRatlines', (call: Call) =>
      call.params.args[0].cursor === 'next'
        ? { result: { items: [item('c1e2')], hasMore: false } }
        : { result: { items: [item('c1e1')], hasMore: true, nextCursor: 'next' } },
    );
    const result = await run();
    expect(result.ratlines).toMatchObject({ status: 'ok', total: 2, total_length_mm: 5.08 });
    const ratlineArgs = calls
      .filter((c) => c.params.path === 'PCB_Document.getRatlines')
      .map((c) => c.params.args[0]);
    expect(ratlineArgs).toEqual([{ limit: 200 }, { limit: 200, cursor: 'next' }]);
  });

  it.each([
    ['a malformed page', { result: { items: 'none' } }],
    ['more pages promised without a cursor', { result: { items: [], hasMore: true } }],
    ['pages that never end', { result: { items: [], hasMore: true, nextCursor: 'again' } }],
  ])('reports ratlines as unavailable with %s', async (_label, reply) => {
    overrides.set('PCB_Document.getRatlines', reply);
    const result = await run();
    expect(result.status).toBe('ok');
    expect(result.ratlines).toEqual({ status: 'unavailable' });
  });

  it('stops immediately when ratline pagination repeats a cursor', async () => {
    overrides.set('PCB_Document.getRatlines', {
      result: { items: [], hasMore: true, nextCursor: 'again' },
    });
    const result = await run();
    expect(result.ratlines).toEqual({ status: 'unavailable' });
    expect(paths().filter((path) => path === 'PCB_Document.getRatlines')).toHaveLength(2);
  });

  it('discards the context when the component count changed during the read', async () => {
    overrides.set('pcb.listComponents', (call: Call, seen: number) => ({
      total: seen === 0 ? 2 : 3,
      items: parts.slice(call.params.offset, call.params.offset + call.params.limit),
    }));
    const result = await run();
    expect(result).toMatchObject({
      success: false,
      status: 'changed_during_read',
      failed_step: 'target',
    });
    expect(result).not.toHaveProperty('components');
  });

  it('discards the context when the outline size changed during the read', async () => {
    overrides.set('board.getDimensions', (_call: Call, seen: number) =>
      seen === 0 ? TARGET : { ...TARGET, widthMm: 60 },
    );
    expect(await run()).toMatchObject({ status: 'changed_during_read', failed_step: 'target' });
  });

  it('discards the context when the focus is lost before the final check', async () => {
    overrides.set('board.getDimensions', (_call: Call, seen: number) => {
      if (seen === 0) return TARGET;
      throw new Error('focused document mismatch');
    });
    expect(await run()).toMatchObject({ status: 'target_unverified', failed_step: 'target' });
  });
});
