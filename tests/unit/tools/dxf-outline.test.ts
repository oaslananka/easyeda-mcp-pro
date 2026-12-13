import { describe, expect, it } from 'vitest';
import {
  boundsSize,
  contourSource,
  isOutlineIssue,
  planOutline,
  resolveUnit,
  type OutlinePlan,
} from '../../../src/tools/dxf-outline.js';
import { isDxfFailure, readDxf, type DxfDrawing } from '../../../src/tools/dxf-reader.js';
import { readOutlinePathPoints } from '../../../easyeda-bridge-extension/src/board-outline-path.js';

type Entity = Array<[number, string | number]>;

/** Serialize entities (and optional header pairs) as an ASCII DXF document. */
function dxf(entities: Entity[], header: Entity = []): string {
  const pairs: Entity = [];
  if (header.length > 0) {
    pairs.push([0, 'SECTION'], [2, 'HEADER'], ...header, [0, 'ENDSEC']);
  }
  pairs.push([0, 'SECTION'], [2, 'ENTITIES'], ...entities.flat(), [0, 'ENDSEC'], [0, 'EOF']);
  return pairs.map(([code, value]) => `${code}\n${value}`).join('\n');
}

function line(x1: number, y1: number, x2: number, y2: number, layer = 'OUTLINE'): Entity {
  return [
    [0, 'LINE'],
    [8, layer],
    [10, x1],
    [20, y1],
    [11, x2],
    [21, y2],
  ];
}

function circle(x: number, y: number, radius: number, layer = 'HOLES'): Entity {
  return [
    [0, 'CIRCLE'],
    [8, layer],
    [10, x],
    [20, y],
    [40, radius],
  ];
}

function lwPolyline(
  vertices: Array<[number, number, number?]>,
  closed = true,
  layer = 'OUTLINE',
): Entity {
  return [
    [0, 'LWPOLYLINE'],
    [8, layer],
    [90, vertices.length],
    [70, closed ? 1 : 0],
    ...vertices.flatMap(([x, y, bulge]): Entity => {
      const vertex: Entity = [
        [10, x],
        [20, y],
      ];
      if (bulge !== undefined) vertex.push([42, bulge]);
      return vertex;
    }),
  ];
}

/** A 50 x 30 rectangle as four loose lines, out of order and with one drawn backwards. */
const LOOSE_RECTANGLE = [
  line(0, 0, 50, 0),
  line(50, 30, 0, 30),
  line(50, 30, 50, 0),
  line(0, 30, 0, 0),
];

function read(text: string): DxfDrawing {
  const drawing = readDxf(text);
  if (isDxfFailure(drawing)) throw new Error(drawing.error);
  return drawing;
}

function plan(text: string, layers?: string[], joinToleranceMm = 0.01): OutlinePlan {
  const result = planOutline(read(text), { mmPerUnit: 1, layers, joinToleranceMm });
  if (isOutlineIssue(result)) throw new Error(result.message);
  return result;
}

function issueOf(text: string, layers?: string[]) {
  const result = planOutline(read(text), { mmPerUnit: 1, layers, joinToleranceMm: 0.01 });
  return isOutlineIssue(result) ? result.code : 'no issue';
}

const AT_ORIGIN = { offsetXMm: 0, offsetYMm: 0 };

describe('readDxf', () => {
  it('reads lines, circles and the unit header', () => {
    const drawing = read(
      dxf(
        [...LOOSE_RECTANGLE, circle(10, 10, 2)],
        [
          [9, '$INSUNITS'],
          [70, 4],
        ],
      ),
    );
    expect(drawing.insUnits).toBe(4);
    expect(drawing.paths).toHaveLength(4);
    expect(drawing.circles).toEqual([{ layer: 'HOLES', center: { x: 10, y: 10 }, radius: 2 }]);
  });

  it('reads a counter-clockwise arc as a two-point path with a bulge', () => {
    const drawing = read(
      dxf([
        [
          [0, 'ARC'],
          [8, 'OUTLINE'],
          [10, 0],
          [20, 0],
          [40, 10],
          [50, 0],
          [51, 90],
        ],
      ]),
    );
    const [arc] = drawing.paths;
    expect(arc?.points[0]?.x).toBeCloseTo(10);
    expect(arc?.points[1]?.y).toBeCloseTo(10);
    expect(arc?.bulges[0]).toBeCloseTo(Math.tan(Math.PI / 8));
  });

  it('reads an old-style POLYLINE with VERTEX records', () => {
    const drawing = read(
      dxf([
        [
          [0, 'POLYLINE'],
          [8, 'CONTORNO'],
          [66, 1],
          [70, 1],
        ],
        ...[
          [0, 0],
          [20, 0],
          [20, 10],
        ].map(([x, y]): Entity => [
          [0, 'VERTEX'],
          [8, 'CONTORNO'],
          [10, x as number],
          [20, y as number],
          [30, 0],
        ]),
        [[0, 'SEQEND']],
      ]),
    );
    expect(drawing.paths).toEqual([
      {
        layer: 'CONTORNO',
        closed: true,
        bulges: [0, 0, 0],
        points: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 10 },
        ],
      },
    ]);
  });

  it('keeps unsupported geometry apart from entities that carry no outline', () => {
    const drawing = read(
      dxf([
        [
          [0, 'SPLINE'],
          [8, 'OUTLINE'],
        ],
        [
          [0, 'TEXT'],
          [8, 'NOTES'],
          [1, 'rev A'],
        ],
        [
          [0, 'TEXT'],
          [8, 'NOTES'],
          [1, 'rev B'],
        ],
      ]),
    );
    expect(drawing.unsupported).toEqual([{ type: 'SPLINE', layer: 'OUTLINE' }]);
    expect([...drawing.skipped]).toEqual([['TEXT', 2]]);
  });

  it('reports a mirrored entity instead of converting it', () => {
    const drawing = read(dxf([[...circle(0, 0, 5), [230, -1]]]));
    expect(drawing.circles).toHaveLength(0);
    expect(drawing.unsupported).toEqual([{ type: 'CIRCLE (mirrored)', layer: 'HOLES' }]);
  });

  it.each([
    ['binary DXF', 'AutoCAD Binary DXF\r\n\u001a\u0000', 'Binary DXF'],
    ['an odd number of lines', '0\nSECTION\n2', 'pairs'],
    ['a non-numeric group code', 'zero\nSECTION', 'not a group code'],
    ['no ENTITIES section', '0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF', 'no ENTITIES section'],
    [
      'a line without an end point',
      dxf([
        [
          [0, 'LINE'],
          [8, 'A'],
          [10, 0],
          [20, 0],
        ],
      ]),
      'missing',
    ],
    [
      'a 3D polyline',
      dxf([
        [
          [0, 'POLYLINE'],
          [8, 'A'],
          [70, 8],
        ],
        [[0, 'SEQEND']],
      ]),
      'only plain 2D polylines',
    ],
  ])('refuses %s', (_, text, message) => {
    const result = readDxf(text);
    expect(isDxfFailure(result) ? result.error : 'accepted').toContain(message);
  });

  it('accepts CRLF line ends and a byte-order mark', () => {
    const text = `\ufeff${dxf(LOOSE_RECTANGLE).replaceAll('\n', '\r\n')}`;
    expect(read(text).paths).toHaveLength(4);
  });
});

describe('resolveUnit', () => {
  it('assumes millimetres when the header has no unit', () => {
    expect(resolveUnit(undefined, 'auto')).toEqual({ unit: 'mm', mmPerUnit: 1, source: 'assumed' });
    expect(resolveUnit(0, 'auto')).toMatchObject({ source: 'assumed' });
  });

  it('uses the header unit, and an explicit unit over the header', () => {
    expect(resolveUnit(1, 'auto')).toEqual({ unit: 'inch', mmPerUnit: 25.4, source: 'header' });
    expect(resolveUnit(1, 'mm')).toEqual({ unit: 'mm', mmPerUnit: 1, source: 'requested' });
    expect(resolveUnit(4, 'mil')).toMatchObject({ mmPerUnit: 0.0254, source: 'requested' });
  });

  it('refuses a header unit it cannot convert', () => {
    expect(resolveUnit(20, 'auto')).toMatchObject({ code: 'unsupported_unit' });
  });
});

describe('planOutline', () => {
  it('chains loose lines into one closed outline', () => {
    const { outline, cutouts } = plan(dxf(LOOSE_RECTANGLE));
    expect(cutouts).toEqual([]);
    expect(outline.kind === 'path' ? outline.points : []).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 30 },
      { x: 0, y: 30 },
    ]);
    expect(boundsSize(outline.bounds)).toEqual({ widthMm: 50, heightMm: 30 });
  });

  it('takes the largest contour as the outline and the others as cutouts', () => {
    const result = plan(dxf([circle(10, 10, 2), ...LOOSE_RECTANGLE, circle(40, 20, 3)]));
    expect(result.outline.kind).toBe('path');
    expect(result.cutouts.map((cutout) => cutout.kind)).toEqual(['circle', 'circle']);
    expect(result.cutouts[0]).toMatchObject({ radius: 3, layers: ['HOLES'] });
  });

  it('takes closed shapes of any form inside the outline as cutouts', () => {
    const halfDisc: Entity = [
      [0, 'ARC'],
      [8, 'CUTS'],
      [10, 20],
      [20, 42],
      [40, 8],
      [50, 0],
      [51, 180],
    ];
    const result = plan(
      dxf([
        lwPolyline([
          [0, 0],
          [100, 0],
          [100, 45],
          [85, 60],
          [0, 60],
        ]),
        // A rectangle, as one closed polyline.
        lwPolyline(
          [
            [10, 10],
            [30, 10],
            [30, 20],
            [10, 20],
          ],
          true,
          'CUTS',
        ),
        // An L shape, as loose lines out of order.
        line(50, 18, 50, 30, 'CUTS'),
        line(40, 10, 60, 10, 'CUTS'),
        line(40, 30, 40, 10, 'CUTS'),
        line(50, 18, 60, 18, 'CUTS'),
        line(50, 30, 40, 30, 'CUTS'),
        line(60, 10, 60, 18, 'CUTS'),
        // A slot with two half-circle ends.
        lwPolyline(
          [
            [70, 12],
            [85, 12, 1],
            [85, 18],
            [70, 18, 1],
          ],
          true,
          'CUTS',
        ),
        // A half disc: an arc closed by a line.
        halfDisc,
        line(12, 42, 28, 42, 'CUTS'),
      ]),
    );
    expect(boundsSize(result.outline.bounds)).toEqual({ widthMm: 100, heightMm: 60 });
    const sizes = result.cutouts.map((cutout) => {
      const { widthMm, heightMm } = boundsSize(cutout.bounds);
      return [cutout.kind, Math.round(widthMm * 1000) / 1000, Math.round(heightMm * 1000) / 1000];
    });
    expect(sizes).toEqual([
      ['path', 20, 20],
      ['path', 20, 10],
      ['path', 16, 8],
      ['path', 21, 6],
    ]);
    const [lShape, rectangle, disc, slot] = result.cutouts.map((cutout) =>
      contourSource(cutout, AT_ORIGIN),
    );
    expect(lShape?.filter((token) => typeof token === 'string')).toEqual(['L']);
    expect(lShape).toHaveLength(15);
    expect(rectangle).toEqual([
      393.701,
      393.701,
      'L',
      1181.102,
      393.701,
      1181.102,
      787.402,
      393.701,
      787.402,
      393.701,
      393.701,
    ]);
    expect(disc?.filter((token) => typeof token === 'string').sort()).toEqual(['ARC', 'L']);
    expect(slot?.filter((token) => typeof token === 'string')).toEqual(['L', 'ARC', 'L', 'ARC']);
  });

  it('accepts a round board', () => {
    const result = plan(dxf([circle(0, 0, 25, 'OUTLINE'), circle(0, 0, 3)]));
    expect(result.outline).toMatchObject({ kind: 'circle', radius: 25 });
    expect(boundsSize(result.outline.bounds)).toEqual({ widthMm: 50, heightMm: 50 });
  });

  it('measures arcs that bulge beyond their end points', () => {
    // A 20 x 10 stadium: straight sides joined by two outward half circles.
    const stadium = plan(
      dxf([
        lwPolyline([
          [5, 0],
          [15, 0, 1],
          [15, 10],
          [5, 10, 1],
        ]),
      ]),
    );
    const size = boundsSize(stadium.outline.bounds);
    expect(size.widthMm).toBeCloseTo(20);
    expect(size.heightMm).toBeCloseTo(10);
  });

  it('measures arcs that bend inwards by their end points only', () => {
    const notched = plan(
      dxf([
        lwPolyline([
          [5, 0],
          [15, 0, -1],
          [15, 10],
          [5, 10, -1],
        ]),
      ]),
    );
    expect(boundsSize(notched.outline.bounds).widthMm).toBeCloseTo(10);
  });

  it('closes an arc with two lines and turns the arc around when it is walked backwards', () => {
    const quarter = plan(
      dxf([
        line(0, 0, 0, 10),
        [
          [0, 'ARC'],
          [8, 'OUTLINE'],
          [10, 0],
          [20, 0],
          [40, 10],
          [50, 0],
          [51, 90],
        ],
        line(0, 0, 10, 0),
      ]),
    );
    const { outline } = quarter;
    if (outline.kind !== 'path') throw new Error('expected a path');
    // Walked from (0, 0) up to (0, 10), the arc is met from its end: clockwise back to (10, 0).
    expect(outline.bulges[0]).toBe(0);
    expect(outline.bulges[1]).toBeCloseTo(-Math.tan(Math.PI / 8));
    expect(boundsSize(outline.bounds).widthMm).toBeCloseTo(10);
  });

  it('drops the repeated end vertex of a closed polyline', () => {
    const result = plan(
      dxf([
        lwPolyline([
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 0],
        ]),
      ]),
    );
    expect(result.outline.kind === 'path' ? result.outline.points : []).toHaveLength(3);
  });

  it('joins ends that are apart by less than the tolerance only', () => {
    const gapped = dxf([line(0, 0, 50, 0), line(50.004, 0, 50, 30), line(50, 30, 0, 0)]);
    expect(plan(gapped).outline.kind).toBe('path');
    expect(issueOf(dxf([line(0, 0, 50, 0), line(50.5, 0, 50, 30), line(50, 30, 0, 0)]))).toBe(
      'open_contour',
    );
  });

  it('reads only the selected layers', () => {
    const text = dxf([
      ...LOOSE_RECTANGLE,
      circle(10, 10, 2),
      [
        [0, 'SPLINE'],
        [8, 'ARTWORK'],
      ],
    ]);
    expect(plan(text, ['OUTLINE']).cutouts).toEqual([]);
    expect(issueOf(text)).toBe('unsupported_geometry');
    expect(issueOf(text, ['ARTWORK'])).toBe('unsupported_geometry');
    expect(issueOf(text, ['MISSING'])).toBe('no_geometry');
  });

  it.each([
    ['an open contour', [line(0, 0, 50, 0), line(50, 0, 50, 30)], 'open_contour'],
    [
      'a branching contour',
      [line(0, 0, 50, 0), line(50, 0, 50, 30), line(50, 0, 80, 0)],
      'ambiguous_contour',
    ],
    ['two separate boards', [...LOOSE_RECTANGLE, circle(200, 200, 5)], 'multiple_outlines'],
    [
      'a closed polyline with two vertices',
      [
        lwPolyline([
          [0, 0],
          [10, 0],
        ]),
      ],
      'degenerate_contour',
    ],
    ['an empty drawing', [], 'no_geometry'],
  ])('refuses %s', (_, entities, code) => {
    expect(issueOf(dxf(entities))).toBe(code);
  });

  it.each([
    [
      'self-intersection',
      [
        [0, 0],
        [10, 10],
        [0, 10],
        [10, 0],
      ],
    ],
    [
      'zero area',
      [
        [0, 0],
        [5, 0],
        [10, 0],
      ],
    ],
  ] satisfies Array<[string, Array<[number, number]>]>)('refuses %s', (_, vertices) => {
    expect(issueOf(dxf([lwPolyline(vertices)]))).toBe('degenerate_contour');
  });

  it('refuses excessive contour geometry before pairwise validation', () => {
    const holes = Array.from({ length: 60 }, (_, index) => circle(index + 1, 1, 0.1));
    expect(issueOf(dxf([...LOOSE_RECTANGLE, ...holes]))).toBe('geometry_too_complex');
  });

  describe('cutout placement', () => {
    // 100 x 60 board with its upper right corner cut off from (100, 45) to (85, 60).
    const board = lwPolyline([
      [0, 0],
      [100, 0],
      [100, 45],
      [85, 60],
      [0, 60],
    ]);
    const box = (x1: number, y1: number, x2: number, y2: number) =>
      lwPolyline(
        [
          [x1, y1],
          [x2, y1],
          [x2, y2],
          [x1, y2],
        ],
        true,
        'CUTS',
      );

    it.each([
      ['a hole in the cut-off corner, outside the board', [circle(96, 57, 1.5)]],
      ['a cutout that crosses the slanted edge', [box(80, 50, 99, 59)]],
      ['a cutout that shares an edge with the outline', [box(0, 10, 10, 20)]],
      ['a round cutout that reaches over a straight edge', [circle(50, 1, 2)]],
    ])('refuses %s', (_, cutouts) => {
      expect(issueOf(dxf([board, ...cutouts]))).toBe('cutout_outside_outline');
    });

    it.each([
      ['a hole inside another cutout', [box(10, 10, 40, 40), circle(25, 25, 5)]],
      ['two cutouts that cross', [box(10, 10, 30, 30), box(20, 20, 40, 40)]],
      ['a slot that runs into a hole', [box(10, 10, 30, 14), circle(30, 12, 3)]],
    ])('refuses %s', (_, cutouts) => {
      expect(issueOf(dxf([board, ...cutouts]))).toBe('overlapping_cutouts');
    });

    it('accepts cutouts that are close to the edge and to each other without touching', () => {
      const result = plan(
        dxf([board, box(0.5, 0.5, 10, 10), box(10.5, 0.5, 20, 10), circle(90, 52, 1.5)]),
      );
      expect(result.cutouts).toHaveLength(3);
    });

    it('accepts a cutout inside a round board and refuses one beyond its rim', () => {
      const round = circle(0, 0, 25, 'OUTLINE');
      expect(plan(dxf([round, box(-5, -5, 5, 5)])).cutouts).toHaveLength(1);
      expect(issueOf(dxf([round, box(15, 15, 22, 22)]))).toBe('cutout_outside_outline');
    });
  });

  it('ignores zero-length segments', () => {
    expect(plan(dxf([...LOOSE_RECTANGLE, line(50, 0, 50, 0)])).outline.kind).toBe('path');
  });

  it('scales drawing units to millimetres', () => {
    const result = planOutline(read(dxf([circle(1, 1, 0.5, 'OUTLINE')])), {
      mmPerUnit: 25.4,
      joinToleranceMm: 0.01,
    });
    expect(result).toMatchObject({ outline: { center: { x: 25.4, y: 25.4 }, radius: 12.7 } });
  });
});

describe('contourSource', () => {
  it('writes a line contour in mil, Y up as drawn, returning to its start', () => {
    expect(contourSource(plan(dxf(LOOSE_RECTANGLE)).outline, AT_ORIGIN)).toEqual([
      0,
      0,
      'L',
      1968.504,
      0,
      1968.504,
      1181.102,
      0,
      1181.102,
      0,
      0,
    ]);
  });

  it('writes arcs with their sweep in degrees and restarts the line run after each one', () => {
    const stadium = plan(
      dxf([
        lwPolyline([
          [5, 0],
          [15, 0, 1],
          [15, 10],
          [5, 10, 1],
        ]),
      ]),
    );
    expect(contourSource(stadium.outline, AT_ORIGIN)).toEqual([
      196.85,
      0,
      'L',
      590.551,
      0,
      'ARC',
      180,
      590.551,
      393.701,
      'L',
      196.85,
      393.701,
      'ARC',
      180,
      196.85,
      0,
    ]);
  });

  it('keeps arcs on the side they bulge to, as the native outline reader measures them', () => {
    // Outward half circles make the stadium 20 mm wide; a reversed sweep would leave it 10 mm wide.
    const outward = plan(
      dxf([
        lwPolyline([
          [5, 0],
          [15, 0, 1],
          [15, 10],
          [5, 10, 1],
        ]),
      ]),
    );
    const inward = plan(
      dxf([
        lwPolyline([
          [5, 0],
          [15, 0, -1],
          [15, 10],
          [5, 10, -1],
        ]),
      ]),
    );
    const widthMm = (contour: OutlinePlan['outline']) => {
      const xs = (readOutlinePathPoints(contourSource(contour, AT_ORIGIN)) ?? []).map(([x]) => x);
      return (Math.max(...xs) - Math.min(...xs)) * 0.0254;
    };
    expect(widthMm(outward.outline)).toBeCloseTo(20, 3);
    expect(widthMm(inward.outline)).toBeCloseTo(10, 3);
  });

  it('writes a circle by centre and radius', () => {
    const { outline } = plan(dxf([circle(10, 20, 2.54, 'OUTLINE')]));
    expect(contourSource(outline, AT_ORIGIN)).toEqual(['CIRCLE', 393.701, 787.402, 100]);
  });

  it('moves the contour by the placement offset', () => {
    const { outline } = plan(dxf([circle(0, 0, 2.54, 'OUTLINE')]));
    expect(contourSource(outline, { offsetXMm: 25.4, offsetYMm: 50.8 })).toEqual([
      'CIRCLE',
      1000,
      2000,
      100,
    ]);
  });
});
