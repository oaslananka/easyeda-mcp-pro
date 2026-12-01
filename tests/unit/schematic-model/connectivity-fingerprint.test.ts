import { describe, expect, it } from 'vitest';

import { buildSchematicModel } from '../../../src/schematic-model/model-builder.js';
import {
  compareConnectivityFingerprints,
  createConnectivityFingerprint,
} from '../../../src/schematic-model/connectivity-fingerprint.js';

function rawSchematic(offset = 0, detachStart = false, netName = 'SIG') {
  const moved = (x: number, y: number) => ({ x: x + offset, y: y + offset });
  return {
    document: { documentId: 'doc-layout' },
    components: [
      {
        runtimePrimitiveId: 'primitive-U1',
        reference: 'U1',
        componentType: 'IC',
        position: moved(20, 20),
        pins: [
          { runtimePrimitiveId: 'pin-U1-1', number: '1', name: 'OUT', position: moved(30, 20) },
        ],
      },
      {
        runtimePrimitiveId: 'primitive-J1',
        reference: 'J1',
        componentType: 'connector',
        position: moved(100, 20),
        pins: [
          { runtimePrimitiveId: 'pin-J1-1', number: '1', name: 'IN', position: moved(90, 20) },
          { runtimePrimitiveId: 'pin-J1-2', number: '2', name: 'NC', position: moved(90, 30) },
        ],
      },
    ],
    nets: [
      {
        runtimePrimitiveId: 'net-1',
        name: netName,
        nodes: [{ pinPrimitiveId: 'pin-U1-1' }, { pinPrimitiveId: 'pin-J1-1' }],
      },
    ],
    wires: [
      {
        runtimePrimitiveId: 'wire-1',
        netName,
        points: [detachStart ? { x: 30, y: 20 } : moved(30, 20), moved(90, 20)],
      },
    ],
    labels: [{ runtimePrimitiveId: 'label-1', netName, position: moved(60, 20) }],
    powerSymbols: [
      { runtimePrimitiveId: 'power-1', netName: 'GND', position: moved(50, 10), isPowerFlag: true },
    ],
    noConnects: [
      {
        runtimePrimitiveId: 'nc-1',
        componentReference: 'J1',
        pinNumber: '2',
        pinPrimitiveId: 'pin-J1-2',
        position: moved(90, 30),
      },
    ],
    sheets: [{ runtimePrimitiveId: 'sheet-1', name: 'Main', portNames: [netName, 'GND'] }],
  };
}

describe('connectivity fingerprints', () => {
  it('keeps the same electrical fingerprint when native component and pin inventories reorder', () => {
    const original = rawSchematic();
    const reordered = structuredClone(original);
    reordered.components.reverse();
    for (const component of reordered.components) component.pins.reverse();
    reordered.nets[0]!.nodes.reverse();

    const before = createConnectivityFingerprint(buildSchematicModel(original));
    const after = createConnectivityFingerprint(buildSchematicModel(reordered));
    expect(after).toEqual(before);
    expect(compareConnectivityFingerprints(before, after)).toMatchObject({
      equal: true,
      pinNetMembership: [],
      wireEndpoints: [],
      labelsAndPorts: [],
      noConnects: [],
    });
  });

  it('keeps identities stable for reordered nets, wires, labels, power symbols, markers and sheets', () => {
    const original = rawSchematic();
    original.nets.push({ runtimePrimitiveId: 'net-2', name: 'GND', nodes: [] });
    original.wires.push({
      runtimePrimitiveId: 'wire-2',
      netName: 'GND',
      points: [
        { x: 10, y: 100 },
        { x: 50, y: 100 },
      ],
    });
    original.labels.push({
      runtimePrimitiveId: 'label-2',
      netName: 'GND',
      position: { x: 50, y: 100 },
    });
    original.powerSymbols.push({
      runtimePrimitiveId: 'power-2',
      netName: 'VCC',
      position: { x: 50, y: 120 },
      isPowerFlag: true,
    });
    original.noConnects.push({
      runtimePrimitiveId: 'nc-2',
      componentReference: 'J1',
      pinNumber: '2',
      pinPrimitiveId: 'pin-J1-2',
      position: { x: 90, y: 30 },
    });
    original.sheets.push({
      runtimePrimitiveId: 'sheet-2',
      name: 'Other',
      portNames: ['VCC', 'GND'],
    });
    const reordered = structuredClone(original);
    reordered.nets.reverse();
    reordered.wires.reverse();
    reordered.labels.reverse();
    reordered.powerSymbols.reverse();
    reordered.noConnects.reverse();
    reordered.sheets.reverse();
    expect(createConnectivityFingerprint(buildSchematicModel(reordered))).toEqual(
      createConnectivityFingerprint(buildSchematicModel(original)),
    );
  });

  it('rejects duplicate native component identity instead of assigning a second ordinal', () => {
    const raw = rawSchematic();
    raw.components[1]!.runtimePrimitiveId = raw.components[0]!.runtimePrimitiveId;
    expect(() => createConnectivityFingerprint(buildSchematicModel(raw))).toThrow(
      /duplicate.*component identity/i,
    );
  });

  it('rejects duplicate native pin identity instead of accepting an arbitrary net target', () => {
    const raw = rawSchematic();
    raw.components[1]!.pins[0]!.runtimePrimitiveId = raw.components[0]!.pins[0]!.runtimePrimitiveId;
    expect(() => createConnectivityFingerprint(buildSchematicModel(raw))).toThrow(
      /duplicate.*pin identity/i,
    );
  });

  it('uses unique logical pin identities when the native pin ID is absent', () => {
    const raw = rawSchematic();
    const snapshot = {
      ...raw,
      components: raw.components.map((c) => ({
        ...c,
        pins: c.pins.map(({ runtimePrimitiveId: _id, ...pin }) => pin),
      })),
      nets: [
        {
          name: 'SIG',
          nodes: [
            { componentReference: 'U1', pinNumber: '1' },
            { componentReference: 'J1', pinNumber: '1' },
          ],
        },
      ],
      noConnects: [],
    };
    const reversed = structuredClone(snapshot);
    reversed.components.reverse();
    for (const component of reversed.components) component.pins.reverse();
    expect(createConnectivityFingerprint(buildSchematicModel(reversed))).toEqual(
      createConnectivityFingerprint(buildSchematicModel(snapshot)),
    );
    snapshot.components[1]!.pins[1]!.number = '1';
    expect(() => createConnectivityFingerprint(buildSchematicModel(snapshot))).toThrow(
      /ambiguous.*pin identity/i,
    );
  });

  it('rejects duplicate unidentified net names rather than silently choosing a net', () => {
    const raw = rawSchematic();
    const snapshot = {
      ...raw,
      nets: [
        { name: 'SIG', nodes: [] },
        { name: 'SIG', nodes: [] },
      ],
    };
    expect(() => createConnectivityFingerprint(buildSchematicModel(snapshot))).toThrow(
      /duplicate.*net identity/i,
    );
  });

  it('prefers exact wire net names over aliases independently of inventory order', () => {
    const raw = rawSchematic();
    raw.nets.push({ runtimePrimitiveId: 'net-alias', name: 'SYMBOLS_GND', nodes: [] });
    raw.nets.push({ runtimePrimitiveId: 'net-ground', name: 'GND', nodes: [] });
    raw.wires[0]!.netName = 'GND';
    const model = buildSchematicModel(raw);
    expect(model.wires[0]?.canonicalNetId).toBe(
      model.nets.find((net) => net.rawNetName === 'GND')?.canonicalNetId,
    );
    raw.nets.reverse();
    expect(createConnectivityFingerprint(buildSchematicModel(raw))).toEqual(
      createConnectivityFingerprint(model),
    );
    raw.wires[0]!.netName = 'Ground-GND';
    expect(() => buildSchematicModel(raw)).toThrow(/ambiguous.*wire net/i);
  });

  it('does not renumber untouched components when an unrelated component is inserted', () => {
    const raw = rawSchematic();
    const before = buildSchematicModel(raw);
    raw.components.unshift({
      ...structuredClone(raw.components[0]!),
      runtimePrimitiveId: 'primitive-X1',
      reference: 'X1',
      pins: [],
    });
    const after = buildSchematicModel(raw);
    for (const component of before.components) {
      expect(
        after.components.find((c) => c.runtimePrimitiveId === component.runtimePrimitiveId)
          ?.canonicalComponentId,
      ).toBe(component.canonicalComponentId);
    }
    for (const pin of before.pins) {
      expect(
        after.pins.find((p) => p.runtimePrimitiveId === pin.runtimePrimitiveId)?.canonicalPinId,
      ).toBe(pin.canonicalPinId);
    }
  });

  it('is stable when components, pins, wires, labels and notes move cosmetically together', () => {
    const before = createConnectivityFingerprint(buildSchematicModel(rawSchematic()));
    const after = createConnectivityFingerprint(buildSchematicModel(rawSchematic(200)));

    expect(after.hash).toBe(before.hash);
    expect(compareConnectivityFingerprints(before, after)).toMatchObject({
      equal: true,
      pinNetMembership: [],
      wireEndpoints: [],
      labelsAndPorts: [],
      noConnects: [],
    });
    expect(JSON.stringify(before.normalized)).not.toContain('"position"');
  });

  it('includes pin-to-net membership, logical wire endpoints, labels/ports and NC state', () => {
    const fingerprint = createConnectivityFingerprint(buildSchematicModel(rawSchematic()));
    expect(fingerprint.normalized.pinNetMembership).toHaveLength(3);
    expect(fingerprint.normalized.wireEndpoints[0]?.endpoints.map((item) => item.kind)).toEqual([
      'pin',
      'pin',
    ]);
    expect(fingerprint.normalized.labelsAndPorts.map((item) => item.kind)).toEqual(
      expect.arrayContaining(['label', 'sheet-port', 'power-symbol']),
    );
    expect(fingerprint.normalized.noConnects).toHaveLength(1);
  });

  it('returns a structured wire endpoint diff when movement detaches a pin', () => {
    const before = createConnectivityFingerprint(buildSchematicModel(rawSchematic()));
    const detached = createConnectivityFingerprint(buildSchematicModel(rawSchematic(200, true)));
    const diff = compareConnectivityFingerprints(before, detached);

    expect(diff.equal).toBe(false);
    expect(diff.wireEndpoints).toHaveLength(1);
    expect(diff.wireEndpoints[0]?.before?.endpoints[0]?.kind).toBe('pin');
    expect(diff.wireEndpoints[0]?.after?.endpoints[0]?.kind).toBe('unresolved');
  });

  it('retains all competing pin identities rather than selecting the first match', () => {
    const raw = rawSchematic();
    const initial = buildSchematicModel(raw);
    const before = createConnectivityFingerprint(initial);
    const endpoint = raw.wires[0]!.points[0]!;
    // Keep the original pin present; add another geometric candidate without
    // changing the separately observed net membership.
    raw.components[1]!.pins[1]!.position = { ...endpoint };
    const overlapping = buildSchematicModel(raw);
    const candidates = overlapping.pins
      .filter((pin) => pin.position?.x === endpoint.x && pin.position?.y === endpoint.y)
      .map((pin) => pin.canonicalPinId)
      .sort((a, b) => a.localeCompare(b));
    expect(candidates).toHaveLength(2);
    const after = createConnectivityFingerprint(overlapping);
    expect(after.normalized.wireEndpoints[0]?.endpoints[0]).toMatchObject({
      kind: 'unresolved',
      candidatePinIds: candidates,
    });
    expect(compareConnectivityFingerprints(before, after)).toMatchObject({
      equal: false,
      pinNetMembership: [],
      wireEndpoints: [expect.anything()],
    });
    const reversed = createConnectivityFingerprint({
      ...overlapping,
      pins: [...overlapping.pins].reverse(),
    });
    expect(reversed).toEqual(after);
    const translated = rawSchematic(200);
    translated.components[1]!.pins[1]!.position = { ...translated.wires[0]!.points[0]! };
    expect(createConnectivityFingerprint(buildSchematicModel(translated))).toEqual(after);
  });

  it('distinguishes ambiguity from no geometric match', () => {
    const raw = rawSchematic();
    raw.components[1]!.pins[1]!.position = { ...raw.wires[0]!.points[0]! };
    const ambiguous = createConnectivityFingerprint(buildSchematicModel(raw));
    raw.wires[0]!.points[0] = { x: -100, y: -100 };
    const unmatched = createConnectivityFingerprint(buildSchematicModel(raw));
    expect(unmatched.normalized.wireEndpoints[0]?.endpoints[0]).not.toHaveProperty(
      'candidatePinIds',
    );
    expect(compareConnectivityFingerprints(ambiguous, unmatched).equal).toBe(false);
  });

  it('returns structured membership and label/port diffs for electrical net changes', () => {
    const before = createConnectivityFingerprint(buildSchematicModel(rawSchematic()));
    const after = createConnectivityFingerprint(buildSchematicModel(rawSchematic(0, false, 'ALT')));
    const diff = compareConnectivityFingerprints(before, after);

    expect(diff.equal).toBe(false);
    expect(diff.pinNetMembership.length).toBeGreaterThan(0);
    expect(diff.labelsAndPorts.length).toBeGreaterThan(0);
    expect(diff.beforeHash).not.toBe(diff.afterHash);
  });
});
