import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContextComponent } from '../../../src/pcb-layout/placement-context.js';
import { registerPcbPlacementPlanTools } from '../../../src/tools/L1_pcb_placement_plan.js';
import { ToolRegistry } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';
import { component, importedBoard, small } from '../../fixtures/placement-board.js';

const TOOL = 'easyeda_pcb_plan_placement';
const PROJECT = 'proj-123';
const PCB = 'pcb-456';
const DOCUMENT = { uuid: PCB, name: 'PCB1', documentType: 'pcb', projectUuid: PROJECT };
const READS = [
  'board.getDimensions',
  'pcb.listComponents',
  'PCB_PrimitivePolyline.getAll',
  'PCB_Primitive.getPrimitivesBBox',
  'PCB_PrimitiveComponent.getAllPinsByPrimitiveId',
];

type Call = { method: string; params: Record<string, any> };
type Reply = unknown | Error | ((call: Call, seen: number) => unknown);

describe('easyeda_pcb_plan_placement', () => {
  let registry: ToolRegistry;
  let context: ToolContext;
  let parts: ContextComponent[];
  let outline: unknown[];
  let size: { widthMm: number; heightMm: number };
  let overrides: Map<string, Reply>;
  let calls: Call[];

  const keyOf = (call: Call) =>
    call.method === 'api.call' ? String(call.params.path) : call.method;
  const native = (part: ContextComponent) => ({
    primitiveId: part.primitive_id,
    designator: part.designator ?? '',
    footprintName: 'FP',
    x: part.x,
    y: part.y,
    rotation: part.rotation,
    layer: part.side === 'top' ? 1 : 2,
    locked: part.locked,
  });
  const byId = (id: unknown) => parts.find((part) => part.primitive_id === id)!;

  function answer(call: Call): unknown {
    const key = keyOf(call);
    const seen = calls.filter((earlier) => keyOf(earlier) === key).length;
    if (overrides.has(key)) {
      const reply = overrides.get(key);
      if (reply instanceof Error) throw reply;
      if (typeof reply === 'function') {
        const custom = reply(call, seen);
        if (custom !== undefined) return custom;
      } else {
        return reply;
      }
    }
    const { params } = call;
    if (key === 'board.getDimensions')
      return { ...size, hasOutline: true, targetDocument: DOCUMENT };
    if (key === 'pcb.listComponents') {
      return {
        total: parts.length,
        items: parts.slice(params.offset, params.offset + params.limit).map(native),
      };
    }
    if (key === 'PCB_PrimitivePolyline.getAll') return { result: outline };
    if (key === 'PCB_Primitive.getPrimitivesBBox') {
      const { bounds } = byId(params.args[0][0]);
      return {
        result: { minX: bounds.min_x, minY: bounds.min_y, maxX: bounds.max_x, maxY: bounds.max_y },
      };
    }
    if (key === 'PCB_PrimitiveComponent.getAllPinsByPrimitiveId') {
      return {
        result: byId(params.args[0]).pads.map((pad) => ({
          primitiveId: pad.primitive_id,
          parentComponentPrimitiveId: params.args[0],
          padNumber: pad.number,
          net: pad.net ?? '',
          x: pad.x,
          y: pad.y,
          hole: null,
        })),
      };
    }
    throw new Error(`unexpected bridge call ${key}`);
  }

  const run = (input: Record<string, unknown> = {}, target: ToolRegistry = registry) => {
    calls.length = 0;
    return target.get(TOOL)!.handler(context, {
      projectId: PROJECT,
      expectedPcbUuid: PCB,
      effort: 'quick',
      ...input,
    }) as Promise<Record<string, any>>;
  };

  beforeEach(() => {
    registry = new ToolRegistry();
    registerPcbPlacementPlanTools(registry);
    parts = importedBoard();
    outline = [
      {
        primitiveId: 'outline1',
        layer: 11,
        polygon: { polygon: ['R', 0, 1600, 2000, 1600, 0, 0] },
      },
    ];
    size = { widthMm: 50.8, heightMm: 40.64 };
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

  it('is a read-only pro tool with a strict input and a short description', () => {
    const tool = registry.get(TOOL)!;
    expect(tool.profile).toBe('pro');
    expect(tool.risk).toBe('low');
    expect(tool.sideEffect).toBe('read-only');
    expect(tool.confirmWrite).toBe(false);
    expect(tool.annotations.readOnlyHint).toBe(true);
    expect(tool.description.length).toBeLessThanOrEqual(317);
    const parse = (input: Record<string, unknown>) =>
      tool.inputSchema.safeParse({ projectId: PROJECT, expectedPcbUuid: PCB, ...input }).success;
    expect(tool.inputSchema.safeParse({ projectId: PROJECT }).success).toBe(false);
    expect(parse({})).toBe(true);
    expect(parse({ confirmWrite: true })).toBe(false);
    expect(parse({ maxComponents: 151 })).toBe(false);
    expect(parse({ constraints: [{ type: 'edge', ref: 'J1' }] })).toBe(true);
    expect(parse({ constraints: [{ type: 'edge', ref: 'J1', outward: [[1, 0]] }] })).toBe(false);
    expect(parse({ constraints: [{ type: 'apart', ref: 'J1', from: 'U1' }] })).toBe(false);
    expect(parse({ constraints: [{ type: 'inside', ref: 'J1' }] })).toBe(false);
  });

  it('plans an imported board and returns batches ready for easyeda_pcb_place_batch', async () => {
    const result = await run({
      constraints: [
        { type: 'edge', ref: 'J1', edge: 'left' },
        { type: 'near', ref: 'R1', to: 'D1', refPad: '2', toPad: '1' },
        { type: 'apart', ref: 'C3', from: 'X1', minMm: 2 },
        { type: 'center', ref: 'U1' },
      ],
    });
    expect(result).toMatchObject({
      project_id: PROJECT,
      pcb_uuid: PCB,
      success: true,
      status: 'ok',
      unit: 'mil',
      axes: { x: 'right', y: 'up', rotation: 'counter-clockwise' },
      board: { width_mm: 50.8, height_mm: 40.64 },
      settings: {
        start: 'scratch',
        effort: 'quick',
        seed: 1,
        seeds: 2,
        iterations_per_seed: 12_000,
        rotate: true,
        grid_mm: 0.25,
        clearance_mm: 0.3,
        edge_margin_mm: 0.5,
        derive_rules: true,
      },
      kept: [],
      metrics: {
        movable_count: 8,
        moved_count: 8,
        seed_costs: [expect.any(Number), expect.any(Number)],
      },
    });
    expect(result.placements).toHaveLength(8);
    expect(result.metrics.estimated_ratline_after_mm).toBeLessThan(
      result.metrics.estimated_ratline_before_mm,
    );
    expect(result.batches).toHaveLength(1);
    expect(result.batches[0]).toEqual(
      result.placements.map((placement: Record<string, unknown>) => ({
        primitiveId: placement.primitive_id,
        x: placement.x,
        y: placement.y,
        rotation: placement.rotation,
      })),
    );
    const find = (type: string, source: string) =>
      result.constraints.find((entry: any) => entry.type === type && entry.source === source);
    expect(find('edge', 'user')).toMatchObject({
      rule: 'requested',
      ref: 'J1',
      edge: 'left',
      edge_reached: 'left',
      facing_out: true,
      satisfied: true,
    });
    expect(find('near', 'user')).toMatchObject({
      ref: 'R1',
      ref_pad: '2',
      to: 'D1',
      to_pad: '1',
      weight: 5,
    });
    expect(find('apart', 'user')).toMatchObject({
      ref: 'C3',
      from: 'X1',
      min_mm: 2,
      satisfied: true,
    });
    expect(find('center', 'user')).toMatchObject({ ref: 'U1', offset_mm: expect.any(Number) });
    expect(find('near', 'derived')).toMatchObject({ rule: 'load_capacitor_near_crystal' });
    expect(result.constraints).toHaveLength(10);
    expect(result.conflicts).toBeUndefined();
  });

  it('only reads, and names the expected PCB and project on every bridge call', async () => {
    await run();
    expect([...new Set(calls.map(keyOf))].sort()).toEqual([...READS].sort());
    for (const call of calls) {
      expect(call.params).toMatchObject({ expectedPcbUuid: PCB, expectedProjectUuid: PROJECT });
    }
    expect(calls.at(-1)?.method).toBe('pcb.listComponents');
  });

  it('returns the same plan for the same request', async () => {
    const first = await run();
    expect(await run()).toEqual(first);
    const other = await run({ seed: 7 });
    expect(other.settings.seed).toBe(7);
    expect([7, 8]).toContain(other.metrics.best_seed);
  });

  it('can plan without derived rules and without rotating', async () => {
    const result = await run({ deriveRules: false, rotate: false });
    expect(result.success).toBe(true);
    expect(result.constraints).toEqual([]);
    expect(result.settings).toMatchObject({ derive_rules: false, rotate: false });
    expect(result.placements.every((placement: any) => placement.rotation === 0)).toBe(true);
  });

  it('adjusts a board that is already laid out and leaves kept, locked and bottom parts alone', async () => {
    parts = [
      small('R1', 'A', 'B', 300, 300),
      small('R2', 'B', 'C', 700, 300),
      { ...small('R3', 'C', 'D', 1100, 300), locked: true },
      { ...small('R4', 'D', 'E', 1500, 300), side: 'bottom' },
      small('R5', 'E', 'A', 1500, 900),
    ];
    const result = await run({ keep: ['R1'], constraints: [{ type: 'center', ref: 'R5' }] });
    expect(result).toMatchObject({ success: true, status: 'ok', settings: { start: 'current' } });
    expect(result.kept).toEqual([
      { primitive_id: 'id-R1', designator: 'R1', reason: 'requested' },
      { primitive_id: 'id-R3', designator: 'R3', reason: 'locked' },
      { primitive_id: 'id-R4', designator: 'R4', reason: 'not_top_side' },
    ]);
    expect(result.placements.map((placement: any) => placement.designator)).toEqual(['R2', 'R5']);
    const moved = result.placements.filter((placement: any) => placement.moved);
    expect(result.metrics).toMatchObject({ movable_count: 2, moved_count: moved.length });
    expect(result.batches.flat().map((move: any) => move.primitiveId)).toEqual(
      moved.map((placement: any) => placement.primitive_id),
    );

    const restart = await run({ keep: ['R1'], start: 'scratch' });
    expect(restart.settings.start).toBe('scratch');
  });

  it('starts over when a movable part still waits outside the outline', async () => {
    const logo = component(null, {
      id: 'logo',
      x: 1000,
      y: 1000,
      width: 200,
      height: 100,
      pads: [],
    });
    parts = [small('R1', 'A', 'B', 300, 300), small('R2', 'B', 'A', 2600, 300), logo];
    expect((await run()).settings.start).toBe('scratch');
    expect((await run({ keep: ['R2'] })).settings.start).toBe('current');
    expect((await run({ start: 'current' })).settings.start).toBe('current');
  });

  it('splits more than 64 moves into several batches', async () => {
    parts = Array.from({ length: 70 }, (_, index) =>
      component(`R${index + 1}`, { x: 2600, y: index * 30, width: 40, height: 20, pads: [] }),
    );
    const result = await run({ maxComponents: 100, deriveRules: false });
    expect(result.success).toBe(true);
    expect(result.batches.map((batch: unknown[]) => batch.length)).toEqual([64, 6]);
  }, 20_000);

  it('passes on a refused or failed context read without planning', async () => {
    overrides.set('board.getDimensions', {
      ...size,
      hasOutline: true,
      targetDocument: { ...DOCUMENT, uuid: 'other' },
    });
    expect(await run()).toEqual({
      project_id: PROJECT,
      pcb_uuid: PCB,
      success: false,
      status: 'target_unverified',
      failed_step: 'target',
      error: 'The focused document is not verified as the requested PCB and project.',
    });
    overrides.clear();
    expect(await run({ maxComponents: 3 })).toMatchObject({
      success: false,
      status: 'too_many_components',
      failed_step: 'components',
    });
    overrides.set('PCB_PrimitivePolyline.getAll', new Error('bridge timeout'));
    expect(await run()).toMatchObject({ status: 'read_failed', failed_step: 'outline' });
    overrides.clear();
    overrides.set('PCB_Primitive.getPrimitivesBBox', () => {
      throw new Error('focus changed');
    });
    const failed = await run();
    expect(failed).toMatchObject({ success: false, status: 'read_failed', error: 'focus changed' });
    expect(failed.failed_step).toBeUndefined();
    expect(failed.placements).toBeUndefined();
  });

  it('needs a verified rectangular outline', async () => {
    outline = [
      {
        primitiveId: 'outline1',
        layer: 11,
        polygon: { polygon: [0, 0, 'L', 2000, 0, 2000, 1600, 1000, 1600, 0, 800, 0, 0] },
      },
    ];
    const polygon = await run();
    expect(polygon).toMatchObject({
      success: false,
      status: 'unsupported_outline',
      failed_step: 'outline',
      error: 'Planning needs a verified rectangular board outline.',
    });
    size = { widthMm: 60, heightMm: 40.64 };
    expect(await run()).toMatchObject({ status: 'unsupported_outline' });
    outline = [];
    expect(await run()).toMatchObject({ status: 'unsupported_outline' });
  });

  it('refuses a constraint it cannot resolve and a board with nothing to move', async () => {
    expect(await run({ constraints: [{ type: 'center', ref: 'U9' }] })).toMatchObject({
      success: false,
      status: 'invalid_constraint',
      failed_step: 'constraints',
      error: 'unknown_component: No component is named U9.',
    });
    parts = parts.map((part) => ({ ...part, locked: true }));
    expect(await run()).toMatchObject({
      success: false,
      status: 'no_movable_components',
      failed_step: 'components',
    });
  });

  it('returns the conflicts and no placements when nothing fits', async () => {
    outline = [
      { primitiveId: 'outline1', layer: 11, polygon: { polygon: ['R', 0, 300, 300, 300, 0, 0] } },
    ];
    size = { widthMm: 7.62, heightMm: 7.62 };
    const result = await run();
    expect(result).toMatchObject({
      success: false,
      status: 'no_feasible_plan',
      failed_step: 'search',
    });
    expect(result.conflicts.overlaps.length + result.conflicts.outside.length).toBeGreaterThan(0);
    expect(result.conflicts.too_close).toEqual([]);
    expect(result.placements).toBeUndefined();
    expect(result.batches).toBeUndefined();
  });

  it('gives up without a plan when the search runs out of time', async () => {
    const hurried = new ToolRegistry();
    registerPcbPlacementPlanTools(hurried, { budgetMs: 0 });
    expect(await run({}, hurried)).toMatchObject({
      success: false,
      status: 'budget_exceeded',
      failed_step: 'search',
    });
  });

  it('withholds the plan when the board changed while it was computed', async () => {
    const afterSearch = (change: (items: any[]) => unknown) => (call: Call, seen: number) =>
      // The context read lists the components twice (the list and its final recount).
      seen >= 2
        ? change(
            parts.slice(call.params.offset, call.params.offset + call.params.limit).map(native),
          )
        : undefined;
    const changed = { success: false, status: 'changed_during_read', failed_step: 'recheck' };

    overrides.set(
      'pcb.listComponents',
      afterSearch((items) => ({
        total: items.length,
        items: [{ ...items[0], x: items[0].x + 1 }, ...items.slice(1)],
      })),
    );
    expect(await run()).toMatchObject(changed);

    overrides.set(
      'pcb.listComponents',
      afterSearch((items) => ({
        total: items.length,
        items: [{ ...items[0], rotation: 90 }, ...items.slice(1)],
      })),
    );
    expect(await run()).toMatchObject(changed);

    overrides.set(
      'pcb.listComponents',
      afterSearch((items) => ({
        total: items.length,
        items: [{ ...items[0], locked: true }, ...items.slice(1)],
      })),
    );
    expect(await run()).toMatchObject(changed);

    overrides.set(
      'pcb.listComponents',
      afterSearch((items) => ({
        total: items.length,
        items: [{ ...items[0], primitiveId: 'new' }, ...items.slice(1)],
      })),
    );
    expect(await run()).toMatchObject(changed);

    overrides.set(
      'pcb.listComponents',
      afterSearch((items) => ({ total: items.length - 1, items: items.slice(1) })),
    );
    expect(await run()).toMatchObject(changed);

    overrides.clear();
    overrides.set('board.getDimensions', (_call: Call, seen: number) => {
      if (seen >= 2) throw new Error('Focused PCB changed.');
      return undefined;
    });
    const refused = await run();
    expect(refused).toMatchObject(changed);
    expect(refused.placements).toBeUndefined();

    overrides.clear();
    overrides.set('pcb.listComponents', (_call: Call, seen: number) => {
      if (seen >= 2) throw new Error('The component list could not be read.');
      return undefined;
    });
    expect(await run()).toMatchObject(changed);
  }, 20_000);

  it('accepts a rotation the editor reports outside 0 to 360 as the same pose', async () => {
    parts = parts.map((part) => (part.designator === 'X1' ? { ...part, rotation: 270 } : part));
    overrides.set('pcb.listComponents', (call: Call) => ({
      total: parts.length,
      items: parts
        .slice(call.params.offset, call.params.offset + call.params.limit)
        .map((part) => ({ ...native(part), rotation: part.rotation === 270 ? -90 : 0 })),
    }));
    expect(await run()).toMatchObject({ success: true, status: 'ok' });
  });
});
