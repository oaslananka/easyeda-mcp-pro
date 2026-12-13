import { describe, it, expect } from 'vitest';
import {
  MAX_PADS_PER_COMPONENT,
  contextComponent,
  contextNets,
  contextRatlines,
  contextSummary,
  milToMm,
  readBodyBounds,
  readOutline,
  readOutlinePath,
  readPads,
  type ContextComponent,
  type ContextOutline,
  type NativeComponent,
} from '../../../src/pcb-layout/placement-context.js';

const PART = 'c1';
const nativePad = (overrides: Record<string, unknown> = {}) => ({
  primitiveId: 'c1e1',
  parentComponentPrimitiveId: PART,
  padNumber: '1',
  net: 'GND',
  x: 100,
  y: -200,
  layer: 1,
  hole: null,
  ...overrides,
});
const polyline = (polygon: unknown, overrides: Record<string, unknown> = {}) => ({
  primitiveId: 'outline1',
  layer: 11,
  polygon: { polygon },
  ...overrides,
});
// 50 mm x 40 mm at x = 70 mm, as EasyEDA stores the rectangle the outline tool draws.
const RECTANGLE = ['R', 2755.906, 0, 1968.504, 1574.803, 0, 0];
const BOARD = { widthMm: 50, heightMm: 40, hasOutline: true };

describe('readBodyBounds', () => {
  it('reads the native box and drops floating-point noise', () => {
    expect(readBodyBounds({ minX: 10, minY: -20.00000001, maxX: 30.000000004, maxY: -5 })).toEqual({
      min_x: 10,
      min_y: -20,
      max_x: 30,
      max_y: -5,
    });
  });

  it.each([
    ['nothing', undefined],
    ['an array', [1, 2, 3, 4]],
    ['a missing side', { minX: 0, minY: 0, maxX: 10 }],
    ['a non-finite side', { minX: 0, minY: 0, maxX: Number.POSITIVE_INFINITY, maxY: 10 }],
    ['a far-away side', { minX: 0, minY: 0, maxX: 2_000_000, maxY: 10 }],
    ['a zero-width box', { minX: 5, minY: 0, maxX: 5, maxY: 10 }],
    ['an inverted box', { minX: 0, minY: 10, maxX: 10, maxY: 0 }],
  ])('returns no box for %s', (_label, raw) => {
    expect(readBodyBounds(raw)).toBeUndefined();
  });
});

describe('readPads', () => {
  it('reads pads, an unconnected pad as a null net and a drilled pad as through-hole', () => {
    const pads = readPads(
      [
        nativePad(),
        nativePad({ primitiveId: 'c1e2', padNumber: '2', net: '', hole: ['ROUND', 30, 30] }),
      ],
      PART,
    );
    expect(pads).toEqual([
      { primitive_id: 'c1e1', number: '1', net: 'GND', x: 100, y: -200, through_hole: false },
      { primitive_id: 'c1e2', number: '2', net: null, x: 100, y: -200, through_hole: true },
    ]);
  });

  it('accepts a part without pads', () => {
    expect(readPads([], PART)).toEqual([]);
  });

  it.each([
    ['a non-list', { pads: [] }],
    ['a pad of another part', [nativePad({ parentComponentPrimitiveId: 'other' })]],
    ['a pad without an id', [nativePad({ primitiveId: '' })]],
    ['a padded id', [nativePad({ primitiveId: ' c1e1' })]],
    ['a pad without a position', [nativePad({ x: undefined })]],
    ['a non-finite position', [nativePad({ y: Number.NaN })]],
    ['a numeric pad number', [nativePad({ padNumber: 1 })]],
    ['a missing net', [nativePad({ net: undefined })]],
    ['a non-object pad', ['c1e1']],
    ['a repeated pad id', [nativePad(), nativePad()]],
  ])('returns nothing for %s', (_label, raw) => {
    expect(readPads(raw, PART)).toBeUndefined();
  });

  it('refuses more pads than one part can have', () => {
    const many = Array.from({ length: MAX_PADS_PER_COMPONENT + 1 }, (_, index) =>
      nativePad({ primitiveId: `c1e${index}` }),
    );
    expect(readPads(many, PART)).toBeUndefined();
  });
});

describe('readOutlinePath', () => {
  it('reads a rectangle as four corners extending toward negative Y', () => {
    expect(readOutlinePath(['R', 10, 20, 100, 50, 0, 0])).toEqual({
      shape: 'rectangle',
      points: [
        [10, 20],
        [110, 20],
        [110, -30],
        [10, -30],
      ],
    });
  });

  it('reads the native circle emitted by DXF import and refuses invalid circles', () => {
    expect(readOutlinePath(['CIRCLE', 20, 12, 3])).toEqual({
      shape: 'complex',
      points: [
        [17, 12],
        [23, 12],
        [20, 9],
        [20, 15],
      ],
    });
    for (const bad of [
      ['CIRCLE', 0, 0, 0],
      ['CIRCLE', 0, 0, -1],
      ['CIRCLE', 0, 0],
      ['CIRCLE', 0, 0, Infinity],
    ]) {
      expect(readOutlinePath(bad)).toBeUndefined();
    }
  });

  it('marks a rounded rectangle as complex', () => {
    expect(readOutlinePath(['R', 0, 0, 100, 50, 0, 8])?.shape).toBe('complex');
  });

  it.each([
    ['a rotated rectangle', ['R', 0, 0, 100, 50, 45, 0]],
    ['a rectangle with a missing field', ['R', 0, 0, 100, 50, 0]],
    ['a rectangle without a size', ['R', 0, 0, 0, 50, 0, 0]],
    ['a rectangle with a text field', ['R', 0, 0, '100', 50, 0, 0]],
    ['a rectangle with a text radius', ['R', 0, 0, 100, 50, 0, 'r']],
    ['a lone point', [0, 0]],
    ['a path without a start', ['L', 0, 0, 10, 10]],
    ['an unknown command', [0, 0, 'C', 10, 10, 20, 20, 30, 30]],
    ['a line command without points', [0, 0, 'L']],
    ['a half point', [0, 0, 'L', 10]],
    ['an arc without an end', [0, 0, 'ARC', 90, 10]],
    ['an arc with a text sweep', [0, 0, 'ARC', '90', 10, 10]],
    ['a full-circle arc', [0, 0, 'ARC', 360, 10, 10]],
    ['an arc back to its start', [0, 0, 'ARC', 90, 0, 0]],
    ['a non-list', 'R'],
  ])('reads nothing from %s', (_label, source) => {
    expect(readOutlinePath(source)).toBeUndefined();
  });

  it('reads a straight path as a polygon', () => {
    expect(readOutlinePath([0, 0, 'L', 0, 100, 80, 100, 100, 80, 100, 0, 0, 0])).toEqual({
      shape: 'polygon',
      points: [
        [0, 0],
        [0, 100],
        [80, 100],
        [100, 80],
        [100, 0],
        [0, 0],
      ],
    });
  });

  it('adds the axis extremes of an arc so the box covers the bulge', () => {
    // Half circle from (0,0) to (100,0): its bulge reaches 50 away from the chord.
    const path = readOutlinePath([0, 0, 'ARC', 180, 100, 0, 'L', 0, 0]);
    expect(path?.shape).toBe('complex');
    const ys = path?.points.map((point) => point[1]) ?? [];
    expect(Math.max(...ys.map(Math.abs))).toBeCloseTo(50, 6);
  });
});

describe('readOutline', () => {
  it('verifies a rectangle whose size matches the board dimensions', () => {
    expect(readOutline([polyline(RECTANGLE)], BOARD)).toEqual({
      status: 'verified',
      primitive_ids: ['outline1'],
      shape: 'rectangle',
      bounds: { min_x: 2755.906, min_y: -1574.803, max_x: 4724.41, max_y: 0 },
      width_mm: 50,
      height_mm: 40,
      vertices: [
        [2755.906, 0],
        [4724.41, 0],
        [4724.41, -1574.803],
        [2755.906, -1574.803],
      ],
    });
  });

  it('verifies bounds for the exact native DXF rectangle and circular cutout', () => {
    const result = readOutline(
      [
        polyline([0, 0, 'L', 0, 984.252, 1574.803, 984.252, 1574.803, 0, 0, 0]),
        polyline(['CIRCLE', 787.402, 472.441, 118.11], { primitiveId: 'cutout' }),
      ],
      { hasOutline: true, widthMm: 40, heightMm: 25 },
    );
    expect(result).toMatchObject({
      status: 'verified',
      shape: 'complex',
      primitive_ids: ['outline1', 'cutout'],
      width_mm: 40,
      height_mm: 25,
    });
    expect(result.vertices).toBeUndefined();
  });

  it('drops the repeated closing point of a polygon', () => {
    const outline = readOutline(
      [polyline([0, 0, 'L', 1968.504, 0, 1968.504, -1574.803, 0, -1574.803, 0, 0])],
      BOARD,
    );
    expect(outline.shape).toBe('polygon');
    expect(outline.vertices).toHaveLength(4);
  });

  it('ignores polylines on other layers', () => {
    const outline = readOutline(
      [polyline([0, 0, 'L', 9, 9], { primitiveId: 'silk', layer: 3 }), polyline(RECTANGLE)],
      BOARD,
    );
    expect(outline.primitive_ids).toEqual(['outline1']);
  });

  it('gives the box but no vertices when the outline is made of several polylines', () => {
    const outline = readOutline(
      [
        polyline([2755.906, 0, 'L', 4724.41, 0, 4724.41, -1574.803]),
        polyline([4724.41, -1574.803, 'L', 2755.906, -1574.803, 2755.906, 0], {
          primitiveId: 'outline2',
        }),
      ],
      BOARD,
    );
    expect(outline).toMatchObject({ status: 'verified', shape: 'complex', width_mm: 50 });
    expect(outline.vertices).toBeUndefined();
  });

  it('reports an absent outline only when the dimensions read agrees', () => {
    expect(readOutline([], { hasOutline: false })).toEqual({ status: 'absent', primitive_ids: [] });
    expect(readOutline([], { hasOutline: true, widthMm: 50, heightMm: 40 }).status).toBe(
      'unverified',
    );
    expect(readOutline([], {}).status).toBe('unverified');
  });

  it.each([
    ['a different width', { widthMm: 60, heightMm: 40, hasOutline: true }],
    ['a different height', { widthMm: 50, heightMm: 41, hasOutline: true }],
    ['no measured size', { hasOutline: true }],
    ['an unconfirmed outline', { widthMm: 50, heightMm: 40 }],
  ])('leaves the position unknown with %s', (_label, dimensions) => {
    expect(readOutline([polyline(RECTANGLE)], dimensions)).toEqual({
      status: 'unverified',
      primitive_ids: ['outline1'],
    });
  });

  it.each([
    ['a non-list', { items: [] }],
    ['a non-object item', ['outline1']],
    ['an outline polyline without an id', [polyline(RECTANGLE, { primitiveId: '' })]],
    ['an outline polyline it cannot read', [polyline(['R', 0, 0, 100, 50, 45, 0])]],
    ['an outline polyline without a polygon', [polyline(RECTANGLE, { polygon: null })]],
  ])('is unverified for %s', (_label, raw) => {
    expect(readOutline(raw, BOARD)).toEqual({ status: 'unverified', primitive_ids: [] });
  });
});

const native = (overrides: Partial<NativeComponent> = {}): NativeComponent => ({
  primitiveId: PART,
  designator: 'C1',
  footprintName: 'C0805',
  x: 3000,
  y: -500,
  rotation: -90,
  layer: 1,
  locked: false,
  ...overrides,
});
const VERIFIED: ContextOutline = {
  status: 'verified',
  primitive_ids: ['outline1'],
  shape: 'rectangle',
  bounds: { min_x: 2755.906, min_y: -1574.803, max_x: 4724.41, max_y: 0 },
  width_mm: 50,
  height_mm: 40,
};
const BODY = { min_x: 2950, min_y: -540, max_x: 3050, max_y: -460 };

describe('contextComponent', () => {
  it('normalises the rotation, names the side and sizes the body in millimetres', () => {
    const component = contextComponent(native(), BODY, [], VERIFIED);
    expect(component).toMatchObject({
      primitive_id: PART,
      designator: 'C1',
      footprint_name: 'C0805',
      side: 'top',
      rotation: 270,
      width_mm: 2.54,
      height_mm: 2.032,
      inside_outline: true,
    });
  });

  it('flags a body that crosses the outline box', () => {
    const body = { ...BODY, min_x: 2700 };
    expect(contextComponent(native(), body, [], VERIFIED).inside_outline).toBe(false);
  });

  it('makes no inside claim without a verified outline and keeps unnamed parts', () => {
    const component = contextComponent(
      native({ designator: '', footprintName: '', layer: 2, rotation: 450 }),
      BODY,
      [],
      { status: 'unverified', primitive_ids: [] },
    );
    expect(component).toMatchObject({
      designator: null,
      footprint_name: null,
      side: 'bottom',
      rotation: 90,
    });
    expect(component).not.toHaveProperty('inside_outline');
    expect(contextComponent(native({ layer: 15 }), BODY, [], VERIFIED).side).toBe('unknown');
  });
});

function part(designator: string | null, id: string, pads: Array<[string, string | null]>) {
  return {
    ...contextComponent(
      native({ primitiveId: id, designator: designator ?? '' }),
      BODY,
      [],
      VERIFIED,
    ),
    pads: pads.map(([number, net]) => ({
      primitive_id: `${id}e${number}`,
      number,
      net,
      x: 0,
      y: 0,
      through_hole: false,
    })),
  } satisfies ContextComponent;
}
const PARTS = [
  part('U1', 'u1', [
    ['1', 'VCC'],
    ['2', 'GND'],
    ['3', null],
  ]),
  part('C1', 'c1', [
    ['1', 'VCC'],
    ['2', 'GND'],
  ]),
  part(null, 'logo', []),
];

describe('contextNets', () => {
  it('groups connected pads by net, sorted by name', () => {
    expect(contextNets(PARTS)).toEqual([
      {
        name: 'GND',
        pad_count: 2,
        pads: [
          { designator: 'U1', component_id: 'u1', pad: '2' },
          { designator: 'C1', component_id: 'c1', pad: '2' },
        ],
      },
      {
        name: 'VCC',
        pad_count: 2,
        pads: [
          { designator: 'U1', component_id: 'u1', pad: '1' },
          { designator: 'C1', component_id: 'c1', pad: '1' },
        ],
      },
    ]);
  });
});

describe('contextRatlines', () => {
  const ratline = (overrides: Record<string, unknown> = {}) => ({
    net: 'VCC',
    startId: 'u1e1',
    endId: 'c1e1',
    length: 100,
    ...overrides,
  });

  it('names both ends by designator and pad and totals the length', () => {
    expect(contextRatlines([ratline(), ratline({ net: 'GND', length: 50 })], PARTS)).toEqual({
      status: 'ok',
      total: 2,
      total_length_mm: 3.81,
      items: [
        { net: 'VCC', from: 'U1.1', to: 'C1.1', length_mm: 2.54 },
        { net: 'GND', from: 'U1.1', to: 'C1.1', length_mm: 1.27 },
      ],
    });
  });

  it('is an empty list on a fully routed board', () => {
    expect(contextRatlines([], PARTS)).toEqual({
      status: 'ok',
      total: 0,
      total_length_mm: 0,
      items: [],
    });
  });

  it.each([
    ['a non-object item', 'rat1'],
    ['a missing net', ratline({ net: undefined })],
    ['an end that is not a known pad', ratline({ endId: 'via7' })],
    ['a missing start', ratline({ startId: undefined })],
    ['a negative length', ratline({ length: -1 })],
    ['a missing length', ratline({ length: undefined })],
  ])('is unavailable with %s', (_label, raw) => {
    expect(contextRatlines([raw], PARTS)).toEqual({ status: 'unavailable' });
  });
});

describe('contextSummary', () => {
  it('counts parts, pads and nets and adds outline and ratline totals when known', () => {
    const nets = contextNets(PARTS);
    expect(
      contextSummary(PARTS, nets, VERIFIED, { status: 'ok', total: 1, total_length_mm: 12.5 }),
    ).toEqual({
      component_count: 3,
      pad_count: 5,
      unconnected_pad_count: 1,
      net_count: 2,
      component_area_mm2: 15.48,
      outline_box_area_mm2: 2000,
      components_inside_outline: 3,
      ratline_total_mm: 12.5,
    });
  });

  it('leaves outline and ratline totals out when they are unknown', () => {
    const summary = contextSummary(
      PARTS,
      [],
      { status: 'unverified', primitive_ids: [] },
      { status: 'unavailable' },
    );
    expect(summary).not.toHaveProperty('outline_box_area_mm2');
    expect(summary).not.toHaveProperty('components_inside_outline');
    expect(summary).not.toHaveProperty('ratline_total_mm');
    expect(contextSummary(PARTS, [], VERIFIED, undefined)).not.toHaveProperty('ratline_total_mm');
  });
});

describe('milToMm', () => {
  it('converts with four decimals', () => {
    expect(milToMm(1968.504)).toBe(50);
    expect(milToMm(1)).toBe(0.0254);
  });
});
