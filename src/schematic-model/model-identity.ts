import type { RawComponentInput, RawSchematicSnapshot } from './geometry-model.js';

export function requireNativePrimitiveId(
  identity: string | undefined,
  kind: 'component' | 'wire',
): string {
  if (!identity?.trim()) {
    throw new Error(`Missing native ${kind} identity in live schematic snapshot.`);
  }
  return identity;
}

function addUnique(seen: Set<string>, identity: string, kind: string): void {
  if (!identity.trim()) throw new Error(`Missing ${kind} identity in schematic snapshot.`);
  if (seen.has(identity)) throw new Error(`Duplicate ${kind} identity in schematic snapshot.`);
  seen.add(identity);
}

function assertUniquePrimitives(
  items: readonly { runtimePrimitiveId: string }[],
  kind: string,
): void {
  const seen = new Set<string>();
  for (const item of items) addUnique(seen, item.runtimePrimitiveId, kind);
}

function pinIdentityKey(
  component: RawComponentInput,
  pin: NonNullable<RawComponentInput['pins']>[number],
): string {
  return JSON.stringify([
    (String(pin.unit ?? '').trim() || String(component.unit ?? '').trim()).toUpperCase(),
    String(pin.number).trim().toUpperCase(),
  ]);
}

function assertPinIdentities(components: readonly RawComponentInput[]): void {
  const nativeIds = new Set<string>();
  for (const component of components) {
    const logical = new Map<string, boolean>();
    for (const pin of component.pins ?? []) {
      const native = pin.runtimePrimitiveId;
      if (native !== undefined) addUnique(nativeIds, native, 'native pin');
      if (!native && !String(pin.number).trim()) {
        throw new Error('Missing logical pin identity in schematic snapshot.');
      }
      const key = pinIdentityKey(component, pin);
      const previous = logical.get(key);
      if (previous !== undefined && (!previous || !native)) {
        throw new Error('Ambiguous logical pin identity in schematic snapshot.');
      }
      logical.set(key, native !== undefined);
    }
  }
}

function assertNetIdentities(snapshot: RawSchematicSnapshot): void {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const net of snapshot.nets ?? []) {
    const name = (net.name ?? '').trim();
    if (net.runtimePrimitiveId !== undefined) addUnique(ids, net.runtimePrimitiveId, 'native net');
    else if (!name) throw new Error('Missing net identity in schematic snapshot.');
    // Wires and live node inventories refer to nets by name. Duplicate names
    // must not acquire different meanings depending on enumeration order.
    if (name) addUnique(names, name, 'net');
  }
}

function assertSheetIdentities(snapshot: RawSchematicSnapshot): void {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const sheet of snapshot.sheets ?? []) {
    if (sheet.runtimePrimitiveId !== undefined) {
      addUnique(ids, sheet.runtimePrimitiveId, 'native sheet');
    } else {
      if (!sheet.name.trim()) throw new Error('Missing sheet identity in schematic snapshot.');
      addUnique(names, JSON.stringify([sheet.parentSheetId ?? '', sheet.name]), 'sheet');
    }
  }
}

/** Fail closed rather than using inventory order to fabricate distinct identities. */
export function assertSnapshotIdentities(snapshot: RawSchematicSnapshot): void {
  assertUniquePrimitives(snapshot.components ?? [], 'native component');
  assertPinIdentities(snapshot.components ?? []);
  assertNetIdentities(snapshot);
  assertUniquePrimitives(snapshot.wires ?? [], 'native wire');
  assertUniquePrimitives(snapshot.labels ?? [], 'native label');
  assertUniquePrimitives(snapshot.powerSymbols ?? [], 'native power symbol');
  assertUniquePrimitives(snapshot.noConnects ?? [], 'native no-connect');
  assertSheetIdentities(snapshot);
}
