import { describe, expect, it } from 'vitest';
import type { Bounds, ContextComponent } from '../../../src/pcb-layout/placement-context.js';
import {
  buildPlanModel,
  describePlan,
  isPlanIssue,
  searchPlacement,
  solvePlacement,
  type PlanConstraint,
  type PlanModel,
  type PlanReport,
  type PlanSettings,
} from '../../../src/pcb-layout/placement-plan.js';
import {
  derivePlacementRules,
  mergeConstraints,
  netWeight,
} from '../../../src/pcb-layout/placement-rules.js';
import { BOARD, component, importedBoard, small } from '../../fixtures/placement-board.js';

const MIL_PER_MM = 1 / 0.0254;
const SETTINGS: PlanSettings = {
  gridMm: 0.25,
  clearanceMm: 0.3,
  edgeMarginMm: 0.5,
  rotate: true,
  start: 'scratch',
  seed: 1,
  seeds: 2,
  iterations: 12_000,
};

interface Setup {
  constraints?: PlanConstraint[];
  settings?: Partial<PlanSettings>;
  keep?: string[];
  board?: Bounds;
}

function build(components: ContextComponent[], setup: Setup = {}) {
  return buildPlanModel({
    components,
    board: setup.board ?? BOARD,
    constraints: setup.constraints ?? [],
    keep: setup.keep ?? [],
    netWeight,
    settings: { ...SETTINGS, ...setup.settings },
  });
}

function modelOf(components: ContextComponent[], setup: Setup = {}): PlanModel {
  const model = build(components, setup);
  if (isPlanIssue(model)) throw new Error(`${model.issue}: ${model.detail}`);
  return model;
}

function planOf(components: ContextComponent[], setup: Setup = {}): PlanReport {
  const model = modelOf(components, setup);
  return describePlan(model, solvePlacement(model));
}

const user = <T extends object>(constraint: T) =>
  ({ ...constraint, source: 'user', rule: 'requested' }) as T & PlanConstraint;

const gap = (a: Bounds, b: Bounds) =>
  Math.max(a.min_x - b.max_x, b.min_x - a.max_x, a.min_y - b.max_y, b.min_y - a.max_y);

const partOf = (report: PlanReport, designator: string) => {
  const part = report.parts.find((candidate) => candidate.designator === designator);
  if (!part) throw new Error(`no part ${designator}`);
  return part;
};

function expectClean(report: PlanReport, edgeParts: string[] = []) {
  expect(report.feasible).toBe(true);
  expect(report.overlaps).toEqual([]);
  expect(report.outside).toEqual([]);
  expect(report.too_close).toEqual([]);
  const clearance = SETTINGS.clearanceMm * MIL_PER_MM - 0.02;
  const margin = SETTINGS.edgeMarginMm * MIL_PER_MM - 0.02;
  report.parts.forEach((part, index) => {
    const inset = edgeParts.includes(part.designator) ? -0.02 : margin;
    expect(part.bounds.min_x).toBeGreaterThanOrEqual(BOARD.min_x + inset);
    expect(part.bounds.max_x).toBeLessThanOrEqual(BOARD.max_x - inset);
    expect(part.bounds.min_y).toBeGreaterThanOrEqual(BOARD.min_y + inset);
    expect(part.bounds.max_y).toBeLessThanOrEqual(BOARD.max_y - inset);
    for (const other of report.parts.slice(index + 1)) {
      expect(gap(part.bounds, other.bounds)).toBeGreaterThanOrEqual(clearance);
    }
  });
}

const derivedFor = (components: ContextComponent[]) =>
  mergeConstraints(derivePlacementRules(components), []);

describe('buildPlanModel', () => {
  it('refuses a constraint or a kept part that names no single component', () => {
    const parts = [small('R1', 'A', 'B'), small('R2', 'B', 'C')];
    const twins = [...parts, component('R1', { id: 'twin', width: 80, height: 50, pads: [] })];
    expect(build(parts, { constraints: [user({ type: 'center', ref: 'R9' })] })).toMatchObject({
      issue: 'unknown_component',
    });
    expect(build(parts, { keep: ['R9'] })).toMatchObject({ issue: 'unknown_component' });
    expect(
      build(twins, { constraints: [user({ type: 'edge', ref: 'R1', edge: 'left' })] }),
    ).toMatchObject({ issue: 'ambiguous_component', detail: 'R1 names 2 components.' });
    expect(
      build(parts, {
        constraints: [user({ type: 'near', ref: 'R1', to: 'R9', weight: 5 })],
      }),
    ).toMatchObject({ issue: 'unknown_component' });
    expect(
      build(parts, {
        constraints: [user({ type: 'apart', ref: 'R9', from: 'R1', minMm: 2 })],
      }),
    ).toMatchObject({ issue: 'unknown_component' });
  });

  it('refuses an unknown pad and a constraint of a part against itself', () => {
    const parts = [small('R1', 'A', 'B'), small('R2', 'B', 'C')];
    const near = (extra: object) =>
      user({ type: 'near', ref: 'R1', to: 'R2', weight: 5, ...extra });
    expect(build(parts, { constraints: [near({ refPad: '7' })] })).toMatchObject({
      issue: 'unknown_pad',
      detail: 'R1 has no pad 7.',
    });
    expect(build(parts, { constraints: [near({ toPad: '7' })] })).toMatchObject({
      issue: 'unknown_pad',
    });
    expect(build(parts, { constraints: [near({ to: 'R1' })] })).toMatchObject({
      issue: 'self_reference',
    });
    expect(
      build(parts, { constraints: [user({ type: 'apart', ref: 'R2', from: 'R2', minMm: 2 })] }),
    ).toMatchObject({ issue: 'self_reference' });
  });

  it('keeps locked, non-top and requested parts out of the movable set', () => {
    const model = modelOf(
      [
        small('R1', 'A', 'B'),
        component('R2', { width: 80, height: 50, pads: [], locked: true }),
        component('R3', { width: 80, height: 50, pads: [], side: 'bottom' }),
        component('R4', { width: 80, height: 50, pads: [], side: 'unknown' }),
        small('R5', 'A', 'B'),
      ],
      { keep: ['R5'] },
    );
    expect(model.parts.map((part) => [part.label, part.kept])).toEqual([
      ['R1', undefined],
      ['R2', 'locked'],
      ['R3', 'not_top_side'],
      ['R4', 'not_top_side'],
      ['R5', 'requested'],
    ]);
    expect(model.movable).toEqual([0]);
  });

  it('orders parts by designator and then by id, whatever order they were read in', () => {
    const parts = [
      component(null, { id: 'z', width: 80, height: 50, pads: [] }),
      small('R2', 'A', 'B'),
      component(null, { id: 'a', width: 80, height: 50, pads: [] }),
      small('R1', 'A', 'B'),
    ];
    expect(modelOf(parts).parts.map((part) => part.label)).toEqual(['a', 'z', 'R1', 'R2']);
    expect(modelOf([...parts].reverse()).parts.map((part) => part.label)).toEqual([
      'a',
      'z',
      'R1',
      'R2',
    ]);
  });
  it('lists a net once for a part that touches it with several pads', () => {
    const twice = component('R9', {
      width: 80,
      height: 50,
      pads: [
        ['1', -25, 0, 'A'],
        ['2', 25, 0, 'A'],
      ],
    });
    const model = modelOf([twice, small('R1', 'A', 'B')]);
    expect(model.nets.map((net) => [net.name, net.pads.length])).toEqual([['A', 3]]);
    expect(model.partNets).toEqual([[0], [0]]);
  });
});

describe('solvePlacement', () => {
  it('places an imported board inside the outline without overlaps and shortens its ratlines', () => {
    const components = importedBoard();
    const report = planOf(components, { constraints: derivedFor(components) });
    expectClean(report, ['J1']);
    expect(report.parts).toHaveLength(8);
    expect(report.parts.every((part) => part.moved && part.kept === undefined)).toBe(true);
    expect(report.ratline_after_mm).toBeLessThan(report.ratline_before_mm);
    expect(report.seed_costs).toHaveLength(2);
    expect([1, 2]).toContain(report.seed);
    const edge = report.constraints.find((constraint) => constraint.type === 'edge');
    expect(edge).toMatchObject({ ref: 'J1', facing_out: true, satisfied: true });
    for (const constraint of report.constraints.filter((entry) => entry.type === 'near')) {
      expect(constraint.distance_mm).toBeLessThan(15);
    }
  });

  it('gives the same plan for the same seed, however the search is driven', () => {
    const components = importedBoard();
    const setup = { constraints: derivedFor(components) };
    const first = planOf(components, setup);
    expect(planOf(components, setup)).toEqual(first);
    expect(planOf([...components].reverse(), setup)).toEqual(first);

    const model = modelOf(components, setup);
    const search = searchPlacement(model);
    let slices = 0;
    let step = search.next();
    while (step.done !== true) {
      slices += 1;
      step = search.next();
    }
    expect(slices).toBeGreaterThan(2);
    expect(describePlan(model, step.value)).toEqual(first);
  });

  it('explores a different layout from a different seed', () => {
    const components = importedBoard();
    const setup = { constraints: derivedFor(components) };
    const other = planOf(components, { ...setup, settings: { seed: 40 } });
    expectClean(other, ['J1']);
    expect(other.parts).not.toEqual(planOf(components, setup).parts);
    expect([40, 41]).toContain(other.seed);
  });

  it('turns parts in quarter turns from the rotation they were read with, or not at all', () => {
    const components = importedBoard().map((part) =>
      part.designator === 'X1' ? { ...part, rotation: 90 } : part,
    );
    const constraints = derivedFor(components);
    const turned = planOf(components, { constraints });
    expect(turned.parts.every((part) => part.rotation % 90 === 0 && part.rotation < 360)).toBe(
      true,
    );
    expect(turned.parts.some((part) => part.rotation !== 0 && part.designator !== 'X1')).toBe(true);

    const fixed = planOf(components, { constraints, settings: { rotate: false } });
    expect(fixed.feasible).toBe(true);
    expect(fixed.parts.map((part) => part.rotation)).toEqual(
      fixed.parts.map((part) => (part.designator === 'X1' ? 90 : 0)),
    );
  });

  it('honours requested edge, center, apart and near constraints and reports what it measured', () => {
    const components = importedBoard();
    const constraints = mergeConstraints(derivePlacementRules(components), [
      user({ type: 'edge', ref: 'J1', edge: 'left' }),
      user({ type: 'edge', ref: 'D1', edge: 'top' }),
      user({ type: 'center', ref: 'U1' }),
      user({ type: 'apart', ref: 'C3', from: 'X1', minMm: 10 }),
      user({ type: 'near', ref: 'R1', to: 'D1', weight: 8 }),
    ]);
    const report = planOf(components, { constraints, settings: { iterations: 30_000 } });
    expectClean(report, ['J1', 'D1']);
    const byRule = (type: string, ref: string) =>
      report.constraints.find((entry) => entry.type === type && entry.ref === ref);
    expect(byRule('edge', 'J1')).toMatchObject({
      source: 'user',
      edge: 'left',
      edge_reached: 'left',
      facing_out: true,
      satisfied: true,
    });
    expect(partOf(report, 'J1').bounds.min_x).toBeLessThan(0.3 * MIL_PER_MM);
    expect(byRule('edge', 'D1')).toMatchObject({ edge_reached: 'top', facing_out: true });
    expect(byRule('center', 'U1')?.offset_mm).toBeLessThan(4);
    expect(byRule('apart', 'C3')).toMatchObject({ satisfied: true, minMm: 10 });
    expect(byRule('apart', 'C3')?.gap_mm).toBeGreaterThanOrEqual(10);
    expect(byRule('near', 'R1')?.distance_mm).toBeLessThan(6);
  });

  it('adjusts a placed board around kept parts when it starts from the current positions', () => {
    const placed = [
      small('R1', 'A', 'B', 300, 300),
      component('R2', {
        x: 700,
        y: 300,
        width: 80,
        height: 50,
        locked: true,
        pads: [
          ['1', -25, 0, 'B'],
          ['2', 25, 0, 'C'],
        ],
      }),
      component('R3', {
        x: 1100,
        y: 300,
        width: 80,
        height: 50,
        side: 'bottom',
        pads: [
          ['1', -25, 0, 'C'],
          ['2', 25, 0, 'D'],
        ],
      }),
      small('R4', 'D', 'E', 1500, 300),
      small('R5', 'E', 'A', 1500, 900),
    ];
    const report = planOf(placed, {
      constraints: [user({ type: 'center', ref: 'R4' })],
      keep: ['R1'],
      settings: { start: 'current', iterations: 20_000 },
    });
    expectClean(report);
    expect(report.constraints[0]?.offset_mm).toBeLessThan(2);
    expect(partOf(report, 'R4').moved).toBe(true);
    for (const [name, reason, x] of [
      ['R1', 'requested', 300],
      ['R2', 'locked', 700],
      ['R3', 'not_top_side', 1100],
    ] as const) {
      expect(partOf(report, name)).toMatchObject({ kept: reason, moved: false, x, y: 300 });
    }
  });

  it('reports the conflicts instead of a plan when the parts cannot fit', () => {
    const components = importedBoard();
    const report = planOf(components, {
      board: { min_x: 0, min_y: 0, max_x: 300, max_y: 300 },
      settings: { iterations: 2000 },
    });
    expect(report.feasible).toBe(false);
    expect(report.overlaps.length + report.outside.length).toBeGreaterThan(0);
  });

  it('treats a requested separation as a requirement and reports it when it cannot be met', () => {
    const report = planOf([small('R1', 'A', 'B'), small('R2', 'B', 'A')], {
      constraints: [user({ type: 'apart', ref: 'R1', from: 'R2', minMm: 80 })],
      settings: { iterations: 4000 },
    });
    expect(report.feasible).toBe(false);
    expect(report.overlaps).toEqual([]);
    expect(report.outside).toEqual([]);
    expect(report.too_close).toEqual([['R1', 'R2']]);
    expect(report.constraints[0]).toMatchObject({ satisfied: false });
    expect(report.constraints[0]?.gap_mm).toBeLessThan(80);
  });

  it('plans around parts that stay and ignores conflicts among them', () => {
    const wall = (name: string, x: number) =>
      component(name, { x, y: 800, width: 900, height: 1500, locked: true, pads: [] });
    const movers = [small('R1', 'A', 'B'), small('R2', 'B', 'A')];
    const report = planOf([wall('M1', 500), wall('M2', 600), ...movers]);
    expect(report.feasible).toBe(true);
    for (const name of ['R1', 'R2']) {
      expect(partOf(report, name).bounds.min_x).toBeGreaterThan(1050);
    }

    const blocked = planOf(
      [
        component('M1', { x: 1000, y: 800, width: 2000, height: 1600, locked: true, pads: [] }),
        ...movers,
      ],
      { settings: { iterations: 2000 } },
    );
    expect(blocked.feasible).toBe(false);
    expect(blocked.overlaps.some(([kept]) => kept === 'M1')).toBe(true);
  });

  it('measures a net with many pads by its bounding box while searching', () => {
    const bus = Array.from({ length: 18 }, (_, index) =>
      small(`R${index + 1}`, 'BUS', `N${index}`, 2600, index * 80),
    );
    const report = planOf(bus, { settings: { iterations: 20_000, seeds: 1 } });
    expectClean(report);
    expect(report.ratline_after_mm).toBeLessThan(report.ratline_before_mm);
  });

  it('still returns a repeatable plan from the polish step alone', () => {
    const components = importedBoard();
    const setup = { settings: { iterations: 0, seeds: 1 } };
    const report = planOf(components, setup);
    expect(report.parts).toHaveLength(8);
    expect(planOf(components, setup)).toEqual(report);
  });

  it('measures to the middle of a body when no pad is named and labels unnamed parts by id', () => {
    const report = planOf(
      [
        small('R1', 'A', 'B'),
        component(null, { id: 'logo', width: 200, height: 100, pads: [] }),
        component('M1', { width: 300, height: 300, pads: [] }),
      ],
      {
        constraints: [
          user({ type: 'near', ref: 'R1', to: 'M1', weight: 10 }),
          user({ type: 'edge', ref: 'M1', edge: 'any' }),
        ],
      },
    );
    expectClean(report, ['M1']);
    expect(report.parts.map((part) => part.designator)).toEqual(['logo', 'M1', 'R1']);
    expect(report.constraints[0]?.distance_mm).toBeLessThan(8);
    expect(report.constraints[1]).toMatchObject({ facing_out: true, satisfied: true });
  });
});
