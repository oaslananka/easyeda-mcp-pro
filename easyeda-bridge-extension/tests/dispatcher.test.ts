import { describe, expect, it, vi } from 'vitest';
import { createDispatcher } from '../src/dispatcher.js';
import type { DispatcherToolkit } from '../src/toolkit.js';

function makeToolkit(edaGlobal: Record<string, unknown>): DispatcherToolkit {
  const wire = edaGlobal.SCH_PrimitiveWire as
    { getAll?: () => Promise<unknown[]>; getAllPrimitiveId?: () => Promise<string[]> } | undefined;
  // Test fixtures supply the second supported native read API automatically;
  // live source still fails closed if that production API is missing.
  const runtime =
    wire?.getAll && !wire.getAllPrimitiveId
      ? {
          ...edaGlobal,
          SCH_PrimitiveWire: {
            ...wire,
            getAllPrimitiveId: async () =>
              ((await wire.getAll?.()) ?? []).map(
                (v: any) => v.getState_PrimitiveId?.() ?? v.primitiveId ?? v.state?.PrimitiveId,
              ),
          },
        }
      : edaGlobal;
  return {
    getEda: () => runtime,
    getEDA: () => undefined,
    getApi: () => undefined,
    getGlobal: () => runtime,
    log: () => {},
    showToast: () => {},
    getBridgeMaxPayloadSize: () => 1_048_576,
    getBridgeVersion: () => '1.0.0',
  };
}

// PCB list routes must bind the requested native project UUID to the focused PCB.
const scopedPcbParams = { projectId: 'verified-project-uuid' };
function makeVerifiedPcbToolkit(native: Record<string, unknown> = {}): DispatcherToolkit {
  return makeToolkit({
    ...native,
    DMT_SelectControl: {
      getCurrentDocumentInfo: async () => ({
        documentType: 3,
        uuid: 'verified-pcb-uuid',
        parentProjectUuid: scopedPcbParams.projectId,
      }),
    },
    DMT_Project: {
      getCurrentProjectInfo: async () => ({ uuid: scopedPcbParams.projectId }),
    },
  });
}

/** Minimal wire primitive exposing the getState_* getters the dispatcher reads. */
function fakeWire(id: string, net: string, line: number[] | number[][]): Record<string, unknown> {
  return {
    getState_PrimitiveType: () => 'Wire',
    getState_PrimitiveId: () => id,
    getState_Line: () => line,
    getState_Net: () => net,
    getState_Color: () => '#000000',
    getState_LineWidth: () => 1,
    getState_LineType: () => 0,
  };
}

/** Minimal component primitive exposing the getState_* getters modifyPrimitive snapshots. */
function fakeComponent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const state: Record<string, unknown> = {
    X: 100,
    Y: 100,
    Rotation: 0,
    Mirror: false,
    AddIntoBom: true,
    AddIntoPcb: true,
    Designator: 'C1',
    Name: 'CAP',
    UniqueId: 'uid1',
    Manufacturer: '',
    ManufacturerId: '',
    Supplier: '',
    SupplierId: '',
    OtherProperty: {},
    ...overrides,
  };
  const obj: Record<string, unknown> = {};
  for (const key of Object.keys(state)) {
    obj[`getState_${key}`] = () => state[key];
  }
  return obj;
}

function fakeSchematicPin(pinNumber: string, x: number, y: number): Record<string, unknown> {
  return {
    getState_PinNumber: () => pinNumber,
    getState_X: () => x,
    getState_Y: () => y,
    getState_OtherProperty: () => ({}),
  };
}

function fakeNoConnectPin(
  primitiveId: string,
  pinNumber: string,
  initial: boolean,
  options: { setter?: boolean; done?: boolean } = { setter: true, done: true },
): Record<string, unknown> & { state: { noConnected: boolean } } {
  const state = { noConnected: initial };
  const pin: Record<string, unknown> & { state: { noConnected: boolean } } = {
    state,
    getState_PrimitiveId: () => primitiveId,
    getState_PinNumber: () => pinNumber,
    getState_PinName: () => `PIN_${pinNumber}`,
    getState_NoConnected: () => state.noConnected,
  };
  if (options.setter !== false) {
    pin.setState_NoConnected = (value: boolean) => {
      state.noConnected = value;
      return pin;
    };
  }
  if (options.done !== false) pin.done = vi.fn(async () => pin);
  return pin;
}

function fakeSchematicPart(
  designator: string,
  pins: Array<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    getState_Designator: () => designator,
    getState_ComponentType: () => 'part',
    getAllPins: async () => pins,
  };
}

describe('createDispatcher', () => {
  it('keeps legacy project.open safe when current project cannot be verified', async () => {
    const openProject = vi.fn(async () => true);
    const saveAll = vi.fn(async () => 'saved');
    const getManufactureData = vi.fn(async (params: unknown) => ({ exported: params }));
    const dispatcher = createDispatcher(
      makeToolkit({
        dmt_Project: { openProject },
        dmt_Workspace: { saveAll },
        PCB_ManufactureData: { getManufactureData },
      }),
    );
    const exportParams = { projectId: 'project-1', format: 'zip' };

    await expect(
      dispatcher.dispatch('project.open', { projectId: 'project-1', confirmWrite: true }),
    ).rejects.toThrow('No EasyEDA API implementation found for dmt_Project.getCurrentProjectInfo');
    await expect(
      dispatcher.dispatch('project.save', { projectId: 'project-1' }),
    ).resolves.toMatchObject({
      success: false,
      status: 'confirm_write_required',
    });
    await expect(dispatcher.dispatch('project.export', exportParams)).resolves.toEqual({
      exported: exportParams,
    });

    expect(openProject).not.toHaveBeenCalled();
    expect(saveAll).not.toHaveBeenCalled();
    expect(getManufactureData).toHaveBeenCalledWith(exportParams);
  });

  it('delegates every binary export method through the extracted domain', async () => {
    const getGerberFile = vi.fn(async (params: unknown) => ({ kind: 'gerbers', params }));
    const getDsnFile = vi.fn(async (fileName: unknown) => ({ kind: 'dsn', fileName }));
    const getPickAndPlaceFile = vi.fn(async (params: unknown) => ({ kind: 'pick-place', params }));
    const getPdfFile = vi.fn(async (params: unknown) => ({ kind: 'pdf', params }));
    const getNetlist = vi.fn(async (fileName: unknown, format: unknown) => ({
      kind: 'netlist',
      fileName,
      format,
    }));
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Project: { getCurrentProjectInfo: async () => ({ uuid: 'project-1' }) },
        DMT_SelectControl: {
          getCurrentDocumentInfo: async () => ({
            documentType: 3,
            uuid: 'pcb-1',
            parentProjectUuid: 'project-1',
          }),
        },
        PCB_ManufactureData: {
          getNetlistFile: getNetlist,
          getGerberFile,
          getDsnFile,
          getPickAndPlaceFile,
          getPdfFile,
        },
      }),
    );

    await expect(
      dispatcher.dispatch('board.exportGerbers', { projectId: 'project-1', layers: 'all' }),
    ).resolves.toEqual({
      kind: 'gerbers',
      params: 'project-1',
    });
    await expect(
      dispatcher.dispatch('pcb.exportRouteContext', { fileName: 'board.dsn' }),
    ).resolves.toEqual({ kind: 'dsn', fileName: 'board.dsn' });
    await expect(
      dispatcher.dispatch('export.pickPlace', { projectId: 'project-1', format: 'csv' }),
    ).resolves.toEqual({
      kind: 'pick-place',
      params: 'project-1',
    });
    await expect(dispatcher.dispatch('export.pdf', { what: 'board' })).resolves.toEqual({
      kind: 'pdf',
      params: undefined,
    });
    await expect(
      dispatcher.dispatch('export.netlist', { projectId: 'project-1', format: 'pads' }),
    ).resolves.toEqual({
      kind: 'netlist',
      fileName: 'project-1-netlist',
      format: 'PADS',
    });

    expect(getGerberFile).toHaveBeenCalledWith('project-1');
    expect(getDsnFile).toHaveBeenCalledWith('board.dsn');
    expect(getPickAndPlaceFile).toHaveBeenCalledWith('project-1', 'csv');
    expect(getPdfFile).toHaveBeenCalledWith(undefined, undefined);
    expect(getNetlist).toHaveBeenCalledWith('project-1-netlist', 'PADS');
  });

  describe('native netlist export project identity', () => {
    it.each([1, 3])(
      'refuses an unrelated project before native netlist generation (type %i)',
      async (documentType) => {
        const getNetlistFile = vi.fn(async () => 'foreign-file');
        const dispatcher = createDispatcher(
          makeToolkit({
            DMT_Project: { getCurrentProjectInfo: async () => ({ uuid: 'active-project' }) },
            DMT_SelectControl: {
              getCurrentDocumentInfo: async () => ({
                documentType,
                uuid: 'active-document',
                parentProjectUuid: 'active-project',
              }),
            },
            SCH_ManufactureData: { getNetlistFile },
            PCB_ManufactureData: { getNetlistFile },
          }),
        );
        await expect(
          dispatcher.dispatch('export.netlist', { projectId: 'wrong-project', format: 'pads' }),
        ).rejects.toMatchObject({ code: 'PROJECT_INACTIVE' });
        expect(getNetlistFile).not.toHaveBeenCalled();
      },
    );

    it.each([
      { uuid: 'active-document', parentProjectUuid: 'different-project' },
      { parentProjectUuid: 'active-project' },
    ])('refuses missing or foreign native document identity: %j', async (identity) => {
      const getNetlistFile = vi.fn(async () => 'foreign-file');
      const dispatcher = createDispatcher(
        makeToolkit({
          DMT_Project: { getCurrentProjectInfo: async () => ({ uuid: 'active-project' }) },
          DMT_SelectControl: {
            getCurrentDocumentInfo: async () => ({ documentType: 1, ...identity }),
          },
          SCH_ManufactureData: { getNetlistFile },
        }),
      );
      await expect(
        dispatcher.dispatch('export.netlist', { projectId: 'active-project', format: 'pads' }),
      ).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
      expect(getNetlistFile).not.toHaveBeenCalled();
    });

    it.each([1, 3])(
      'discards the netlist if native document identity changes during export (type %i)',
      async (documentType) => {
        let uuid = 'initial-document';
        const getNetlistFile = vi.fn(async () => {
          uuid = 'different-document';
          return 'stale-file';
        });
        const dispatcher = createDispatcher(
          makeToolkit({
            DMT_Project: { getCurrentProjectInfo: async () => ({ uuid: 'active-project' }) },
            DMT_SelectControl: {
              getCurrentDocumentInfo: async () => ({
                documentType,
                uuid,
                parentProjectUuid: 'active-project',
              }),
            },
            SCH_ManufactureData: { getNetlistFile },
            PCB_ManufactureData: { getNetlistFile },
          }),
        );
        await expect(
          dispatcher.dispatch('export.netlist', { projectId: 'active-project', format: 'pads' }),
        ).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
        expect(getNetlistFile).toHaveBeenCalledOnce();
      },
    );
  });

  it('returns a dispatcher with a sorted, non-empty method list and a build id', () => {
    const dispatcher = createDispatcher(makeToolkit({}));
    expect(dispatcher.methodList.length).toBeGreaterThan(40);
    expect(dispatcher.methodList).toEqual([...dispatcher.methodList].sort());
    expect(dispatcher.buildId).toBeTruthy();
    expect(dispatcher.methodList).toContain('schematic.addWire');
    expect(dispatcher.methodList).toContain('schematic.getPrimitiveSnapshot');
    expect(dispatcher.methodList).toContain('schematic.restorePrimitiveSnapshot');
    expect(dispatcher.methodList).toContain('pcb.rebuildCopper');
    expect(dispatcher.methodList).toContain('system.inspectWires');
  });

  it('reads and sets native component-pin no-connect state with verification', async () => {
    const pin = fakeNoConnectPin('pin-1', '7', false);
    const getAllPinsByPrimitiveId = vi.fn(async () => [pin]);
    const dispatcher = createDispatcher(
      makeToolkit({ SCH_PrimitiveComponent: { getAllPinsByPrimitiveId } }),
    );

    await expect(
      dispatcher.dispatch('schematic.getPinNoConnect', {
        primitiveId: 'comp-1',
        pinNumber: '7',
      }),
    ).resolves.toMatchObject({
      componentPrimitiveId: 'comp-1',
      pinPrimitiveId: 'pin-1',
      pinNumber: '7',
      noConnected: false,
    });

    await expect(
      dispatcher.dispatch('schematic.setPinNoConnect', {
        primitiveId: 'comp-1',
        pinNumber: '7',
        noConnected: true,
      }),
    ).resolves.toMatchObject({
      previousNoConnected: false,
      noConnected: true,
      changed: true,
      verified: true,
    });
    expect(pin.setState_NoConnected).toBeTypeOf('function');
    expect(pin.done).toHaveBeenCalledOnce();
  });

  it('falls back to SCH_PrimitivePin.modify for native no-connect writes', async () => {
    const pin = fakeNoConnectPin('pin-2', '8', false, { setter: false, done: false });
    const modify = vi.fn(async (_target: unknown, property: { noConnected: boolean }) => {
      pin.state.noConnected = property.noConnected;
      return pin;
    });
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAllPinsByPrimitiveId: async () => [pin] },
        SCH_PrimitivePin: { modify },
      }),
    );

    await expect(
      dispatcher.dispatch('schematic.setPinNoConnect', {
        primitiveId: 'comp-2',
        pinNumber: '8',
        noConnected: true,
      }),
    ).resolves.toMatchObject({ noConnected: true, verified: true });
    expect(modify).toHaveBeenCalledWith(pin, { noConnected: true });
  });

  it('rejects missing and ambiguous pin matches before mutation', async () => {
    const modify = vi.fn();
    const missing = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAllPinsByPrimitiveId: async () => [] },
        SCH_PrimitivePin: { modify },
      }),
    );
    await expect(
      missing.dispatch('schematic.setPinNoConnect', {
        primitiveId: 'comp-3',
        pinNumber: '9',
        noConnected: true,
      }),
    ).rejects.toMatchObject({ code: 'PIN_NOT_FOUND' });

    const ambiguous = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: {
          getAllPinsByPrimitiveId: async () => [
            fakeNoConnectPin('pin-a', '9', false),
            fakeNoConnectPin('pin-b', '9', false),
          ],
        },
        SCH_PrimitivePin: { modify },
      }),
    );
    await expect(
      ambiguous.dispatch('schematic.setPinNoConnect', {
        primitiveId: 'comp-3',
        pinNumber: '9',
        noConnected: true,
      }),
    ).rejects.toMatchObject({ code: 'PIN_AMBIGUOUS' });
    expect(modify).not.toHaveBeenCalled();
  });

  it('does not stringify object-valued native pin identifiers or names', async () => {
    const malformedPinNumber = {
      getState_PrimitiveId: () => 'pin-object-number',
      getState_PinNumber: () => ({ unexpected: true }),
      getState_PinName: () => 'PIN',
      getState_NoConnected: () => false,
    };
    const numberDispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAllPinsByPrimitiveId: async () => [malformedPinNumber] },
      }),
    );
    await expect(
      numberDispatcher.dispatch('schematic.getPinNoConnect', {
        primitiveId: 'comp-object-number',
        pinNumber: '[object Object]',
      }),
    ).rejects.toMatchObject({ code: 'PIN_NOT_FOUND' });

    const malformedPinId = {
      getState_PrimitiveId: () => ({ unexpected: true }),
      getState_PinNumber: () => '11',
      getState_PinName: () => ({ unexpected: true }),
      getState_NoConnected: () => false,
    };
    const idDispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAllPinsByPrimitiveId: async () => [malformedPinId] },
      }),
    );
    await expect(
      idDispatcher.dispatch('schematic.getPinNoConnect', {
        primitiveId: 'comp-object-id',
        pinNumber: '11',
      }),
    ).rejects.toMatchObject({ code: 'PIN_PRIMITIVE_ID_UNAVAILABLE' });

    const malformedName = {
      getState_PrimitiveId: () => 'pin-object-name',
      getState_PinNumber: () => '12',
      getState_PinName: () => ({ unexpected: true }),
      getState_NoConnected: () => false,
    };
    const nameDispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAllPinsByPrimitiveId: async () => [malformedName] },
      }),
    );
    await expect(
      nameDispatcher.dispatch('schematic.getPinNoConnect', {
        primitiveId: 'comp-object-name',
        pinNumber: '12',
      }),
    ).resolves.toMatchObject({ pinName: '' });
  });

  it('rejects unverified native no-connect writes', async () => {
    const pin = fakeNoConnectPin('pin-4', '10', false, { setter: false, done: false });
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAllPinsByPrimitiveId: async () => [pin] },
        SCH_PrimitivePin: { modify: vi.fn(async () => pin) },
      }),
    );

    await expect(
      dispatcher.dispatch('schematic.setPinNoConnect', {
        primitiveId: 'comp-4',
        pinNumber: '10',
        noConnected: true,
      }),
    ).rejects.toMatchObject({ code: 'PIN_NO_CONNECT_VERIFY_FAILED' });
  });

  it('rejects unknown methods with METHOD_NOT_ALLOWED', async () => {
    const dispatcher = createDispatcher(makeToolkit({}));
    await expect(dispatcher.dispatch('nope.nothing')).rejects.toMatchObject({
      code: 'METHOD_NOT_ALLOWED',
    });
  });

  it('resolves EasyEDA classes through the toolkit, not bare globals', async () => {
    const getAll = vi.fn(async () => [fakeWire('w1', 'NET_A', [0, 0, 10, 0])]);
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveWire: { getAll } }));
    const result = (await dispatcher.dispatch('system.inspectWires', {})) as {
      total: number;
      samples: Array<Record<string, unknown>>;
    };
    expect(getAll).toHaveBeenCalled();
    expect(result.total).toBe(1);
    expect(result.samples[0].net).toBe('NET_A');
  });

  it.each([
    'system.inspectWires',
    'schematic.listNets',
    'schematic.listComponents',
    'schematic.getSheetInfo',
  ])(
    'rejects %s for a requested project when the active native context is missing',
    async (method) => {
      const getAll = vi.fn(async () => []);
      const dispatcher = createDispatcher(
        makeToolkit({
          DMT_Project: { getCurrentProjectInfo: async () => undefined },
          DMT_SelectControl: { getCurrentDocumentInfo: async () => undefined },
          SCH_PrimitiveWire: { getAll },
          SCH_PrimitiveComponent: { getAll },
        }),
      );
      await expect(
        dispatcher.dispatch(method, { projectId: 'intended', scope: 'focused' }),
      ).rejects.toMatchObject({ code: 'PROJECT_INACTIVE' });
      expect(getAll).not.toHaveBeenCalled();
    },
  );

  it('rejects a focused wire read if the selected schematic changes during enumeration', async () => {
    let page = 'first';
    const getAll = vi.fn(async () => {
      page = 'second';
      return [];
    });
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Project: { getCurrentProjectInfo: async () => ({ uuid: 'intended' }) },
        DMT_SelectControl: {
          getCurrentDocumentInfo: async () => ({
            uuid: page,
            parentProjectUuid: 'intended',
            documentType: 1,
          }),
        },
        SCH_PrimitiveWire: { getAll },
      }),
    );
    await expect(
      dispatcher.dispatch('system.inspectWires', { projectId: 'intended', scope: 'focused' }),
    ).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
  });

  it('refuses addWire when a point collides with a wire on a different net', async () => {
    const create = vi.fn();
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          getAll: async () => [fakeWire('w1', 'NET_B', [10, 20, 30, 20])],
          create,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.addWire', {
        netName: 'NET_A',
        points: [
          { x: 10, y: 20 },
          { x: 10, y: 40 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'NET_COLLISION' });
    expect(create).not.toHaveBeenCalled();
  });

  it('allows addWire on the same net and flattens points for create()', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'w2' }));
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          getAll: async () => [fakeWire('w1', 'NET_A', [10, 20, 30, 20])],
          create,
        },
      }),
    );
    await dispatcher.dispatch('schematic.addWire', {
      netName: 'NET_A',
      points: [
        { x: 10, y: 20 },
        { x: 10, y: 40 },
      ],
    });
    expect(create).toHaveBeenCalledWith(
      [10, 20, 10, 40],
      undefined,
      undefined,
      undefined,
      undefined,
    );
  });

  it('suppresses duplicate net names when addWire lands on a same-net flag', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'w3' }));
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: { getAll: async () => [], create },
        SCH_PrimitiveComponent: { getAll: async () => [fakeNetFlag('NET_VCC', 500, 500)] },
      }),
    );
    await dispatcher.dispatch('schematic.addWire', {
      netName: 'NET_VCC',
      points: [
        { x: 500, y: 500 },
        { x: 500, y: 550 },
      ],
    });
    expect(create).toHaveBeenCalledWith(
      [500, 500, 500, 550],
      undefined,
      undefined,
      undefined,
      undefined,
    );
  });

  it('keeps the net name for a disconnected new named wire seed', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'w4' }));
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: { getAll: async () => [], create },
        SCH_PrimitiveComponent: { getAll: async () => [] },
      }),
    );
    await dispatcher.dispatch('schematic.addWire', {
      netName: 'NET_NEW',
      points: [
        { x: 700, y: 700 },
        { x: 700, y: 760 },
      ],
    });
    expect(create).toHaveBeenCalledWith(
      [700, 700, 700, 760],
      'NET_NEW',
      undefined,
      undefined,
      undefined,
    );
  });

  it('returns a requested net detail within the bounded scan path', async () => {
    const pin = {
      getState_PinNumber: () => '1',
      getState_X: () => 100,
      getState_Y: () => 200,
      getState_OtherProperty: () => ({ net: 'VBUS' }),
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: {
          getAll: async () => [fakeSchematicPart('U1', [pin])],
        },
      }),
    );

    await expect(
      dispatcher.dispatch('schematic.getNetDetail', {
        netName: 'VBUS',
        operationTimeoutMs: 1_000,
      }),
    ).resolves.toEqual({
      netName: 'VBUS',
      nodes: [{ component: 'U1', pin: '1' }],
    });
  });

  it('bounds schematic.getNetDetail when a native component pin read never settles', async () => {
    const stalledPart = {
      getState_Designator: () => 'U1',
      getState_ComponentType: () => 'part',
      getAllPins: () => new Promise<never>(() => {}),
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [stalledPart] },
      }),
    );

    const outcome = await Promise.race([
      dispatcher
        .dispatch('schematic.getNetDetail', { netName: 'VBUS', operationTimeoutMs: 20 })
        .then((value) => ({ kind: 'resolved' as const, value }))
        .catch((error: unknown) => ({ kind: 'rejected' as const, error })),
      new Promise<{ kind: 'outer-timeout' }>((resolve) =>
        setTimeout(() => resolve({ kind: 'outer-timeout' }), 100),
      ),
    ]);

    expect(outcome).toMatchObject({
      kind: 'rejected',
      error: {
        code: 'NET_DETAIL_TIMEOUT',
        data: {
          stage: 'component_pin_read',
          component: 'U1',
          netName: 'VBUS',
        },
      },
    });
  });

  it('bounds schematic.getNetDetail when the physical wire inventory never settles', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [] },
        SCH_PrimitiveWire: { getAll: () => new Promise<never>(() => {}) },
      }),
    );

    const outcome = await Promise.race([
      dispatcher
        .dispatch('schematic.getNetDetail', { netName: 'VBUS', operationTimeoutMs: 20 })
        .then((value) => ({ kind: 'resolved' as const, value }))
        .catch((error: unknown) => ({ kind: 'rejected' as const, error })),
      new Promise<{ kind: 'outer-timeout' }>((resolve) =>
        setTimeout(() => resolve({ kind: 'outer-timeout' }), 100),
      ),
    ]);

    expect(outcome).toMatchObject({
      kind: 'rejected',
      error: {
        code: 'NET_DETAIL_TIMEOUT',
        data: { stage: 'wire_read', netName: 'VBUS' },
      },
    });
  });

  it('schematic.listNets reports pins joined only by an unnamed wire', async () => {
    const u1 = fakeSchematicPart('U1', [fakeSchematicPin('XL1', 100, 200)]);
    const x1 = fakeSchematicPart('X1', [fakeSchematicPin('1', 300, 200)]);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [u1, x1] },
        SCH_PrimitiveWire: { getAll: async () => [fakeWire('w1', '', [100, 200, 300, 200])] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      {
        netName: 'N$1',
        nodes: [
          {
            component: 'U1',
            pin: 'XL1',
            x: 100,
            y: 200,
            source: 'coordinate-fallback',
          },
          {
            component: 'X1',
            pin: '1',
            x: 300,
            y: 200,
            source: 'coordinate-fallback',
          },
        ],
      },
    ]);
  });

  it('schematic.listNets reports a pin sitting on a wire segment end point', async () => {
    const u1 = fakeSchematicPart('U1', [fakeSchematicPin('XL1', 100, 200)]);
    const x1 = fakeSchematicPart('X1', [fakeSchematicPin('1', 300, 400)]);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [u1, x1] },
        SCH_PrimitiveWire: {
          getAll: async () => [
            fakeWire('w1', '', [
              [100, 200, 300, 200],
              [300, 200, 300, 400],
            ]),
          ],
        },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      {
        netName: 'N$1',
        nodes: [
          {
            component: 'U1',
            pin: 'XL1',
            x: 100,
            y: 200,
            source: 'coordinate-fallback',
          },
          {
            component: 'X1',
            pin: '1',
            x: 300,
            y: 400,
            source: 'coordinate-fallback',
          },
        ],
      },
    ]);
  });

  // Live-verified (2026-07-07): a generic net label (SCH_PrimitiveAttribute.
  // createNetLabel) is cosmetic and never appears here, but a power/ground
  // flag (SCH_PrimitiveComponent.createNetFlag) is a real componentType
  // 'netflag' instance with its own net/x/y — a wire landing on its
  // coordinate shorts nets exactly like landing on a foreign wire does, and
  // the wire-only check above never sees it (no wire object at that point).
  function fakeNetFlag(net: string, x: number, y: number): Record<string, unknown> {
    return {
      getState_ComponentType: () => 'netflag',
      getState_Net: () => net,
      getState_X: () => x,
      getState_Y: () => y,
    };
  }

  it.each([null, undefined, { items: [] }])(
    'schematic.listNets rejects malformed focused-page component inventory %s',
    async (value) => {
      const getAllWires = vi.fn(async () => []);
      const getAllNets = vi.fn(async () => [{ netName: 'STALE_NET' }]);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveComponent: { getAll: async () => value },
          SCH_PrimitiveWire: { getAll: getAllWires },
          SCH_Net: { getAllNets },
        }),
      );

      await expect(dispatcher.dispatch('schematic.listNets', {})).rejects.toThrow(
        'SCH_PrimitiveComponent.getAll returned a non-array collection',
      );
      expect(getAllWires).not.toHaveBeenCalled();
      expect(getAllNets).not.toHaveBeenCalled();
    },
  );

  it('schematic.listNets drops a zero-node name seen only in the native net catalog', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [] },
        SCH_PrimitiveWire: { getAll: async () => [] },
        SCH_Net: { getAllNets: async () => [{ netName: 'STALE_NET' }] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([]);
  });

  it('schematic.listNets keeps catalog-only names when physical wire inventory is unavailable', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [] },
        SCH_Net: { getAllNets: async () => [{ netName: 'UNVERIFIED_NET' }] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      { netName: 'UNVERIFIED_NET', nodes: [] },
    ]);
  });

  it('schematic.listNets falls back to the native catalog when wire inventory read throws', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [] },
        SCH_PrimitiveWire: {
          getAll: async () => {
            throw new Error('wire inventory unavailable');
          },
        },
        SCH_Net: { getAllNets: async () => [{ netName: 'UNVERIFIED_NET' }] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      { netName: 'UNVERIFIED_NET', nodes: [] },
    ]);
  });

  it('schematic.listNets keeps catalog-only names when wire inventory is malformed', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [] },
        SCH_PrimitiveWire: { getAll: async () => null },
        SCH_Net: { getAllNets: async () => [{ netName: 'UNVERIFIED_NET' }] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      { netName: 'UNVERIFIED_NET', nodes: [] },
    ]);
  });

  // Live (EasyEDA Pro 3.2.209, 2026-11-02): with a second schematic of the
  // project open, getAll(undefined, true) returns its net flags too; one of
  // them sitting on a wire end of the focused page put that pin on its net.
  it('schematic.listNets reads only the focused page, not net flags of other loaded schematics', async () => {
    const u4 = fakeSchematicPart('U4', [fakeSchematicPin('11', 595, 1155)]);
    const foreignFlag = fakeNetFlag('V_LED', 605, 1155);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: {
          getAll: async (_type?: string, allSchematicPages?: boolean) =>
            allSchematicPages ? [u4, foreignFlag] : [u4],
        },
        SCH_PrimitiveWire: {
          getAll: async () => [fakeWire('w1', 'U4_OUT6', [605, 1155, 595, 1155])],
        },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      {
        netName: 'U4_OUT6',
        nodes: [{ component: 'U4', pin: '11', x: 595, y: 1155, source: 'coordinate-fallback' }],
      },
    ]);
  });

  it('schematic.listNets retains a zero-node named wire that exists on the page', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [] },
        SCH_PrimitiveWire: {
          getAll: async () => [fakeWire('w-floating', 'FLOATING_REAL', [100, 200, 300, 200])],
        },
        SCH_Net: { getAllNets: async () => [{ netName: 'FLOATING_REAL' }] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      { netName: 'FLOATING_REAL', nodes: [] },
    ]);
  });

  it('schematic.listNets retains a zero-node netflag even when there are no wires', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [fakeNetFlag('FLAG_ONLY', 100, 200)] },
        SCH_PrimitiveWire: { getAll: async () => [] },
        SCH_Net: { getAllNets: async () => [{ netName: 'FLAG_ONLY' }] },
      }),
    );

    await expect(dispatcher.dispatch('schematic.listNets', {})).resolves.toEqual([
      { netName: 'FLAG_ONLY', nodes: [] },
    ]);
  });

  it('schematic.listNets uses a connected net port name instead of an anonymous name', async () => {
    const u1 = fakeSchematicPart('U1', [fakeSchematicPin('XL1', 100, 200)]);
    const x1 = fakeSchematicPart('X1', [fakeSchematicPin('1', 300, 200)]);
    const port = {
      getState_ComponentType: () => 'netport',
      getState_Net: () => 'XL1',
      getState_X: () => 100,
      getState_Y: () => 200,
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [u1, x1, port] },
        SCH_PrimitiveWire: { getAll: async () => [fakeWire('w1', '', [100, 200, 300, 200])] },
      }),
    );

    const result = (await dispatcher.dispatch('schematic.listNets', {})) as Array<{
      netName: string;
      nodes: Array<{ component: string; pin: string }>;
    }>;
    expect(result).toEqual([
      {
        netName: 'XL1',
        nodes: [
          expect.objectContaining({ component: 'U1', pin: 'XL1' }),
          expect.objectContaining({ component: 'X1', pin: '1' }),
        ],
      },
    ]);
  });

  it('refuses addWire when a point collides with a foreign net flag', async () => {
    const create = vi.fn();
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: { getAll: async () => [] },
        SCH_PrimitiveComponent: { getAll: async () => [fakeNetFlag('NET_GND', 400, 400)] },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.addWire', {
        netName: 'NET_E',
        points: [
          { x: 400, y: 400 },
          { x: 400, y: 450 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'NET_COLLISION' });
    expect(create).not.toHaveBeenCalled();
  });

  it('allows addWire landing on a net flag that shares the same net', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'w3' }));
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: { getAll: async () => [], create },
        SCH_PrimitiveComponent: { getAll: async () => [fakeNetFlag('NET_VCC', 500, 500)] },
      }),
    );
    await dispatcher.dispatch('schematic.addWire', {
      netName: 'NET_VCC',
      points: [
        { x: 500, y: 500 },
        { x: 500, y: 550 },
      ],
    });
    expect(create).toHaveBeenCalled();
  });

  it('schematic.getSheetInfo recovers the focused page through DMT_SelectControl', async () => {
    const focusedPage = {
      itemType: 3,
      uuid: 'page-1',
      name: 'Sheet 1',
      parentSchematicUuid: 'sch-1',
      showTitleBlock: true,
      titleBlockData: {},
    };
    const getSchematicPageInfo = vi.fn(async (uuid: string) =>
      uuid === 'page-1' ? focusedPage : undefined,
    );
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_SelectControl: {
          getCurrentDocumentInfo: async () => ({
            documentType: 3,
            uuid: 'page-1',
            tabId: 'tab-1',
            parentProjectUuid: 'project-1',
          }),
        },
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => null,
          getCurrentSchematicAllSchematicPagesInfo: async () => [],
          getCurrentSchematicInfo: async () => ({
            uuid: 'sch-1',
            name: 'Main',
            page: [focusedPage],
            parentProjectUuid: 'project-1',
          }),
          getSchematicPageInfo,
        },
      }),
    );

    await expect(dispatcher.dispatch('schematic.getSheetInfo', {})).resolves.toMatchObject({
      currentPage: focusedPage,
      pages: [focusedPage],
      source: 'focused_document',
      focusedDocument: { uuid: 'page-1', tabId: 'tab-1' },
      diagnostics: {
        currentPageAvailable: true,
        pageListAvailable: true,
      },
    });
    expect(getSchematicPageInfo).toHaveBeenCalledWith('page-1');
  });

  it('delegates schematic primitive bounds through the extracted inspection domain', async () => {
    const getPrimitivesBBox = vi.fn(async (ids: string[]) =>
      ids.length === 1
        ? { minX: 1, maxX: 2, minY: 3, maxY: 4 }
        : { minX: 1, maxX: 6, minY: 3, maxY: 8 },
    );
    const dispatcher = createDispatcher(makeToolkit({ SCH_Primitive: { getPrimitivesBBox } }));

    await expect(
      dispatcher.dispatch('schematic.primitiveBounds', { primitiveIds: ['p1', 'p2'] }),
    ).resolves.toEqual({
      items: [
        { primitiveId: 'p1', bounds: { minX: 1, maxX: 2, minY: 3, maxY: 4 } },
        { primitiveId: 'p2', bounds: { minX: 1, maxX: 2, minY: 3, maxY: 4 } },
      ],
      combined: { minX: 1, maxX: 6, minY: 3, maxY: 8 },
    });
  });

  it('schematic.getSheetInfo rejects an empty focused-sheet response with diagnostics', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_SelectControl: { getCurrentDocumentInfo: async () => undefined },
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => null,
          getCurrentSchematicAllSchematicPagesInfo: async () => [],
          getCurrentSchematicInfo: async () => undefined,
        },
      }),
    );

    await expect(dispatcher.dispatch('schematic.getSheetInfo', {})).rejects.toMatchObject({
      code: 'SHEET_INFO_UNAVAILABLE',
      data: {
        stage: 'focused_sheet_resolution',
        currentPageAvailable: false,
        pageListAvailable: false,
      },
    });
  });

  // DATA-LOSS INCIDENT (2026-07-07, live-reproduced on a real project): the
  // first implementation round-tripped the FULL getCurrentSchematicPageInfo()
  // snapshot back through modifySchematicPageTitleBlock. That silently wiped
  // Symbol/Border/Title Block/showTitleBlock and left EasyEDA Pro's own Log
  // panel reporting "Found abnormal data, The Symbol/Device property ... is
  // incorrect" for the title block's internal element. Root cause: several
  // snapshot fields (Symbol, Device, Name, Description, Border, Width,
  // Height, Region*, Blade Width, Color, Title Block Position, Title Block,
  // all "@"-prefixed fields, ID) are read-only through this RPC — writing
  // them individually either no-ops silently (Symbol) or throws a native
  // TypeError (Border) — and including them in a full round-trip corrupts
  // the record server-side. Fix: never round-trip the snapshot; complete
  // ONLY requested safe fields, and reject any field outside a
  // confirmed-safe allowlist before it ever reaches the native call.
  it('schematic.setTitleBlock sends only the caller-supplied fields, never a snapshot round-trip', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const getCurrentSchematicPageInfo = vi.fn(async () => ({
      showTitleBlock: true,
      titleBlockData: {
        Company: { showTitle: false, showValue: false, value: 'EasyEDA.com' },
        Version: { showTitle: false, showValue: false, value: 'V1.0' },
        Symbol: { showTitle: false, showValue: false, value: 'Drawing-Symbol_A4' },
        Border: { showTitle: null, showValue: null, value: '1' },
        ID: {},
      },
    }));
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: { getCurrentSchematicPageInfo, modifySchematicPageTitleBlock },
      }),
    );
    const result = await dispatcher.dispatch('schematic.setTitleBlock', {
      fields: { Company: { value: 'ACME', showValue: true } },
    });
    expect(modifySchematicPageTitleBlock).toHaveBeenCalledWith(true, {
      Company: { value: 'ACME', showTitle: false, showValue: true },
    });
    expect(result).toEqual({ success: true });
  });

  it('schematic.setTitleBlock preserves omitted native flags and whole-block visibility', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({
            showTitleBlock: false,
            titleBlockData: {
              Reviewed: { showTitle: false, showValue: true, value: '' },
              Symbol: { showTitle: false, showValue: false, value: 'Drawing-Symbol_A4' },
            },
          }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    await dispatcher.dispatch('schematic.setTitleBlock', {
      fields: { Reviewed: { value: 'QA' } },
    });
    expect(modifySchematicPageTitleBlock).toHaveBeenCalledWith(false, {
      Reviewed: { value: 'QA', showTitle: false, showValue: true },
    });
  });

  it('schematic.setTitleBlock preserves the current value for a visibility-only patch', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({
            showTitleBlock: true,
            titleBlockData: { Reviewed: { showTitle: false, showValue: true, value: 'Original' } },
          }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    await dispatcher.dispatch('schematic.setTitleBlock', {
      fields: { Reviewed: { showValue: false } },
    });
    expect(modifySchematicPageTitleBlock).toHaveBeenCalledWith(true, {
      Reviewed: { value: 'Original', showTitle: false, showValue: false },
    });
  });

  it('schematic.setTitleBlock refuses missing native field evidence before any write', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({
            showTitleBlock: true,
            titleBlockData: { Reviewed: { showTitle: null, showValue: true, value: '' } },
          }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', { fields: { Reviewed: { value: 'QA' } } }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(modifySchematicPageTitleBlock).not.toHaveBeenCalled();
  });

  it('schematic.setTitleBlock refuses unknown whole-block visibility before writing', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({ titleBlockData: {} }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', { fields: {} }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(modifySchematicPageTitleBlock).not.toHaveBeenCalled();
  });

  it('schematic.setTitleBlock accepts explicit complete fields without inferring missing state', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({ showTitleBlock: true }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    const fields = { Version: { showTitle: true, showValue: false, value: 2 } };
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', { fields, showTitleBlock: false }),
    ).resolves.toEqual({ success: true });
    expect(modifySchematicPageTitleBlock).toHaveBeenCalledWith(false, fields);
  });

  it('schematic.setTitleBlock rejects missing current values and malformed visibility', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({
            showTitleBlock: true,
            titleBlockData: { Reviewed: { showTitle: false, showValue: true } },
          }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', {
        fields: { Reviewed: { showValue: false } },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', {
        fields: { Reviewed: { showValue: 'yes', value: 'QA' } },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(modifySchematicPageTitleBlock).not.toHaveBeenCalled();
  });

  it('schematic.setTitleBlock rejects fields outside the confirmed-safe allowlist', async () => {
    const modifySchematicPageTitleBlock = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: {
          getCurrentSchematicPageInfo: async () => ({ showTitleBlock: true, titleBlockData: {} }),
          modifySchematicPageTitleBlock,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', {
        fields: { Border: { value: '1' } },
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(modifySchematicPageTitleBlock).not.toHaveBeenCalled();
  });

  it('schematic.setTitleBlock refuses when the schematic tab is not focused', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({ DMT_Schematic: { getCurrentSchematicPageInfo: async () => null } }),
    );
    await expect(
      dispatcher.dispatch('schematic.setTitleBlock', { fields: {} }),
    ).rejects.toMatchObject({ code: 'SCHEMATIC_NOT_FOCUSED' });
  });

  // Live-verified (2026-07-07): PCB_PrimitiveComponent.create() never
  // resolves, but component placement isn't actually blocked — the real
  // mechanism is schematic (addIntoPcb) -> SCH_Document.importChanges()
  // (called with the schematic document focused) -> pcb.listComponents.
  it('schematic.syncToPcb calls SCH_Document.importChanges when the schematic is focused', async () => {
    const importChanges = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: { getCurrentSchematicInfo: async () => ({ uuid: 'sch-1' }) },
        SCH_Document: { importChanges },
      }),
    );
    const result = await dispatcher.dispatch('schematic.syncToPcb', {});
    expect(importChanges).toHaveBeenCalled();
    expect(result).toEqual({ synced: true });
  });

  it.each([undefined, false, null])(
    'schematic.syncToPcb does not report a request for native result %s',
    async (nativeResult) => {
      const importChanges = vi.fn(async () => nativeResult);
      const dispatcher = createDispatcher(
        makeToolkit({
          DMT_Schematic: { getCurrentSchematicInfo: async () => ({ uuid: 'sch-1' }) },
          SCH_Document: { importChanges },
        }),
      );
      const result = await dispatcher.dispatch('schematic.syncToPcb', {});
      expect(importChanges).toHaveBeenCalledOnce();
      expect(result).toEqual({ synced: false });
    },
  );

  it('schematic.syncToPcb refuses when the schematic tab is not focused', async () => {
    const importChanges = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Schematic: { getCurrentSchematicInfo: async () => null },
        SCH_Document: { importChanges },
      }),
    );
    await expect(dispatcher.dispatch('schematic.syncToPcb', {})).rejects.toMatchObject({
      code: 'SCHEMATIC_NOT_FOCUSED',
    });
    expect(importChanges).not.toHaveBeenCalled();
  });

  it('system.apiInventory excludes runtime classes outside the API allowlist', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: { getAll: async () => [] },
        SYS_Shell: { exec: async () => true },
      }),
    );

    const result = (await dispatcher.dispatch('system.apiInventory', {
      filter: 'primitivewire',
    })) as { classes: Array<{ className: string; methods: string[] }>; total: number };

    expect(result).toEqual({
      classes: [
        {
          className: 'SCH_PrimitiveWire',
          runtimePaths: ['eda.SCH_PrimitiveWire'],
          methods: ['getAll', 'getAllPrimitiveId'],
        },
      ],
      total: 1,
    });
  });

  it('keeps central diagnostic and inventory routes compatible', async () => {
    const getAll = vi.fn(async () => []);
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveComponent: { getAll } }));

    await expect(dispatcher.dispatch('system.inspectComponents', {})).resolves.toEqual({
      total: 0,
      samples: [],
    });
    await expect(dispatcher.dispatch('inventory.search', { query: 'unused' })).resolves.toEqual([]);
    await expect(dispatcher.dispatch('inventory.getPrice', { part: 'unused' })).resolves.toBeNull();
    expect(getAll).toHaveBeenCalledWith(undefined, true);
  });

  it('keeps raw API execution validation and normalization compatible', async () => {
    const dispatcher = createDispatcher(makeToolkit({ value: 7 }));

    await expect(dispatcher.dispatch('api.execute', { code: '   ' })).rejects.toMatchObject({
      code: 'INVALID_PARAMS',
    });
    await expect(
      dispatcher.dispatch('api.execute', { code: 'return { answer: eda.value };' }),
    ).resolves.toEqual({ result: { answer: 7 } });
  });

  it('rejects api.call paths outside the allowed class prefixes', async () => {
    const dispatcher = createDispatcher(makeToolkit({}));
    await expect(
      dispatcher.dispatch('api.call', { path: 'SYS_Shell.exec', args: [] }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('api.call resolves an allowed class method and normalizes the result', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: { getAll: async () => [] },
      }),
    );
    const result = (await dispatcher.dispatch('api.call', {
      path: 'SCH_PrimitiveWire.getAll',
      args: [],
    })) as { resolvedPath: string };
    expect(result.resolvedPath).toBe('eda.SCH_PrimitiveWire.getAll');
  });

  it('routes only allowed read-only getters through api.read', async () => {
    const getAll = vi.fn(async () => [{ getState_PrimitiveId: () => 'via-01' }]);
    const create = vi.fn();
    const dispatcher = createDispatcher(
      makeToolkit({
        PCB_PrimitiveVia: { getAll, create },
        DMT_SelectControl: {
          getCurrentDocumentInfo: async () => ({ documentType: 3, uuid: 'pcb-a' }),
        },
      }),
    );
    const result = (await dispatcher.dispatch('api.read', {
      path: 'PCB_PrimitiveVia.getAll',
      args: [],
    })) as { result: Array<Record<string, unknown>> };
    expect(result.result[0]).toMatchObject({ state: { PrimitiveId: 'via-01' } });
    expect(result.result[0]).not.toHaveProperty('__methods');
    await expect(
      dispatcher.dispatch('api.read', {
        path: 'PCB_PrimitiveVia.create',
        args: [],
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(create).not.toHaveBeenCalled();
    expect(getAll).toHaveBeenCalledTimes(1);
  });

  it('api.call defaults to compact state results but allows explicit method inspection', async () => {
    const shared = { marker: 'shared' };
    const introspected: Record<string, unknown> = Object.fromEntries(
      Array.from({ length: 90 }, (_, index) => [`key${index}`, index]),
    );
    for (let index = 0; index < 90; index += 1) {
      introspected[`getState_Field${index}`] = () => index;
    }
    for (let index = 0; index < 130; index += 1) {
      introspected[`method${index}`] = () => index;
    }

    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          getAll: async () => ({
            items: Array.from({ length: 151 }, (_, index) => index),
            introspected,
            repeatedReferences: [shared, shared],
          }),
        },
      }),
    );
    const response = (await dispatcher.dispatch('api.call', {
      path: 'SCH_PrimitiveWire.getAll',
      args: [],
    })) as {
      result: {
        items: number[];
        introspected: {
          key89: number;
          state: Record<string, unknown>;
          __methods: string[];
        };
        repeatedReferences: Array<Record<string, unknown>>;
      };
    };

    expect(response.result.items).toHaveLength(151);
    expect(response.result.items.at(-1)).toBe(150);
    expect(response.result.introspected.key89).toBe(89);
    expect(response.result.introspected.state.Field89).toBe(89);
    expect(response.result.introspected.__methods).toBeUndefined();
    const verbose = (await dispatcher.dispatch('api.call', {
      path: 'SCH_PrimitiveWire.getAll',
      args: [],
      includeMethods: true,
    })) as {
      result: { introspected: { __methods: string[] } };
    };
    expect(verbose.result.introspected.__methods).toContain('method129');
    expect(response.result.repeatedReferences).toEqual([
      { marker: 'shared' },
      { marker: 'shared' },
    ]);
  });

  it('delegates canvas capture and locate through the extracted domain', async () => {
    const getCurrentRenderedAreaImage = vi.fn(async () => new Blob(['png'], { type: 'image/png' }));
    const zoomTo = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_EditorControl: { getCurrentRenderedAreaImage, zoomTo },
      }),
    );

    const capture = (await dispatcher.dispatch('canvas.capture', { tabId: 'tab-1' })) as {
      base64: string;
      fileName: string;
      byteLength: number;
    };
    const located = await dispatcher.dispatch('canvas.locate', {
      x: 12,
      y: -4,
      scaleRatio: 2,
      tabId: 'tab-2',
    });

    expect(getCurrentRenderedAreaImage).toHaveBeenCalledWith('tab-1');
    expect(capture).toMatchObject({
      base64: Buffer.from('png').toString('base64'),
      fileName: 'capture.png',
      byteLength: 3,
    });
    expect(zoomTo).toHaveBeenCalledWith(12, -4, 2, 'tab-2');
    expect(located).toBe(true);
  });

  it('routes canvas captures through the loader-supplied capture normalizer', async () => {
    const blob = new Blob([new Uint8Array(1_000)], { type: 'image/png' });
    const zoomToRegion = vi.fn(async () => true);
    const getCurrentRenderedAreaImage = vi.fn(async () => blob);
    const normalizeCanvasBinaryResult = vi.fn(async (value: unknown, fileName: string) => ({
      value,
      fileName,
      byteLength: 500,
      downsampled: true,
    }));
    const dispatcher = createDispatcher(
      Object.assign(
        makeToolkit({ DMT_EditorControl: { zoomToRegion, getCurrentRenderedAreaImage } }),
        { normalizeCanvasBinaryResult },
      ),
    );

    const result = await dispatcher.dispatch('canvas.captureRegion', {
      left: 0,
      right: 100,
      top: 50,
      bottom: 0,
    });

    expect(normalizeCanvasBinaryResult).toHaveBeenCalledWith(blob, 'capture-region.png');
    expect(result).toMatchObject({ byteLength: 500, downsampled: true });
  });

  it('canvas.captureRegion normalizes bounds before capturing the settled viewport', async () => {
    const callOrder: string[] = [];
    const zoomToRegion = vi.fn(async () => {
      callOrder.push('zoom');
      return true;
    });
    const getCurrentRenderedAreaImage = vi.fn(async () => {
      callOrder.push('capture');
      return new Blob(['png'], { type: 'image/png' });
    });
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_EditorControl: { zoomToRegion, getCurrentRenderedAreaImage },
      }),
    );

    const result = (await dispatcher.dispatch('canvas.captureRegion', {
      left: 100,
      right: 0,
      top: 0,
      bottom: 50,
      tabId: 'tab-1',
    })) as { base64: string; fileName: string; byteLength: number };

    expect(zoomToRegion).toHaveBeenCalledWith(0, 100, 50, 0, 'tab-1');
    expect(getCurrentRenderedAreaImage).toHaveBeenCalledWith('tab-1');
    expect(callOrder).toEqual(['zoom', 'capture']);
    expect(result).toMatchObject({
      base64: Buffer.from('png').toString('base64'),
      fileName: 'capture-region.png',
      byteLength: 3,
    });
  });

  it('canvas.captureRegion rejects zero-area bounds without touching the editor', async () => {
    const zoomToRegion = vi.fn(async () => true);
    const getCurrentRenderedAreaImage = vi.fn(async () => new Blob(['png']));
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_EditorControl: { zoomToRegion, getCurrentRenderedAreaImage },
      }),
    );

    await expect(
      dispatcher.dispatch('canvas.captureRegion', {
        left: 10,
        right: 10,
        top: 20,
        bottom: 0,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(zoomToRegion).not.toHaveBeenCalled();
    expect(getCurrentRenderedAreaImage).not.toHaveBeenCalled();
  });

  it('canvas.captureRegion does not capture when EasyEDA rejects the zoom', async () => {
    const zoomToRegion = vi.fn(async () => false);
    const getCurrentRenderedAreaImage = vi.fn(async () => new Blob(['png']));
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_EditorControl: { zoomToRegion, getCurrentRenderedAreaImage },
      }),
    );

    await expect(
      dispatcher.dispatch('canvas.captureRegion', {
        left: 0,
        right: 10,
        top: 10,
        bottom: 0,
      }),
    ).rejects.toMatchObject({ code: 'EASYEDA_API_ERROR' });
    expect(getCurrentRenderedAreaImage).not.toHaveBeenCalled();
  });

  it('system.getStatus reports capabilities equal to methodList and the build id', async () => {
    const dispatcher = createDispatcher(makeToolkit({}));
    const status = (await dispatcher.dispatch('system.getStatus', {})) as {
      capabilities: string[];
      bridgeVersion: string;
      dispatcherBuildId: string;
    };
    expect(status.capabilities).toEqual(dispatcher.methodList);
    expect(status.bridgeVersion).toBe('1.0.0');
    expect(status.dispatcherBuildId).toBe(dispatcher.buildId);
  });

  // Live-verified (2026-07-07, twice): SCH_Drc.check()'s verbose mode only
  // ever returns per-severity aggregates, e.g. exactly [{type:"warn",count:1}]
  // for a schematic with one floating-pin part — no location/net/component
  // field at any depth. design.erc supplements that native count with
  // floating pins located via this bridge's own netlist inference.
  it('design.erc supplements the native aggregate with inferred floating pins', async () => {
    const pinConnected = {
      getState_PinNumber: () => '1',
      getState_OtherProperty: () => ({ net: 'NET_A' }),
    };
    const pinFloating = {
      getState_PinNumber: () => '2',
      getState_OtherProperty: () => ({}),
    };
    const comp = {
      getState_Designator: () => 'R1',
      getState_PrimitiveId: () => 'r1',
      getAllPins: async () => [pinConnected, pinFloating],
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [comp] },
        SCH_Drc: { check: async () => [{ type: 'warn', count: 1 }] },
      }),
    );
    const result = await dispatcher.dispatch('design.erc', {});
    expect(result).toMatchObject({
      warningCount: 1,
      errorCount: 0,
      passed: true,
      inferredFloatingPins: [{ primitiveId: 'r1', designator: 'R1', pinNumber: '2' }],
      detailSource: 'inferred_partial',
    });
  });

  it('design.erc excludes only pins with a strict native no-connect true state', async () => {
    const pin = (pinNumber: string, noConnected: unknown) => ({
      getState_PinNumber: () => pinNumber,
      getState_NoConnected: () => noConnected,
      getState_OtherProperty: () => ({}),
    });
    const missingStatePin = {
      getState_PinNumber: () => '6',
      getState_OtherProperty: () => ({}),
    };
    const comp = {
      getState_Designator: () => 'U1',
      getState_PrimitiveId: () => 'u1',
      getAllPins: async () => [
        pin('1', true),
        pin('2', false),
        pin('3', 'true'),
        pin('4', 1),
        pin('5', { value: true }),
        missingStatePin,
      ],
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [comp] },
        SCH_Drc: { check: async () => [{ type: 'warn', count: 6 }] },
      }),
    );

    const result = await dispatcher.dispatch('design.erc', {});

    expect(result).toMatchObject({
      warningCount: 6,
      errorCount: 0,
      passed: true,
      inferredFloatingPins: [
        { primitiveId: 'u1', designator: 'U1', pinNumber: '2' },
        { primitiveId: 'u1', designator: 'U1', pinNumber: '3' },
        { primitiveId: 'u1', designator: 'U1', pinNumber: '4' },
        { primitiveId: 'u1', designator: 'U1', pinNumber: '5' },
        { primitiveId: 'u1', designator: 'U1', pinNumber: '6' },
      ],
      detailSource: 'inferred_partial',
    });
  });

  it('design.erc makes a cleared native no-connect pin eligible for inference again', async () => {
    const state = { noConnected: true };
    const pin = {
      getState_PinNumber: () => '7',
      getState_NoConnected: () => state.noConnected,
      getState_OtherProperty: () => ({}),
    };
    const comp = {
      getState_Designator: () => 'U2',
      getState_PrimitiveId: () => 'u2',
      getAllPins: async () => [pin],
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [comp] },
        SCH_Drc: { check: async () => [] },
      }),
    );

    await expect(dispatcher.dispatch('design.erc', {})).resolves.toMatchObject({
      inferredFloatingPins: [],
      detailSource: 'native_aggregate_only',
    });

    state.noConnected = false;

    await expect(dispatcher.dispatch('design.erc', {})).resolves.toMatchObject({
      inferredFloatingPins: [{ primitiveId: 'u2', designator: 'U2', pinNumber: '7' }],
      detailSource: 'inferred_partial',
    });
  });

  it('schematic.validateNetlist excludes confirmed no-connect pins without changing native ERC', async () => {
    const connectedPin = {
      getState_PinNumber: () => '1',
      getState_NoConnected: () => false,
      getState_OtherProperty: () => ({ net: 'NET_A' }),
    };
    const noConnectPin = {
      getState_PinNumber: () => '2',
      getState_NoConnected: () => true,
      getState_OtherProperty: () => ({}),
    };
    const comp = {
      getState_Designator: () => 'R1',
      getState_PrimitiveId: () => 'r1',
      getAllPins: async () => [connectedPin, noConnectPin],
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [comp] },
        SCH_Drc: { check: async () => [{ type: 'warn', count: 2 }] },
      }),
    );

    const result = await dispatcher.dispatch('schematic.validateNetlist', {});

    expect(result).toMatchObject({
      floatingPins: [],
      nativeErc: { errorCount: 0, warningCount: 2, passed: true },
      warnings: [],
    });
  });

  it('design.erc reports native_aggregate_only when no floating pins are found', async () => {
    const pinConnected = {
      getState_PinNumber: () => '1',
      getState_OtherProperty: () => ({ net: 'NET_A' }),
    };
    const comp = {
      getState_Designator: () => 'R1',
      getState_PrimitiveId: () => 'r1',
      getAllPins: async () => [pinConnected],
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [comp] },
        SCH_Drc: { check: async () => [] },
      }),
    );
    const result = await dispatcher.dispatch('design.erc', {});
    expect(result).toMatchObject({
      inferredFloatingPins: [],
      detailSource: 'native_aggregate_only',
    });
  });

  it('design.drc translates an inactive PCB canvas failure into CONTEXT_UNAVAILABLE', async () => {
    const check = vi.fn(async () => {
      throw new Error('localized message-bus error');
    });
    const dispatcher = createDispatcher(makeToolkit({ PCB_Drc: { check } }));

    await expect(dispatcher.dispatch('design.drc', {})).rejects.toMatchObject({
      code: 'CONTEXT_UNAVAILABLE',
      message: 'Focus a PCB document, then retry design.drc.',
      suggestion: 'Focus a PCB document, then retry design.drc.',
      data: { cause: 'localized message-bus error' },
    });
    expect(check).toHaveBeenCalledWith(true, true, true);
  });

  it('design.erc translates an inactive schematic canvas failure into CONTEXT_UNAVAILABLE', async () => {
    const check = vi.fn(async () => {
      throw new Error('localized schematic message-bus error');
    });
    const dispatcher = createDispatcher(makeToolkit({ SCH_Drc: { check } }));

    await expect(dispatcher.dispatch('design.erc', {})).rejects.toMatchObject({
      code: 'CONTEXT_UNAVAILABLE',
      message: 'Focus a schematic document, then retry design.erc.',
      suggestion: 'Focus a schematic document, then retry design.erc.',
      data: { cause: 'localized schematic message-bus error' },
    });
    expect(check).toHaveBeenCalledWith(true, true, true);
  });

  it('design.drc flattens nested PCB UI error trees and fails netlist mismatches', async () => {
    const check = vi.fn(async () => [
      {
        name: 'Netlist Error',
        count: 1,
        list: [
          {
            name: 'Netlist Error',
            count: 1,
            list: [
              {
                visible: true,
                errorType: 'Netlist Error',
                ruleName: 'Import Changes',
                ruleTypeName: 'Import Changes',
                explanation: {
                  str: 'PCB and schematic netlist does not match. Import changes to continue.',
                },
              },
            ],
          },
        ],
      },
    ]);
    const dispatcher = createDispatcher(makeToolkit({ PCB_Drc: { check } }));

    await expect(dispatcher.dispatch('design.drc', {})).resolves.toMatchObject({
      totalViolations: 1,
      errorCount: 1,
      warningCount: 0,
      passed: false,
      violations: [
        {
          rule: 'Import Changes',
          severity: 'error',
          description: 'PCB and schematic netlist does not match. Import changes to continue.',
        },
      ],
    });
  });

  it('board.listLayers removes inactive catalogue placeholders', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Pcb: { getCurrentPcbInfo: async () => ({ uuid: 'pcb-1' }) },
        PCB_Layer: {
          getTheNumberOfCopperLayers: async () => 4,
          getAllLayers: async () => [
            { name: 'Top Layer', type: 'SIGNAL' },
            { name: 'Bottom Layer', type: 'SIGNAL' },
            { name: 'Inner1', type: 'SIGNAL' },
            { name: 'Inner2', type: 'SIGNAL' },
            { name: 'Inner3', type: 'SIGNAL' },
            { name: 'Custom1', type: 'CUSTOM' },
            { name: 'Dielectric1', type: 'OTHER' },
            { name: 'Mechanical Layer', type: 'OTHER' },
            { name: 'RF Keepout', type: 'CUSTOM' },
          ],
        },
      }),
    );

    const result = (await dispatcher.dispatch('board.listLayers', {})) as Array<{
      name: string;
      order: number;
    }>;
    expect(result.map((layer) => layer.name)).toEqual([
      'Top Layer',
      'Bottom Layer',
      'Inner1',
      'Inner2',
      'Mechanical Layer',
      'RF Keepout',
    ]);
    expect(result.map((layer) => layer.order)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('board.getStackup never invents thickness when physical stackup is unavailable', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Pcb: { getCurrentPcbInfo: async () => ({ uuid: 'pcb-1' }) },
        PCB_Layer: {
          getTheNumberOfCopperLayers: async () => 2,
          getCurrentPhysicalStackingConfiguration: async () => null,
        },
      }),
    );

    await expect(dispatcher.dispatch('board.getStackup', {})).resolves.toEqual({
      totalLayers: 2,
      boardThicknessMm: undefined,
      layers: [],
      available: false,
      source: 'copper_layer_count_only',
    });
  });

  it('board.getDesignRules reads the selected stable configuration without beta net-class APIs', async () => {
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Pcb: { getCurrentPcbInfo: async () => ({ uuid: 'pcb-rules' }) },
        pcb_Drc: {
          getCurrentRuleConfigurationName: async () => 'JLCPCB Capability(Two Layers Board)',
          getRuleConfiguration: async () => ({
            config: {
              Spacing: {
                'Safe Spacing': {
                  copperThickness1oz: {
                    isSetDefault: true,
                    table: [[0.254, 0.152], [0.3]],
                  },
                },
              },
            },
          }),
        },
      }),
    );

    await expect(dispatcher.dispatch('board.getDesignRules', {})).resolves.toEqual({
      available: true,
      activeRuleConfigurationName: 'JLCPCB Capability(Two Layers Board)',
      hasClearanceRules: true,
      minimumClearanceMm: 0.152,
      clearanceRuleCount: 3,
      activeSpacingMatrices: ['copperThickness1oz'],
      source: 'active_rule_configuration',
    });
  });

  it('delegates board dimensions and feature summaries through the extracted domain', async () => {
    const lineGetAll = vi
      .fn()
      .mockResolvedValueOnce([
        {
          getState_Layer: () => 11,
          getState_Points: () => [
            { x: 0, y: 0 },
            { x: 10 / 0.0254, y: 5 / 0.0254 },
          ],
        },
      ])
      .mockResolvedValueOnce([1, 2, 3]);
    const padGetAll = vi
      .fn()
      .mockResolvedValueOnce([
        {
          getState_Layer: () => 12,
          getState_Hole: () => ['ROUND', 1],
          getState_Metallization: () => true,
        },
      ])
      .mockResolvedValueOnce([1, 2]);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Pcb: { getCurrentPcbInfo: async () => ({ uuid: 'pcb-1' }) },
        pcb_PrimitiveLine: { getAll: lineGetAll },
        pcb_PrimitiveArc: { getAll: async () => [] },
        pcb_PrimitivePad: { getAll: padGetAll },
        pcb_PrimitiveVia: {
          getAll: vi
            .fn()
            .mockResolvedValueOnce([{ getState_HoleDiameter: () => 20 }])
            .mockResolvedValueOnce([1]),
        },
        pcb_PrimitivePour: { getAll: async () => [1, 2, 3, 4] },
        pcb_PrimitiveFill: { getAll: async () => [1, 2] },
        pcb_PrimitiveRegion: { getAll: async () => [1, 2, 3] },
        pcb_PrimitiveComponent: { getAll: async () => [1, 2, 3, 4, 5] },
      }),
    );

    await expect(dispatcher.dispatch('board.getDimensions', {})).resolves.toEqual({
      widthMm: 10,
      heightMm: 5,
      shape: 'custom',
      mountingHoleCount: undefined,
      drilledPadCount: 1,
      platedDrillPadCount: 1,
      unplatedDrillPadCount: 0,
      minDrillMm: 0.0254,
      unknownFields: [],
      areaMm2: 50,
      hasOutline: true,
    });
    await expect(dispatcher.dispatch('board.getFeatures', {})).resolves.toEqual({
      vias: 1,
      tracks: 3,
      zones: 4,
      fills: 2,
      regions: 3,
      pads: 2,
      components: 5,
      unknownFeatures: [],
    });
  });

  it('PCB list methods reject an inactive PCB context before calling primitive APIs', async () => {
    const getAll = vi.fn(async () => []);
    const dispatcher = createDispatcher(
      makeToolkit({
        DMT_Pcb: { getCurrentPcbInfo: async () => null },
        PCB_PrimitiveComponent: { getAll },
        PCB_PrimitiveFill: { getAll },
        PCB_PrimitiveRegion: { getAll },
        PCB_PrimitiveLine: { getAll },
        PCB_PrimitiveVia: { getAll },
      }),
    );

    for (const method of [
      'pcb.listComponents',
      'pcb.listFills',
      'pcb.listRegions',
      'pcb.listTracks',
      'pcb.listVias',
    ]) {
      await expect(dispatcher.dispatch(method, scopedPcbParams)).rejects.toThrow(
        'PCB project identity unavailable',
      );
    }
    expect(getAll).not.toHaveBeenCalled();
  });

  it('design.ruleCheck falls back from inactive PCB DRC to the schematic checker', async () => {
    const pcbCheck = vi.fn(async () => {
      throw new Error('no PCB canvas');
    });
    const schematicCheck = vi.fn(async () => [{ type: 'warn', count: 2 }]);
    const dispatcher = createDispatcher(
      makeToolkit({
        PCB_Drc: { check: pcbCheck },
        SCH_Drc: { check: schematicCheck },
      }),
    );

    await expect(dispatcher.dispatch('design.ruleCheck', {})).resolves.toMatchObject({
      totalViolations: 2,
      warningCount: 2,
      errorCount: 0,
      passed: true,
    });
    expect(pcbCheck).toHaveBeenCalledWith(true, true, true);
    expect(schematicCheck).toHaveBeenCalledWith(true, true, true);
  });

  // Live-verified against EasyEDA Pro (2026-07-07): PCB_PrimitiveVia.create's
  // real signature is (net, x, y, holeDiameter, diameter, viaType,
  // designRuleBlindViaName, locked, solderMaskExpansion) — net comes FIRST,
  // and hole/outer diameter are swapped relative to the previous (x, y,
  // outerDiameter, holeSize, net) call, which silently wrote garbage values
  // while still resolving successfully.
  it('pcb.addVia calls PCB_PrimitiveVia.create with the live-verified argument order', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'via1' }));
    const dispatcher = createDispatcher(makeToolkit({ PCB_PrimitiveVia: { create } }));
    await dispatcher.dispatch('pcb.addVia', {
      x: 150,
      y: 150,
      outerDiameter: 600,
      holeSize: 300,
      netName: 'GND',
    });
    expect(create).toHaveBeenCalledWith('GND', 150, 150, 300, 600, 0, '', false, undefined);
  });

  // Live-verified against EasyEDA Pro (2026-07-07): PCB_PrimitivePolyline.create
  // never succeeded against any points/layer/width/net permutation tried live.
  // PCB_PrimitiveLine.create's real signature IS resolved: (net, layer,
  // startX, startY, endX, endY, lineWidth, locked). A multi-point track is
  // drawn as one line segment per consecutive point pair, all sharing netName.
  it('pcb.addTrack draws one PCB_PrimitiveLine segment per consecutive point pair', async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ primitiveId: 'line1' })
      .mockResolvedValueOnce({ primitiveId: 'line2' });
    const dispatcher = createDispatcher(makeToolkit({ PCB_PrimitiveLine: { create } }));
    const result = (await dispatcher.dispatch('pcb.addTrack', {
      points: [
        { x: 150, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 200 },
      ],
      layer: 1,
      width: 200,
      netName: 'GND',
    })) as { primitiveId: string; primitiveIds: string[] };

    expect(create).toHaveBeenNthCalledWith(1, 'GND', 1, 150, 150, 200, 150, 200, false);
    expect(create).toHaveBeenNthCalledWith(2, 'GND', 1, 200, 150, 200, 200, 200, false);
    expect(result).toEqual({ primitiveId: 'line1', primitiveIds: ['line1', 'line2'] });
  });

  it('pcb.addTrack rejects fewer than 2 points', async () => {
    const dispatcher = createDispatcher(makeToolkit({}));
    await expect(
      dispatcher.dispatch('pcb.addTrack', { points: [{ x: 0, y: 0 }], layer: 1, width: 200 }),
    ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
  });

  it('fails closed for PCB zone creation while preserving component modification', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'zone1' }));
    const modify = vi.fn(async () => ({ primitiveId: 'component1' }));
    const dispatcher = createDispatcher(
      makeToolkit({
        PCB_PrimitivePour: { create },
        PCB_PrimitiveComponent: { modify },
      }),
    );
    const property = { x: 50, y: 60, rotation: 90 };

    await expect(
      dispatcher.dispatch('pcb.addZone', {
        points: [
          { x: 10, y: 20 },
          { x: 30, y: 40 },
        ],
        layer: 1,
        netName: 'GND',
        clearance: 0.2,
      }),
    ).rejects.toThrow(
      'PCB copper-zone creation is unavailable until the complete native contract is verified.',
    );
    await dispatcher.dispatch('pcb.modifyComponent', {
      primitiveId: 'component1',
      property,
    });
    await expect(
      dispatcher.dispatch('pcb.modifyComponent', {
        primitiveId: 'component1',
        property: { x: 50, manufacturer: 'not-a-transform-field' },
      }),
    ).rejects.toThrow('Unsupported PCB component transform field');
    await expect(
      dispatcher.dispatch('pcb.modifyComponent', {
        primitiveId: 'component1',
        property: { layer: 15 },
      }),
    ).rejects.toThrow('PCB component layer must be 1 (top) or 2 (bottom)');

    expect(create).not.toHaveBeenCalled();
    expect(modify).toHaveBeenCalledTimes(1);
    expect(modify).toHaveBeenCalledWith('component1', property);
  });

  // Live-verified (2026-07-07): SCH_PrimitiveCircle's field order was
  // recovered by reading the minified source of .modify() via .toString():
  // create(CenterX, CenterY, Radius, Color, FillColor, LineWidth, LineType,
  // FillStyle).
  it('schematic.addCircle calls SCH_PrimitiveCircle.create with the recovered argument order', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'circle1' }));
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveCircle: { create } }));
    await dispatcher.dispatch('schematic.addCircle', {
      centerX: 500,
      centerY: 900,
      radius: 30,
      color: '#800080',
    });
    expect(create).toHaveBeenCalledWith(500, 900, 30, '#800080', 'none', 1, 0, 'none');
  });

  // Live-verified (2026-07-07): SCH_PrimitivePolygon's field order was
  // recovered by reading the minified source of .modify() via .toString():
  // create(Line, Color, FillColor, LineWidth, LineType) — `line` is a flat
  // [x1,y1,x2,y2,...] array of vertices, same shape as SCH_PrimitiveWire.
  it('schematic.addPolygon calls SCH_PrimitivePolygon.create with a flattened points array', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'poly1' }));
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitivePolygon: { create } }));
    await dispatcher.dispatch('schematic.addPolygon', {
      points: [
        { x: 400, y: 800 },
        { x: 450, y: 850 },
        { x: 400, y: 900 },
      ],
      color: '#008000',
    });
    expect(create).toHaveBeenCalledWith([400, 800, 450, 850, 400, 900], '#008000', 'none', 1, 0);
  });

  // Live-verified (2026-07-07): SCH_PrimitiveText.create(X, Y, Content,
  // Rotation, TextColor, FontName, FontSize, Bold, Italic, UnderLine,
  // AlignMode) — recovered by reading getState_*/setState_* off a created
  // instance. Untyped numeric placeholders create nothing despite {ok:true}.
  it('schematic.addText calls SCH_PrimitiveText.create with the live-verified argument order', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'text1' }));
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveText: { create } }));
    await dispatcher.dispatch('schematic.addText', {
      x: 200,
      y: 600,
      content: 'SECTION A',
      color: '#0000FF',
      fontName: 'Arial',
      fontSize: 20,
    });
    expect(create).toHaveBeenCalledWith(
      200,
      600,
      'SECTION A',
      0,
      '#0000FF',
      'Arial',
      20,
      false,
      false,
      false,
      undefined,
    );
  });

  it('caches requested text alignment when native create omits it', async () => {
    const text = {
      getState_PrimitiveId: () => 'text-cache',
      getState_X: () => 10,
      getState_Y: () => 20,
      getState_Content: () => 'CACHE',
      getState_Rotation: () => 0,
      getState_TextColor: () => '#000000',
      getState_FontName: () => 'Arial',
      getState_FontSize: () => 20,
      getState_Bold: () => false,
      getState_Italic: () => false,
      getState_UnderLine: () => false,
      getState_AlignMode: () => undefined,
    };
    const create = vi.fn(async () => ({ primitiveId: 'text-cache' }));
    const dispatcher = createDispatcher(
      makeToolkit({ SCH_PrimitiveText: { create, get: async () => text } }),
    );

    await dispatcher.dispatch('schematic.addText', {
      x: 10,
      y: 20,
      content: 'CACHE',
      alignMode: 3,
    });

    await expect(
      dispatcher.dispatch('schematic.getPrimitiveSnapshot', { primitiveId: 'text-cache' }),
    ).resolves.toMatchObject({
      primitiveId: 'text-cache',
      primitiveKind: 'text',
      property: { alignMode: 3 },
    });
  });

  it('rejects schematic text alignMode values outside the documented 1..9 enum', async () => {
    const create = vi.fn();
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveText: { create } }));

    await expect(
      dispatcher.dispatch('schematic.addText', {
        x: 10,
        y: 20,
        content: 'INVALID ALIGN',
        alignMode: 0,
      }),
    ).rejects.toThrow('alignMode must be an integer from 1 through 9');
    expect(create).not.toHaveBeenCalled();
  });

  // Live-verified (2026-07-07): SCH_PrimitiveRectangle's field order was
  // recovered by reading the minified source of .modify() via .toString() —
  // its setState_* call sequence gives create(TopLeftX, TopLeftY, Width,
  // Height, CornerRadius, Rotation, Color, FillColor, LineWidth, LineType,
  // FillStyle).
  it('schematic.addRectangle calls SCH_PrimitiveRectangle.create with the recovered argument order', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'rect1' }));
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveRectangle: { create } }));
    await dispatcher.dispatch('schematic.addRectangle', {
      x: 300,
      y: 700,
      width: 200,
      height: 100,
      color: '#FF0000',
      lineWidth: 2,
    });
    expect(create).toHaveBeenCalledWith(300, 700, 200, 100, 0, 0, '#FF0000', 'none', 2, 0, 'none');
  });

  // Live-verified (2026-07-07): PCB_PrimitiveString's field order was
  // recovered by reading the minified source of .modify() via .toString() —
  // its destructured input gives create(Layer, X, Y, Text, FontFamily,
  // FontSize, LineWidth, AlignMode, Rotation, Reverse, Expansion, Mirror,
  // PrimitiveLock).
  it('pcb.addText calls PCB_PrimitiveString.create with the recovered argument order', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'str1' }));
    const dispatcher = createDispatcher(makeToolkit({ PCB_PrimitiveString: { create } }));
    await dispatcher.dispatch('pcb.addText', {
      layer: 3,
      x: 100,
      y: 5000,
      text: 'TEST',
    });
    expect(create).toHaveBeenCalledWith(
      3,
      100,
      5000,
      'TEST',
      'default',
      45,
      6,
      3,
      0,
      false,
      0,
      false,
      false,
    );
  });

  // pcb.addSilkscreenLine reuses PCB_PrimitiveLine.create (same primitive
  // pcb.addTrack draws copper with) but always with an empty net name, so it
  // never appears in the netlist/ratsnest — live-verified on the Top
  // Silkscreen layer (2026-07-07).
  it('pcb.addSilkscreenLine calls PCB_PrimitiveLine.create with an empty net name', async () => {
    const create = vi.fn(async () => ({ primitiveId: 'line3' }));
    const dispatcher = createDispatcher(makeToolkit({ PCB_PrimitiveLine: { create } }));
    await dispatcher.dispatch('pcb.addSilkscreenLine', {
      layer: 3,
      startX: 90,
      startY: 4990,
      endX: 110,
      endY: 4990,
    });
    expect(create).toHaveBeenCalledWith('', 3, 90, 4990, 110, 4990, 0.2, false);
  });

  it('schematic.listComponents excludes sheet/netflag primitives and resolves library display metadata', async () => {
    const makeSchematicComponent = (state: Record<string, unknown>) => {
      const component: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(state)) {
        component[`getState_${key}`] = () => value;
      }
      return component;
    };
    const frame = makeSchematicComponent({
      PrimitiveId: 'frame1',
      ComponentType: 'sheet',
      Component: { uuid: 'frame-dev', libraryUuid: 'lib', name: 'Drawing-Symbol_A4' },
    });
    const netflag = makeSchematicComponent({
      PrimitiveId: 'flag1',
      ComponentType: 'netflag',
      Component: { uuid: 'gnd-dev', libraryUuid: 'lib', name: 'Ground-GND' },
    });
    const resistor = makeSchematicComponent({
      PrimitiveId: 'r1',
      ComponentType: 'part',
      Component: { uuid: 'res-dev', libraryUuid: 'lib', name: 'RES_1K' },
      Symbol: { name: 'RES' },
      Footprint: { uuid: 'fp-r', libraryUuid: 'lib', name: 'R0805' },
      Designator: 'R1',
      Name: '={Value}',
      Manufacturer: 'Example',
      ManufacturerId: 'RES-1K',
      SupplierId: 'C1',
      OtherProperty: { Value: '1kΩ', Datasheet: 'https://example.invalid/r1' },
      X: 100,
      Y: 200,
      Rotation: 0,
    });
    const timer = makeSchematicComponent({
      PrimitiveId: 'u1',
      ComponentType: 'part',
      Component: { uuid: 'timer-dev', libraryUuid: 'lib', name: 'NE555P' },
      Symbol: { name: 'NE555P' },
      Footprint: null,
      Designator: 'U1',
      Name: '={Manufacturer Part}',
      Manufacturer: 'TI',
      ManufacturerId: 'NE555P',
      SupplierId: 'C2',
      OtherProperty: { 'Supplier Footprint': 'DIP-8' },
      X: 300,
      Y: 400,
      Rotation: 0,
    });
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: { getAll: async () => [frame, netflag, resistor, timer] },
      }),
    );

    const result = (await dispatcher.dispatch('schematic.listComponents', {})) as {
      total: number;
      items: Array<Record<string, unknown>>;
    };

    expect(result.total).toBe(2);
    expect(result.items).toEqual([
      expect.objectContaining({
        primitiveId: 'r1',
        reference: 'R1',
        value: '1kΩ',
        footprint: 'R0805',
        deviceName: 'RES_1K',
      }),
      expect.objectContaining({
        primitiveId: 'u1',
        reference: 'U1',
        value: 'NE555P',
        footprint: 'DIP-8',
        deviceName: 'NE555P',
      }),
    ]);
  });

  it('schematic.listComponents paginates after filtering non-BOM primitives', async () => {
    const makePart = (id: string, ref: string) => ({
      getState_PrimitiveId: () => id,
      getState_ComponentType: () => 'part',
      getState_Component: () => ({ uuid: `${id}-dev`, libraryUuid: 'lib', name: id }),
      getState_Designator: () => ref,
      getState_Name: () => id,
      getState_OtherProperty: () => ({}),
    });
    const frame = {
      getState_PrimitiveId: () => 'frame',
      getState_ComponentType: () => 'sheet',
      getState_Component: () => ({ name: 'Drawing-Symbol_A4' }),
    };
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: {
          getAll: async () => [frame, makePart('a', 'R1'), makePart('b', 'R2')],
        },
      }),
    );

    await expect(
      dispatcher.dispatch('schematic.listComponents', { limit: 1, offset: 1 }),
    ).resolves.toMatchObject({
      total: 2,
      items: [expect.objectContaining({ primitiveId: 'b', reference: 'R2' })],
    });
  });

  it('routes BOM generation and validation through schematic component inspection', async () => {
    const makeBomPart = (primitiveId: string, reference: string) => ({
      getState_PrimitiveId: () => primitiveId,
      getState_ComponentType: () => 'part',
      getState_Component: () => ({ uuid: `${primitiveId}-dev`, libraryUuid: 'lib', name: 'RES' }),
      getState_Designator: () => reference,
      getState_Name: () => '1k',
      getState_Footprint: () => ({ name: 'R0805' }),
      getState_SupplierId: () => 'C17513',
      getState_Manufacturer: () => 'Example',
      getState_ManufacturerId: () => 'RES-1K',
      getState_OtherProperty: () => ({}),
    });
    const getAll = vi.fn(async () => [makeBomPart('r1', 'R1'), makeBomPart('r2', 'R2')]);
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveComponent: { getAll } }));

    await expect(dispatcher.dispatch('bom.generate', { groupBy: 'value' })).resolves.toEqual([
      {
        reference: 'R1, R2',
        value: '1k',
        footprint: 'R0805',
        lcsc: 'C17513',
        quantity: 2,
        manufacturer: 'Example',
        mpn: 'RES-1K',
      },
    ]);
    await expect(dispatcher.dispatch('bom.validate', {})).resolves.toEqual({
      totalParts: 2,
      missing: [],
      obsolete: [],
      alternates: [],
    });
    expect(getAll).toHaveBeenNthCalledWith(1, undefined, true);
    expect(getAll).toHaveBeenNthCalledWith(2, undefined, true);
  });

  it('uses documented BOM fallback keys for missing supplier, footprint, and value metadata', async () => {
    const makeBomPart = (
      primitiveId: string,
      reference: string,
      value: string,
      footprint: string,
      lcsc: string,
    ) => ({
      getState_PrimitiveId: () => primitiveId,
      getState_ComponentType: () => 'part',
      getState_Component: () => ({
        uuid: `${primitiveId}-dev`,
        libraryUuid: 'lib',
        name: value,
      }),
      getState_Designator: () => reference,
      getState_Name: () => value,
      getState_Footprint: () => (footprint ? { name: footprint } : undefined),
      getState_SupplierId: () => lcsc,
      getState_Manufacturer: () => '',
      getState_ManufacturerId: () => '',
      getState_OtherProperty: () => ({}),
    });
    const getAll = vi.fn(async () => [
      makeBomPart('r1', 'R1', '10k', 'R0603', 'C1001'),
      makeBomPart('r2', 'R2', '1k', '', ''),
      makeBomPart('r3', 'R3', '', '', ''),
    ]);
    const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveComponent: { getAll } }));

    await expect(dispatcher.dispatch('bom.generate', { groupBy: 'lcsc' })).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reference: 'R1', lcsc: 'C1001' }),
        expect.objectContaining({ reference: 'R2', value: '1k', lcsc: '' }),
        expect.objectContaining({ reference: 'R3', value: '', lcsc: '' }),
      ]),
    );
    await expect(dispatcher.dispatch('bom.generate', { groupBy: 'footprint' })).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reference: 'R1', footprint: 'R0603' }),
        expect.objectContaining({ reference: 'R2', footprint: '', value: '1k' }),
        expect.objectContaining({ reference: 'R3', footprint: '', value: '' }),
      ]),
    );
    await expect(dispatcher.dispatch('bom.generate', { groupBy: 'value' })).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reference: 'R1', value: '10k' }),
        expect.objectContaining({ reference: 'R2', value: '1k' }),
        expect.objectContaining({ reference: 'R3', value: '' }),
      ]),
    );
  });

  it('preserves BOM manufacturer part identity and separates same-value distinct packages', async () => {
    const makePart = (id: string, footprint: string, mpn: string) => ({
      getState_PrimitiveId: () => id,
      getState_ComponentType: () => 'part',
      getState_Component: () => ({ uuid: id + '-device', libraryUuid: 'lib', name: 'RES' }),
      getState_Designator: () => id,
      getState_Name: () => '10k',
      getState_Footprint: () => ({ name: footprint }),
      getState_SupplierId: () => 'C12345',
      getState_Manufacturer: () => 'Vishay',
      getState_ManufacturerId: () => mpn,
      getState_OtherProperty: () => ({}),
    });
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: {
          getAll: async () => [
            makePart('R1', '0603', 'MPN-0603'),
            makePart('R2', '0805', 'MPN-0805'),
            makePart('R3', '0603', 'MPN-0603'),
            makePart('R4', '0603', 'MPN-OTHER'),
          ],
        },
      }),
    );
    for (const groupBy of ['value', 'lcsc', 'footprint']) {
      const result = (await dispatcher.dispatch('bom.generate', { groupBy })) as Array<{
        reference: string;
        footprint: string;
        mpn?: string;
        quantity: number;
      }>;
      expect(result).toHaveLength(3);
      expect(result).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            reference: 'R1, R3',
            quantity: 2,
            footprint: '0603',
            mpn: 'MPN-0603',
          }),
          expect.objectContaining({
            reference: 'R2',
            quantity: 1,
            footprint: '0805',
            mpn: 'MPN-0805',
          }),
          expect.objectContaining({
            reference: 'R4',
            quantity: 1,
            footprint: '0603',
            mpn: 'MPN-OTHER',
          }),
        ]),
      );
    }
  });

  // PCB readback: field names below are the getState_* getters observed live
  // on real primitives created via the fixed pcb.addVia/pcb.addTrack and a
  // manually-placed footprint (2026-07-07), not guessed.
  it('pcb.listVias maps getState_* fields from PCB_PrimitiveVia.getAll', async () => {
    const via = {
      getState_PrimitiveId: () => 'via1',
      getState_Net: () => 'GND',
      getState_X: () => 150,
      getState_Y: () => 150,
      getState_HoleDiameter: () => 300,
      getState_Diameter: () => 600,
      getState_PrimitiveLock: () => false,
    };
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({ PCB_PrimitiveVia: { getAll: async () => [via] } }),
    );
    const result = (await dispatcher.dispatch('pcb.listVias', scopedPcbParams)) as {
      total: number;
      items: Array<Record<string, unknown>>;
    };
    expect(result).toEqual({
      total: 1,
      items: [
        {
          primitiveId: 'via1',
          net: 'GND',
          x: 150,
          y: 150,
          holeDiameter: 300,
          diameter: 600,
          locked: false,
        },
      ],
    });
  });

  it('pcb.listTracks maps getState_* fields from PCB_PrimitiveLine.getAll', async () => {
    const line = {
      getState_PrimitiveId: () => 'line1',
      getState_Net: () => 'GND',
      getState_Layer: () => 1,
      getState_StartX: () => 150,
      getState_StartY: () => 150,
      getState_EndX: () => 200,
      getState_EndY: () => 150,
      getState_LineWidth: () => 200,
      getState_PrimitiveLock: () => false,
    };
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({ PCB_PrimitiveLine: { getAll: async () => [line] } }),
    );
    const result = (await dispatcher.dispatch('pcb.listTracks', scopedPcbParams)) as {
      total: number;
      items: Array<Record<string, unknown>>;
    };
    expect(result).toEqual({
      total: 1,
      items: [
        {
          primitiveId: 'line1',
          net: 'GND',
          layer: 1,
          startX: 150,
          startY: 150,
          endX: 200,
          endY: 150,
          width: 200,
          locked: false,
        },
      ],
    });
  });

  it('pcb.listComponents maps getState_* fields including nested Footprint/Component', async () => {
    const comp = {
      getState_PrimitiveId: () => 'comp1',
      getState_Designator: () => 'R1',
      getState_Footprint: () => ({
        uuid: 'fp-uuid',
        libraryUuid: 'proj-uuid',
        name: 'R0603',
      }),
      getState_Component: () => ({ uuid: 'dev-uuid', libraryUuid: 'proj-uuid', name: 'Res_0603' }),
      getState_X: () => 11000,
      getState_Y: () => 6000,
      getState_Rotation: () => 0,
      getState_Layer: () => 1,
      getState_PrimitiveLock: () => false,
    };
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({ PCB_PrimitiveComponent: { getAll: async () => [comp] } }),
    );
    const result = (await dispatcher.dispatch('pcb.listComponents', scopedPcbParams)) as {
      total: number;
      items: Array<Record<string, unknown>>;
    };
    expect(result).toEqual({
      total: 1,
      items: [
        {
          primitiveId: 'comp1',
          designator: 'R1',
          footprintName: 'R0603',
          footprintUuid: 'fp-uuid',
          footprintLibraryUuid: 'proj-uuid',
          deviceName: 'Res_0603',
          x: 11000,
          y: 6000,
          rotation: 0,
          layer: 1,
          locked: false,
        },
      ],
    });
  });

  it('pcb.listComponentPadConnections reports only source-bound native associated primitives', async () => {
    const getter = vi.fn(async (_centerOnly: boolean) => [
      {
        getState_PrimitiveId: () => 'trace-1',
        getState_PrimitiveType: () => 3,
        getState_Net: () => 'VCC',
        getState_Layer: () => 1,
      },
    ]);
    const pad = {
      getState_PrimitiveId: () => 'pad-8',
      getState_ParentComponentPrimitiveId: () => 'U3-id',
      getState_PadNumber: () => '8',
      getState_Net: () => 'VCC',
      getConnectedPrimitives: getter,
    };
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({
        PCB_PrimitiveComponent: {
          getAll: async () => [{ getState_PrimitiveId: () => 'U3-id' }],
          getAllPinsByPrimitiveId: async () => [pad],
        },
      }),
    );
    const result = await dispatcher.dispatch('pcb.listComponentPadConnections', {
      ...scopedPcbParams,
      componentPrimitiveId: 'U3-id',
      padNumber: '8',
    });
    expect(getter).toHaveBeenCalledOnce();
    expect(getter).toHaveBeenCalledWith(false);
    expect(result).toEqual({
      evidence: 'native_reported',
      componentPrimitiveId: 'U3-id',
      padPrimitiveId: 'pad-8',
      padNumber: '8',
      net: 'VCC',
      connected: [{ primitiveId: 'trace-1', nativeType: 3, net: 'VCC', layer: 1 }],
      interpretation: 'native-api-association-only; electrical-continuity-UNKNOWN',
    });
    getter.mockClear();
    const centre = await dispatcher.dispatch('pcb.listComponentPadConnections', {
      ...scopedPcbParams,
      componentPrimitiveId: 'U3-id',
      padNumber: '8',
      onlyCentreConnection: true,
    });
    expect(getter).toHaveBeenCalledExactlyOnceWith(true);
    expect(centre).toMatchObject({
      evidence: 'native_reported_centre',
      connected: [{ primitiveId: 'trace-1', nativeType: 3, net: 'VCC', layer: 1 }],
    });
    getter.mockClear();
    await expect(
      dispatcher.dispatch('pcb.listComponentPadConnections', {
        ...scopedPcbParams,
        componentPrimitiveId: 'U3-id',
        padNumber: '8',
        onlyCentreConnection: 'true',
      }),
    ).rejects.toThrow();
    expect(getter).not.toHaveBeenCalled();
  });

  it('fails closed on invalid centre-only pad identities and incomplete inventory', async () => {
    const getAllPinsByPrimitiveId = vi.fn(async () => []);
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({
        PCB_PrimitiveComponent: {
          getAll: async () => [{ getState_PrimitiveId: () => 'U3-id' }],
          getAllPinsByPrimitiveId,
        },
      }),
    );
    const request = {
      ...scopedPcbParams,
      componentPrimitiveId: 'U3-id',
      padNumber: '8',
      onlyCentreConnection: true,
    };
    await expect(
      dispatcher.dispatch('pcb.listComponentPadConnections', { ...request, padNumber: ' ' }),
    ).rejects.toThrow('identity');
    expect(getAllPinsByPrimitiveId).not.toHaveBeenCalled();
    await expect(
      dispatcher.dispatch('pcb.listComponentPadConnections', request),
    ).resolves.toMatchObject({
      evidence: 'unavailable',
      reason: 'component-pad-inventory-unverified',
    });
  });

  it('never interprets unavailable, wrong-parent or malformed connection evidence as empty', async () => {
    const validPad = (overrides: Record<string, unknown> = {}) => ({
      getState_PrimitiveId: () => 'pad-8',
      getState_ParentComponentPrimitiveId: () => 'U3-id',
      getState_PadNumber: () => '8',
      getState_Net: () => 'VCC',
      getConnectedPrimitives: async () => [],
      ...overrides,
    });
    const cases = [
      { pad: validPad({ getState_ParentComponentPrimitiveId: () => 'wrong' }) },
      { pad: validPad({ getConnectedPrimitives: undefined }) },
      { pad: validPad({ getConnectedPrimitives: async () => [null] }) },
      {
        pad: validPad({
          getConnectedPrimitives: async () => [
            {
              getState_PrimitiveId: () => 'via',
              getState_PrimitiveType: () => 4,
              getState_Net: () => 'GND',
            },
          ],
        }),
      },
      { pad: validPad({ getConnectedPrimitives: async () => Array(129).fill({}) }) },
    ];
    for (const { pad } of cases) {
      const dispatcher = createDispatcher(
        makeVerifiedPcbToolkit({
          PCB_PrimitiveComponent: {
            getAll: async () => [{ getState_PrimitiveId: () => 'U3-id' }],
            getAllPinsByPrimitiveId: async () => [pad],
          },
        }),
      );
      const result = await dispatcher.dispatch('pcb.listComponentPadConnections', {
        ...scopedPcbParams,
        componentPrimitiveId: 'U3-id',
        padNumber: '8',
      });
      expect(result).toMatchObject({ evidence: 'unavailable' });
    }
  });

  it('pad connectivity refuses wrong project focus before touching native component APIs', async () => {
    const native = vi.fn(async () => []);
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({
        PCB_PrimitiveComponent: { getAll: native },
      }),
    );
    await expect(
      dispatcher.dispatch('pcb.listComponentPadConnections', {
        projectId: 'not-this-project',
        componentPrimitiveId: 'U3-id',
        padNumber: '8',
      }),
    ).rejects.toThrow('project identity mismatch');
    await expect(
      dispatcher.dispatch('pcb.listComponentPadConnections', {
        ...scopedPcbParams,
        componentPrimitiveId: '__proto__',
        padNumber: '8',
      }),
    ).resolves.toMatchObject({ evidence: 'unavailable' });
    expect(native).not.toHaveBeenCalled();
  });

  it.each([2, 15, 44])(
    'reports reciprocal native via/line associations on layer %s without electrical continuity',
    async (otherLayer) => {
      const via = {
        getState_PrimitiveId: () => 'v1',
        getState_Net: () => 'VCC',
        getAdjacentPrimitives: async (): Promise<unknown[]> => [top, bottom],
      };
      const line = (id: string, layer: number) => ({
        getState_PrimitiveId: () => id,
        getState_Net: () => 'VCC',
        getState_Layer: () => layer,
        getAdjacentPrimitives: async () => [via],
      });
      const top = line('t1', 1);
      const bottom = line('t2', otherLayer);
      const dispatcher = createDispatcher(
        makeVerifiedPcbToolkit({
          PCB_PrimitiveVia: { getAll: async () => [via] },
          PCB_PrimitiveLine: { getAll: async () => [top, bottom] },
        }),
      );
      expect(
        await dispatcher.dispatch('pcb.listViaLineAdjacency', {
          ...scopedPcbParams,
          viaPrimitiveId: 'v1',
          expectedNet: 'VCC',
        }),
      ).toEqual({
        evidence: 'native_reciprocal_line_associations',
        viaPrimitiveId: 'v1',
        net: 'VCC',
        lines: [
          { primitiveId: 't1', layer: 1 },
          { primitiveId: 't2', layer: otherLayer },
        ],
        electricalContinuity: 'UNKNOWN',
      });
    },
  );

  it('reads explicitly requested via type metadata independently of reciprocal adjacency', async () => {
    for (const [type, rule, intent] of [
      [0, '', 'through_outer_layers'],
      [0, null, 'through_outer_layers'],
      [1, 'Blind rule A', 'blind_rule_unresolved'],
      [2, '', 'stitching_span_unresolved'],
      [1, '', 'unavailable'],
      [0, 'Unexpected rule', 'unavailable'],
      [2, 'Unexpected rule', 'unavailable'],
      [9, '', 'unavailable'],
      [0, undefined, 'unavailable'],
    ] as const) {
      const getType = vi.fn(() => type),
        getRule = vi.fn(() => rule);
      const via = {
        getState_PrimitiveId: () => 'v1',
        getState_Net: () => 'GND',
        getState_ViaType: getType,
        getState_DesignRuleBlindViaName: getRule,
        getAdjacentPrimitives: async () => [],
      };
      const dispatcher = createDispatcher(
        makeVerifiedPcbToolkit({
          PCB_PrimitiveVia: { getAll: async () => [via] },
          PCB_PrimitiveLine: { getAll: async () => [] },
        }),
      );
      const args = { ...scopedPcbParams, viaPrimitiveId: 'v1', expectedNet: 'GND' };
      const legacy = await dispatcher.dispatch('pcb.listViaLineAdjacency', args);
      expect(legacy).not.toHaveProperty('viaTypeMetadata');
      expect(getType).not.toHaveBeenCalled();
      expect(getRule).not.toHaveBeenCalled();
      const observed = await dispatcher.dispatch('pcb.listViaLineAdjacency', {
        ...args,
        includeViaTypeMetadata: true,
      });
      expect(observed).toMatchObject({
        evidence: 'native_reciprocal_line_associations',
        lines: [],
        electricalContinuity: 'UNKNOWN',
        viaTypeMetadata: {
          evidence: intent === 'unavailable' ? 'unavailable' : 'native_reported_via_type',
          spanIntent: intent,
          physicalSpanStatus: 'UNKNOWN',
          ...(intent === 'unavailable' ? {} : { viaType: type, designRuleBlindViaName: rule }),
        },
      });
      expect(getType).toHaveBeenCalledTimes(1);
      expect(getRule).toHaveBeenCalledTimes(1);
    }
  });

  it('rejects nonliteral via metadata flags without native enumeration', async () => {
    const getAll = vi.fn(async () => []);
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({
        PCB_PrimitiveVia: { getAll },
        PCB_PrimitiveLine: { getAll },
      }),
    );
    for (const includeViaTypeMetadata of [false, 'true', 1, null]) {
      const result = await dispatcher.dispatch('pcb.listViaLineAdjacency', {
        ...scopedPcbParams,
        viaPrimitiveId: 'v1',
        expectedNet: 'GND',
        includeViaTypeMetadata,
      });
      expect(result).toMatchObject({
        evidence: 'unavailable',
        reason: 'invalid-via-type-metadata-request',
        electricalContinuity: 'UNKNOWN',
      });
    }
    expect(getAll).not.toHaveBeenCalled();
  });

  it('preserves valid adjacency when an opt-in metadata getter fails or is missing', async () => {
    for (const getRule of [
      undefined,
      () => {
        throw Error('getter unavailable');
      },
    ]) {
      const via = {
        getState_PrimitiveId: () => 'v1',
        getState_Net: () => 'GND',
        getState_ViaType: () => 0,
        getState_DesignRuleBlindViaName: getRule,
        getAdjacentPrimitives: async () => [],
      };
      const dispatcher = createDispatcher(
        makeVerifiedPcbToolkit({
          PCB_PrimitiveVia: { getAll: async () => [via] },
          PCB_PrimitiveLine: { getAll: async () => [] },
        }),
      );
      const observed = await dispatcher.dispatch('pcb.listViaLineAdjacency', {
        ...scopedPcbParams,
        viaPrimitiveId: 'v1',
        expectedNet: 'GND',
        includeViaTypeMetadata: true,
      });
      expect(observed).toMatchObject({
        evidence: 'native_reciprocal_line_associations',
        lines: [],
        viaTypeMetadata: {
          evidence: 'unavailable',
          spanIntent: 'unavailable',
          physicalSpanStatus: 'UNKNOWN',
        },
      });
    }
  });

  it('fails closed for unverified via or reciprocal line identity', async () => {
    for (const kind of [
      'wrong-net',
      'duplicate',
      'unresolved',
      'nonreciprocal',
      'oversized',
      'missing-getter',
      'getter-error',
      'invalid-layer',
      'cross-class-id',
      'duplicate-lines',
      'reverse-duplicate',
    ]) {
      const via = {
        getState_PrimitiveId: () => 'v1',
        getState_Net: () => (kind === 'wrong-net' ? 'GND' : 'VCC'),
        getAdjacentPrimitives:
          kind === 'missing-getter'
            ? undefined
            : async (): Promise<unknown[]> => {
                if (kind === 'getter-error') throw new Error('native failure');
                return kind === 'oversized' ? Array(17).fill(line) : [line];
              },
      };
      const line = {
        getState_PrimitiveId: () => 't1',
        getState_Net: () => 'VCC',
        getState_Layer: () => (kind === 'invalid-layer' ? 45 : 1),
        getAdjacentPrimitives: async () =>
          kind === 'reverse-duplicate' ? [via, via] : kind === 'nonreciprocal' ? [] : [via],
      };
      const dispatcher = createDispatcher(
        makeVerifiedPcbToolkit({
          PCB_PrimitiveVia: {
            getAll: async () =>
              kind === 'duplicate' ? [via, via] : kind === 'cross-class-id' ? [via, line] : [via],
          },
          PCB_PrimitiveLine: {
            getAll: async () =>
              kind === 'unresolved' ? [] : kind === 'duplicate-lines' ? [line, line] : [line],
          },
        }),
      );
      expect(
        await dispatcher.dispatch('pcb.listViaLineAdjacency', {
          ...scopedPcbParams,
          viaPrimitiveId: 'v1',
          expectedNet: 'VCC',
        }),
        kind,
      ).toMatchObject({ evidence: 'unavailable', electricalContinuity: 'UNKNOWN' });
    }
  });

  it('rejects invalid adjacency requests and unsupported native inventory before claiming observations', async () => {
    const dispatcher = createDispatcher(makeVerifiedPcbToolkit({}));
    for (const request of [
      { viaPrimitiveId: ' v1', expectedNet: 'VCC' },
      { viaPrimitiveId: 'v1', expectedNet: 'VCC' },
    ]) {
      await expect(
        dispatcher.dispatch('pcb.listViaLineAdjacency', { ...scopedPcbParams, ...request }),
      ).resolves.toMatchObject({
        evidence: 'unavailable',
        electricalContinuity: 'UNKNOWN',
      });
    }
  });

  it('distinguishes an observed empty adjacency result and rejects the wrong project', async () => {
    const native = vi.fn(async () => [
      {
        getState_PrimitiveId: () => 'v1',
        getState_Net: () => 'GND',
        getAdjacentPrimitives: async () => [],
      },
    ]);
    const dispatcher = createDispatcher(
      makeVerifiedPcbToolkit({
        PCB_PrimitiveVia: { getAll: native },
        PCB_PrimitiveLine: { getAll: async () => [] },
      }),
    );
    const request = { viaPrimitiveId: 'v1', expectedNet: 'GND' };
    await expect(
      dispatcher.dispatch('pcb.listViaLineAdjacency', { ...request, projectId: 'wrong' }),
    ).rejects.toThrow('project identity mismatch');
    expect(native).not.toHaveBeenCalled();
    await expect(
      dispatcher.dispatch('pcb.listViaLineAdjacency', { ...request, ...scopedPcbParams }),
    ).resolves.toEqual({
      evidence: 'native_reciprocal_line_associations',
      viaPrimitiveId: 'v1',
      net: 'GND',
      lines: [],
      electricalContinuity: 'UNKNOWN',
    });
  });

  it('native PCB list methods reject missing enumeration APIs rather than reporting empty boards', async () => {
    const dispatcher = createDispatcher(makeVerifiedPcbToolkit({}));
    for (const [method, nativeClass] of [
      ['pcb.listVias', 'PCB_PrimitiveVia'],
      ['pcb.listTracks', 'PCB_PrimitiveLine'],
      ['pcb.listComponents', 'PCB_PrimitiveComponent'],
    ] as const) {
      await expect(dispatcher.dispatch(method, scopedPcbParams)).rejects.toThrow(
        nativeClass + '.getAll is unavailable',
      );
    }
  });

  it('Fill/Region read methods fail cleanly when their native APIs are unavailable', async () => {
    const dispatcher = createDispatcher(makeVerifiedPcbToolkit({}));
    await expect(dispatcher.dispatch('pcb.listFills', scopedPcbParams)).rejects.toThrow(
      'PCB_PrimitiveFill.getAll is unavailable in this EasyEDA Pro runtime',
    );
    await expect(dispatcher.dispatch('pcb.listRegions', scopedPcbParams)).rejects.toThrow(
      'PCB_PrimitiveRegion.getAll is unavailable in this EasyEDA Pro runtime',
    );
  });

  // Live-verified (2026-07-07): PCB_PrimitiveComponent.delete() returns true
  // for ANY id, including a via's id or a completely nonexistent one, without
  // deleting it — it does not validate ownership. pcb.deleteComponent must
  // check each class's real getAllPrimitiveId() membership before deleting.
  it('pcb.deleteComponent routes each id to the PCB class that actually owns it', async () => {
    const componentDelete = vi.fn(async () => true);
    const viaDelete = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        PCB_PrimitiveComponent: {
          getAllPrimitiveId: async () => ['comp1'],
          delete: componentDelete,
        },
        PCB_PrimitiveVia: {
          getAllPrimitiveId: async () => ['via1'],
          delete: viaDelete,
        },
      }),
    );
    const result = await dispatcher.dispatch('pcb.deleteComponent', {
      primitiveIds: ['comp1', 'via1'],
    });
    expect(componentDelete).toHaveBeenCalledWith(['comp1']);
    expect(viaDelete).toHaveBeenCalledWith(['via1']);
    expect(result).toEqual({
      success: true,
      deletedCount: 2,
      deleted: ['comp1', 'via1'],
      notFound: [],
    });
  });

  it('pcb.deleteComponent reports ids not owned by any deletable class as notFound, without throwing', async () => {
    const componentDelete = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        PCB_PrimitiveComponent: {
          getAllPrimitiveId: async () => ['comp1'],
          delete: componentDelete,
        },
      }),
    );
    const result = await dispatcher.dispatch('pcb.deleteComponent', {
      primitiveIds: ['comp1', 'nonexistent'],
    });
    expect(componentDelete).toHaveBeenCalledWith(['comp1']);
    expect(result).toEqual({
      success: false,
      deletedCount: 1,
      deleted: ['comp1'],
      notFound: ['nonexistent'],
    });
  });

  describe('schematic primitive transaction snapshots', () => {
    it('captures a complete component property snapshot', async () => {
      const component = fakeComponent({
        ComponentType: 'part',
        X: 120,
        Y: 240,
        Designator: 'R7',
        Name: '10k',
        OtherProperty: { Footprint: 'R0603' },
      });
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitiveComponent: { get: async () => component } }),
      );

      const snapshot = (await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'r7-id',
      })) as Record<string, any>;

      expect(snapshot).toMatchObject({
        schemaVersion: 'schematic-primitive-snapshot/v1',
        primitiveId: 'r7-id',
        primitiveKind: 'component',
        componentType: 'part',
        property: {
          x: 120,
          y: 240,
          designator: 'R7',
          name: '10k',
          otherProperty: { Footprint: 'R0603' },
        },
      });
    });

    it('captures a wire snapshot after component lookup misses', async () => {
      const wire = fakeWire('w1', 'NET_A', [0, 0, 20, 0]);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveComponent: { get: async () => undefined },
          SCH_PrimitiveWire: { get: async () => wire },
        }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'w1',
      });

      expect(snapshot).toEqual({
        schemaVersion: 'schematic-primitive-snapshot/v1',
        primitiveId: 'w1',
        primitiveKind: 'wire',
        property: {
          line: [0, 0, 20, 0],
          net: 'NET_A',
          color: '#000000',
          lineWidth: 1,
          lineType: 0,
        },
      });
    });

    it('returns an already restored exact component snapshot without a redundant native write', async () => {
      const modify = vi.fn(async () => true);
      const component = fakeComponent({
        ComponentType: 'part',
        X: 100,
        Y: 200,
        Designator: 'R1',
        Name: '1k',
      });
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveComponent: {
            get: async () => component,
            modify,
            getAllPinsByPrimitiveId: async () => [],
          },
        }),
      );
      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'r1-id',
      });

      const result = (await dispatcher.dispatch('schematic.restorePrimitiveSnapshot', {
        snapshot,
      })) as Record<string, any>;

      expect(modify).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        restored: true,
        snapshot: {
          schemaVersion: 'schematic-primitive-snapshot/v1',
          primitiveId: 'r1-id',
          primitiveKind: 'component',
        },
      });
    });

    it('rejects invented or malformed restore payloads', async () => {
      const dispatcher = createDispatcher(makeToolkit({}));
      await expect(
        dispatcher.dispatch('schematic.restorePrimitiveSnapshot', {
          snapshot: { schemaVersion: 'wrong', primitiveId: 'p1', property: {} },
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    });
  });

  describe('schematic batch primitive support', () => {
    it('captures rectangle state in a transaction-safe snapshot', async () => {
      const rectangle = {
        getState_PrimitiveId: () => 'rect1',
        getState_TopLeftX: () => 100,
        getState_TopLeftY: () => -200,
        getState_Width: () => 300,
        getState_Height: () => 150,
        getState_CornerRadius: () => 5,
        getState_Rotation: () => 0,
        getState_Color: () => '#000000',
        getState_FillColor: () => 'none',
        getState_LineWidth: () => 1,
        getState_LineType: () => 0,
        getState_FillStyle: () => 'none',
      };
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitiveRectangle: { get: async () => rectangle } }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'rect1',
      });

      expect(snapshot).toEqual({
        schemaVersion: 'schematic-primitive-snapshot/v1',
        primitiveId: 'rect1',
        primitiveKind: 'rectangle',
        property: {
          x: 100,
          y: -200,
          width: 300,
          height: 150,
          cornerRadius: 5,
          rotation: 0,
          color: '#000000',
          fillColor: 'none',
          lineWidth: 1,
          lineType: 0,
          fillStyle: 'none',
        },
      });
    });

    it('captures state exposed as direct lower-camel properties after a native modify', async () => {
      const text = {
        primitiveId: 'text1',
        x: 100,
        y: 200,
        content: 'TITLE',
        rotation: 0,
        textColor: '#000000',
        fontName: 'Arial',
        fontSize: 12,
        bold: false,
        italic: false,
        underLine: false,
        alignMode: 3,
      };
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitiveText: { get: async () => text } }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'text1',
      });

      expect(snapshot).toMatchObject({
        primitiveKind: 'text',
        property: {
          x: 100,
          y: 200,
          content: 'TITLE',
          color: '#000000',
          underline: false,
          alignMode: 3,
        },
      });
    });

    it('falls back when a retained getState getter returns undefined after modify', async () => {
      const text = {
        getState_PrimitiveId: () => 'text-fallback',
        getState_X: () => 100,
        getState_Y: () => 200,
        getState_Content: () => 'TITLE',
        getState_Rotation: () => 0,
        getState_TextColor: () => '#000000',
        getState_FontName: () => 'Arial',
        getState_FontSize: () => 12,
        getState_Bold: () => false,
        getState_Italic: () => false,
        getState_UnderLine: () => false,
        getState_AlignMode: () => undefined,
        alignMode: 3,
      };
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitiveText: { get: async () => text } }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'text-fallback',
      });

      expect(snapshot).toMatchObject({
        primitiveKind: 'text',
        property: { alignMode: 3 },
      });
    });

    it('keeps the public get() alignment while using getAll() only for missing fields', async () => {
      const publicText = {
        getState_PrimitiveId: () => 'text-persistent',
        getState_X: () => 100,
        getState_Y: () => 200,
        getState_Content: () => undefined,
        getState_Rotation: () => 0,
        getState_TextColor: () => '#000000',
        getState_FontName: () => 'Arial',
        getState_FontSize: () => 12,
        getState_Bold: () => false,
        getState_Italic: () => false,
        getState_UnderLine: () => false,
        getState_AlignMode: () => 3,
      };
      const persistent = {
        ...publicText,
        getState_Content: () => 'TITLE FROM DOCUMENT STATE',
        getState_AlignMode: () => 11,
      };
      const get = vi.fn(async () => publicText);
      const getAll = vi.fn(async () => [persistent]);
      const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveText: { get, getAll } }));

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'text-persistent',
      });

      expect(get).toHaveBeenCalledWith('text-persistent');
      expect(getAll).toHaveBeenCalledOnce();
      expect(snapshot).toMatchObject({
        primitiveKind: 'text',
        property: {
          content: 'TITLE FROM DOCUMENT STATE',
          alignMode: 3,
        },
      });
    });

    it('ignores an unrelated text wrapper returned for a rectangle ID', async () => {
      const unrelatedText = {
        getState_PrimitiveId: () => 'different-text',
        getState_AlignMode: () => 3,
      };
      const rectangle = {
        getState_PrimitiveId: () => 'rect-target',
        getState_TopLeftX: () => 100,
        getState_TopLeftY: () => -200,
        getState_Width: () => 300,
        getState_Height: () => 150,
        getState_CornerRadius: () => 0,
        getState_Rotation: () => 0,
        getState_Color: () => '#000000',
        getState_FillColor: () => 'none',
        getState_LineWidth: () => 1,
        getState_LineType: () => 0,
        getState_FillStyle: () => 'none',
      };
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveText: {
            get: async () => unrelatedText,
            getAll: async () => [],
          },
          SCH_PrimitiveRectangle: {
            get: async (id: string) => (id === 'rect-target' ? rectangle : undefined),
          },
        }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'rect-target',
      });

      expect(snapshot).toMatchObject({
        primitiveId: 'rect-target',
        primitiveKind: 'rectangle',
        property: { x: 100, y: -200, width: 300, height: 150 },
      });
    });

    it('continues past a same-ID text wrapper without public alignment and finds the rectangle', async () => {
      const misleadingText = {
        getState_PrimitiveId: () => 'rect-same-id',
        getState_AlignMode: () => undefined,
      };
      const rectangle = {
        getState_PrimitiveId: () => 'rect-same-id',
        getState_TopLeftX: () => 100,
        getState_TopLeftY: () => -200,
        getState_Width: () => 300,
        getState_Height: () => 150,
        getState_CornerRadius: () => 0,
        getState_Rotation: () => 0,
        getState_Color: () => '#000000',
        getState_FillColor: () => 'none',
        getState_LineWidth: () => 1,
        getState_LineType: () => 0,
        getState_FillStyle: () => 'none',
      };
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveText: {
            get: async () => misleadingText,
            getAll: async () => [],
          },
          SCH_PrimitiveRectangle: {
            get: async (id: string) => (id === 'rect-same-id' ? rectangle : undefined),
          },
        }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'rect-same-id',
      });

      expect(snapshot).toMatchObject({
        primitiveId: 'rect-same-id',
        primitiveKind: 'rectangle',
        property: { x: 100, y: -200, width: 300, height: 150 },
      });
    });

    it('uses expectedPrimitiveKind to bypass a misleading text wrapper with the same ID', async () => {
      const misleadingText = {
        getState_PrimitiveId: () => 'rect-target',
        getState_Content: () => 'NOT A REAL TEXT',
        getState_AlignMode: () => undefined,
      };
      const rectangle = {
        getState_PrimitiveId: () => 'rect-target',
        getState_TopLeftX: () => 100,
        getState_TopLeftY: () => -200,
        getState_Width: () => 300,
        getState_Height: () => 150,
        getState_CornerRadius: () => 0,
        getState_Rotation: () => 0,
        getState_Color: () => '#000000',
        getState_FillColor: () => 'none',
        getState_LineWidth: () => 1,
        getState_LineType: () => 0,
        getState_FillStyle: () => 'none',
      };
      const textGet = vi.fn(async () => misleadingText);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveText: { get: textGet, getAll: async () => [] },
          SCH_PrimitiveRectangle: { get: async () => rectangle },
        }),
      );

      const snapshot = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'rect-target',
        expectedPrimitiveKind: 'rectangle',
      });

      expect(textGet).not.toHaveBeenCalled();
      expect(snapshot).toMatchObject({
        primitiveId: 'rect-target',
        primitiveKind: 'rectangle',
        property: { x: 100, y: -200, width: 300, height: 150 },
      });
    });

    it('lists addressable primitive IDs by kind', async () => {
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveText: {
            getAll: async () => [
              { getState_PrimitiveId: () => 'text2' },
              { getState_PrimitiveId: () => 'text1' },
            ],
          },
        }),
      );

      await expect(
        dispatcher.dispatch('schematic.listPrimitiveIds', { primitiveKind: 'text' }),
      ).resolves.toEqual({ primitiveKind: 'text', primitiveIds: ['text1', 'text2'] });
    });

    it('rejects a mixed deletion batch containing beta text without deleting any primitive', async () => {
      const componentDelete = vi.fn();
      const textDelete = vi.fn(async () => true);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveComponent: { get: async () => undefined, delete: componentDelete },
          SCH_PrimitiveText: {
            get: async (id: string) =>
              id === 'text1' ? { getState_PrimitiveId: () => id } : undefined,
            delete: textDelete,
          },
        }),
      );

      await expect(
        dispatcher.dispatch('schematic.deletePrimitive', {
          primitiveIds: ['text1', 'missing'],
        }),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_RUNTIME' });

      expect(componentDelete).not.toHaveBeenCalled();
      expect(textDelete).not.toHaveBeenCalled();
    });

    it('recreates a wire snapshot and returns the new addressable snapshot', async () => {
      const wires: Array<Record<string, unknown>> = [];
      const create = vi.fn(async (line: number[], net: string) => {
        const wire = fakeWire('wire-new', net, line);
        wires.push(wire);
        return wire;
      });
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveWire: {
            create,
            getAll: async () => wires,
            get: async (id: string) => wires.find((wire) => wire.getState_PrimitiveId?.() === id),
          },
        }),
      );

      const result = await dispatcher.dispatch('schematic.recreatePrimitiveSnapshot', {
        snapshot: {
          schemaVersion: 'schematic-primitive-snapshot/v1',
          primitiveId: 'wire-old',
          primitiveKind: 'wire',
          property: {
            line: [0, 0, 10, 0],
            net: 'NET_A',
            color: '#000000',
            lineWidth: 1,
            lineType: 0,
          },
        },
      });

      expect(create).toHaveBeenCalledWith([0, 0, 10, 0], 'NET_A', '#000000', 1, 0);
      expect(result).toMatchObject({
        primitiveId: 'wire-new',
        snapshot: {
          primitiveId: 'wire-new',
          primitiveKind: 'wire',
          property: { line: [0, 0, 10, 0], net: 'NET_A' },
        },
      });
    });

    it('recreates annotation Y coordinates using the live text sign convention', async () => {
      const texts: Array<Record<string, unknown>> = [];
      const create = vi.fn(async (x: number, createY: number, content: string) => {
        const text = {
          getState_PrimitiveId: () => 'text-new',
          getState_X: () => x,
          getState_Y: () => -createY,
          getState_Content: () => content,
          getState_Rotation: () => 0,
          getState_TextColor: () => '#000000',
          getState_FontName: () => 'Arial',
          getState_FontSize: () => 20,
          getState_Bold: () => false,
          getState_Italic: () => false,
          getState_UnderLine: () => false,
          getState_AlignMode: () => 3,
        };
        texts.push(text);
        return text;
      });
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveText: {
            create,
            getAll: async () => texts,
            get: async (id: string) => texts.find((text) => text.getState_PrimitiveId?.() === id),
          },
        }),
      );

      const result = await dispatcher.dispatch('schematic.recreatePrimitiveSnapshot', {
        snapshot: {
          schemaVersion: 'schematic-primitive-snapshot/v1',
          primitiveId: 'text-old',
          primitiveKind: 'text',
          property: { x: 100, y: -600, content: 'TITLE', alignMode: 3 },
        },
      });

      expect(create).toHaveBeenCalledWith(
        100,
        600,
        'TITLE',
        0,
        '#000000',
        'Arial',
        20,
        false,
        false,
        false,
        3,
      );
      expect(result).toMatchObject({
        snapshot: { primitiveId: 'text-new', property: { x: 100, y: -600, content: 'TITLE' } },
      });
    });

    it('rejects component recreation without a complete library device descriptor', async () => {
      const dispatcher = createDispatcher(makeToolkit({}));
      await expect(
        dispatcher.dispatch('schematic.recreatePrimitiveSnapshot', {
          snapshot: {
            schemaVersion: 'schematic-primitive-snapshot/v1',
            primitiveId: 'u1',
            primitiveKind: 'component',
            property: { designator: 'U1' },
          },
        }),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_RUNTIME' });
    });
  });

  it('tracks native wire writes from connectPinToNet and refuses an immediate unsafe move (#945)', async () => {
    const componentModify = vi.fn(async () => true);
    const createdWire = fakeWire('pin-wire', 'NET_CONNECTED', [100, 100, 120, 100]);
    const create = vi.fn(async () => createdWire);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          getAll: vi.fn(async () => []),
          get: vi.fn(async () => createdWire),
          create,
        },
        SCH_PrimitiveComponent: {
          get: vi.fn(async () => fakeComponent({ X: 100, Y: 100 })),
          getAll: vi.fn(async () => []),
          getAllPinsByPrimitiveId: vi.fn(async () => [
            { getState_PinNumber: () => '3', state: { X: 100, Y: 100, Rotation: 0 } },
          ]),
          modify: componentModify,
        },
      }),
    );
    const connected = await dispatcher.dispatch('schematic.connectPinToNet', {
      primitiveId: 'cmp',
      pinNumber: '3',
      netName: 'NET_CONNECTED',
      stubLength: 20,
    });
    expect(connected).toMatchObject({ connected: true, real: true, primitiveId: 'pin-wire' });
    expect(create).toHaveBeenCalledOnce();
    await expect(
      dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'cmp',
        property: { x: 200 },
      }),
    ).rejects.toMatchObject({
      code: 'MOVE_CONNECTIVITY_UNVERIFIED',
      message: expect.stringContaining('newly created wire'),
    });
    expect(componentModify).not.toHaveBeenCalled();
  });

  it('blocks a move after addWire reports a new native ID that getAll still omits (#945)', async () => {
    const componentModify = vi.fn(async () => true);
    const newWire = fakeWire('new-wire', 'NET_NEW', [100, 100, 130, 100]);
    const create = vi.fn(async () => newWire);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          getAll: vi.fn(async () => []), // stale immediately after create
          get: vi.fn(async () => newWire), // exact ID remains available
          create,
        },
        SCH_PrimitiveComponent: {
          get: vi.fn(async () => fakeComponent({ X: 100, Y: 100 })),
          getAll: vi.fn(async () => []),
          getAllPinsByPrimitiveId: vi.fn(async () => [
            { pinNumber: '1', pinName: 'P1', x: 100, y: 100, rotation: 0 },
          ]),
          modify: componentModify,
        },
      }),
    );
    await dispatcher.dispatch('schematic.addWire', {
      netName: 'NET_NEW',
      points: [
        { x: 100, y: 100 },
        { x: 130, y: 100 },
      ],
    });
    await expect(
      dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'cmp',
        property: { x: 200 },
      }),
    ).rejects.toMatchObject({
      code: 'MOVE_CONNECTIVITY_UNVERIFIED',
      message: expect.stringContaining('newly created wire'),
    });
    expect(create).toHaveBeenCalledOnce();
    expect(componentModify).not.toHaveBeenCalled();
  });

  it('refuses a move after a native wire create errors with ambiguous write state', async () => {
    const componentModify = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          getAll: vi.fn(async () => []),
          create: vi.fn(async () => {
            throw new Error('native timeout after write');
          }),
        },
        SCH_PrimitiveComponent: {
          get: vi.fn(async () => fakeComponent({ X: 100, Y: 100 })),
          getAll: vi.fn(async () => []),
          getAllPinsByPrimitiveId: vi.fn(async () => [
            { pinNumber: '1', pinName: 'P1', x: 100, y: 100, rotation: 0 },
          ]),
          modify: componentModify,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.addWire', {
        netName: 'NET_NEW',
        points: [
          { x: 100, y: 100 },
          { x: 130, y: 100 },
        ],
      }),
    ).rejects.toThrow('native timeout after write');
    await expect(
      dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'cmp',
        property: { x: 200 },
      }),
    ).rejects.toMatchObject({
      code: 'MOVE_CONNECTIVITY_UNVERIFIED',
      message: expect.stringContaining('uncertain outcome'),
    });
    expect(componentModify).not.toHaveBeenCalled();
  });

  it('does not trust stale native wire inventory immediately after a delete (#945)', async () => {
    const componentModify = vi.fn(async () => true);
    let stale = true;
    const oldWire = fakeWire('wire-deleted', 'NET_OLD', [900, 900, 940, 900]);
    const nativeDelete = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveWire: {
          get: vi.fn(async () => (stale ? oldWire : undefined)),
          getAll: vi.fn(async () => (stale ? [oldWire] : [])),
          delete: nativeDelete,
        },
        SCH_PrimitiveComponent: {
          get: vi.fn(async (id: string) =>
            id === 'cmp'
              ? fakeComponent({ PrimitiveId: id, ComponentType: 'component', X: 100, Y: 100 })
              : undefined,
          ),
          getAllPinsByPrimitiveId: vi.fn(async () => [{ x: 100, y: 100 }]),
          modify: componentModify,
        },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.deletePrimitive', { primitiveIds: ['wire-deleted'] }),
    ).resolves.toMatchObject({ success: true, deleted: ['wire-deleted'] });
    await expect(
      dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'cmp',
        property: { x: 200 },
      }),
    ).rejects.toMatchObject({
      code: 'MOVE_CONNECTIVITY_UNVERIFIED',
      message: expect.stringContaining('deleted wire'),
    });
    expect(componentModify).not.toHaveBeenCalled();
    stale = false;
    await expect(
      dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'cmp',
        property: { x: 200 },
      }),
    ).resolves.toMatchObject({ followedWireIds: [] });
    expect(componentModify).toHaveBeenCalledOnce();
    expect(nativeDelete).toHaveBeenCalledWith(['wire-deleted']);
  });

  it('does not hold an unrelated unwired move after deleting only a component', async () => {
    const modify = vi.fn(async () => true);
    const deleted = vi.fn(async () => true);
    const dispatcher = createDispatcher(
      makeToolkit({
        SCH_PrimitiveComponent: {
          get: vi.fn(async (id: string) =>
            ['to-delete', 'other'].includes(id)
              ? fakeComponent({
                  PrimitiveId: id,
                  ComponentType: 'component',
                  X: 100,
                  Y: 100,
                })
              : undefined,
          ),
          delete: deleted,
          modify,
          getAllPinsByPrimitiveId: vi.fn(async () => [{ x: 100, y: 100 }]),
        },
        SCH_PrimitiveWire: { get: vi.fn(async () => undefined), getAll: vi.fn(async () => []) },
      }),
    );
    await expect(
      dispatcher.dispatch('schematic.deletePrimitive', { primitiveIds: ['to-delete'] }),
    ).resolves.toMatchObject({ success: true, deleted: ['to-delete'] });
    await expect(
      dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'other',
        property: { x: 200 },
      }),
    ).resolves.toMatchObject({ followedWireIds: [] });
    expect(deleted).toHaveBeenCalledWith(['to-delete']);
    expect(modify).toHaveBeenCalledOnce();
  });

  describe('schematic.modifyPrimitive wire-following', () => {
    it('rejects a connected component move before any component or wire mutation', async () => {
      const modify = vi.fn(async () => true);
      const get = vi.fn(async () => fakeComponent({ X: 100, Y: 100 }));
      const getAllPinsByPrimitiveId = vi.fn(async () => [
        { pinNumber: '1', pinName: 'P1', x: 100, y: 100, rotation: 0 },
      ]);
      const wire = fakeWire('w1', 'NET_A', [100, 100, 150, 100]);
      const wireModify = vi.fn(async () => true);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveComponent: { get, modify, getAllPinsByPrimitiveId },
          SCH_PrimitiveWire: { getAll: async () => [wire], modify: wireModify },
        }),
      );

      await expect(
        dispatcher.dispatch('schematic.modifyPrimitive', {
          primitiveId: 'comp1',
          property: { x: 300, y: 300 },
        }),
      ).rejects.toMatchObject({ code: 'CONNECTED_COMPONENT_MOVE_UNSAFE' });
      expect(modify).not.toHaveBeenCalled();
      expect(wireModify).not.toHaveBeenCalled();
    });

    it('does not touch wires when the modify does not change x/y', async () => {
      const modify = vi.fn(async () => true);
      const get = vi.fn(async () => fakeComponent({ X: 100, Y: 100, Designator: 'C1' }));
      const getAllPinsByPrimitiveId = vi.fn(async () => [
        { pinNumber: '1', pinName: 'P1', x: 100, y: 100, rotation: 0 },
      ]);
      const wireModify = vi.fn(async () => true);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveComponent: { get, modify, getAllPinsByPrimitiveId },
          SCH_PrimitiveWire: {
            getAll: async () => [fakeWire('w1', 'NET_A', [100, 100, 150, 100])],
            modify: wireModify,
          },
        }),
      );

      await dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'comp1',
        property: { designator: 'C2' },
      });

      expect(getAllPinsByPrimitiveId).not.toHaveBeenCalled();
      expect(wireModify).not.toHaveBeenCalled();
    });

    it('uses an empty property object when compatibility callers omit property', async () => {
      const modify = vi.fn(async () => true);
      const get = vi.fn(async () => fakeComponent({ Designator: 'C1' }));
      const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveComponent: { get, modify } }));

      await dispatcher.dispatch('schematic.modifyPrimitive', { primitiveId: 'comp1' });

      expect(modify).toHaveBeenCalledWith(
        'comp1',
        expect.objectContaining({ x: 100, y: 100, designator: 'C1' }),
      );
    });
  });

  describe('schematic.modifyPrimitive on text primitives', () => {
    it('preserves the public alignment instead of replaying getAll internal state', async () => {
      const publicText = {
        getState_PrimitiveId: () => 'text1',
        getState_X: () => 200,
        getState_Y: () => 600,
        getState_Content: () => 'OLD TITLE',
        getState_Rotation: () => 0,
        getState_TextColor: () => '#0000FF',
        getState_FontName: () => 'Arial',
        getState_FontSize: () => 20,
        getState_Bold: () => false,
        getState_Italic: () => false,
        getState_UnderLine: () => false,
        getState_AlignMode: () => 3,
      };
      const lossyText = {
        ...publicText,
        getState_AlignMode: () => undefined,
      };
      const persistentText = {
        ...publicText,
        getState_AlignMode: () => 11,
      };
      const textGet = vi.fn().mockResolvedValueOnce(publicText).mockResolvedValue(lossyText);
      const textGetAll = vi.fn(async () => [persistentText]);
      const textModify = vi.fn(async () => publicText);
      const dispatcher = createDispatcher(
        makeToolkit({
          SCH_PrimitiveText: { get: textGet, getAll: textGetAll, modify: textModify },
        }),
      );

      const before = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'text1',
      });
      await dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'text1',
        property: { content: 'NEW TITLE', color: '#FF0000', underline: true },
      });
      const after = await dispatcher.dispatch('schematic.getPrimitiveSnapshot', {
        primitiveId: 'text1',
      });

      expect(before).toMatchObject({ property: { alignMode: 3 } });
      expect(after).toMatchObject({ property: { alignMode: 3 } });
      expect(textGet).toHaveBeenCalled();
      expect(textGetAll).toHaveBeenCalled();
      expect(textModify).toHaveBeenCalledWith(
        'text1',
        expect.objectContaining({
          x: 200,
          y: 600,
          content: 'NEW TITLE',
          textColor: '#FF0000',
          underLine: true,
          alignMode: 3,
          fontName: 'Arial',
          fontSize: 20,
        }),
      );
      const nativeProperty = textModify.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(nativeProperty).not.toHaveProperty('color');
      expect(nativeProperty).not.toHaveProperty('underline');
    });

    it('rejects internal or out-of-range alignment values on modify', async () => {
      const textModify = vi.fn();
      const text = {
        getState_PrimitiveId: () => 'text-invalid-align',
        getState_AlignMode: () => 3,
      };
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitiveText: { get: async () => text, modify: textModify } }),
      );

      await expect(
        dispatcher.dispatch('schematic.modifyPrimitive', {
          primitiveId: 'text-invalid-align',
          property: { alignMode: 11 },
        }),
      ).rejects.toThrow('alignMode must be an integer from 1 through 9');
      expect(textModify).not.toHaveBeenCalled();
    });
  });

  describe('schematic.modifyPrimitive on circle/polygon primitives', () => {
    it('snapshots and merges a circle primitive instead of falling through to the wrong handler', async () => {
      const circleModify = vi.fn(async () => true);
      const circleGet = vi.fn(async () => ({
        getState_CenterX: () => 300,
        getState_CenterY: () => 700,
        getState_Radius: () => 50,
        getState_Color: () => '#000000',
        getState_FillColor: () => 'none',
        getState_LineWidth: () => 1,
        getState_LineType: () => 0,
        getState_FillStyle: () => 'none',
      }));
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitiveCircle: { get: circleGet, modify: circleModify } }),
      );

      await dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'circle1',
        property: { radius: 75 },
      });

      expect(circleModify).toHaveBeenCalledWith(
        'circle1',
        expect.objectContaining({ centerX: 300, centerY: 700, radius: 75, color: '#000000' }),
      );
    });

    it('snapshots and merges a polygon primitive instead of falling through to the wrong handler', async () => {
      const polygonModify = vi.fn(async () => true);
      const polygonGet = vi.fn(async () => ({
        getState_Line: () => [0, 0, 10, 0, 5, 10],
        getState_Color: () => '#FF0000',
        getState_FillColor: () => 'none',
        getState_LineWidth: () => 1,
        getState_LineType: () => 0,
      }));
      const dispatcher = createDispatcher(
        makeToolkit({ SCH_PrimitivePolygon: { get: polygonGet, modify: polygonModify } }),
      );

      await dispatcher.dispatch('schematic.modifyPrimitive', {
        primitiveId: 'poly1',
        property: { color: '#00FF00' },
      });

      expect(polygonModify).toHaveBeenCalledWith(
        'poly1',
        expect.objectContaining({ line: [0, 0, 10, 0, 5, 10], color: '#00FF00' }),
      );
    });
  });

  describe('schematic.listRectangles', () => {
    it('lists rectangles with their coordinates via the live-confirmed TopLeftX/TopLeftY keys, negating the live-verified Y sign flip', async () => {
      const getAll = vi.fn(async () => [
        {
          getState_PrimitiveId: () => 'rect1',
          getState_TopLeftX: () => 100,
          // Live-verified (2026-07-09): SCH_PrimitiveRectangle reports TopLeftY
          // sign-flipped relative to what create() was given — raw -200 here
          // means the box was actually created at y:200.
          getState_TopLeftY: () => -200,
          getState_Width: () => 300,
          getState_Height: () => 150,
          getState_Rotation: () => 0,
        },
      ]);
      const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveRectangle: { getAll } }));

      const result = await dispatcher.dispatch('schematic.listRectangles', {});

      expect(result).toEqual({
        total: 1,
        items: [{ primitiveId: 'rect1', x: 100, y: 200, width: 300, height: 150, rotation: 0 }],
      });
    });

    it('falls back to X/Y if TopLeftX/TopLeftY are not exposed, still negating Y', async () => {
      const getAll = vi.fn(async () => [
        {
          getState_PrimitiveId: () => 'rect1',
          getState_X: () => 100,
          getState_Y: () => -200,
          getState_Width: () => 300,
          getState_Height: () => 150,
          getState_Rotation: () => 0,
        },
      ]);
      const dispatcher = createDispatcher(makeToolkit({ SCH_PrimitiveRectangle: { getAll } }));

      const result = await dispatcher.dispatch('schematic.listRectangles', {});

      expect(result).toEqual({
        total: 1,
        items: [{ primitiveId: 'rect1', x: 100, y: 200, width: 300, height: 150, rotation: 0 }],
      });
    });

    it('degrades to an empty list when SCH_PrimitiveRectangle is not available', async () => {
      const dispatcher = createDispatcher(makeToolkit({}));

      const result = await dispatcher.dispatch('schematic.listRectangles', {});

      expect(result).toEqual({ total: 0, items: [] });
    });
  });

  describe('schematic.placeComponent device provenance', () => {
    it('rejects a malformed device identity before library lookup or native create', async () => {
      const get = vi.fn();
      const create = vi.fn();
      const dispatcher = createDispatcher(
        makeToolkit({ LIB_Device: { get }, SCH_PrimitiveComponent: { create } }),
      );

      await expect(
        dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: { uuid: '', libraryUuid: 'lib-1' },
          x: 10,
          y: 20,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(get).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    });

    it('rejects a project-instance device identity before invoking native create', async () => {
      const get = vi.fn(async () => null);
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get },
          SCH_PrimitiveComponent: { create },
        }),
      );

      await expect(
        dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: { uuid: 'project-device-1', libraryUuid: 'lib-1' },
          x: 10,
          y: 20,
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(get).toHaveBeenCalledWith('project-device-1', 'lib-1');
      expect(create).not.toHaveBeenCalled();
    });

    it('allows a library-resolvable device identity to reach native create', async () => {
      const get = vi.fn(async () => ({ uuid: 'dev-1', libraryUuid: 'lib-1', name: 'R0603' }));
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get },
          SCH_PrimitiveComponent: { create },
        }),
      );

      const deviceItem = { uuid: 'dev-1', libraryUuid: 'lib-1' };
      await expect(
        dispatcher.dispatch('schematic.placeComponent', { deviceItem, x: 10, y: 20 }),
      ).resolves.toMatchObject({ primitiveId: 'comp1' });
      expect(get).toHaveBeenCalledWith('dev-1', 'lib-1');
      expect(create).toHaveBeenCalledWith(deviceItem, 10, 20);
    });
  });

  describe('schematic.placeComponent subPartName', () => {
    it('fails closed before mutation when the shared physical reference/uniqueId is missing', async () => {
      const create = vi.fn();
      const get = vi.fn(async () => ({
        uuid: 'dev-1',
        libraryUuid: 'lib-1',
        subPartNames: ['OPA2333AIDR.1', 'OPA2333AIDR.2'],
      }));
      const dispatcher = createDispatcher(
        makeToolkit({ LIB_Device: { get }, SCH_PrimitiveComponent: { create } }),
      );
      await expect(
        dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: { uuid: 'dev-1', libraryUuid: 'lib-1' },
          x: 0,
          y: 0,
          subPartName: 'OPA2333AIDR.1',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(create).not.toHaveBeenCalled();
    });

    it('rejects a unit absent from exact native device metadata before mutation', async () => {
      const create = vi.fn();
      const get = vi.fn(async () => ({
        uuid: 'dev-1',
        libraryUuid: 'lib-1',
        subPartNames: ['OPA2333AIDR.1', 'OPA2333AIDR.2'],
      }));
      const dispatcher = createDispatcher(
        makeToolkit({ LIB_Device: { get }, SCH_PrimitiveComponent: { create } }),
      );
      await expect(
        dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: { uuid: 'dev-1', libraryUuid: 'lib-1' },
          x: 0,
          y: 0,
          subPartName: 'OPA2333AIDR.3',
          designator: 'U995',
          uniqueId: 'gge9950',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(create).not.toHaveBeenCalled();
    });

    it('uses native create(device, x, y, subPartName) and verifies grouped identity', async () => {
      const state: Record<string, unknown> = {
        SubPartName: 'OPA2333AIDR.1',
        Designator: 'U?',
        UniqueId: '',
        Component: { uuid: 'physical-1', libraryUuid: 'lib-1' },
      };
      const component = {
        primitiveId: 'placed-1',
        getState_PrimitiveId: () => 'placed-1',
        getState_SubPartName: () => state.SubPartName,
        getState_Designator: () => state.Designator,
        getState_UniqueId: () => state.UniqueId,
        getState_Component: () => state.Component,
      };
      const getLibrary = vi.fn(async () => ({
        uuid: 'dev-1',
        libraryUuid: 'lib-1',
        subPartNames: ['OPA2333AIDR.1', 'OPA2333AIDR.2'],
      }));
      const create = vi.fn(async () => component);
      const modify = vi.fn(async (_id: string, change: Record<string, unknown>) => {
        state.Designator = change.designator;
        state.UniqueId = change.uniqueId;
        return component;
      });
      const get = vi.fn(async () => component);
      const getAll = vi.fn(async () => []);
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get: getLibrary },
          SCH_PrimitiveComponent: {
            create,
            modify,
            get,
            getAll,
            delete: vi.fn(async () => true),
          },
        }),
      );
      const deviceItem = { uuid: 'dev-1', libraryUuid: 'lib-1' };
      const result = await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem,
        x: 1400,
        y: 500,
        subPartName: 'OPA2333AIDR.1',
        designator: 'U995',
        uniqueId: 'gge9950',
      });
      expect(create).toHaveBeenCalledWith(deviceItem, 1400, 500, 'OPA2333AIDR.1');
      expect(modify).toHaveBeenCalledWith(
        'placed-1',
        expect.objectContaining({
          designator: 'U995',
          uniqueId: 'gge9950',
        }),
      );
      expect(result).toMatchObject({ primitiveId: 'placed-1' });
      expect(state).toMatchObject({ Designator: 'U995', UniqueId: 'gge9950' });
    });

    it('refuses a duplicate physical subpart before calling native create', async () => {
      const create = vi.fn();
      const existing = fakeComponent({
        Designator: 'U995',
        UniqueId: 'gge9950',
        SubPartName: 'OPA2333AIDR.1',
        Component: { uuid: 'native-part', name: 'OPA2333AIDR', libraryUuid: 'lib-1' },
      });
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: {
            get: vi.fn(async () => ({
              uuid: 'dev-1',
              libraryUuid: 'lib-1',
              name: 'OPA2333AIDR',
              subPartNames: ['OPA2333AIDR.1', 'OPA2333AIDR.2'],
            })),
          },
          SCH_PrimitiveComponent: {
            getAll: vi.fn(async () => [existing]),
            get: vi.fn(),
            modify: vi.fn(),
            delete: vi.fn(),
            create,
          },
        }),
      );
      await expect(
        dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: { uuid: 'dev-1', libraryUuid: 'lib-1' },
          x: 1400,
          y: 500,
          subPartName: 'OPA2333AIDR.1',
          designator: 'U995',
          uniqueId: 'gge9950',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(create).not.toHaveBeenCalled();
    });

    it('rolls back only the new primitive when native subpart readback mismatches', async () => {
      const create = vi.fn(async () => ({
        primitiveId: 'wrong-unit-1',
        getState_PrimitiveId: () => 'wrong-unit-1',
        getState_SubPartName: () => 'OPA2333AIDR.2',
      }));
      const remove = vi.fn(async () => true);
      const get = vi.fn(async () => undefined);
      const modify = vi.fn();
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: {
            get: vi.fn(async () => ({
              uuid: 'dev-1',
              libraryUuid: 'lib-1',
              name: 'OPA2333AIDR',
              subPartNames: ['OPA2333AIDR.1', 'OPA2333AIDR.2'],
            })),
          },
          SCH_PrimitiveComponent: {
            getAll: vi.fn(async () => []),
            get,
            modify,
            delete: remove,
            create,
          },
        }),
      );
      await expect(
        dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: { uuid: 'dev-1', libraryUuid: 'lib-1' },
          x: 1400,
          y: 500,
          subPartName: 'OPA2333AIDR.1',
          designator: 'U995',
          uniqueId: 'gge9950',
        }),
      ).rejects.toMatchObject({
        code: 'SUBPART_READBACK_FAILED',
        data: { primitiveId: 'wrong-unit-1', rolledBack: true },
      });
      expect(create).toHaveBeenCalledTimes(1);
      expect(modify).not.toHaveBeenCalled();
      expect(remove).toHaveBeenCalledWith('wrong-unit-1');
    });

    function groupedNativeFixture(
      options: {
        inventory?: unknown;
        missingMethod?: boolean;
        noCreatedId?: boolean;
        nativeSource?: Record<string, unknown>;
        modifyFails?: boolean;
        readbackMismatch?: boolean;
        deleteFails?: boolean;
        deleteThrows?: boolean;
      } = {},
    ) {
      const deviceItem = { uuid: 'dev-1', libraryUuid: 'lib-1' };
      const request = {
        deviceItem,
        x: 100,
        y: 200,
        subPartName: 'OPA2333AIDR.2',
        designator: 'U995',
        uniqueId: 'gge9950',
      };
      const source = options.nativeSource ?? {
        uuid: 'native-1',
        name: 'OPA2333AIDR',
        libraryUuid: 'lib-1',
      };
      const created = fakeComponent({
        SubPartName: request.subPartName,
        Component: source,
      });
      if (!options.noCreatedId) created.getState_PrimitiveId = () => 'placed-new';
      const create = vi.fn(async () => created);
      const modify = vi.fn(async () => (options.modifyFails ? false : true));
      let deleted = false;
      const remove = vi.fn(async () => {
        if (options.deleteThrows) throw new Error('rollback unavailable');
        deleted = options.deleteFails !== true;
        return deleted;
      });
      const get = vi.fn(async () => {
        if (deleted) return undefined;
        return fakeComponent({
          SubPartName: options.readbackMismatch ? 'OPA2333AIDR.1' : request.subPartName,
          Designator: request.designator,
          UniqueId: request.uniqueId,
          Component: source,
        });
      });
      const nativeClass: Record<string, unknown> = {
        create,
        getAll: vi.fn(async () => options.inventory ?? []),
        get,
        modify,
        delete: remove,
      };
      if (options.missingMethod) delete nativeClass.delete;
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: {
            get: vi.fn(async () => ({
              ...deviceItem,
              name: 'OPA2333AIDR',
              subPartNames: ['OPA2333AIDR.1', 'OPA2333AIDR.2'],
            })),
          },
          SCH_PrimitiveComponent: nativeClass,
        }),
      );
      return { request, dispatcher, create, modify, remove };
    }

    it('links an existing first unit to the second unit when their native devices agree', async () => {
      const existing = fakeComponent({
        Designator: 'U995',
        UniqueId: 'gge9950',
        SubPartName: 'OPA2333AIDR.1',
        Component: { uuid: 'native-1', name: 'OPA2333AIDR', libraryUuid: 'lib-1' },
      });
      const fixture = groupedNativeFixture({ inventory: [existing] });
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).resolves.toBeDefined();
      expect(fixture.modify).toHaveBeenCalledWith('placed-new', {
        designator: 'U995',
        uniqueId: 'gge9950',
      });
      expect(fixture.remove).not.toHaveBeenCalled();
    });

    it.each([
      [
        'conflicting reference',
        {
          Designator: 'U996',
          UniqueId: 'gge9950',
          SubPartName: 'OPA2333AIDR.1',
          Component: { uuid: 'native-1', name: 'OPA2333AIDR', libraryUuid: 'lib-1' },
        },
      ],
      [
        'conflicting identity',
        {
          Designator: 'U995',
          UniqueId: 'other-identity',
          SubPartName: 'OPA2333AIDR.1',
          Component: { uuid: 'native-1', name: 'OPA2333AIDR', libraryUuid: 'lib-1' },
        },
      ],
      [
        'different library',
        {
          Designator: 'U995',
          UniqueId: 'gge9950',
          SubPartName: 'OPA2333AIDR.1',
          Component: { uuid: 'native-1', name: 'OPA2333AIDR', libraryUuid: 'other-library' },
        },
      ],
      [
        'different device name',
        {
          Designator: 'U995',
          UniqueId: 'gge9950',
          SubPartName: 'OPA2333AIDR.1',
          Component: { uuid: 'native-1', name: 'Different device', libraryUuid: 'lib-1' },
        },
      ],
      [
        'missing device source',
        { Designator: 'U995', UniqueId: 'gge9950', SubPartName: 'OPA2333AIDR.1' },
      ],
    ])('rejects %s before creating a new physical unit', async (_name, state) => {
      const fixture = groupedNativeFixture({ inventory: [fakeComponent(state)] });
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(fixture.create).not.toHaveBeenCalled();
    });

    it('fails closed when the native inventory is not an array', async () => {
      const fixture = groupedNativeFixture({ inventory: { unavailable: true } });
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
      expect(fixture.create).not.toHaveBeenCalled();
    });

    it('fails closed when native rollback/readback capability is missing', async () => {
      const fixture = groupedNativeFixture({ missingMethod: true });
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
      expect(fixture.create).not.toHaveBeenCalled();
    });

    it('reports an ambiguous write without retry when native create lacks an ID', async () => {
      const fixture = groupedNativeFixture({ noCreatedId: true });
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).rejects.toMatchObject({ code: 'CONTEXT_UNAVAILABLE' });
      expect(fixture.create).toHaveBeenCalledTimes(1);
      expect(fixture.modify).not.toHaveBeenCalled();
    });

    it('rolls back a unit whose physical native device disagrees with the existing one', async () => {
      const existing = fakeComponent({
        Designator: 'U995',
        UniqueId: 'gge9950',
        SubPartName: 'OPA2333AIDR.1',
        Component: { uuid: 'native-1', name: 'OPA2333AIDR', libraryUuid: 'lib-1' },
      });
      const fixture = groupedNativeFixture({
        inventory: [existing],
        nativeSource: { uuid: 'different-physical-id', name: 'OPA2333AIDR', libraryUuid: 'lib-1' },
      });
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).rejects.toMatchObject({ code: 'SUBPART_READBACK_FAILED', data: { rolledBack: true } });
      expect(fixture.remove).toHaveBeenCalledWith('placed-new');
    });

    it.each([
      ['failed native modify', { modifyFails: true }],
      ['wrong native identity readback', { readbackMismatch: true }],
      ['rollback did not remove primitive', { modifyFails: true, deleteFails: true }],
      ['rollback operation threw', { modifyFails: true, deleteThrows: true }],
    ])('reports %s without false success', async (_case, options) => {
      const fixture = groupedNativeFixture(options);
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', fixture.request),
      ).rejects.toMatchObject({
        code: 'SUBPART_READBACK_FAILED',
        data: {
          primitiveId: 'placed-new',
          rolledBack: !options.deleteFails && !options.deleteThrows,
        },
      });
      expect(fixture.remove).toHaveBeenCalledTimes(1);
    });

    it('rejects physical identity parameters without a requested subpart', async () => {
      const fixture = groupedNativeFixture();
      await expect(
        fixture.dispatcher.dispatch('schematic.placeComponent', {
          deviceItem: fixture.request.deviceItem,
          x: 10,
          y: 20,
          designator: 'U995',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
      expect(fixture.create).not.toHaveBeenCalled();
    });

    it('places normally when subPartName is omitted', async () => {
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const get = vi.fn(async () => ({ uuid: 'dev-1', libraryUuid: 'lib-1' }));
      const dispatcher = createDispatcher(
        makeToolkit({ LIB_Device: { get }, SCH_PrimitiveComponent: { create } }),
      );

      const result = await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem: { uuid: 'dev-1', libraryUuid: 'lib-1' },
        x: 10,
        y: 20,
      });

      expect(create).toHaveBeenCalledWith({ uuid: 'dev-1', libraryUuid: 'lib-1' }, 10, 20);
      expect(result).toMatchObject({ primitiveId: 'comp1' });
    });
  });

  describe('schematic.placeComponent mirror and BOM/PCB flags', () => {
    function placeToolkit() {
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const modify = vi.fn(async () => true);
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get: vi.fn(async () => ({ uuid: 'dev-1', libraryUuid: 'lib-1' })) },
          SCH_PrimitiveComponent: { create, get: vi.fn(async () => fakeComponent()), modify },
        }),
      );
      return { create, modify, dispatcher };
    }
    const deviceItem = { uuid: 'dev-1', libraryUuid: 'lib-1' };

    it('applies mirror, addIntoBom and addIntoPcb after create instead of dropping them', async () => {
      const { create, modify, dispatcher } = placeToolkit();

      const result = await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem,
        x: 10,
        y: 20,
        mirror: true,
        addIntoBom: false,
        addIntoPcb: false,
      });

      expect(create).toHaveBeenCalledWith(deviceItem, 10, 20);
      expect(modify).toHaveBeenCalledTimes(1);
      expect(modify).toHaveBeenCalledWith(
        'comp1',
        expect.objectContaining({
          rotation: 0,
          mirror: true,
          addIntoBom: false,
          addIntoPcb: false,
          designator: 'C1',
          uniqueId: 'uid1',
        }),
      );
      expect(result).toMatchObject({ mirror: true, addIntoBom: false, addIntoPcb: false });
    });

    it('applies rotation together with the flags in one modify', async () => {
      const { modify, dispatcher } = placeToolkit();

      await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem,
        x: 10,
        y: 20,
        rotation: 90,
        addIntoBom: false,
      });

      expect(modify).toHaveBeenCalledTimes(1);
      expect(modify).toHaveBeenCalledWith(
        'comp1',
        expect.objectContaining({
          rotation: 90,
          mirror: false,
          addIntoBom: false,
          addIntoPcb: true,
        }),
      );
    });

    it('preserves the automatic designator when applying placement flags', async () => {
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const modify = vi.fn(async () => true);
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get: vi.fn(async () => ({ uuid: 'dev-1', libraryUuid: 'lib-1' })) },
          SCH_PrimitiveComponent: {
            create,
            get: vi.fn(async () => fakeComponent({ Designator: 'C?' })),
            getAll: vi.fn(async () => [{ getState_Designator: () => 'C2' }]),
            modify,
          },
        }),
      );

      const result = await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem,
        x: 10,
        y: 20,
        mirror: true,
      });

      expect(modify).toHaveBeenCalledTimes(2);
      expect(modify).toHaveBeenNthCalledWith(
        1,
        'comp1',
        expect.objectContaining({ designator: 'C3' }),
      );
      expect(modify).toHaveBeenNthCalledWith(2, 'comp1', expect.objectContaining({ mirror: true }));
      expect(result).toMatchObject({ designator: 'C3', mirror: true });
    });

    it('does not report requested flags when the component state cannot be read', async () => {
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const modify = vi.fn(async () => true);
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get: vi.fn(async () => ({ uuid: 'dev-1', libraryUuid: 'lib-1' })) },
          SCH_PrimitiveComponent: {
            create,
            get: vi.fn(async () => {
              throw new Error('get failed');
            }),
            modify,
          },
        }),
      );

      const result = await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem,
        x: 10,
        y: 20,
        addIntoPcb: false,
      });

      expect(modify).not.toHaveBeenCalled();
      expect(result).not.toHaveProperty('addIntoPcb');
    });

    it('does not report requested flags when native modify throws', async () => {
      const create = vi.fn(async () => ({ primitiveId: 'comp1' }));
      const modify = vi.fn(async () => {
        throw new Error('modify unavailable');
      });
      const dispatcher = createDispatcher(
        makeToolkit({
          LIB_Device: { get: vi.fn(async () => ({ uuid: 'dev-1', libraryUuid: 'lib-1' })) },
          SCH_PrimitiveComponent: { create, get: vi.fn(async () => fakeComponent()), modify },
        }),
      );

      const result = await dispatcher.dispatch('schematic.placeComponent', {
        deviceItem,
        x: 10,
        y: 20,
        addIntoBom: false,
      });

      expect(modify).toHaveBeenCalledOnce();
      expect(result).not.toHaveProperty('addIntoBom');
    });

    it('does not modify a placement that asks for none of them', async () => {
      const { modify, dispatcher } = placeToolkit();

      await dispatcher.dispatch('schematic.placeComponent', { deviceItem, x: 10, y: 20 });

      expect(modify).not.toHaveBeenCalled();
    });
  });
});
