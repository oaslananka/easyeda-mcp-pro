/**
 * Placement rules derived from what the placement context shows: designator prefixes, net names
 * and which pads share a net. They are layout habits, not verified electrical roles; each derived
 * constraint names the rule that produced it so a caller can see it, override it or switch all of
 * them off.
 */
import type { ContextComponent, ContextPad } from './placement-context.js';
import type { EdgeConstraint, NearConstraint, PlanConstraint, Vector } from './placement-plan.js';

export type PartRole = 'capacitor' | 'crystal' | 'connector' | 'ic' | 'other';

const ROLE_BY_PREFIX: ReadonlyMap<string, PartRole> = new Map([
  ['C', 'capacitor'],
  ['X', 'crystal'],
  ['Y', 'crystal'],
  ['XTAL', 'crystal'],
  ['J', 'connector'],
  ['P', 'connector'],
  ['CN', 'connector'],
  ['CON', 'connector'],
  ['USB', 'connector'],
  ['DC', 'connector'],
  ['H', 'connector'],
  ['U', 'ic'],
  ['IC', 'ic'],
]);

const GROUND_NETS = new Set(['GND', 'AGND', 'DGND', 'PGND', 'GNDA', 'GNDD', 'VSS', 'VSSA']);
const SUPPLY_PREFIXES = ['VCC', 'VDD', 'AVCC', 'AVDD', 'VIN', 'VBUS', 'VBAT', 'VSYS'];
/** Rail names written with the unit in place of the decimal point or after it: 5V, +3V3, 3.3V. */
const VOLTAGE_NAMES = [/^\+?\d{1,3}V\d{0,3}$/, /^\+?\d{1,3}\.\d{1,3}V$/];
const DESIGNATOR = /^([A-Za-z]{1,8})(\d{1,6})$/;
const PAD_NUMBER = /^\d{1,6}$/;

const GROUND_WEIGHT = 0.25;
const CRYSTAL_WEIGHT = 6;
const LOAD_CAPACITOR_WEIGHT = 5;
const DECOUPLING_WEIGHT = 6;
const RETURN_WEIGHT = 2;
/** Supply pins further apart than this many pad numbers get a capacitor of their own. */
const SUPPLY_GROUP_GAP = 3;
const OFF_CENTRE = 0.15;

export function partRole(designator: string | null): PartRole {
  const prefix = DESIGNATOR.exec(designator ?? '')?.[1];
  return (prefix && ROLE_BY_PREFIX.get(prefix.toUpperCase())) || 'other';
}

export function isGroundNet(net: string | null): boolean {
  return net !== null && GROUND_NETS.has(net.toUpperCase());
}

export function isSupplyNet(net: string | null): boolean {
  if (net === null) return false;
  const name = net.toUpperCase();
  return (
    VOLTAGE_NAMES.some((pattern) => pattern.test(name)) ||
    SUPPLY_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

/** Ground reaches almost every part and is usually a plane, so it pulls less than a signal. */
export function netWeight(net: string): number {
  return isGroundNet(net) ? GROUND_WEIGHT : 1;
}

/** C2 sorts before C10; a designator without a number sorts by its text alone. */
function sortKey(designator: string): [string, number] {
  const match = DESIGNATOR.exec(designator);
  return match ? [match[1] as string, Number(match[2])] : [designator, 0];
}

function designatorOrder(left: string, right: string): number {
  const [prefixA, numberA] = sortKey(left);
  const [prefixB, numberB] = sortKey(right);
  if (prefixA !== prefixB) return prefixA < prefixB ? -1 : 1;
  return numberA - numberB;
}

interface Named {
  ref: string;
  role: PartRole;
  component: ContextComponent;
}

interface PadUse {
  part: Named;
  pad: ContextPad;
}

/** Parts a constraint can name: a designator that exactly one component carries. */
function namedParts(components: readonly ContextComponent[]): Named[] {
  const counts = new Map<string, number>();
  for (const component of components) {
    if (component.designator === null) continue;
    counts.set(component.designator, (counts.get(component.designator) ?? 0) + 1);
  }
  return components
    .flatMap((component) =>
      component.designator !== null && counts.get(component.designator) === 1
        ? [{ ref: component.designator, role: partRole(component.designator), component }]
        : [],
    )
    .sort((left, right) => designatorOrder(left.ref, right.ref));
}

function padsByNet(parts: readonly Named[]): Map<string, PadUse[]> {
  const nets = new Map<string, PadUse[]>();
  for (const part of parts) {
    for (const pad of part.component.pads) {
      if (pad.net === null) continue;
      const uses = nets.get(pad.net) ?? [];
      uses.push({ part, pad });
      nets.set(pad.net, uses);
    }
  }
  return nets;
}

function near(rule: string, from: PadUse, to: PadUse, weight: number): NearConstraint {
  return {
    type: 'near',
    source: 'derived',
    rule,
    ref: from.part.ref,
    refPad: from.pad.number,
    to: to.part.ref,
    toPad: to.pad.number,
    weight,
  };
}

/** The side a connector opens to: away from its pads, or along its short axis when centred. */
function outwardOf(component: ContextComponent): Vector[] {
  const { bounds, pads } = component;
  const width = bounds.max_x - bounds.min_x;
  const height = bounds.max_y - bounds.min_y;
  const dx = (bounds.min_x + bounds.max_x) / 2 - pads.reduce((s, p) => s + p.x, 0) / pads.length;
  const dy = (bounds.min_y + bounds.max_y) / 2 - pads.reduce((s, p) => s + p.y, 0) / pads.length;
  if (Math.abs(dx) > OFF_CENTRE * width || Math.abs(dy) > OFF_CENTRE * height) {
    return Math.abs(dx) >= Math.abs(dy) ? [[Math.sign(dx), 0]] : [[0, Math.sign(dy)]];
  }
  return width >= height
    ? [
        [0, 1],
        [0, -1],
      ]
    : [
        [1, 0],
        [-1, 0],
      ];
}

function connectorRules(parts: readonly Named[]): EdgeConstraint[] {
  return parts
    .filter((part) => part.role === 'connector' && part.component.pads.length > 0)
    .map((part) => ({
      type: 'edge',
      source: 'derived',
      rule: 'connector_on_edge',
      ref: part.ref,
      edge: 'any',
      outward: outwardOf(part.component),
    }));
}

function isSignal(net: string | null): net is string {
  return net !== null && !isGroundNet(net) && !isSupplyNet(net);
}

function otherPad(part: Named, pad: ContextPad): ContextPad | undefined {
  return part.component.pads.length === 2
    ? part.component.pads.find((candidate) => candidate !== pad)
    : undefined;
}

function crystalRules(
  parts: readonly Named[],
  nets: ReadonlyMap<string, PadUse[]>,
  used: Set<string>,
): NearConstraint[] {
  const rules: NearConstraint[] = [];
  for (const crystal of parts.filter((part) => part.role === 'crystal')) {
    for (const pad of crystal.component.pads.filter((candidate) => isSignal(candidate.net))) {
      const own: PadUse = { part: crystal, pad };
      for (const use of nets.get(pad.net as string) as PadUse[]) {
        if (use.part.role === 'ic') {
          rules.push(near('crystal_near_ic', own, use, CRYSTAL_WEIGHT));
        } else if (
          use.part.role === 'capacitor' &&
          isGroundNet(otherPad(use.part, use.pad)?.net ?? null)
        ) {
          rules.push(near('load_capacitor_near_crystal', use, own, LOAD_CAPACITOR_WEIGHT));
          used.add(use.part.ref);
        }
      }
    }
  }
  return rules;
}

interface Decoupler {
  part: Named;
  supply: ContextPad;
  ground: ContextPad;
}

function decouplerOf(part: Named): Decoupler | undefined {
  if (part.role !== 'capacitor' || part.component.pads.length !== 2) return undefined;
  const ground = part.component.pads.find((pad) => isGroundNet(pad.net));
  const supply = part.component.pads.find((pad) => isSupplyNet(pad.net) && !isGroundNet(pad.net));
  return ground && supply ? { part, supply, ground } : undefined;
}

function padValue(pad: ContextPad): number | undefined {
  return PAD_NUMBER.test(pad.number) ? Number(pad.number) : undefined;
}

/** One target per run of neighbouring supply pins of a chip; the first pin of each run. */
function supplyTargets(uses: readonly PadUse[]): PadUse[] {
  const targets: PadUse[] = [];
  const chips = new Map<Named, PadUse[]>();
  for (const use of uses) {
    if (use.part.role !== 'ic') continue;
    chips.set(use.part, [...(chips.get(use.part) ?? []), use]);
  }
  for (const pins of chips.values()) {
    if (pins.some((use) => padValue(use.pad) === undefined)) {
      targets.push(pins[0] as PadUse);
      continue;
    }
    const ordered = [...pins].sort((a, b) => Number(a.pad.number) - Number(b.pad.number));
    let previous = -Infinity;
    for (const use of ordered) {
      const number = Number(use.pad.number);
      if (number - previous > SUPPLY_GROUP_GAP) targets.push(use);
      previous = number;
    }
  }
  return targets;
}

/** The ground pin of the chip whose number is closest to the supply pin, for a short return. */
function returnPin(target: PadUse): PadUse | undefined {
  const supply = padValue(target.pad);
  if (supply === undefined) return undefined;
  let best: { pad: ContextPad; distance: number } | undefined;
  for (const pad of target.part.component.pads) {
    const value = padValue(pad);
    if (value === undefined || !isGroundNet(pad.net)) continue;
    const distance = Math.abs(value - supply);
    if (!best || distance < best.distance) best = { pad, distance };
  }
  return best ? { part: target.part, pad: best.pad } : undefined;
}

function decouplingRules(
  parts: readonly Named[],
  nets: ReadonlyMap<string, PadUse[]>,
  used: ReadonlySet<string>,
): NearConstraint[] {
  const bySupply = new Map<string, Decoupler[]>();
  for (const part of parts) {
    const decoupler = used.has(part.ref) ? undefined : decouplerOf(part);
    if (!decoupler) continue;
    const net = decoupler.supply.net as string;
    bySupply.set(net, [...(bySupply.get(net) ?? []), decoupler]);
  }
  const rules: NearConstraint[] = [];
  for (const [net, decouplers] of bySupply) {
    const targets = supplyTargets(nets.get(net) as PadUse[]);
    if (targets.length === 0) continue;
    decouplers.forEach((decoupler, index) => {
      const target = targets[index % targets.length] as PadUse;
      const { part, supply, ground } = decoupler;
      rules.push(
        near('decoupling_near_supply_pin', { part, pad: supply }, target, DECOUPLING_WEIGHT),
      );
      const back = returnPin(target);
      if (back)
        rules.push(near('decoupling_return_path', { part, pad: ground }, back, RETURN_WEIGHT));
    });
  }
  return rules;
}

/**
 * Constraints a careful layout would start from: connectors on the board edge opening outward, a
 * crystal at the pins it drives with its load capacitors beside it, and one decoupling capacitor
 * per group of supply pins. Parts without a unique designator are left out.
 */
export function derivePlacementRules(components: readonly ContextComponent[]): PlanConstraint[] {
  const parts = namedParts(components);
  const nets = padsByNet(parts);
  const used = new Set<string>();
  const crystal = crystalRules(parts, nets, used);
  return [...connectorRules(parts), ...crystal, ...decouplingRules(parts, nets, used)];
}

/**
 * A requested edge replaces the derived edge of the same part but keeps the side it opens to;
 * every other request is added to the derived constraints.
 */
export function mergeConstraints(
  derived: readonly PlanConstraint[],
  requested: readonly PlanConstraint[],
): PlanConstraint[] {
  return requested.reduce<PlanConstraint[]>(
    (merged, request) =>
      request.type === 'edge' ? withEdge(merged, request) : [...merged, request],
    [...derived],
  );
}

function withEdge(merged: readonly PlanConstraint[], request: EdgeConstraint): PlanConstraint[] {
  const existing = merged.find(
    (entry): entry is EdgeConstraint => entry.type === 'edge' && entry.ref === request.ref,
  );
  if (!existing) return [...merged, request];
  const replacement = { ...request, outward: request.outward ?? existing.outward };
  return merged.map((entry) => (entry === existing ? replacement : entry));
}
