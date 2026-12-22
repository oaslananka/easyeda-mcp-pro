/**
 * Placement plan: a seeded, deterministic search for component positions on a rectangular board.
 *
 * Pure: it takes components as the placement context reports them (native mil, X right, Y up,
 * counter-clockwise rotation) plus declarative constraints, and returns positions in that same
 * frame. The same input and seed always give the same plan. Nothing here reads or writes a design.
 */
import type { Bounds, ContextComponent } from './placement-context.js';

const MIL_PER_MM = 1 / 0.0254;
const HARD_WEIGHT = 60;
const VIOLATION_STEP = 20;
const EDGE_WEIGHT = 10;
const CENTER_WEIGHT = 8;
const FACING_PENALTY = 400;
const STAY_WEIGHT = 0.4;
const EPSILON = 0.01;
const ACCEPT_MARGIN = 1e-6;
/** Nets up to this size are measured as a minimum spanning tree; larger ones by their half box. */
const SMALL_NET = 16;
const STAGES = 200;
const YIELD_EVERY = 4000;
const MAX_POLISH_PASSES = 40;
const ATTRACT_RADIUS = 250;
const FINAL_TEMPERATURE = 0.3;

export type EdgeName = 'left' | 'right' | 'top' | 'bottom';
export type Vector = [number, number];

const EDGE_NORMALS: ReadonlyArray<readonly [EdgeName, number, number]> = [
  ['left', -1, 0],
  ['right', 1, 0],
  ['top', 0, 1],
  ['bottom', 0, -1],
];

interface ConstraintOrigin {
  source: 'user' | 'derived';
  rule: string;
}

export interface EdgeConstraint extends ConstraintOrigin {
  type: 'edge';
  ref: string;
  edge: EdgeName | 'any';
  /** Directions, in the component's frame as read, of which one must point off the board. */
  outward?: Vector[];
}

export interface NearConstraint extends ConstraintOrigin {
  type: 'near';
  ref: string;
  refPad?: string;
  to: string;
  toPad?: string;
  weight: number;
}

export interface ApartConstraint extends ConstraintOrigin {
  type: 'apart';
  ref: string;
  from: string;
  minMm: number;
}

export interface CenterConstraint extends ConstraintOrigin {
  type: 'center';
  ref: string;
}

export type PlanConstraint = EdgeConstraint | NearConstraint | ApartConstraint | CenterConstraint;

export interface PlanSettings {
  gridMm: number;
  clearanceMm: number;
  edgeMarginMm: number;
  rotate: boolean;
  /** 'scratch' ignores where the parts are; 'current' starts there and charges drifting away. */
  start: 'scratch' | 'current';
  seed: number;
  seeds: number;
  iterations: number;
}

export interface PlanInput {
  components: readonly ContextComponent[];
  board: Bounds;
  constraints: readonly PlanConstraint[];
  /** Designators the caller wants kept where they are. */
  keep: readonly string[];
  netWeight: (net: string) => number;
  settings: PlanSettings;
}

export interface PlanIssue {
  issue: 'unknown_component' | 'ambiguous_component' | 'unknown_pad' | 'self_reference';
  detail: string;
}

export type KeptReason = 'locked' | 'not_top_side' | 'requested';

interface Part {
  id: string;
  label: string;
  kept?: KeptReason;
  baseRotation: number;
  startX: number;
  startY: number;
  /** Body box relative to the origin, at the rotation the part was read with. */
  box: readonly [number, number, number, number];
  padStart: number;
  padCount: number;
}

type Resolved =
  | { kind: 'near'; a: number; aPad: number; b: number; bPad: number; weight: number }
  | { kind: 'edge'; part: number; edges: readonly EdgeName[]; outward: readonly Vector[] }
  | { kind: 'apart'; a: number; b: number; min: number }
  | { kind: 'center'; part: number };

interface Net {
  name: string;
  weight: number;
  pads: number[];
}

export interface PlanModel {
  board: Bounds;
  settings: PlanSettings;
  parts: Part[];
  padX: number[];
  padY: number[];
  padNumbers: string[];
  nets: Net[];
  partNets: number[][];
  constraints: PlanConstraint[];
  resolved: Resolved[];
  partConstraints: number[][];
  /** Movable parts that travel with a part: whatever must stay near it, transitively. */
  followers: number[][];
  /** Near constraints that pull a part toward another one. */
  attractors: number[][];
  movable: number[];
  edgeBound: boolean[];
  stay: boolean[];
}

const REAL_BYTES = 8;
const COUNT_BYTES = 4;

/** A fixed run of floating-point values. */
class Reals {
  private readonly view: DataView;

  constructor(readonly length: number) {
    this.view = new DataView(new ArrayBuffer(length * REAL_BYTES));
  }

  get(index: number): number {
    return this.view.getFloat64(index * REAL_BYTES, true);
  }

  set(index: number, value: number): void {
    this.view.setFloat64(index * REAL_BYTES, value, true);
  }

  copy(from: Reals): void {
    for (let index = 0; index < this.length; index += 1) this.set(index, from.get(index));
  }
}

/** A fixed run of whole numbers: indices, quarter turns, stamps and flags. */
class Counts {
  private readonly view: DataView;

  constructor(readonly length: number) {
    this.view = new DataView(new ArrayBuffer(length * COUNT_BYTES));
  }

  get(index: number): number {
    return this.view.getInt32(index * COUNT_BYTES, true);
  }

  set(index: number, value: number): void {
    this.view.setInt32(index * COUNT_BYTES, value, true);
  }

  copy(from: Counts): void {
    for (let index = 0; index < this.length; index += 1) this.set(index, from.get(index));
  }
}

/** Element of a list at an index the caller keeps in range. */
function item<T>(list: readonly T[], index: number): T {
  return list.at(index) as T;
}

function isIssue(value: unknown): value is PlanIssue {
  return typeof value === 'object' && value !== null && 'issue' in value;
}

export function isPlanIssue(value: PlanModel | PlanIssue): value is PlanIssue {
  return isIssue(value);
}

function rotX(x: number, y: number, turn: number): number {
  if (turn === 0) return x;
  if (turn === 1) return -y;
  return turn === 2 ? -x : y;
}

function rotY(x: number, y: number, turn: number): number {
  if (turn === 0) return y;
  if (turn === 1) return x;
  return turn === 2 ? -y : -x;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

function keptReason(
  component: ContextComponent,
  keep: ReadonlySet<string>,
): KeptReason | undefined {
  if (component.locked) return 'locked';
  if (component.side !== 'top') return 'not_top_side';
  return component.designator !== null && keep.has(component.designator) ? 'requested' : undefined;
}

interface PartTable {
  parts: Part[];
  padX: number[];
  padY: number[];
  padNumbers: string[];
  padNets: Array<string | null>;
}

function buildParts(input: PlanInput): PartTable {
  const keep = new Set(input.keep);
  const table: PartTable = { parts: [], padX: [], padY: [], padNumbers: [], padNets: [] };
  const ordered = [...input.components].sort(
    (left, right) =>
      compareText(left.designator ?? '', right.designator ?? '') ||
      compareText(left.primitive_id, right.primitive_id),
  );
  for (const component of ordered) {
    const kept = keptReason(component, keep);
    table.parts.push({
      id: component.primitive_id,
      label: component.designator ?? component.primitive_id,
      ...(kept ? { kept } : {}),
      baseRotation: component.rotation,
      startX: component.x,
      startY: component.y,
      box: [
        component.bounds.min_x - component.x,
        component.bounds.min_y - component.y,
        component.bounds.max_x - component.x,
        component.bounds.max_y - component.y,
      ],
      padStart: table.padX.length,
      padCount: component.pads.length,
    });
    for (const pad of component.pads) {
      table.padX.push(pad.x - component.x);
      table.padY.push(pad.y - component.y);
      table.padNumbers.push(pad.number);
      table.padNets.push(pad.net);
    }
  }
  return table;
}

function buildNets(table: PartTable, netWeight: (net: string) => number): Net[] {
  const byName = new Map<string, number[]>();
  table.padNets.forEach((net, pad) => {
    if (net === null) return;
    const pads = byName.get(net) ?? [];
    pads.push(pad);
    byName.set(net, pads);
  });
  return [...byName.entries()]
    .filter(([, pads]) => pads.length > 1)
    .sort(([left], [right]) => compareText(left, right))
    .map(([name, pads]) => ({ name, weight: netWeight(name), pads }));
}

class Resolver {
  private readonly byLabel = new Map<string, number[]>();

  constructor(private readonly table: PartTable) {
    table.parts.forEach((part, index) => {
      const same = this.byLabel.get(part.label) ?? [];
      same.push(index);
      this.byLabel.set(part.label, same);
    });
  }

  part(ref: string): number | PlanIssue {
    const matches = this.byLabel.get(ref) ?? [];
    if (matches.length === 1) return item(matches, 0);
    return matches.length === 0
      ? { issue: 'unknown_component', detail: `No component is named ${ref}.` }
      : { issue: 'ambiguous_component', detail: `${ref} names ${matches.length} components.` };
  }

  /** A pad by its number, or -1 for the middle of the body when no pad is named. */
  pad(partIndex: number, number: string | undefined): number | PlanIssue {
    if (number === undefined) return -1;
    const part = item(this.table.parts, partIndex);
    for (let offset = 0; offset < part.padCount; offset += 1) {
      if (item(this.table.padNumbers, part.padStart + offset) === number) {
        return part.padStart + offset;
      }
    }
    return { issue: 'unknown_pad', detail: `${part.label} has no pad ${number}.` };
  }

  pair(ref: string, other: string): [number, number] | PlanIssue {
    const a = this.part(ref);
    if (isIssue(a)) return a;
    const b = this.part(other);
    if (isIssue(b)) return b;
    return a === b
      ? { issue: 'self_reference', detail: `${ref} cannot be constrained against itself.` }
      : [a, b];
  }

  near(constraint: NearConstraint): Resolved | PlanIssue {
    const pair = this.pair(constraint.ref, constraint.to);
    if (isIssue(pair)) return pair;
    const aPad = this.pad(pair[0], constraint.refPad);
    if (isIssue(aPad)) return aPad;
    const bPad = this.pad(pair[1], constraint.toPad);
    if (isIssue(bPad)) return bPad;
    return { kind: 'near', a: pair[0], aPad, b: pair[1], bPad, weight: constraint.weight };
  }

  apart(constraint: ApartConstraint): Resolved | PlanIssue {
    const pair = this.pair(constraint.ref, constraint.from);
    if (isIssue(pair)) return pair;
    return { kind: 'apart', a: pair[0], b: pair[1], min: constraint.minMm * MIL_PER_MM };
  }

  single(constraint: EdgeConstraint | CenterConstraint): Resolved | PlanIssue {
    const part = this.part(constraint.ref);
    if (isIssue(part)) return part;
    if (constraint.type === 'center') return { kind: 'center', part };
    const edges =
      constraint.edge === 'any' ? EDGE_NORMALS.map(([name]) => name) : [constraint.edge];
    return { kind: 'edge', part, edges, outward: constraint.outward ?? [] };
  }

  resolve(constraint: PlanConstraint): Resolved | PlanIssue {
    if (constraint.type === 'near') return this.near(constraint);
    return constraint.type === 'apart' ? this.apart(constraint) : this.single(constraint);
  }
}

function partsOf(resolved: Resolved): number[] {
  return resolved.kind === 'near' || resolved.kind === 'apart'
    ? [resolved.a, resolved.b]
    : [resolved.part];
}

function collectFollowers(resolved: readonly Resolved[], parts: readonly Part[]): number[][] {
  const pulledBy = parts.map((): number[] => []);
  for (const entry of resolved) {
    if (entry.kind === 'near') item(pulledBy, entry.b).push(entry.a);
  }
  return parts.map((_, start) => {
    const seen = new Set<number>([start]);
    const queue = [start];
    for (let head = 0; head < queue.length; head += 1) {
      for (const follower of item(pulledBy, item(queue, head))) {
        if (seen.has(follower)) continue;
        seen.add(follower);
        queue.push(follower);
      }
    }
    return queue.slice(1).filter((index) => item(parts, index).kept === undefined);
  });
}

function namedByUser(constraints: readonly PlanConstraint[]): Set<string> {
  const named = new Set<string>();
  for (const constraint of constraints) {
    if (constraint.source !== 'user') continue;
    named.add(constraint.ref);
    if (constraint.type === 'near') named.add(constraint.to);
    if (constraint.type === 'apart') named.add(constraint.from);
  }
  return named;
}

/** Checks every reference and prepares the tables the search works on. */
export function buildPlanModel(input: PlanInput): PlanModel | PlanIssue {
  const table = buildParts(input);
  const resolver = new Resolver(table);
  for (const ref of input.keep) {
    const kept = resolver.part(ref);
    if (isIssue(kept)) return kept;
  }
  const resolved: Resolved[] = [];
  for (const constraint of input.constraints) {
    const entry = resolver.resolve(constraint);
    if (isIssue(entry)) return entry;
    resolved.push(entry);
  }
  const { parts } = table;
  const nets = buildNets(table, input.netWeight);
  const partNets = parts.map((): number[] => []);
  nets.forEach((net, index) => {
    for (const pad of net.pads) {
      const owner = parts.findIndex((p) => pad >= p.padStart && pad < p.padStart + p.padCount);
      const list = item(partNets, owner);
      if (!list.includes(index)) list.push(index);
    }
  });
  const partConstraints = parts.map((): number[] => []);
  const attractors = parts.map((): number[] => []);
  resolved.forEach((entry, index) => {
    for (const part of partsOf(entry)) item(partConstraints, part).push(index);
    if (entry.kind === 'near') item(attractors, entry.a).push(index);
  });
  const named = namedByUser(input.constraints);
  const movable = parts.flatMap((part, index) => (part.kept === undefined ? [index] : []));
  return {
    board: input.board,
    settings: input.settings,
    parts,
    padX: table.padX,
    padY: table.padY,
    padNumbers: table.padNumbers,
    nets,
    partNets,
    constraints: [...input.constraints],
    resolved,
    partConstraints,
    followers: collectFollowers(resolved, parts),
    attractors,
    movable,
    edgeBound: parts.map((_, index) => resolved.some((e) => e.kind === 'edge' && e.part === index)),
    stay: parts.map(
      (part) =>
        input.settings.start === 'current' && part.kept === undefined && !named.has(part.label),
    ),
  };
}

interface EdgeFit {
  value: number;
  edge: EdgeName;
  gap: number;
  facing: boolean;
}

/** Positions of every part with the geometry and the cost terms that follow from them. */
export class Layout {
  readonly x: Reals;
  readonly y: Reals;
  readonly turn: Counts;
  private readonly box: Reals;
  private readonly padAbsX: Reals;
  private readonly padAbsY: Reals;
  private readonly startCenterX: Reals;
  private readonly startCenterY: Reals;
  private readonly netStamp: Counts;
  private readonly constraintStamp: Counts;
  private readonly memberStamp: Counts;
  private readonly treeDistance: Reals;
  private readonly inTree: Counts;
  private readonly clearance: number;
  private readonly margin: number;
  private stamp = 0;
  private separation = 0;
  soft = 0;
  hard = 0;

  constructor(readonly model: PlanModel) {
    const count = model.parts.length;
    this.x = new Reals(count);
    this.y = new Reals(count);
    this.turn = new Counts(count);
    this.box = new Reals(count * 4);
    this.padAbsX = new Reals(model.padX.length);
    this.padAbsY = new Reals(model.padX.length);
    this.startCenterX = new Reals(count);
    this.startCenterY = new Reals(count);
    this.netStamp = new Counts(model.nets.length);
    this.constraintStamp = new Counts(model.resolved.length);
    this.memberStamp = new Counts(count);
    this.treeDistance = new Reals(SMALL_NET);
    this.inTree = new Counts(SMALL_NET);
    this.clearance = model.settings.clearanceMm * MIL_PER_MM;
    this.margin = model.settings.edgeMarginMm * MIL_PER_MM;
    model.parts.forEach((part, index) => {
      this.place(index, part.startX, part.startY, 0);
      this.startCenterX.set(index, this.centerX(index));
      this.startCenterY.set(index, this.centerY(index));
    });
  }

  place(index: number, x: number, y: number, turn: number): void {
    const part = item(this.model.parts, index);
    this.x.set(index, x);
    this.y.set(index, y);
    this.turn.set(index, turn);
    const x1 = rotX(part.box[0], part.box[1], turn);
    const y1 = rotY(part.box[0], part.box[1], turn);
    const x2 = rotX(part.box[2], part.box[3], turn);
    const y2 = rotY(part.box[2], part.box[3], turn);
    const base = index * 4;
    this.box.set(base, x + Math.min(x1, x2));
    this.box.set(base + 1, y + Math.min(y1, y2));
    this.box.set(base + 2, x + Math.max(x1, x2));
    this.box.set(base + 3, y + Math.max(y1, y2));
    for (let pad = part.padStart; pad < part.padStart + part.padCount; pad += 1) {
      const px = item(this.model.padX, pad);
      const py = item(this.model.padY, pad);
      this.padAbsX.set(pad, x + rotX(px, py, turn));
      this.padAbsY.set(pad, y + rotY(px, py, turn));
    }
  }

  bounds(index: number): Bounds {
    const base = index * 4;
    return {
      min_x: this.box.get(base),
      min_y: this.box.get(base + 1),
      max_x: this.box.get(base + 2),
      max_y: this.box.get(base + 3),
    };
  }

  centerX(index: number): number {
    return (this.box.get(index * 4) + this.box.get(index * 4 + 2)) / 2;
  }

  centerY(index: number): number {
    return (this.box.get(index * 4 + 1) + this.box.get(index * 4 + 3)) / 2;
  }

  /** A pad position, or the middle of the body for pad -1. */
  pointX(part: number, pad: number): number {
    return pad < 0 ? this.centerX(part) : this.padAbsX.get(pad);
  }

  pointY(part: number, pad: number): number {
    return pad < 0 ? this.centerY(part) : this.padAbsY.get(pad);
  }

  private padDistance(a: number, b: number): number {
    return Math.hypot(
      this.padAbsX.get(a) - this.padAbsX.get(b),
      this.padAbsY.get(a) - this.padAbsY.get(b),
    );
  }

  /** Length of the minimum spanning tree over the pads: what the ratlines of a net add up to. */
  treeLength(pads: readonly number[], lengths?: Reals, used?: Counts): number {
    const distance = lengths ?? new Reals(pads.length);
    const inTree = used ?? new Counts(pads.length);
    const first = item(pads, 0);
    for (let i = 1; i < pads.length; i += 1) {
      distance.set(i, this.padDistance(first, item(pads, i)));
      inTree.set(i, 0);
    }
    let total = 0;
    for (let added = 1; added < pads.length; added += 1) {
      let next = 0;
      for (let i = 1; i < pads.length; i += 1) {
        if (inTree.get(i) === 0 && (next === 0 || distance.get(i) < distance.get(next))) next = i;
      }
      inTree.set(next, 1);
      total += distance.get(next);
      for (let i = 1; i < pads.length; i += 1) {
        if (inTree.get(i) === 1) continue;
        const direct = this.padDistance(item(pads, next), item(pads, i));
        distance.set(i, Math.min(distance.get(i), direct));
      }
    }
    return total;
  }

  private halfBox(pads: readonly number[]): number {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pad of pads) {
      minX = Math.min(minX, this.padAbsX.get(pad));
      maxX = Math.max(maxX, this.padAbsX.get(pad));
      minY = Math.min(minY, this.padAbsY.get(pad));
      maxY = Math.max(maxY, this.padAbsY.get(pad));
    }
    return maxX - minX + (maxY - minY);
  }

  private netCost(index: number): number {
    const net = item(this.model.nets, index);
    const length =
      net.pads.length <= SMALL_NET
        ? this.treeLength(net.pads, this.treeDistance, this.inTree)
        : this.halfBox(net.pads);
    return net.weight * length;
  }

  /** Sum of the minimum spanning trees of all nets, in mil. */
  ratlineLength(): number {
    return this.model.nets.reduce((sum, net) => sum + this.treeLength(net.pads), 0);
  }

  /** How far two bodies intrude into each other's clearance, or 0 when they keep it. */
  intrusion(a: number, b: number): number {
    const i = a * 4;
    const j = b * 4;
    const overlapX =
      Math.min(this.box.get(i + 2), this.box.get(j + 2)) -
      Math.max(this.box.get(i), this.box.get(j)) +
      this.clearance;
    const overlapY =
      Math.min(this.box.get(i + 3), this.box.get(j + 3)) -
      Math.max(this.box.get(i + 1), this.box.get(j + 1)) +
      this.clearance;
    return overlapX > EPSILON && overlapY > EPSILON ? Math.min(overlapX, overlapY) : 0;
  }

  /** How far a body reaches past the board, or past the edge margin when it is not an edge part. */
  excess(index: number): number {
    const { board } = this.model;
    const margin = item(this.model.edgeBound, index) ? 0 : this.margin;
    const base = index * 4;
    const total =
      Math.max(0, board.min_x + margin - this.box.get(base)) +
      Math.max(0, this.box.get(base + 2) - (board.max_x - margin)) +
      Math.max(0, board.min_y + margin - this.box.get(base + 1)) +
      Math.max(0, this.box.get(base + 3) - (board.max_y - margin));
    return total > EPSILON ? total : 0;
  }

  private edgeGap(part: number, edge: EdgeName): number {
    const { board } = this.model;
    const base = part * 4;
    if (edge === 'left') return this.box.get(base) - board.min_x;
    if (edge === 'right') return board.max_x - this.box.get(base + 2);
    return edge === 'top'
      ? board.max_y - this.box.get(base + 3)
      : this.box.get(base + 1) - board.min_y;
  }

  private faces(part: number, outward: readonly Vector[], nx: number, ny: number): boolean {
    if (outward.length === 0) return true;
    const turn = this.turn.get(part);
    return outward.some(
      ([x, y]) => Math.round(rotX(x, y, turn)) === nx && Math.round(rotY(x, y, turn)) === ny,
    );
  }

  edgeFit(part: number, edges: readonly EdgeName[], outward: readonly Vector[]): EdgeFit {
    let best: EdgeFit | undefined;
    for (const [edge, nx, ny] of EDGE_NORMALS) {
      if (!edges.includes(edge)) continue;
      const gap = this.edgeGap(part, edge);
      const facing = this.faces(part, outward, nx, ny);
      const value = Math.abs(gap) + (facing ? 0 : FACING_PENALTY);
      if (!best || value < best.value) best = { value, edge, gap, facing };
    }
    return best as EdgeFit;
  }

  bodyGap(a: number, b: number): number {
    const i = a * 4;
    const j = b * 4;
    const gapX = Math.max(
      this.box.get(i) - this.box.get(j + 2),
      this.box.get(j) - this.box.get(i + 2),
      0,
    );
    const gapY = Math.max(
      this.box.get(i + 1) - this.box.get(j + 3),
      this.box.get(j + 1) - this.box.get(i + 3),
      0,
    );
    return Math.hypot(gapX, gapY);
  }

  nearDistance(entry: Extract<Resolved, { kind: 'near' }>): number {
    return Math.hypot(
      this.pointX(entry.a, entry.aPad) - this.pointX(entry.b, entry.bPad),
      this.pointY(entry.a, entry.aPad) - this.pointY(entry.b, entry.bPad),
    );
  }

  centerOffset(part: number): number {
    const { board } = this.model;
    return Math.hypot(
      this.centerX(part) - (board.min_x + board.max_x) / 2,
      this.centerY(part) - (board.min_y + board.max_y) / 2,
    );
  }

  private constraintCost(index: number): number {
    const entry = item(this.model.resolved, index);
    if (entry.kind === 'near') return entry.weight * this.nearDistance(entry);
    if (entry.kind === 'edge') {
      return EDGE_WEIGHT * this.edgeFit(entry.part, entry.edges, entry.outward).value;
    }
    if (entry.kind === 'center') return CENTER_WEIGHT * this.centerOffset(entry.part);
    // A requested separation is a requirement like clearance, so it counts as a violation.
    const shortfall = this.shortfall(entry);
    if (shortfall > 0) this.separation += shortfall + VIOLATION_STEP;
    return 0;
  }

  /** How much closer two bodies are than an apart constraint allows, or 0 when they keep it. */
  shortfall(entry: Extract<Resolved, { kind: 'apart' }>): number {
    const missing = entry.min - this.bodyGap(entry.a, entry.b);
    return missing > EPSILON ? missing : 0;
  }

  private drift(index: number): number {
    if (!item(this.model.stay, index)) return 0;
    return (
      STAY_WEIGHT *
      Math.hypot(
        this.centerX(index) - this.startCenterX.get(index),
        this.centerY(index) - this.startCenterY.get(index),
      )
    );
  }

  private softOf(member: number): number {
    let soft = this.drift(member);
    for (const net of item(this.model.partNets, member)) {
      if (this.netStamp.get(net) === this.stamp) continue;
      this.netStamp.set(net, this.stamp);
      soft += this.netCost(net);
    }
    for (const constraint of item(this.model.partConstraints, member)) {
      if (this.constraintStamp.get(constraint) === this.stamp) continue;
      this.constraintStamp.set(constraint, this.stamp);
      soft += this.constraintCost(constraint);
    }
    return soft;
  }

  private hardOf(member: number): number {
    const outside = this.excess(member);
    let hard = outside > 0 ? outside + VIOLATION_STEP : 0;
    for (let other = 0; other < this.model.parts.length; other += 1) {
      if (other === member) continue;
      if (this.memberStamp.get(other) === this.stamp && other < member) continue;
      const depth = this.intrusion(member, other);
      if (depth > 0) hard += depth + VIOLATION_STEP;
    }
    return hard;
  }

  /** Cost of everything the given parts take part in, left in `soft` and `hard`. */
  measure(members: Counts, count: number): void {
    this.stamp += 1;
    this.separation = 0;
    let soft = 0;
    let hard = 0;
    for (let i = 0; i < count; i += 1) this.memberStamp.set(members.get(i), this.stamp);
    for (let i = 0; i < count; i += 1) {
      soft += this.softOf(members.get(i));
      hard += this.hardOf(members.get(i));
    }
    this.soft = soft;
    this.hard = hard + this.separation;
  }
}

/** Mulberry32: a small seeded generator, so a plan can be reproduced from its seed. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const NUDGES: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [4, 0, 0],
  [-4, 0, 0],
  [0, 4, 0],
  [0, -4, 0],
  [0, 0, 1],
  [0, 0, 2],
  [0, 0, 3],
];

/** One seeded run: simulated annealing with a growing overlap penalty, then a greedy polish. */
class Run {
  readonly layout: Layout;
  private readonly random: () => number;
  private readonly all: Counts;
  private readonly members: Counts;
  private readonly nextX: Reals;
  private readonly nextY: Reals;
  private readonly nextTurn: Counts;
  private readonly savedX: Reals;
  private readonly savedY: Reals;
  private readonly savedTurn: Counts;
  private readonly bestX: Reals;
  private readonly bestY: Reals;
  private readonly bestTurn: Counts;
  private readonly grid: number;
  private readonly width: number;
  private readonly height: number;
  private readonly adjusting: boolean;
  private count = 0;
  private temperature = 0;
  private hardness = 0;
  private reach = 0;
  private cost = 0;
  private best = Infinity;

  constructor(
    private readonly model: PlanModel,
    seed: number,
  ) {
    const count = model.parts.length;
    this.layout = new Layout(model);
    this.random = seededRandom(seed);
    this.all = new Counts(count);
    for (let index = 0; index < count; index += 1) this.all.set(index, index);
    this.members = new Counts(count);
    this.nextX = new Reals(count);
    this.nextY = new Reals(count);
    this.nextTurn = new Counts(count);
    this.savedX = new Reals(count);
    this.savedY = new Reals(count);
    this.savedTurn = new Counts(count);
    this.bestX = new Reals(count);
    this.bestY = new Reals(count);
    this.bestTurn = new Counts(count);
    this.grid = model.settings.gridMm * MIL_PER_MM;
    this.width = model.board.max_x - model.board.min_x;
    this.height = model.board.max_y - model.board.min_y;
    this.adjusting = model.settings.start === 'current';
    if (!this.adjusting) this.scatter();
    this.remember();
  }

  private snapX(value: number): number {
    const origin = this.model.board.min_x;
    return origin + Math.round((value - origin) / this.grid) * this.grid;
  }

  private snapY(value: number): number {
    const origin = this.model.board.min_y;
    return origin + Math.round((value - origin) / this.grid) * this.grid;
  }

  private anyTurn(): number {
    return Math.floor(this.random() * 4);
  }

  private scatter(): void {
    for (const index of this.model.movable) {
      const x = this.snapX(this.model.board.min_x + this.random() * this.width);
      const y = this.snapY(this.model.board.min_y + this.random() * this.height);
      this.layout.place(index, x, y, this.model.settings.rotate ? this.anyTurn() : 0);
    }
  }

  private remember(): void {
    this.bestX.copy(this.layout.x);
    this.bestY.copy(this.layout.y);
    this.bestTurn.copy(this.layout.turn);
  }

  private total(): number {
    this.layout.measure(this.all, this.all.length);
    return this.layout.soft + this.hardness * HARD_WEIGHT * this.layout.hard;
  }

  private propose(slot: number, part: number, x: number, y: number, turn: number): void {
    this.members.set(slot, part);
    this.nextX.set(slot, x);
    this.nextY.set(slot, y);
    this.nextTurn.set(slot, turn);
  }

  private pickMovable(): number {
    return item(this.model.movable, Math.floor(this.random() * this.model.movable.length));
  }

  /** Parts that go along with a move, half of the time, so a chip can drag what belongs to it. */
  private company(part: number): readonly number[] {
    const followers = item(this.model.followers, part);
    return followers.length > 0 && this.random() < 0.5 ? followers : [];
  }

  private shift(part: number, company: readonly number[], jump: boolean): void {
    const { x, y, turn } = this.layout;
    const { board } = this.model;
    const span = (this.random() * 2 - 1) * this.reach;
    const rise = (this.random() * 2 - 1) * this.reach;
    const nx = this.snapX(jump ? board.min_x + this.random() * this.width : x.get(part) + span);
    const ny = this.snapY(jump ? board.min_y + this.random() * this.height : y.get(part) + rise);
    const dx = nx - x.get(part);
    const dy = ny - y.get(part);
    this.propose(0, part, nx, ny, turn.get(part));
    company.forEach((other, index) => {
      this.propose(index + 1, other, x.get(other) + dx, y.get(other) + dy, turn.get(other));
    });
    this.count = company.length + 1;
  }

  /** Turns a part about the middle of its body; its company turns about that same point. */
  private spin(part: number, company: readonly number[], quarter: number): void {
    const { x, y, turn } = this.layout;
    const pivotX = this.layout.centerX(part);
    const pivotY = this.layout.centerY(part);
    [part, ...company].forEach((member, slot) => {
      const offsetX = x.get(member) - pivotX;
      const offsetY = y.get(member) - pivotY;
      this.propose(
        slot,
        member,
        this.snapX(pivotX + rotX(offsetX, offsetY, quarter)),
        this.snapY(pivotY + rotY(offsetX, offsetY, quarter)),
        (turn.get(member) + quarter) % 4,
      );
    });
    this.count = company.length + 1;
  }

  private swap(part: number, other: number): void {
    const { x, y, turn } = this.layout;
    this.propose(0, part, x.get(other), y.get(other), turn.get(part));
    this.propose(1, other, x.get(part), y.get(part), turn.get(other));
    this.count = 2;
  }

  /** Jumps a part next to the pad one of its near constraints points at. */
  private attract(part: number): void {
    const options = item(this.model.attractors, part);
    const entry = item(
      this.model.resolved,
      item(options, Math.floor(this.random() * options.length)),
    );
    const target = entry as Extract<Resolved, { kind: 'near' }>;
    const x = this.layout.pointX(target.b, target.bPad) + (this.random() * 2 - 1) * ATTRACT_RADIUS;
    const y = this.layout.pointY(target.b, target.bPad) + (this.random() * 2 - 1) * ATTRACT_RADIUS;
    this.propose(0, part, this.snapX(x), this.snapY(y), this.layout.turn.get(part));
    this.count = 1;
  }

  private chooseMove(part: number): boolean {
    const company = this.company(part);
    const choice = this.random();
    if (choice >= 0.92) {
      if (item(this.model.attractors, part).length === 0) return false;
      this.attract(part);
    } else if (choice >= 0.8) {
      const other = this.pickMovable();
      if (other === part) return false;
      this.swap(part, other);
    } else if (choice >= 0.6 && this.model.settings.rotate) {
      this.spin(part, company, 1 + Math.floor(this.random() * 3));
    } else {
      this.shift(part, company, choice < 0.05 && !item(this.model.stay, part));
    }
    return true;
  }

  private apply(): void {
    for (let slot = 0; slot < this.count; slot += 1) {
      const part = this.members.get(slot);
      this.savedX.set(slot, this.layout.x.get(part));
      this.savedY.set(slot, this.layout.y.get(part));
      this.savedTurn.set(slot, this.layout.turn.get(part));
      this.layout.place(part, this.nextX.get(slot), this.nextY.get(slot), this.nextTurn.get(slot));
    }
  }

  private revert(): void {
    for (let slot = this.count - 1; slot >= 0; slot -= 1) {
      this.layout.place(
        this.members.get(slot),
        this.savedX.get(slot),
        this.savedY.get(slot),
        this.savedTurn.get(slot),
      );
    }
  }

  /** Applies the proposed move and returns how much it changes the cost. */
  private trial(): number {
    this.layout.measure(this.members, this.count);
    const before = this.layout.soft + this.hardness * HARD_WEIGHT * this.layout.hard;
    this.apply();
    this.layout.measure(this.members, this.count);
    return this.layout.soft + this.hardness * HARD_WEIGHT * this.layout.hard - before;
  }

  private enterStage(fraction: number): void {
    const start = this.adjusting ? 200 : 600;
    const base = this.adjusting ? 0.15 : 0.03;
    this.temperature = start * (FINAL_TEMPERATURE / start) ** fraction;
    this.hardness = Math.min(1, base + (fraction / 0.6) ** 2);
    this.reach = Math.max(this.grid, (1 - fraction) * this.width * (this.adjusting ? 0.12 : 0.35));
    this.cost = this.total();
    if (this.hardness === 1 && this.cost < this.best) {
      this.best = this.cost;
      this.remember();
    }
  }

  private iterate(): void {
    if (!this.chooseMove(this.pickMovable())) return;
    const delta = this.trial();
    if (delta > 0 && this.random() >= Math.exp(-delta / this.temperature)) {
      this.revert();
      return;
    }
    this.cost += delta;
    if (this.hardness === 1 && this.cost < this.best - ACCEPT_MARGIN) {
      this.best = this.cost;
      this.remember();
    }
  }

  *anneal(): Generator<undefined, undefined> {
    const { iterations } = this.model.settings;
    let stage = -1;
    for (let iteration = 0; iteration < iterations; iteration += 1) {
      const current = Math.floor((iteration * STAGES) / iterations);
      if (current !== stage) {
        stage = current;
        this.enterStage(stage / STAGES);
      }
      this.iterate();
      if ((iteration + 1) % YIELD_EVERY === 0) yield undefined;
    }
    return undefined;
  }

  private improves(): boolean {
    if (this.trial() < -ACCEPT_MARGIN) return true;
    this.revert();
    return false;
  }

  private nudge(part: number): boolean {
    let improved = false;
    for (const [stepX, stepY, quarter] of NUDGES) {
      if (quarter > 0) {
        if (!this.model.settings.rotate) continue;
        this.spin(part, [], quarter);
      } else {
        const { x, y, turn } = this.layout;
        const nx = x.get(part) + stepX * this.grid;
        this.propose(0, part, nx, y.get(part) + stepY * this.grid, turn.get(part));
        this.count = 1;
      }
      improved = this.improves() || improved;
    }
    return improved;
  }

  private exchange(part: number, other: number): boolean {
    const { x, y, turn } = this.layout;
    this.swap(part, other);
    if (this.improves()) return true;
    if (!this.model.settings.rotate) return false;
    this.propose(0, part, x.get(other), y.get(other), turn.get(other));
    this.propose(1, other, x.get(part), y.get(part), turn.get(part));
    this.count = 2;
    return this.improves();
  }

  private polishPass(): boolean {
    const { movable } = this.model;
    let improved = false;
    for (const part of movable) improved = this.nudge(part) || improved;
    for (const part of movable) {
      for (const other of movable) {
        if (other > part) improved = this.exchange(part, other) || improved;
      }
    }
    return improved;
  }

  /** Greedy clean-up of the best layout found, with the overlap penalty at full weight. */
  polish(): number {
    this.model.parts.forEach((_, index) => {
      this.layout.place(
        index,
        this.bestX.get(index),
        this.bestY.get(index),
        this.bestTurn.get(index),
      );
    });
    this.hardness = 1;
    for (let pass = 0; pass < MAX_POLISH_PASSES; pass += 1) {
      if (!this.polishPass()) break;
    }
    return this.total();
  }
}

export interface PlanSolution {
  layout: Layout;
  seed: number;
  cost: number;
  seedCosts: number[];
}

/**
 * Runs every seed in turn and keeps the cheapest layout. A generator, so a caller can hand the
 * event loop back between slices; the result does not depend on how it is driven.
 */
export function* searchPlacement(model: PlanModel): Generator<undefined, PlanSolution> {
  let winner: PlanSolution | undefined;
  const seedCosts: number[] = [];
  for (let offset = 0; offset < model.settings.seeds; offset += 1) {
    const seed = model.settings.seed + offset;
    const run = new Run(model, seed);
    yield* run.anneal();
    const cost = run.polish();
    seedCosts.push(Math.round(cost));
    if (!winner || cost < winner.cost) winner = { layout: run.layout, seed, cost, seedCosts };
    yield undefined;
  }
  return winner as PlanSolution;
}

/** Drives the search to its end in one go. */
export function solvePlacement(model: PlanModel): PlanSolution {
  const search = searchPlacement(model);
  let step = search.next();
  while (step.done !== true) step = search.next();
  return step.value;
}

function toMm(mil: number): number {
  return Math.round(mil * 0.0254 * 1000) / 1000;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

export interface PlannedPart {
  primitive_id: string;
  designator: string;
  x: number;
  y: number;
  rotation: number;
  bounds: Bounds;
  moved: boolean;
  kept?: KeptReason;
}

export type MeasuredConstraint = PlanConstraint & {
  distance_mm?: number;
  edge_reached?: EdgeName;
  gap_mm?: number;
  facing_out?: boolean;
  offset_mm?: number;
  satisfied?: boolean;
};

export interface PlanReport {
  feasible: boolean;
  parts: PlannedPart[];
  constraints: MeasuredConstraint[];
  overlaps: Array<[string, string]>;
  outside: string[];
  /** Pairs that an apart constraint wants further from each other than the plan puts them. */
  too_close: Array<[string, string]>;
  ratline_before_mm: number;
  ratline_after_mm: number;
  seed: number;
  seed_costs: number[];
}

function plannedPart(model: PlanModel, layout: Layout, index: number): PlannedPart {
  const part = item(model.parts, index);
  const bounds = layout.bounds(index);
  const x = round4(layout.x.get(index));
  const y = round4(layout.y.get(index));
  const turn = layout.turn.get(index);
  return {
    primitive_id: part.id,
    designator: part.label,
    x,
    y,
    rotation: (part.baseRotation + turn * 90) % 360,
    bounds: {
      min_x: round4(bounds.min_x),
      min_y: round4(bounds.min_y),
      max_x: round4(bounds.max_x),
      max_y: round4(bounds.max_y),
    },
    moved: turn !== 0 || x !== round4(part.startX) || y !== round4(part.startY),
    ...(part.kept ? { kept: part.kept } : {}),
  };
}

function measured(model: PlanModel, layout: Layout, index: number): MeasuredConstraint {
  const constraint = item(model.constraints, index);
  const entry = item(model.resolved, index);
  if (entry.kind === 'near') {
    return { ...constraint, distance_mm: toMm(layout.nearDistance(entry)) };
  }
  if (entry.kind === 'center') {
    return { ...constraint, offset_mm: toMm(layout.centerOffset(entry.part)) };
  }
  if (entry.kind === 'apart') {
    const gap = layout.bodyGap(entry.a, entry.b);
    return { ...constraint, gap_mm: toMm(gap), satisfied: layout.shortfall(entry) === 0 };
  }
  const fit = layout.edgeFit(entry.part, entry.edges, entry.outward);
  const grid = model.settings.gridMm * MIL_PER_MM;
  return {
    ...constraint,
    edge_reached: fit.edge,
    gap_mm: toMm(fit.gap),
    facing_out: fit.facing,
    satisfied: fit.facing && Math.abs(fit.gap) <= grid + EPSILON,
  };
}

function collisions(model: PlanModel, layout: Layout): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  model.parts.forEach((part, a) => {
    for (let b = a + 1; b < model.parts.length; b += 1) {
      const other = item(model.parts, b);
      // Two parts that both stay where they are were like that before the plan.
      if (part.kept !== undefined && other.kept !== undefined) continue;
      if (layout.intrusion(a, b) > 0) pairs.push([part.label, other.label]);
    }
  });
  return pairs;
}

/** What a solution means for the board: positions, measured constraints and whether it fits. */
export function describePlan(model: PlanModel, solution: PlanSolution): PlanReport {
  const { layout } = solution;
  const overlaps = collisions(model, layout);
  const outside = model.movable
    .filter((index) => layout.excess(index) > 0)
    .map((index) => item(model.parts, index).label);
  const constraints = model.constraints.map((_, index) => measured(model, layout, index));
  const tooClose = constraints.flatMap((constraint): Array<[string, string]> =>
    constraint.type === 'apart' && constraint.satisfied === false
      ? [[constraint.ref, constraint.from]]
      : [],
  );
  return {
    feasible: overlaps.length === 0 && outside.length === 0 && tooClose.length === 0,
    parts: model.parts.map((_, index) => plannedPart(model, layout, index)),
    constraints,
    overlaps,
    outside,
    too_close: tooClose,
    ratline_before_mm: toMm(new Layout(model).ratlineLength()),
    ratline_after_mm: toMm(layout.ratlineLength()),
    seed: solution.seed,
    seed_costs: solution.seedCosts,
  };
}
