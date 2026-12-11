/**
 * Minimal ASCII DXF reader for board outlines. It understands the 2D entities an outline is drawn
 * with (LINE, ARC, CIRCLE, LWPOLYLINE, POLYLINE) and reports everything else instead of guessing.
 * Coordinates stay in drawing units; no EasyEDA knowledge lives here.
 */

export interface DxfPoint {
  x: number;
  y: number;
}

/**
 * A chain of segments. `bulges[i]` describes the segment that leaves `points[i]`: 0 is a straight
 * line, otherwise tan(sweep / 4), positive for a counter-clockwise arc (the DXF convention).
 */
export interface DxfPath {
  layer: string;
  points: DxfPoint[];
  bulges: number[];
  closed: boolean;
}

export interface DxfCircle {
  layer: string;
  center: DxfPoint;
  radius: number;
}

export interface DxfDrawing {
  paths: DxfPath[];
  circles: DxfCircle[];
  /** Raw $INSUNITS header value, when the file has one. */
  insUnits?: number;
  /** Curved or nested geometry this reader cannot convert, by entity type and layer. */
  unsupported: Array<{ type: string; layer: string }>;
  /** Entity types that carry no outline geometry (text, dimensions...), with their counts. */
  skipped: Map<string, number>;
}

export interface DxfFailure {
  error: string;
}

export function isDxfFailure(value: object): value is DxfFailure {
  return 'error' in value;
}

interface Pair {
  code: number;
  value: string;
}

interface DxfRecord {
  type: string;
  pairs: Pair[];
}

/** Entity types that would silently change the outline if they were dropped. */
const UNSUPPORTED_GEOMETRY = new Set([
  'SPLINE',
  'ELLIPSE',
  'INSERT',
  'HATCH',
  'SOLID',
  'TRACE',
  '3DFACE',
  'MLINE',
  'RAY',
  'XLINE',
  'HELIX',
  'REGION',
  'BODY',
  '3DSOLID',
]);

const POLYLINE_CLOSED = 1;
/** POLYLINE flags for curve-fit, spline-fit, 3D polylines and meshes: not a plain 2D outline. */
const POLYLINE_NOT_PLAIN_2D = 2 | 4 | 8 | 16 | 32 | 64;
const FULL_TURN = 360;

function readPairs(text: string): Pair[] | DxfFailure {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r\n|\r|\n/);
  while (lines.length > 0 && (lines.at(-1) ?? '').trim() === '') lines.pop();
  if (lines.length % 2 !== 0) {
    return { error: 'DXF text does not consist of group code and value pairs.' };
  }
  const pairs: Pair[] = [];
  for (let index = 0; index < lines.length; index += 2) {
    const rawCode = (lines.at(index) ?? '').trim();
    if (!/^-?\d+$/.test(rawCode)) {
      return { error: `DXF line ${index + 1} is not a group code.` };
    }
    pairs.push({ code: Number.parseInt(rawCode, 10), value: (lines.at(index + 1) ?? '').trim() });
  }
  return pairs;
}

function toRecords(pairs: Pair[]): DxfRecord[] {
  const records: DxfRecord[] = [];
  for (const pair of pairs) {
    if (pair.code === 0) {
      records.push({ type: pair.value.toUpperCase(), pairs: [] });
    } else {
      records.at(-1)?.pairs.push(pair);
    }
  }
  return records;
}

function firstValue(record: DxfRecord, code: number): string | undefined {
  return record.pairs.find((pair) => pair.code === code)?.value;
}

function numberOf(record: DxfRecord, code: number): number | undefined {
  const raw = firstValue(record, code);
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function layerOf(record: DxfRecord): string {
  return firstValue(record, 8) ?? '0';
}

function pointOf(record: DxfRecord, xCode: number, yCode: number): DxfPoint | undefined {
  const x = numberOf(record, xCode);
  const y = numberOf(record, yCode);
  return x === undefined || y === undefined ? undefined : { x, y };
}

/** A negative extrusion Z mirrors the entity; converting it would need the full OCS transform. */
function isMirrored(record: DxfRecord): boolean {
  return (numberOf(record, 230) ?? 1) < 0;
}

function malformed(record: DxfRecord): DxfFailure {
  return { error: `DXF ${record.type} on layer "${layerOf(record)}" has missing coordinates.` };
}

function readLine(record: DxfRecord): DxfPath | DxfFailure {
  const start = pointOf(record, 10, 20);
  const end = pointOf(record, 11, 21);
  if (!start || !end) return malformed(record);
  return { layer: layerOf(record), points: [start, end], bulges: [0], closed: false };
}

function readCircle(record: DxfRecord): DxfCircle | DxfFailure {
  const center = pointOf(record, 10, 20);
  const radius = numberOf(record, 40);
  if (!center || radius === undefined || radius <= 0) return malformed(record);
  return { layer: layerOf(record), center, radius };
}

function onCircle(center: DxfPoint, radius: number, degrees: number): DxfPoint {
  const radians = (degrees * Math.PI) / 180;
  return { x: center.x + radius * Math.cos(radians), y: center.y + radius * Math.sin(radians) };
}

/** A DXF ARC always runs counter-clockwise from its start angle to its end angle. */
function readArc(record: DxfRecord): DxfPath | DxfCircle | DxfFailure {
  const circle = readCircle(record);
  if (isDxfFailure(circle)) return circle;
  const startAngle = numberOf(record, 50);
  const endAngle = numberOf(record, 51);
  if (startAngle === undefined || endAngle === undefined) return malformed(record);
  const sweep = (((endAngle - startAngle) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  if (sweep === 0) return circle;
  return {
    layer: circle.layer,
    points: [
      onCircle(circle.center, circle.radius, startAngle),
      onCircle(circle.center, circle.radius, endAngle),
    ],
    bulges: [Math.tan((sweep * Math.PI) / 180 / 4)],
    closed: false,
  };
}

/** Vertices as (10, 20) pairs in file order; a 42 after a vertex is that vertex's bulge. */
function readVertexList(pairs: Pair[]): { points: DxfPoint[]; bulges: number[] } | undefined {
  const points: DxfPoint[] = [];
  const bulges: number[] = [];
  let pendingX: number | undefined;
  for (const pair of pairs) {
    const value = Number(pair.value);
    if (pair.code === 10) {
      pendingX = value;
    } else if (pair.code === 20 && pendingX !== undefined) {
      points.push({ x: pendingX, y: value });
      bulges.push(0);
      pendingX = undefined;
    } else if (pair.code === 42 && bulges.length > 0) {
      bulges[bulges.length - 1] = value;
    }
  }
  const finite = [...points.flatMap((point) => [point.x, point.y]), ...bulges].every((value) =>
    Number.isFinite(value),
  );
  return finite ? { points, bulges } : undefined;
}

function toPath(
  record: DxfRecord,
  vertices: { points: DxfPoint[]; bulges: number[] } | undefined,
  closed: boolean,
): DxfPath | DxfFailure {
  if (!vertices || vertices.points.length < 2) return malformed(record);
  // An open path has one segment fewer than it has vertices.
  const bulges = closed ? vertices.bulges : vertices.bulges.slice(0, -1);
  return { layer: layerOf(record), points: vertices.points, bulges, closed };
}

function readLwPolyline(record: DxfRecord): DxfPath | DxfFailure {
  const closed = ((numberOf(record, 70) ?? 0) & POLYLINE_CLOSED) !== 0;
  return toPath(record, readVertexList(record.pairs), closed);
}

function readPolyline(record: DxfRecord, vertices: DxfRecord[]): DxfPath | DxfFailure {
  const flags = numberOf(record, 70) ?? 0;
  if ((flags & POLYLINE_NOT_PLAIN_2D) !== 0) {
    return {
      error: `DXF POLYLINE on layer "${layerOf(record)}" is curve-fit, 3D or a mesh; only plain 2D polylines are supported.`,
    };
  }
  const pairs = vertices.flatMap((vertex) =>
    vertex.pairs.filter((pair) => pair.code === 10 || pair.code === 20 || pair.code === 42),
  );
  return toPath(record, readVertexList(pairs), (flags & POLYLINE_CLOSED) !== 0);
}

function insUnitsOf(header: DxfRecord): number | undefined {
  const index = header.pairs.findIndex((pair) => pair.code === 9 && pair.value === '$INSUNITS');
  const value = index === -1 ? undefined : header.pairs.at(index + 1);
  if (!value || value.code !== 70) return undefined;
  const units = Number.parseInt(value.value, 10);
  return Number.isInteger(units) ? units : undefined;
}

/** Records of the ENTITIES section only: BLOCKS and OBJECTS hold nothing that is drawn directly. */
function entityRecords(records: DxfRecord[]): DxfRecord[] | undefined {
  const start = records.findIndex(
    (record) => record.type === 'SECTION' && firstValue(record, 2)?.toUpperCase() === 'ENTITIES',
  );
  if (start === -1) return undefined;
  const rest = records.slice(start + 1);
  const end = rest.findIndex((record) => record.type === 'ENDSEC' || record.type === 'EOF');
  return end === -1 ? rest : rest.slice(0, end);
}

function addShape(drawing: DxfDrawing, shape: DxfPath | DxfCircle): void {
  if ('radius' in shape) drawing.circles.push(shape);
  else drawing.paths.push(shape);
}

function readSimpleEntity(record: DxfRecord): DxfPath | DxfCircle | DxfFailure | undefined {
  if (record.type === 'LINE') return readLine(record);
  if (record.type === 'CIRCLE') return readCircle(record);
  if (record.type === 'ARC') return readArc(record);
  if (record.type === 'LWPOLYLINE') return readLwPolyline(record);
  return undefined;
}

/** Consume one entity starting at `index`; returns the index of the next unread record. */
function readEntity(
  drawing: DxfDrawing,
  entities: DxfRecord[],
  index: number,
): number | DxfFailure {
  const record = entities.at(index);
  if (!record) return index + 1;
  let next = index + 1;
  let shape: DxfPath | DxfCircle | DxfFailure | undefined;
  if (record.type === 'POLYLINE') {
    while (entities.at(next)?.type === 'VERTEX') next += 1;
    shape = readPolyline(record, entities.slice(index + 1, next));
    if (entities.at(next)?.type === 'SEQEND') next += 1;
  } else {
    shape = readSimpleEntity(record);
  }
  if (!shape) {
    if (UNSUPPORTED_GEOMETRY.has(record.type)) {
      drawing.unsupported.push({ type: record.type, layer: layerOf(record) });
    } else {
      drawing.skipped.set(record.type, (drawing.skipped.get(record.type) ?? 0) + 1);
    }
    return next;
  }
  if (isDxfFailure(shape)) return shape;
  if (isMirrored(record)) {
    drawing.unsupported.push({ type: `${record.type} (mirrored)`, layer: layerOf(record) });
    return next;
  }
  addShape(drawing, shape);
  return next;
}

/** Read the outline geometry of an ASCII DXF document. */
export function readDxf(text: string): DxfDrawing | DxfFailure {
  if (text.startsWith('AutoCAD Binary DXF')) {
    return { error: 'Binary DXF is not supported; save the drawing as ASCII DXF.' };
  }
  const pairs = readPairs(text);
  if (!Array.isArray(pairs)) return pairs;
  const records = toRecords(pairs);
  const entities = entityRecords(records);
  if (!entities) return { error: 'DXF has no ENTITIES section.' };

  const header = records.find(
    (record) => record.type === 'SECTION' && firstValue(record, 2)?.toUpperCase() === 'HEADER',
  );
  const drawing: DxfDrawing = {
    paths: [],
    circles: [],
    insUnits: header ? insUnitsOf(header) : undefined,
    unsupported: [],
    skipped: new Map(),
  };
  let index = 0;
  while (index < entities.length) {
    const next = readEntity(drawing, entities, index);
    if (typeof next !== 'number') return next;
    index = next;
  }
  return drawing;
}
