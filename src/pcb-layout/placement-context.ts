/**
 * Placement context: what a placer needs to know about the focused PCB, as read from EasyEDA.
 *
 * Everything here is pure normalisation of native payloads. Coordinates stay in EasyEDA's native
 * PCB frame (mil, X to the right, Y up, rotation counter-clockwise), the same frame the component
 * move tools write in. A payload that cannot be read in full yields no value rather than a guess.
 */

export const PLACEMENT_CONTEXT_TOOL = 'easyeda_pcb_placement_context';

const MIL_TO_MM = 0.0254;
const BOARD_OUTLINE_LAYER = 11;
const COORDINATE_LIMIT_MIL = 1_000_000;
const OUTLINE_TOLERANCE_MM = 0.01;
const FULL_TURN = 2 * Math.PI;
const CARDINALS = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

export const MAX_PADS_PER_COMPONENT = 4096;

type Point = [number, number];

export interface Bounds {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

export interface ContextPad {
  primitive_id: string;
  number: string;
  net: string | null;
  x: number;
  y: number;
  through_hole: boolean;
}

export interface NativeComponent {
  primitiveId: string;
  designator: string;
  footprintName: string;
  x: number;
  y: number;
  rotation: number;
  layer: number;
  locked: boolean;
}

export interface ContextComponent {
  primitive_id: string;
  designator: string | null;
  footprint_name: string | null;
  side: 'top' | 'bottom' | 'unknown';
  x: number;
  y: number;
  rotation: number;
  locked: boolean;
  bounds: Bounds;
  width_mm: number;
  height_mm: number;
  inside_outline?: boolean;
  pads: ContextPad[];
}

export interface ContextOutline {
  status: 'verified' | 'absent' | 'unverified';
  primitive_ids: string[];
  shape?: 'rectangle' | 'polygon' | 'complex';
  bounds?: Bounds;
  width_mm?: number;
  height_mm?: number;
  vertices?: Point[];
}

export interface ContextNet {
  name: string;
  pad_count: number;
  pads: Array<{ designator: string | null; component_id: string; pad: string }>;
}

export interface ContextRatline {
  net: string;
  from: string;
  to: string;
  length_mm: number;
}

export interface ContextRatlines {
  status: 'ok' | 'unavailable';
  total?: number;
  total_length_mm?: number;
  items?: ContextRatline[];
}

export interface BoardDimensions {
  widthMm?: number;
  heightMm?: number;
  hasOutline?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function coordinate(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= COORDINATE_LIMIT_MIL
    ? value
    : undefined;
}

function nativeId(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 && value === value.trim()
    ? value
    : undefined;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function milToMm(mil: number): number {
  return round(mil * MIL_TO_MM, 4);
}

function boundsOf(points: readonly Point[]): Bounds {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return {
    min_x: Math.min(...xs),
    min_y: Math.min(...ys),
    max_x: Math.max(...xs),
    max_y: Math.max(...ys),
  };
}

/** PCB_Primitive.getPrimitivesBBox result for one component: the box of all its primitives. */
export function readBodyBounds(raw: unknown): Bounds | undefined {
  if (!isRecord(raw)) return undefined;
  const minX = coordinate(raw.minX);
  const minY = coordinate(raw.minY);
  const maxX = coordinate(raw.maxX);
  const maxY = coordinate(raw.maxY);
  if (minX === undefined || minY === undefined || maxX === undefined || maxY === undefined) {
    return undefined;
  }
  // Native boxes carry floating-point noise far below any placement grid.
  return maxX > minX && maxY > minY
    ? { min_x: round(minX, 4), min_y: round(minY, 4), max_x: round(maxX, 4), max_y: round(maxY, 4) }
    : undefined;
}

function readPad(raw: unknown, componentId: string): ContextPad | undefined {
  if (!isRecord(raw) || raw.parentComponentPrimitiveId !== componentId) return undefined;
  const primitiveId = nativeId(raw.primitiveId);
  const x = coordinate(raw.x);
  const y = coordinate(raw.y);
  if (!primitiveId || x === undefined || y === undefined) return undefined;
  if (typeof raw.padNumber !== 'string' || typeof raw.net !== 'string') return undefined;
  return {
    primitive_id: primitiveId,
    number: raw.padNumber,
    net: raw.net === '' ? null : raw.net,
    x,
    y,
    through_hole: raw.hole !== null && raw.hole !== undefined,
  };
}

/**
 * PCB_PrimitiveComponent.getAllPinsByPrimitiveId result. A part may have no pads (a logo or a
 * mechanical footprint), but one unreadable pad makes the whole list unusable.
 */
export function readPads(raw: unknown, componentId: string): ContextPad[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_PADS_PER_COMPONENT) return undefined;
  const pads: ContextPad[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const pad = readPad(item, componentId);
    if (!pad || seen.has(pad.primitive_id)) return undefined;
    seen.add(pad.primitive_id);
    pads.push(pad);
  }
  return pads;
}

function isWithinSweep(angle: number, start: number, sweep: number): boolean {
  const delta = (angle - start) * Math.sign(sweep);
  const normalized = ((delta % FULL_TURN) + FULL_TURN) % FULL_TURN;
  return normalized <= Math.abs(sweep) + 1e-10;
}

/** Axis extremes of an arc given as start, end and a signed sweep in degrees. */
function arcExtrema(start: Point, end: Point, degrees: number): Point[] | undefined {
  if (degrees === 0 || Math.abs(degrees) >= 360) return undefined;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  if (dx === 0 && dy === 0) return undefined;
  const sweep = (degrees * Math.PI) / 180;
  const offset = 0.5 / Math.tan(sweep / 2);
  const cx = start[0] + dx / 2 - dy * offset;
  const cy = start[1] + dy / 2 + dx * offset;
  const radius = Math.hypot(start[0] - cx, start[1] - cy);
  if (![cx, cy, radius].every(Number.isFinite)) return undefined;
  const startAngle = Math.atan2(start[1] - cy, start[0] - cx);
  return CARDINALS.filter((angle) => isWithinSweep(angle, startAngle, sweep)).map((angle) => [
    cx + radius * Math.cos(angle),
    cy + radius * Math.sin(angle),
  ]);
}

function pointAt(source: readonly unknown[], index: number): Point | undefined {
  const x = coordinate(source.at(index));
  const y = coordinate(source.at(index + 1));
  return x === undefined || y === undefined ? undefined : [x, y];
}

interface OutlinePath {
  shape: 'rectangle' | 'polygon' | 'complex';
  /** Corner points for a rectangle or polygon; bounding points only for a complex path. */
  points: Point[];
}

/** ['R', x, y, width, height, rotation, cornerRadius]: the rectangle extends from (x, y) to -Y. */
function readRectangle(source: readonly unknown[]): OutlinePath | undefined {
  const origin = pointAt(source, 1);
  const width = coordinate(source[3]);
  const height = coordinate(source[4]);
  if (source.length !== 7 || !origin || width === undefined || height === undefined) {
    return undefined;
  }
  if (width <= 0 || height <= 0 || source[5] !== 0 || coordinate(source[6]) === undefined) {
    return undefined;
  }
  const [x, y] = origin;
  return {
    shape: source[6] === 0 ? 'rectangle' : 'complex',
    points: [
      [x, y],
      [x + width, y],
      [x + width, y - height],
      [x, y - height],
    ],
  };
}

/** [x0, y0, 'L', x, y, ..., 'ARC', sweepDegrees, x, y, ...]: any other command stays unread. */
function readPath(source: readonly unknown[]): OutlinePath | undefined {
  const start = pointAt(source, 0);
  if (!start || source.length <= 2) return undefined;
  const points: Point[] = [start];
  let curved = false;
  let index = 2;
  while (index < source.length) {
    const command = source.at(index);
    index += 1;
    if (command === 'L') {
      const first = index;
      while (index < source.length && typeof source.at(index) !== 'string') {
        const point = pointAt(source, index);
        if (!point) return undefined;
        points.push(point);
        index += 2;
      }
      if (index === first) return undefined;
    } else if (command === 'ARC') {
      const degrees = source.at(index);
      const end = pointAt(source, index + 1);
      const previous = points.at(-1);
      if (typeof degrees !== 'number' || !end || !previous) return undefined;
      const extrema = arcExtrema(previous, end, degrees);
      if (!extrema) return undefined;
      points.push(...extrema, end);
      curved = true;
      index += 3;
    } else {
      return undefined;
    }
  }
  return { shape: curved ? 'complex' : 'polygon', points };
}

/** Native full circle: ['CIRCLE', centerX, centerY, radius] in mil. */
function readCircle(source: readonly unknown[]): OutlinePath | undefined {
  const center = pointAt(source, 1);
  const radius = coordinate(source[3]);
  if (source.length !== 4 || !center || radius === undefined || radius <= 0) return undefined;
  const [x, y] = center;
  const points: Point[] = [
    [x - radius, y],
    [x + radius, y],
    [x, y - radius],
    [x, y + radius],
  ];
  if (points.some((point) => point.some((v) => coordinate(v) === undefined))) return undefined;
  return { shape: 'complex', points };
}

/** One native polygon source, or undefined when any part of it is not understood. */
export function readOutlinePath(source: unknown): OutlinePath | undefined {
  if (!Array.isArray(source)) return undefined;
  if (source[0] === 'R') return readRectangle(source);
  if (source[0] === 'CIRCLE') return readCircle(source);
  return readPath(source);
}

function sameSize(bounds: Bounds, dimensions: BoardDimensions): boolean {
  if (dimensions.hasOutline !== true) return false;
  if (dimensions.widthMm === undefined || dimensions.heightMm === undefined) return false;
  const width = (bounds.max_x - bounds.min_x) * MIL_TO_MM;
  const height = (bounds.max_y - bounds.min_y) * MIL_TO_MM;
  return (
    Math.abs(width - dimensions.widthMm) <= OUTLINE_TOLERANCE_MM &&
    Math.abs(height - dimensions.heightMm) <= OUTLINE_TOLERANCE_MM
  );
}

function withoutClosingPoint(points: Point[]): Point[] {
  const first = points.at(0);
  const last = points.at(-1);
  return points.length > 1 && first && last && first[0] === last[0] && first[1] === last[1]
    ? points.slice(0, -1)
    : points;
}

/**
 * Board outline position from the polylines on the board-outline layer. It counts as verified only
 * when its size matches the independent board-dimensions read, which also sees outline lines and
 * arcs that this reader does not; any disagreement leaves the position unknown.
 */
export function readOutline(rawPolylines: unknown, dimensions: BoardDimensions): ContextOutline {
  const unverified: ContextOutline = { status: 'unverified', primitive_ids: [] };
  if (!Array.isArray(rawPolylines)) return unverified;
  const paths: OutlinePath[] = [];
  const ids: string[] = [];
  for (const item of rawPolylines) {
    if (!isRecord(item)) return unverified;
    if (item.layer !== BOARD_OUTLINE_LAYER) continue;
    const id = nativeId(item.primitiveId);
    const path = readOutlinePath(isRecord(item.polygon) ? item.polygon.polygon : undefined);
    if (!id || !path) return unverified;
    ids.push(id);
    paths.push(path);
  }
  if (paths.length === 0) {
    return dimensions.hasOutline === false ? { status: 'absent', primitive_ids: [] } : unverified;
  }
  const bounds = boundsOf(paths.flatMap((path) => path.points));
  if (!sameSize(bounds, dimensions)) return { status: 'unverified', primitive_ids: ids };
  const single = paths.length === 1 ? paths.at(0) : undefined;
  const shape = single ? single.shape : 'complex';
  return {
    status: 'verified',
    primitive_ids: ids,
    shape,
    bounds,
    width_mm: milToMm(bounds.max_x - bounds.min_x),
    height_mm: milToMm(bounds.max_y - bounds.min_y),
    ...(single && shape !== 'complex' ? { vertices: withoutClosingPoint(single.points) } : {}),
  };
}

function side(layer: number): ContextComponent['side'] {
  if (layer === 1) return 'top';
  return layer === 2 ? 'bottom' : 'unknown';
}

function insideBounds(inner: Bounds, outer: Bounds): boolean {
  return (
    inner.min_x >= outer.min_x &&
    inner.max_x <= outer.max_x &&
    inner.min_y >= outer.min_y &&
    inner.max_y <= outer.max_y
  );
}

export function contextComponent(
  native: NativeComponent,
  bounds: Bounds,
  pads: ContextPad[],
  outline: ContextOutline,
): ContextComponent {
  return {
    primitive_id: native.primitiveId,
    designator: native.designator === '' ? null : native.designator,
    footprint_name: native.footprintName === '' ? null : native.footprintName,
    side: side(native.layer),
    x: native.x,
    y: native.y,
    rotation: ((native.rotation % 360) + 360) % 360,
    locked: native.locked,
    bounds,
    width_mm: milToMm(bounds.max_x - bounds.min_x),
    height_mm: milToMm(bounds.max_y - bounds.min_y),
    // A bounding-box test: exact for a rectangle, only a necessary condition for other shapes.
    ...(outline.bounds ? { inside_outline: insideBounds(bounds, outline.bounds) } : {}),
    pads,
  };
}

export function contextNets(components: readonly ContextComponent[]): ContextNet[] {
  const nets = new Map<string, ContextNet['pads']>();
  for (const component of components) {
    for (const pad of component.pads) {
      if (pad.net === null) continue;
      const pads = nets.get(pad.net) ?? [];
      pads.push({
        designator: component.designator,
        component_id: component.primitive_id,
        pad: pad.number,
      });
      nets.set(pad.net, pads);
    }
  }
  return [...nets.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([name, pads]) => ({ name, pad_count: pads.length, pads }));
}

/** Native ratlines (PCB_Document.getRatlines items), with endpoints named as designator.pad. */
export function contextRatlines(
  rawItems: readonly unknown[],
  components: readonly ContextComponent[],
): ContextRatlines {
  const padNames = new Map<string, string>();
  for (const component of components) {
    for (const pad of component.pads) {
      padNames.set(
        pad.primitive_id,
        `${component.designator ?? component.primitive_id}.${pad.number}`,
      );
    }
  }
  const items: ContextRatline[] = [];
  let totalMil = 0;
  for (const raw of rawItems) {
    if (!isRecord(raw) || typeof raw.net !== 'string') return { status: 'unavailable' };
    const from = typeof raw.startId === 'string' ? padNames.get(raw.startId) : undefined;
    const to = typeof raw.endId === 'string' ? padNames.get(raw.endId) : undefined;
    const length = coordinate(raw.length);
    if (!from || !to || length === undefined || length < 0) return { status: 'unavailable' };
    totalMil += length;
    items.push({ net: raw.net, from, to, length_mm: milToMm(length) });
  }
  return { status: 'ok', total: items.length, total_length_mm: milToMm(totalMil), items };
}

export interface ContextSummary {
  component_count: number;
  pad_count: number;
  unconnected_pad_count: number;
  net_count: number;
  component_area_mm2: number;
  outline_box_area_mm2?: number;
  components_inside_outline?: number;
  ratline_total_mm?: number;
}

export function contextSummary(
  components: readonly ContextComponent[],
  nets: readonly ContextNet[],
  outline: ContextOutline,
  ratlines: ContextRatlines | undefined,
): ContextSummary {
  const pads = components.flatMap((component) => component.pads);
  const area = components.reduce((sum, c) => sum + c.width_mm * c.height_mm, 0);
  return {
    component_count: components.length,
    pad_count: pads.length,
    unconnected_pad_count: pads.filter((pad) => pad.net === null).length,
    net_count: nets.length,
    component_area_mm2: round(area, 2),
    ...(outline.width_mm !== undefined && outline.height_mm !== undefined
      ? {
          outline_box_area_mm2: round(outline.width_mm * outline.height_mm, 2),
          components_inside_outline: components.filter((c) => c.inside_outline === true).length,
        }
      : {}),
    ...(ratlines?.total_length_mm !== undefined
      ? { ratline_total_mm: ratlines.total_length_mm }
      : {}),
  };
}
