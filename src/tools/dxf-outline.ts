/**
 * Turns the loose entities of a DXF drawing into closed board-outline contours in millimetres and
 * into EasyEDA polygon sources. Pure geometry: no file access and no bridge calls.
 */
import { type DxfCircle, type DxfDrawing, type DxfPath, type DxfPoint } from './dxf-reader.js';

export type DxfUnitChoice = 'auto' | 'mm' | 'inch' | 'mil';

export interface ResolvedUnit {
  unit: string;
  mmPerUnit: number;
  source: 'requested' | 'header' | 'assumed';
}

export interface OutlineIssue {
  code:
    | 'unsupported_unit'
    | 'unsupported_geometry'
    | 'no_geometry'
    | 'open_contour'
    | 'ambiguous_contour'
    | 'degenerate_contour'
    | 'geometry_too_complex'
    | 'multiple_outlines'
    | 'cutout_outside_outline'
    | 'overlapping_cutouts';
  message: string;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type Contour =
  | { kind: 'path'; layers: string[]; points: DxfPoint[]; bulges: number[]; bounds: Bounds }
  | { kind: 'circle'; layers: string[]; center: DxfPoint; radius: number; bounds: Bounds };

export interface OutlinePlan {
  outline: Contour;
  cutouts: Contour[];
}

export interface Placement {
  /** Added to every X, in mm. */
  offsetXMm: number;
  /** Added to every Y, in mm, in the Y-up axes the EasyEDA canvas shows. */
  offsetYMm: number;
}

export type PolygonSource = Array<string | number>;

const MM_PER_MIL = 0.0254;
const TWO_PI = Math.PI * 2;
// Contour joining and intersection checks are quadratic. Bound the actual
// flattened geometry, not just the size of the ASCII input.
const MAX_GEOMETRY_POINTS = 4096;
const FLATTEN_STEP = Math.PI / 36;

/** $INSUNITS values this converter accepts, as millimetres per drawing unit. */
const INSUNITS_MM = new Map<number, { unit: string; mmPerUnit: number }>([
  [1, { unit: 'inch', mmPerUnit: 25.4 }],
  [2, { unit: 'foot', mmPerUnit: 304.8 }],
  [4, { unit: 'mm', mmPerUnit: 1 }],
  [5, { unit: 'cm', mmPerUnit: 10 }],
  [6, { unit: 'm', mmPerUnit: 1000 }],
  [9, { unit: 'mil', mmPerUnit: MM_PER_MIL }],
]);

const REQUESTED_MM = new Map<string, number>([
  ['mm', 1],
  ['inch', 25.4],
  ['mil', MM_PER_MIL],
]);

export function isOutlineIssue(value: object): value is OutlineIssue {
  return 'code' in value && 'message' in value;
}

/** A DXF without a unit header is read as millimetres, the way EasyEDA's own importer does. */
export function resolveUnit(
  insUnits: number | undefined,
  requested: DxfUnitChoice,
): ResolvedUnit | OutlineIssue {
  const forced = REQUESTED_MM.get(requested);
  if (forced !== undefined) return { unit: requested, mmPerUnit: forced, source: 'requested' };
  if (insUnits === undefined || insUnits === 0) {
    return { unit: 'mm', mmPerUnit: 1, source: 'assumed' };
  }
  const known = INSUNITS_MM.get(insUnits);
  if (!known) {
    return {
      code: 'unsupported_unit',
      message: `DXF unit code ${insUnits} is not supported; pass unit explicitly.`,
    };
  }
  return { ...known, source: 'header' };
}

function scalePoint(point: DxfPoint, factor: number): DxfPoint {
  return { x: point.x * factor, y: point.y * factor };
}

function near(a: DxfPoint, b: DxfPoint, tolerance: number): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;
}

function emptyBounds(): Bounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function include(bounds: Bounds, point: DxfPoint): void {
  bounds.minX = Math.min(bounds.minX, point.x);
  bounds.minY = Math.min(bounds.minY, point.y);
  bounds.maxX = Math.max(bounds.maxX, point.x);
  bounds.maxY = Math.max(bounds.maxY, point.y);
}

/** Centre, radius and start angle of the arc a bulge describes between two points. */
function arcGeometry(start: DxfPoint, end: DxfPoint, bulge: number) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chord = Math.hypot(dx, dy);
  const sweep = 4 * Math.atan(bulge);
  // Signed distance from the chord midpoint to the centre, along the left normal of the chord.
  const distance = chord / 2 / Math.tan(sweep / 2);
  const center = {
    x: (start.x + end.x) / 2 - (dy / chord) * distance,
    y: (start.y + end.y) / 2 + (dx / chord) * distance,
  };
  return {
    center,
    radius: Math.hypot(start.x - center.x, start.y - center.y),
    startAngle: Math.atan2(start.y - center.y, start.x - center.x),
    sweep,
  };
}

/** Grow `bounds` by the axis extremes an arc reaches between its end points. */
function includeArc(bounds: Bounds, start: DxfPoint, end: DxfPoint, bulge: number): void {
  if (near(start, end, 0)) return;
  const arc = arcGeometry(start, end, bulge);
  const direction = Math.sign(arc.sweep);
  for (let quadrant = 0; quadrant < 4; quadrant += 1) {
    const angle = (quadrant * Math.PI) / 2;
    const travelled = ((((angle - arc.startAngle) * direction) % TWO_PI) + TWO_PI) % TWO_PI;
    if (travelled <= Math.abs(arc.sweep)) {
      include(bounds, {
        x: arc.center.x + arc.radius * Math.cos(angle),
        y: arc.center.y + arc.radius * Math.sin(angle),
      });
    }
  }
}

function pathBounds(points: DxfPoint[], bulges: number[]): Bounds {
  const bounds = emptyBounds();
  points.forEach((point, index) => {
    include(bounds, point);
    const bulge = bulges.at(index) ?? 0;
    const next = points.at((index + 1) % points.length);
    if (bulge !== 0 && next) includeArc(bounds, point, next, bulge);
  });
  return bounds;
}

function circleContour(circle: DxfCircle, mmPerUnit: number): Contour {
  const center = scalePoint(circle.center, mmPerUnit);
  const radius = circle.radius * mmPerUnit;
  return {
    kind: 'circle',
    layers: [circle.layer],
    center,
    radius,
    bounds: {
      minX: center.x - radius,
      minY: center.y - radius,
      maxX: center.x + radius,
      maxY: center.y + radius,
    },
  };
}

interface Chain {
  points: DxfPoint[];
  bulges: number[];
  layers: Set<string>;
}

function toChain(path: DxfPath, mmPerUnit: number): Chain {
  return {
    points: path.points.map((point) => scalePoint(point, mmPerUnit)),
    bulges: [...path.bulges],
    layers: new Set([path.layer]),
  };
}

/** The same open chain walked from its other end: arcs turn the other way. */
function reverseChain(chain: Chain): Chain {
  return {
    points: [...chain.points].reverse(),
    bulges: [...chain.bulges].reverse().map((bulge) => (bulge === 0 ? 0 : -bulge)),
    layers: chain.layers,
  };
}

function closedContour(chain: Chain): Contour | OutlineIssue {
  const hasArc = chain.bulges.some((bulge) => bulge !== 0);
  if (chain.points.length < 2 || (chain.points.length === 2 && !hasArc)) {
    return {
      code: 'degenerate_contour',
      message: 'A closed DXF contour has fewer than three vertices and no arc.',
    };
  }
  return {
    kind: 'path',
    layers: [...chain.layers].sort(),
    points: chain.points,
    bulges: chain.bulges,
    bounds: pathBounds(chain.points, chain.bulges),
  };
}

function describe(point: DxfPoint): string {
  return `(${point.x.toFixed(3)}, ${point.y.toFixed(3)}) mm`;
}

/** Index of the one remaining chain that continues from `end`, or the reason there is none. */
function nextLink(remaining: Chain[], end: DxfPoint, tolerance: number): number | OutlineIssue {
  const matches: number[] = [];
  remaining.forEach((candidate, index) => {
    const first = candidate.points.at(0);
    const last = candidate.points.at(-1);
    if ((first && near(end, first, tolerance)) || (last && near(end, last, tolerance))) {
      matches.push(index);
    }
  });
  const only = matches.at(0);
  if (only === undefined) {
    return {
      code: 'open_contour',
      message: `The DXF contour is open: nothing continues from ${describe(end)}.`,
    };
  }
  if (matches.length > 1) {
    return {
      code: 'ambiguous_contour',
      message: `More than two DXF segments meet at ${describe(end)}; the contour is ambiguous.`,
    };
  }
  return only;
}

function append(chain: Chain, link: Chain, tolerance: number): void {
  const end = chain.points.at(-1);
  const linkStart = link.points.at(0);
  const oriented = end && linkStart && near(end, linkStart, tolerance) ? link : reverseChain(link);
  chain.points.push(...oriented.points.slice(1));
  chain.bulges.push(...oriented.bulges);
  for (const layer of oriented.layers) chain.layers.add(layer);
}

function isClosedLoop(chain: Chain, tolerance: number): boolean {
  const first = chain.points.at(0);
  const last = chain.points.at(-1);
  return chain.points.length > 2 && !!first && !!last && near(first, last, tolerance);
}

/** Join loose open chains end to end until each one closes on itself. */
function chainOpenPaths(open: Chain[], tolerance: number): Contour[] | OutlineIssue {
  const remaining = [...open];
  const contours: Contour[] = [];
  for (let chain = remaining.shift(); chain; chain = remaining.shift()) {
    while (!isClosedLoop(chain, tolerance)) {
      const end = chain.points.at(-1);
      if (!end) break;
      const link = nextLink(remaining, end, tolerance);
      if (typeof link !== 'number') return link;
      append(chain, remaining.splice(link, 1)[0] as Chain, tolerance);
    }
    // The last vertex repeats the first one; a closed contour stores it once.
    chain.points.pop();
    const contour = closedContour(chain);
    if (isOutlineIssue(contour)) return contour;
    contours.push(contour);
  }
  return contours;
}

/** A closed polyline whose file repeats the first vertex at the end has a zero-length last side. */
function withoutRepeatedEnd(chain: Chain, tolerance: number): Chain {
  const first = chain.points.at(0);
  const last = chain.points.at(-1);
  if (chain.points.length > 2 && first && last && near(first, last, tolerance)) {
    return { ...chain, points: chain.points.slice(0, -1), bulges: chain.bulges.slice(0, -1) };
  }
  return chain;
}

function isZeroLength(chain: Chain, tolerance: number): boolean {
  const first = chain.points.at(0);
  return !!first && chain.points.every((point) => near(first, point, tolerance));
}

function area(bounds: Bounds): number {
  return (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY);
}

function arcSamples(start: DxfPoint, end: DxfPoint, bulge: number): DxfPoint[] {
  const arc = arcGeometry(start, end, bulge);
  const steps = Math.max(1, Math.ceil(Math.abs(arc.sweep) / FLATTEN_STEP));
  return Array.from({ length: steps - 1 }, (_, index) => {
    const angle = arc.startAngle + (arc.sweep * (index + 1)) / steps;
    return {
      x: arc.center.x + arc.radius * Math.cos(angle),
      y: arc.center.y + arc.radius * Math.sin(angle),
    };
  });
}

/** Closed polygon that follows a contour, with every arc replaced by short chords. */
function flatten(contour: Contour): DxfPoint[] {
  if (contour.kind === 'circle') {
    const steps = Math.round(TWO_PI / FLATTEN_STEP);
    return Array.from({ length: steps }, (_, index) => ({
      x: contour.center.x + contour.radius * Math.cos(FLATTEN_STEP * index),
      y: contour.center.y + contour.radius * Math.sin(FLATTEN_STEP * index),
    }));
  }
  return contour.points.flatMap((point, index) => {
    const bulge = contour.bulges.at(index) ?? 0;
    const next = contour.points.at((index + 1) % contour.points.length);
    return bulge !== 0 && next ? [point, ...arcSamples(point, next, bulge)] : [point];
  });
}

function turn(a: DxfPoint, b: DxfPoint, c: DxfPoint): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

function within(a: DxfPoint, b: DxfPoint, point: DxfPoint): boolean {
  return (
    point.x >= Math.min(a.x, b.x) &&
    point.x <= Math.max(a.x, b.x) &&
    point.y >= Math.min(a.y, b.y) &&
    point.y <= Math.max(a.y, b.y)
  );
}

/** Whether segment a-b crosses or touches segment c-d. */
function segmentsMeet(a: DxfPoint, b: DxfPoint, c: DxfPoint, d: DxfPoint): boolean {
  const sides = [turn(c, d, a), turn(c, d, b), turn(a, b, c), turn(a, b, d)] as const;
  if (sides[0] * sides[1] < 0 && sides[2] * sides[3] < 0) return true;
  const touching: Array<[number, DxfPoint, DxfPoint, DxfPoint]> = [
    [sides[0], c, d, a],
    [sides[1], c, d, b],
    [sides[2], a, b, c],
    [sides[3], a, b, d],
  ];
  return touching.some(([side, from, to, point]) => side === 0 && within(from, to, point));
}

function polygonsMeet(first: DxfPoint[], second: DxfPoint[]): boolean {
  return first.some((a, i) => {
    const b = first[(i + 1) % first.length] as DxfPoint;
    return second.some((c, j) =>
      segmentsMeet(a, b, c, second[(j + 1) % second.length] as DxfPoint),
    );
  });
}

/** Even-odd test of a point against a closed polygon. */
function isInside(point: DxfPoint, polygon: DxfPoint[]): boolean {
  let inside = false;
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length] as DxfPoint;
    const spans = a.y > point.y !== b.y > point.y;
    if (spans && point.x < a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  });
  return inside;
}

function boundsOverlap(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

/** Whether two cutouts cross, touch, or lie one inside the other. */
function cutoutsOverlap(a: DxfPoint[], b: DxfPoint[]): boolean {
  return polygonsMeet(a, b) || isInside(a[0] as DxfPoint, b) || isInside(b[0] as DxfPoint, a);
}

/**
 * Every cutout has to be an opening of its own inside the board. A shape that crosses the
 * outline, lies beyond it, or overlaps another cutout would not be cut as it was drawn.
 */
function polygonIsInvalid(polygon: DxfPoint[]): boolean {
  if (polygon.length < 3) return true;
  if (polygon.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return true;
  let signedArea = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon.at(i) as DxfPoint;
    const b = polygon.at((i + 1) % polygon.length) as DxfPoint;
    if (near(a, b, 0)) return true;
    signedArea += a.x * b.y - b.x * a.y;
    for (let j = i + 2; j < polygon.length; j += 1) {
      if (i === 0 && j === polygon.length - 1) continue;
      const c = polygon.at(j) as DxfPoint;
      const d = polygon.at((j + 1) % polygon.length) as DxfPoint;
      if (segmentsMeet(a, b, c, d)) return true;
    }
  }
  return !Number.isFinite(signedArea) || signedArea === 0;
}

function cutoutIssue(outline: Contour, cutouts: Contour[]): OutlineIssue | undefined {
  const board = flatten(outline);
  const shapes = cutouts.map((cutout) => ({ bounds: cutout.bounds, polygon: flatten(cutout) }));
  if (polygonIsInvalid(board) || shapes.some(({ polygon }) => polygonIsInvalid(polygon))) {
    return {
      code: 'degenerate_contour',
      message: 'A closed DXF contour has invalid, zero-area or self-intersecting geometry.',
    };
  }
  const stray = shapes.some(
    ({ polygon }) => polygonsMeet(board, polygon) || !isInside(polygon[0] as DxfPoint, board),
  );
  if (stray) {
    return {
      code: 'cutout_outside_outline',
      message: 'A closed shape crosses the board outline or lies outside it.',
    };
  }
  const overlapping = shapes.some((first, index) =>
    shapes
      .slice(index + 1)
      .some(
        (second) =>
          boundsOverlap(first.bounds, second.bounds) &&
          cutoutsOverlap(first.polygon, second.polygon),
      ),
  );
  if (overlapping) {
    return {
      code: 'overlapping_cutouts',
      message: 'Two cutouts cross, touch, or lie one inside the other.',
    };
  }
  return undefined;
}

function classify(contours: Contour[]): OutlinePlan | OutlineIssue {
  const sorted = [...contours].sort((a, b) => area(b.bounds) - area(a.bounds));
  const outline = sorted.at(0);
  const cutouts = sorted.slice(1);
  if (!outline) {
    return { code: 'no_geometry', message: 'The selected DXF layers hold no outline geometry.' };
  }
  if (cutouts.some((cutout) => !boundsOverlap(outline.bounds, cutout.bounds))) {
    return {
      code: 'multiple_outlines',
      message: 'The DXF holds more than one separate outline; select the layers of a single board.',
    };
  }
  return cutoutIssue(outline, cutouts) ?? { outline, cutouts };
}

export interface PlanOptions {
  mmPerUnit: number;
  /** DXF layer names to use; every layer when omitted. */
  layers?: string[];
  /** Largest gap, in mm, between two segment ends that still counts as joined. */
  joinToleranceMm: number;
}

/** Build one board outline and its cutouts from the drawing, or say why that is not possible. */
export function planOutline(drawing: DxfDrawing, options: PlanOptions): OutlinePlan | OutlineIssue {
  const selected = options.layers ? new Set(options.layers) : undefined;
  const wanted = (layer: string) => !selected || selected.has(layer);
  const blocking = drawing.unsupported.filter((entity) => wanted(entity.layer));
  if (blocking.length > 0) {
    const types = [...new Set(blocking.map((entity) => entity.type))].sort().join(', ');
    return {
      code: 'unsupported_geometry',
      message: `The selected DXF layers contain geometry that cannot be converted: ${types}.`,
    };
  }

  const paths = drawing.paths.filter((path) => wanted(path.layer));
  const circles = drawing.circles.filter((circle) => wanted(circle.layer));
  const pointBudget = paths.reduce(
    (sum, path) =>
      sum +
      path.points.length +
      path.bulges.reduce(
        (arcPoints, bulge) =>
          arcPoints + Math.max(0, Math.ceil(Math.abs(4 * Math.atan(bulge)) / FLATTEN_STEP) - 1),
        0,
      ),
    circles.length * Math.round(TWO_PI / FLATTEN_STEP),
  );
  if (pointBudget > MAX_GEOMETRY_POINTS) {
    return {
      code: 'geometry_too_complex',
      message: 'The selected DXF geometry exceeds the 4096-point contour validation budget.',
    };
  }

  const tolerance = options.joinToleranceMm;
  const chains = paths
    .map((path) => ({ path, chain: toChain(path, options.mmPerUnit) }))
    .filter(({ chain }) => !isZeroLength(chain, tolerance));

  const contours: Contour[] = circles.map((circle) => circleContour(circle, options.mmPerUnit));
  for (const { path, chain } of chains) {
    if (!path.closed) continue;
    const contour = closedContour(withoutRepeatedEnd(chain, tolerance));
    if (isOutlineIssue(contour)) return contour;
    contours.push(contour);
  }
  const chained = chainOpenPaths(
    chains.filter(({ path }) => !path.closed).map(({ chain }) => chain),
    tolerance,
  );
  if (!Array.isArray(chained)) return chained;
  return classify([...contours, ...chained]);
}

function toMil(mm: number): number {
  return Math.round((mm / MM_PER_MIL) * 1000) / 1000;
}

/**
 * A polyline drawn on the board outline layer keeps its source coordinates as canvas coordinates:
 * on EasyEDA Pro 4.1.128 a source written with Y negated came out mirrored on the canvas and in
 * the exported Gerber. Drawing coordinates are therefore written as they are, Y up.
 */
function milPoint(point: DxfPoint, placement: Placement): [number, number] {
  return [toMil(point.x + placement.offsetXMm), toMil(point.y + placement.offsetYMm)];
}

/**
 * `ARC` angle of a bulge: the signed sweep in degrees, counter-clockwise positive on the canvas,
 * which is also how the bridge extension measures native rounded outlines.
 */
function arcAngle(bulge: number): number {
  const degrees = (4 * Math.atan(bulge) * 180) / Math.PI;
  return Math.round(degrees * 1e6) / 1e6;
}

/** EasyEDA polygon source (mil) of one contour, returning explicitly to its first point. */
export function contourSource(contour: Contour, placement: Placement): PolygonSource {
  if (contour.kind === 'circle') {
    return ['CIRCLE', ...milPoint(contour.center, placement), toMil(contour.radius)];
  }
  const first = contour.points.at(0);
  if (!first) return [];
  const source: PolygonSource = [...milPoint(first, placement)];
  let inLineRun = false;
  contour.points.forEach((_, index) => {
    const target = contour.points.at((index + 1) % contour.points.length) ?? first;
    const bulge = contour.bulges.at(index) ?? 0;
    if (bulge === 0) {
      if (!inLineRun) source.push('L');
      source.push(...milPoint(target, placement));
    } else {
      source.push('ARC', arcAngle(bulge), ...milPoint(target, placement));
    }
    inLineRun = bulge === 0;
  });
  return source;
}

export function boundsSize(bounds: Bounds): { widthMm: number; heightMm: number } {
  return { widthMm: bounds.maxX - bounds.minX, heightMm: bounds.maxY - bounds.minY };
}

export function contourArcCount(contour: Contour): number {
  return contour.kind === 'circle' ? 0 : contour.bulges.filter((bulge) => bulge !== 0).length;
}
