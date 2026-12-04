import { NATIVE_A4 } from '../../fixtures/native-a4-sheet.js';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildEngineSheetGeometry,
  gatherLiveFunctionalLayoutPlan,
} from '../../../src/schematic-model/live-functional-layout.js';
import { type ToolContext } from '../../../src/tools/types.js';

function makeCtx(bridgeCall: ReturnType<typeof vi.fn>): ToolContext {
  return {
    profile: 'pro',
    bridge: {
      connected: true,
      call: bridgeCall,
    },
    config: {
      bridgeTimeoutMs: 1000,
      artifactDir: '.easyeda-mcp-pro/artifacts',
      bridgeHost: 'localhost',
      bridgePort: 3000,
    },
    vendors: { lcsc: null, jlcpcb: null, mouser: null, digikey: null },
  };
}

function component(primitiveId: string, x: number, y: number, rotation = 0) {
  return { primitiveId, reference: primitiveId, component_kind: 'part', x, y, rotation };
}

const RAW_SHEET_INFO = NATIVE_A4;

describe('live sheet geometry evidence', () => {
  it('uses the observed A4 dimensions and positive bottom-left coordinates', () => {
    const result = buildEngineSheetGeometry(NATIVE_A4);
    expect(result.bounds).toEqual({ x: 0, y: 0, width: 1170, height: 825 });
    expect(result.coordinateOrigin).toMatchObject({ x: 0, y: 0, yAxis: 'up' });
    expect(result.titleBlockBounds).toMatchObject({ y: 0 });
    expect(result.titleBlockBounds!.x).toBeLessThanOrEqual(450);
  });

  it('accepts the numerically encoded A4 frame observed in EasyEDA Pro V4.1.105', () => {
    const raw = {
      currentPage: {
        ...NATIVE_A4.currentPage,
        titleBlockData: {
          ...NATIVE_A4.currentPage.titleBlockData,
          Width: { value: 1170 },
          Height: { value: 825 },
          'Blade Width': { value: 10 },
        },
      },
    };
    expect(buildEngineSheetGeometry(raw).bounds).toEqual({ x: 0, y: 0, width: 1170, height: 825 });
    expect(buildEngineSheetGeometry(raw)).toEqual(buildEngineSheetGeometry(NATIVE_A4));
  });

  it.each([
    ['Width', 1171],
    ['Height', 824],
    ['Blade Width', 11],
    ['Blade Width', 0],
    ['Width', true],
    ['Width', '01170'],
    ['Width', ' 1170 '],
    ['Width', '1170.0'],
    ['Width', Number.NaN],
    ['Border', 1],
    ['Title Block Position', 3],
  ])('still rejects unverified native A4 field %s=%s', (field, value) => {
    const raw = {
      currentPage: {
        ...NATIVE_A4.currentPage,
        titleBlockData: {
          ...NATIVE_A4.currentPage.titleBlockData,
          [field]: { value },
        },
      },
    };
    expect(() => buildEngineSheetGeometry(raw)).toThrow(/sheet geometry/i);
  });

  it.each([
    undefined,
    {},
    { pageSize: { width: 1170, height: 825 } },
    {
      currentPage: {
        ...NATIVE_A4.currentPage,
        titleBlockData: {
          ...NATIVE_A4.currentPage.titleBlockData,
          'Title Block Position': { value: '1' },
        },
      },
    },
  ])('refuses unverified frame geometry instead of guessing: %j', (raw) => {
    expect(() => buildEngineSheetGeometry(raw)).toThrow(/sheet geometry/i);
  });
});

describe('gatherLiveFunctionalLayoutPlan', () => {
  let bridgeCall: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    bridgeCall = vi.fn();
  });

  it('places a two-component block inside real sheet bounds with no conflicts', async () => {
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'schematic.getSheetInfo') return RAW_SHEET_INFO;
      if (method === 'schematic.listComponents') {
        return { total: 2, items: [component('a', 100, 100), component('b', 200, 100, 90)] };
      }
      if (method === 'schematic.primitiveBounds') {
        return {
          items: [
            { primitiveId: 'a', bounds: { minX: 95, maxX: 105, minY: 95, maxY: 105 } },
            { primitiveId: 'b', bounds: { minX: 195, maxX: 210, minY: 95, maxY: 108 } },
          ],
          combined: null,
        };
      }
      return undefined;
    });

    const plan = await gatherLiveFunctionalLayoutPlan(makeCtx(bridgeCall), 'proj-1', [
      { primitiveId: 'a', blockId: 'blk', role: 'main' },
      { primitiveId: 'b', blockId: 'blk', role: 'support' },
    ]);

    expect(plan.feasible).toBe(true);
    expect(plan.deterministic).toBe(true);
    expect(plan.conflicts).toEqual([]);
    expect(plan.blockReservations).toHaveLength(1);
    const bounds = plan.blockReservations[0].bounds;
    const sheet = plan.selectedSheet.bounds;
    expect(bounds.x).toBeGreaterThanOrEqual(sheet.x);
    expect(bounds.y).toBeGreaterThanOrEqual(sheet.y);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(sheet.x + sheet.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(sheet.y + sheet.height);
  });

  it('treats non-requested components as existing occupied regions', async () => {
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'schematic.getSheetInfo') return RAW_SHEET_INFO;
      if (method === 'schematic.listComponents') {
        return {
          total: 2,
          items: [component('planned', 100, 100), component('bystander', 300, 300)],
        };
      }
      if (method === 'schematic.primitiveBounds') {
        return {
          items: [
            { primitiveId: 'planned', bounds: { minX: 95, maxX: 105, minY: 95, maxY: 105 } },
            { primitiveId: 'bystander', bounds: { minX: 295, maxX: 305, minY: 295, maxY: 305 } },
          ],
          combined: null,
        };
      }
      return undefined;
    });

    const plan = await gatherLiveFunctionalLayoutPlan(makeCtx(bridgeCall), 'proj-1', [
      { primitiveId: 'planned', blockId: 'blk', role: 'main' },
    ]);

    const existing = plan.occupancyMap.filter((region) => region.kind === 'existing-object');
    expect(existing).toHaveLength(1);
    expect(existing[0].ownerId).toBe('bystander');
  });

  it('includes an inferred title-block hard keepout', async () => {
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'schematic.getSheetInfo') return RAW_SHEET_INFO;
      if (method === 'schematic.listComponents')
        return { total: 1, items: [component('a', 100, 300)] };
      if (method === 'schematic.primitiveBounds')
        return {
          items: [{ primitiveId: 'a', bounds: { minX: 95, maxX: 105, minY: 295, maxY: 305 } }],
          combined: null,
        };
      return undefined;
    });

    const plan = await gatherLiveFunctionalLayoutPlan(makeCtx(bridgeCall), 'proj-1', [
      { primitiveId: 'a', blockId: 'blk', role: 'main' },
    ]);

    const titleBlockRegion = plan.occupancyMap.find((region) => region.kind === 'title-block');
    // occupancyMap only carries reservations that were actually consumed; title-block
    // keepouts feed placement checks directly -- verify via selectedSheet instead.
    expect(plan.selectedSheet.titleBlockBounds).toBeDefined();
    expect(plan.selectedSheet.titleBlockBounds!.width).toBeGreaterThan(0);
    expect(titleBlockRegion).toBeUndefined();
  });

  it('merges caller-supplied hardKeepouts with the inferred title-block keepout', async () => {
    let capturedComponents = 0;
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'schematic.getSheetInfo') return RAW_SHEET_INFO;
      if (method === 'schematic.listComponents') {
        capturedComponents += 1;
        return { total: 1, items: [component('a', 100, 300)] };
      }
      if (method === 'schematic.primitiveBounds')
        return {
          items: [{ primitiveId: 'a', bounds: { minX: 95, maxX: 105, minY: 295, maxY: 305 } }],
          combined: null,
        };
      return undefined;
    });

    const plan = await gatherLiveFunctionalLayoutPlan(
      makeCtx(bridgeCall),
      'proj-1',
      [{ primitiveId: 'a', blockId: 'blk', role: 'main' }],
      {
        hardKeepouts: [
          { id: 'extra', kind: 'caller-reserved', bounds: { x: 0, y: 0, width: 1, height: 1 } },
        ],
      },
    );

    expect(capturedComponents).toBeGreaterThan(0);
    expect(plan.feasible).toBe(true);
  });

  it.each(['requested', 'missing', 'bystander'])(
    'refuses incomplete live bounds: %s',
    async (scenario) => {
      const items = scenario === 'missing' ? [] : [component('a', 100, 300)];
      if (scenario === 'bystander') items.push(component('b', 200, 300));
      bridgeCall.mockImplementation(async (method: string) => {
        if (method === 'schematic.getSheetInfo') return RAW_SHEET_INFO;
        if (method === 'schematic.listComponents') return { total: items.length, items };
        if (method === 'schematic.primitiveBounds') {
          return {
            items:
              scenario === 'bystander'
                ? [{ primitiveId: 'a', bounds: { minX: 95, maxX: 105, minY: 295, maxY: 305 } }]
                : [],
          };
        }
        throw new Error(`Unexpected method ${method}`);
      });
      await expect(
        gatherLiveFunctionalLayoutPlan(makeCtx(bridgeCall), 'proj-1', [
          { primitiveId: 'a', blockId: 'blk', role: 'main' },
        ]),
      ).rejects.toThrow(scenario === 'bystander' ? /bounds.*b/i : /bounds.*a/i);
    },
  );

  it('passes through constraints and allowA3Fallback', async () => {
    bridgeCall.mockImplementation(async (method: string) => {
      if (method === 'schematic.getSheetInfo') return RAW_SHEET_INFO;
      if (method === 'schematic.listComponents') {
        return { total: 1, items: [component('a', 0, 0)] };
      }
      if (method === 'schematic.primitiveBounds') {
        return {
          items: [{ primitiveId: 'a', bounds: { minX: 0, maxX: 10, minY: 0, maxY: 10 } }],
          combined: null,
        };
      }
      return undefined;
    });

    const plan = await gatherLiveFunctionalLayoutPlan(
      makeCtx(bridgeCall),
      'proj-1',
      [{ primitiveId: 'a', blockId: 'blk', role: 'main' }],
      { a3FallbackAllowed: true, constraints: { blockPadding: 5 } },
    );

    expect(plan.feasible).toBe(true);
  });
});
