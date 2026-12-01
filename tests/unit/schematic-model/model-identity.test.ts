import { describe, expect, it } from 'vitest';

import type { RawSchematicSnapshot } from '../../../src/schematic-model/geometry-model.js';
import { assertSnapshotIdentities } from '../../../src/schematic-model/model-identity.js';
import { buildSchematicModel } from '../../../src/schematic-model/model-builder.js';
import { createConnectivityFingerprint } from '../../../src/schematic-model/connectivity-fingerprint.js';

describe('schematic snapshot identity validation', () => {
  it('accepts a genuinely empty snapshot and a component without a pin inventory', () => {
    expect(() => assertSnapshotIdentities({})).not.toThrow();
    expect(() =>
      assertSnapshotIdentities({ components: [{ runtimePrimitiveId: 'c1' }] }),
    ).not.toThrow();
    expect(createConnectivityFingerprint(buildSchematicModel({})).normalized).toEqual({
      pinNetMembership: [],
      wireEndpoints: [],
      labelsAndPorts: [],
      noConnects: [],
    });
  });

  it('rejects a whitespace-only native identity rather than inventing a stable identity', () => {
    expect(() => assertSnapshotIdentities({ components: [{ runtimePrimitiveId: '  ' }] })).toThrow(
      /missing.*component identity/i,
    );
  });

  it('requires a nonblank logical pin number when no native pin ID exists', () => {
    expect(() =>
      assertSnapshotIdentities({
        components: [{ runtimePrimitiveId: 'c1', pins: [{ number: ' ' }] }],
      }),
    ).toThrow(/missing logical pin identity/i);
  });

  it.each([true, false])(
    'rejects a mixed native and fallback duplicate pin in either order (%s)',
    (reverse) => {
      const pins = [
        { runtimePrimitiveId: 'p1', number: '1', unit: 'A' },
        { number: '1', unit: ' ' },
      ];
      if (reverse) pins.reverse();
      expect(() =>
        assertSnapshotIdentities({
          components: [{ runtimePrimitiveId: 'c1', unit: ' A ', pins }],
        }),
      ).toThrow(/ambiguous logical pin identity/i);
    },
  );

  it('keeps distinct native pins and distinct logical units instead of merging them', () => {
    const snapshot: RawSchematicSnapshot = {
      components: [
        {
          runtimePrimitiveId: 'c1',
          unit: 'A',
          pins: [
            { runtimePrimitiveId: 'p1', number: '1' },
            { runtimePrimitiveId: 'p2', number: '1' },
            { number: '1', unit: 'B' },
            { number: '1', unit: 'C' },
          ],
        },
      ],
    };
    const model = buildSchematicModel(snapshot);
    expect(new Set(model.pins.map((p) => p.canonicalPinId)).size).toBe(4);
    snapshot.components![0]!.pins!.reverse();
    expect(createConnectivityFingerprint(buildSchematicModel(snapshot))).toEqual(
      createConnectivityFingerprint(model),
    );
  });

  it('accepts unnamed nets only with distinct native IDs', () => {
    expect(() =>
      assertSnapshotIdentities({
        nets: [{ runtimePrimitiveId: 'n1' }, { runtimePrimitiveId: 'n2', name: ' ' }],
      }),
    ).not.toThrow();
    expect(() => assertSnapshotIdentities({ nets: [{}] })).toThrow(/missing net identity/i);
    expect(() =>
      assertSnapshotIdentities({
        nets: [
          { runtimePrimitiveId: 'n1', name: 'A' },
          { runtimePrimitiveId: 'n1', name: 'B' },
        ],
      }),
    ).toThrow(/duplicate native net identity/i);
  });

  it('requires a nonblank and unique sheet name within its parent when native ID is absent', () => {
    const snapshot: RawSchematicSnapshot = {
      sheets: [
        { name: 'Page', parentSheetId: 'parent-a', portNames: ['SIG'] },
        { name: 'Page', parentSheetId: 'parent-b', portNames: ['GND'] },
        { name: 'Root', portNames: ['VIN'] },
      ],
    };
    const before = createConnectivityFingerprint(buildSchematicModel(snapshot));
    snapshot.sheets!.reverse();
    expect(createConnectivityFingerprint(buildSchematicModel(snapshot))).toEqual(before);
    snapshot.sheets!.push({ name: 'Page', parentSheetId: 'parent-a' });
    expect(() => assertSnapshotIdentities(snapshot)).toThrow(/duplicate sheet identity/i);
    expect(() => assertSnapshotIdentities({ sheets: [{ name: ' ' }] })).toThrow(
      /missing sheet identity/i,
    );
  });

  it('resolves a single normalized alias, but never attributes an unassigned wire to an arbitrary net', () => {
    const model = buildSchematicModel({
      nets: [{ name: 'SYMBOLS_GND' }, { runtimePrimitiveId: 'n-unnamed' }],
      wires: [
        {
          runtimePrimitiveId: 'w-alias',
          netName: 'Ground-GND',
          points: [
            { x: 10, y: 20 },
            { x: 30, y: 20 },
          ],
        },
        {
          runtimePrimitiveId: 'w-excluded',
          netName: 'SYMBOLS_PWR_FLAG',
          points: [
            { x: 10, y: 20 },
            { x: 30, y: 20 },
          ],
        },
        {
          runtimePrimitiveId: 'w-no-name',
          points: [
            { x: 10, y: 20 },
            { x: 30, y: 20 },
          ],
        },
      ],
    });
    expect(model.wires[0]?.canonicalNetId).toBe(
      model.nets.find((n) => n.rawNetName === 'SYMBOLS_GND')?.canonicalNetId,
    );
    expect(model.wires[1]?.canonicalNetId).toBeUndefined();
    expect(model.wires[2]?.canonicalNetId).toBeUndefined();
  });
});
