import { describe, expect, it, vi } from 'vitest';
import {
  applyLayoutAutofix,
  type ApplyLayoutAutofixOptions,
  type LayoutAutofixPreview,
} from '../../../src/layout/autofix.js';
import { TransactionManager } from '../../../src/transactions/manager.js';
import type { TransactionBridgeCaller } from '../../../src/transactions/easyeda.js';
import type { ConnectivityFingerprint } from '../../../src/schematic-model/connectivity-fingerprint.js';

function fingerprint(hash: string): ConnectivityFingerprint {
  return {
    schemaVersion: 1,
    hash,
    normalized: { pinNetMembership: [], wireEndpoints: [], labelsAndPorts: [], noConnects: [] },
  };
}

function preview(overrides: Partial<LayoutAutofixPreview> = {}): LayoutAutofixPreview {
  return {
    mode: 'preview',
    requiresConfirmWrite: true,
    violations: [],
    moves: [
      {
        id: 'move-1',
        primitiveId: 'prim-1',
        primitiveType: 'component',
        property: 'position',
        from: { x: 0, y: 0 },
        to: { x: 10, y: 10 },
        reason: 'test violation',
        expectedQaImprovement: 'test',
        resolvesViolationIds: [],
      },
    ],
    report: { fixed: [], skipped: [], remaining: [] },
    allowlist: { primitiveTypes: ['component'], properties: ['position'] },
    ...overrides,
  };
}

type TestSnapshot = {
  primitiveId: string;
  primitiveKind: string;
  property: { x: number; y: number; otherProperty?: Record<string, unknown> };
};

function fakeBridge(
  snapshots: Map<string, TestSnapshot>,
  behavior: 'normal' | 'noop' | 'wrong-position' | 'failed-restore' = 'normal',
): {
  bridge: TransactionBridgeCaller;
  modifyCalls: () => number;
  restoreCalls: () => number;
} {
  let modifyCalls = 0;
  let restoreCalls = 0;
  const bridge: TransactionBridgeCaller = {
    call: async <TParams, TResult>(method: string, params?: TParams): Promise<TResult> => {
      const input = params as Record<string, unknown>;
      if (method === 'schematic.getPrimitiveSnapshot') {
        const id = input.primitiveId as string;
        const snapshot = snapshots.get(id);
        if (!snapshot) throw new Error(`no snapshot for ${id}`);
        return snapshot as TResult;
      }
      if (method === 'schematic.modifyPrimitive') {
        modifyCalls += 1;
        const id = input.primitiveId as string;
        // The native API consumes flat x/y; unknown keys are silently ignored.
        const current = snapshots.get(id)!;
        const requested = input.property as Partial<TestSnapshot['property']>;
        if (behavior !== 'noop') {
          const next = { ...current.property };
          if (typeof requested.x === 'number') next.x = requested.x;
          if (typeof requested.y === 'number') next.y = requested.y;
          if (behavior === 'wrong-position' || behavior === 'failed-restore') next.x += 1;
          snapshots.set(id, { ...current, property: next });
        }
        return { success: true } as TResult;
      }
      if (method === 'schematic.restorePrimitiveSnapshot') {
        restoreCalls += 1;
        const snapshot = input.snapshot as TestSnapshot;
        if (behavior !== 'failed-restore') snapshots.set(snapshot.primitiveId, snapshot);
        return { success: true } as TResult;
      }
      throw new Error(`unexpected bridge call ${method}`);
    },
  };
  return { bridge, modifyCalls: () => modifyCalls, restoreCalls: () => restoreCalls };
}

function baseOptions(
  overrides: Partial<ApplyLayoutAutofixOptions> = {},
): ApplyLayoutAutofixOptions {
  return {
    confirmWrite: true,
    documentId: 'doc-1',
    transactionManager: new TransactionManager(),
    bridge: overrides.bridge as TransactionBridgeCaller,
    readConnectivity: async () => fingerprint('stable'),
    stableRead: { attempts: 2, delayMs: 0 },
    ...overrides,
  };
}

describe('applyLayoutAutofix', () => {
  it('applies the batch, commits the transaction, and writes through the bridge', async () => {
    const snapshots = new Map([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge, modifyCalls } = fakeBridge(snapshots);

    const result = await applyLayoutAutofix(
      preview(),
      baseOptions({
        bridge,
        readConnectivity: async () => fingerprint('stable'),
      }),
    );

    expect(result.applied).toBe(true);
    expect(result.transaction?.state).toBe('committed');
    expect(result.batchesVerified).toBe(1);
    expect(modifyCalls()).toBe(1);
    expect(snapshots.get('prim-1')?.property).toEqual({ x: 10, y: 10 });
  });

  it.each([
    { primitiveId: 'different' },
    { primitiveKind: 'wire' },
    { property: { x: NaN, y: 0 } },
    { property: { x: 0, y: Infinity } },
  ])('refuses invalid snapshot identity or coordinates: %j', async (override) => {
    const snapshots = new Map<string, TestSnapshot>([
      [
        'prim-1',
        {
          primitiveId: 'prim-1',
          primitiveKind: 'component',
          property: { x: 0, y: 0 },
          ...override,
        },
      ],
    ]);
    const { bridge, modifyCalls } = fakeBridge(snapshots);
    const options = baseOptions({ bridge });
    const begin = vi.spyOn(options.transactionManager, 'begin');
    await expect(applyLayoutAutofix(preview(), options)).rejects.toThrow(/position or identity/);
    expect(begin).not.toHaveBeenCalled();
    expect(modifyCalls()).toBe(0);
  });

  it('refuses unstable native snapshots before opening a transaction', async () => {
    let reads = 0;
    const bridge: TransactionBridgeCaller = {
      call: async <_TParams, TResult>(method: string): Promise<TResult> => {
        expect(method).toBe('schematic.getPrimitiveSnapshot');
        return {
          primitiveId: 'prim-1',
          primitiveKind: 'component',
          property: { x: ++reads, y: 0 },
        } as TResult;
      },
    };
    const options = baseOptions({ bridge });
    const begin = vi.spyOn(options.transactionManager, 'begin');
    await expect(applyLayoutAutofix(preview(), options)).rejects.toThrow(/position or identity/);
    expect(begin).not.toHaveBeenCalled();
  });

  it('refuses non-position operations before invoking native modify', async () => {
    const snapshots = new Map<string, TestSnapshot>([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge, modifyCalls } = fakeBridge(snapshots);
    const move = preview().moves[0];
    await expect(
      applyLayoutAutofix(
        preview({ moves: [{ ...move, property: 'bounds' }] }),
        baseOptions({ bridge }),
      ),
    ).rejects.toThrow(/only verified component position/);
    expect(modifyCalls()).toBe(0);
  });

  it.each(['target', 'changes'] as const)(
    'refuses custom operation with mismatched %s',
    async (mismatch) => {
      const snapshots = new Map<string, TestSnapshot>([
        ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
      ]);
      const { bridge, modifyCalls } = fakeBridge(snapshots);
      await expect(
        applyLayoutAutofix(
          preview(),
          baseOptions({
            bridge,
            operationFactory: () => ({
              operationId: 'custom',
              kind: 'modifyComponent',
              order: 0,
              targetPrimitiveIds: [mismatch === 'target' ? 'other' : 'prim-1'],
              input: { changes: mismatch === 'changes' ? { x: 20, y: 10 } : { x: 10, y: 10 } },
            }),
          }),
        ),
      ).rejects.toThrow(/Unsupported native autofix move|does not match the reviewed position/);
      expect(modifyCalls()).toBe(0);
    },
  );

  it.each([
    { label: 'an additional target', targetPrimitiveIds: ['prim-1', 'prim-2'] },
    { label: 'a mismatched input primitive ID', primitiveId: 'prim-2' },
    { label: 'a missing cosmetic-only declaration', cosmeticOnly: false },
  ])(
    'refuses an operation log containing $label before a transaction or native write',
    async (override) => {
      const snapshots = new Map<string, TestSnapshot>([
        ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
      ]);
      const { bridge, modifyCalls, restoreCalls } = fakeBridge(snapshots);
      const options = baseOptions({
        bridge,
        operationFactory: () => ({
          operationId: 'altered',
          kind: 'modifyComponent',
          order: 0,
          targetPrimitiveIds: override.targetPrimitiveIds ?? ['prim-1'],
          input: {
            primitiveId: override.primitiveId ?? 'prim-1',
            cosmeticOnly: override.cosmeticOnly ?? true,
            changes: { x: 10, y: 10 },
          },
        }),
      });
      const begin = vi.spyOn(options.transactionManager, 'begin');
      await expect(applyLayoutAutofix(preview(), options)).rejects.toThrow(
        /native autofix operation|Unsupported native autofix move/i,
      );
      expect(begin).not.toHaveBeenCalled();
      expect(modifyCalls()).toBe(0);
      expect(restoreCalls()).toBe(0);
      expect(snapshots.get('prim-1')?.property).toEqual({ x: 0, y: 0 });
    },
  );

  it('rolls back when geometry validation observes component drift before commit', async () => {
    const snapshots = new Map<string, TestSnapshot>([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge, restoreCalls } = fakeBridge(snapshots);
    await expect(
      applyLayoutAutofix(
        preview(),
        baseOptions({
          bridge,
          verifyLayout: async () => {
            snapshots.get('prim-1')!.property.x = 11;
          },
        }),
      ),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/changed before autofix commit/),
      result: { applied: false, rollbackVerified: true },
    });
    expect(restoreCalls()).toBe(1);
    expect(snapshots.get('prim-1')?.property).toEqual({ x: 0, y: 0 });
  });

  it('rolls back when connectivity changes during final geometry validation', async () => {
    const snapshots = new Map<string, TestSnapshot>([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge, restoreCalls } = fakeBridge(snapshots);
    let finalCheck = false;
    await expect(
      applyLayoutAutofix(
        preview(),
        baseOptions({
          bridge,
          verifyLayout: async () => {
            finalCheck = true;
          },
          readConnectivity: async () =>
            fingerprint(
              finalCheck && snapshots.get('prim-1')!.property.x !== 0 ? 'changed' : 'stable',
            ),
        }),
      ),
    ).rejects.toMatchObject({
      message: expect.stringMatching(/connectivity before commit/),
      result: { applied: false, rollbackVerified: true },
    });
    expect(restoreCalls()).toBe(1);
  });

  it('reports unverified recovery when connectivity cannot be read after failure', async () => {
    const snapshots = new Map<string, TestSnapshot>([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge, restoreCalls } = fakeBridge(snapshots);
    let unavailable = false;
    await expect(
      applyLayoutAutofix(
        preview(),
        baseOptions({
          bridge,
          verifyLayout: async () => {
            unavailable = true;
            throw new Error('geometry unavailable');
          },
          readConnectivity: async () => {
            if (unavailable) throw new Error('read unavailable');
            return fingerprint('stable');
          },
        }),
      ),
    ).rejects.toMatchObject({
      result: { applied: false, rollbackVerified: false, actualStateReadAfterFailure: false },
    });
    expect(restoreCalls()).toBe(1);
    expect(snapshots.get('prim-1')?.property).toEqual({ x: 0, y: 0 });
  });

  it('refuses all moves before transaction start when any target contains whitespace-sensitive attributes', async () => {
    const snapshots = new Map<string, TestSnapshot>([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
      [
        'prim-2',
        {
          primitiveId: 'prim-2',
          primitiveKind: 'component',
          property: {
            x: 0,
            y: 0,
            otherProperty: { Description: 'Native description ' },
          },
        },
      ],
    ]);
    const { bridge, modifyCalls, restoreCalls } = fakeBridge(snapshots);
    const options = baseOptions({ bridge });
    const begin = vi.spyOn(options.transactionManager, 'begin');
    const first = preview().moves[0];
    const plan = preview({ moves: [first, { ...first, id: 'move-2', primitiveId: 'prim-2' }] });
    await expect(applyLayoutAutofix(plan, options)).rejects.toThrow(/whitespace/i);
    expect(modifyCalls()).toBe(0);
    expect(restoreCalls()).toBe(0);
    expect(begin).not.toHaveBeenCalled();
  });

  it.each(['noop', 'wrong-position'] as const)(
    'refuses a successful native acknowledgement with %s and verifies rollback',
    async (behavior) => {
      const snapshots = new Map([
        ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
      ]);
      const { bridge } = fakeBridge(snapshots, behavior);
      await expect(applyLayoutAutofix(preview(), baseOptions({ bridge }))).rejects.toMatchObject({
        name: 'LayoutAutofixConnectivityError',
        result: { applied: false, rollbackVerified: true, transaction: { state: 'rolled-back' } },
      });
      expect(snapshots.get('prim-1')?.property).toEqual({ x: 0, y: 0 });
    },
  );

  it('does not claim successful rollback when native restore acknowledges without restoring', async () => {
    const snapshots = new Map([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge } = fakeBridge(snapshots, 'failed-restore');
    await expect(applyLayoutAutofix(preview(), baseOptions({ bridge }))).rejects.toMatchObject({
      result: { applied: false, rollbackVerified: false, transaction: { state: 'failed' } },
    });
    expect(snapshots.get('prim-1')?.property).not.toEqual({ x: 0, y: 0 });
  });

  it('refuses a stale move origin before modifying the native component', async () => {
    const snapshots = new Map([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 1, y: 0 } }],
    ]);
    const { bridge, modifyCalls } = fakeBridge(snapshots);
    await expect(applyLayoutAutofix(preview(), baseOptions({ bridge }))).rejects.toThrow();
    expect(modifyCalls()).toBe(0);
    expect(snapshots.get('prim-1')?.property).toEqual({ x: 1, y: 0 });
  });

  it('refuses the entire plan before writing when a later move has a stale origin', async () => {
    const snapshots = new Map<string, TestSnapshot>([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
      ['prim-2', { primitiveId: 'prim-2', primitiveKind: 'component', property: { x: 1, y: 0 } }],
    ]);
    const initial = structuredClone(snapshots);
    const { bridge, modifyCalls, restoreCalls } = fakeBridge(snapshots);
    const options = baseOptions({ bridge });
    const begin = vi.spyOn(options.transactionManager, 'begin');
    const first = preview().moves[0];
    const plan = preview({ moves: [first, { ...first, id: 'move-2', primitiveId: 'prim-2' }] });

    await expect(applyLayoutAutofix(plan, options)).rejects.toThrow(/changed after preview/);
    expect(begin).not.toHaveBeenCalled();
    expect(modifyCalls()).toBe(0);
    expect(restoreCalls()).toBe(0);
    expect(snapshots).toEqual(initial);
  });

  it('rolls back every applied operation when connectivity drifts after a batch', async () => {
    const snapshots = new Map([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const { bridge, restoreCalls } = fakeBridge(snapshots);

    let readCalls = 0;
    const readConnectivity = async () => {
      readCalls += 1;
      // First 2 calls (the "before" stability read) return a stable hash; every
      // call after the batch applies returns a different-but-mutually-stable hash,
      // simulating an unintended electrical change caused by the cosmetic move.
      return fingerprint(
        readCalls <= 2 || snapshots.get('prim-1')?.property.x === 0 ? 'before' : 'after-changed',
      );
    };

    await expect(
      applyLayoutAutofix(preview(), baseOptions({ bridge, readConnectivity })),
    ).rejects.toMatchObject({
      name: 'LayoutAutofixConnectivityError',
      result: { applied: false, connectivityDiff: { equal: false } },
    });

    expect(restoreCalls()).toBe(1);
    expect(snapshots.get('prim-1')?.property).toEqual({ x: 0, y: 0 });
  });

  it.each([
    {
      label: 'no native movement',
      movedBeforeError: false,
      restoreWorks: true,
      restores: 0,
      recovered: true,
    },
    {
      label: 'native movement before ambiguous error',
      movedBeforeError: true,
      restoreWorks: true,
      restores: 1,
      recovered: true,
    },
    {
      label: 'unrestorable movement before ambiguous error',
      movedBeforeError: true,
      restoreWorks: false,
      restores: 1,
      recovered: false,
    },
  ])(
    'fails closed and reconciles $label without retrying the ambiguous native write',
    async ({ movedBeforeError, restoreWorks, restores, recovered }) => {
      const original: TestSnapshot = {
        primitiveId: 'prim-1',
        primitiveKind: 'component',
        property: { x: 0, y: 0 },
      };
      const snapshots = new Map<string, TestSnapshot>([['prim-1', structuredClone(original)]]);
      let modifyCalls = 0;
      let restoreCalls = 0;
      const bridge: TransactionBridgeCaller = {
        call: async <TParams, TResult>(method: string, params?: TParams): Promise<TResult> => {
          const input = params as Record<string, unknown>;
          if (method === 'schematic.getPrimitiveSnapshot') {
            return structuredClone(snapshots.get(input.primitiveId as string)) as TResult;
          }
          if (method === 'schematic.modifyPrimitive') {
            modifyCalls += 1;
            if (movedBeforeError) {
              snapshots.get('prim-1')!.property = { x: 10, y: 10 };
            }
            throw new Error('NATIVE_MODIFY_RESULT_UNVERIFIED: native outcome uncertain');
          }
          if (method === 'schematic.restorePrimitiveSnapshot') {
            restoreCalls += 1;
            if (restoreWorks) {
              const snapshot = input.snapshot as TestSnapshot;
              snapshots.set(snapshot.primitiveId, structuredClone(snapshot));
            }
            return { success: true } as TResult;
          }
          throw new Error(`unexpected bridge call ${method}`);
        },
      };
      const options = baseOptions({ bridge });
      await expect(applyLayoutAutofix(preview(), options)).rejects.toMatchObject({
        name: 'LayoutAutofixConnectivityError',
        message: expect.stringMatching(/NATIVE_MODIFY_RESULT_UNVERIFIED/),
        result: {
          applied: false,
          rollbackVerified: recovered,
          transaction: { state: recovered ? 'rolled-back' : 'failed' },
        },
      });
      expect(modifyCalls).toBe(1);
      expect(restoreCalls).toBe(restores);
      expect(snapshots.get('prim-1')?.property).toEqual(
        recovered ? original.property : { x: 10, y: 10 },
      );
    },
  );

  it('compensates and rolls back when a bridge write fails mid-batch', async () => {
    const snapshots = new Map([
      ['prim-1', { primitiveId: 'prim-1', primitiveKind: 'component', property: { x: 0, y: 0 } }],
    ]);
    const bridge: TransactionBridgeCaller = {
      call: async <TParams, TResult>(method: string, params?: TParams): Promise<TResult> => {
        const input = params as Record<string, unknown>;
        if (method === 'schematic.getPrimitiveSnapshot') {
          return snapshots.get(input.primitiveId as string) as TResult;
        }
        if (method === 'schematic.modifyPrimitive') {
          throw new Error('bridge write failed');
        }
        if (method === 'schematic.restorePrimitiveSnapshot') {
          const snapshot = input.snapshot as TestSnapshot;
          snapshots.set(snapshot.primitiveId, snapshot);
          return { success: true } as TResult;
        }
        throw new Error(`unexpected bridge call ${method}`);
      },
    };

    await expect(
      applyLayoutAutofix(
        preview(),
        baseOptions({ bridge, readConnectivity: async () => fingerprint('stable') }),
      ),
    ).rejects.toMatchObject({
      name: 'LayoutAutofixConnectivityError',
      result: { applied: false },
    });

    expect(snapshots.get('prim-1')?.property).toEqual({ x: 0, y: 0 });
  });
});
