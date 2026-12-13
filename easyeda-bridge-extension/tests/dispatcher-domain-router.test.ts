import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createDispatcherDomainRouter } from '../src/dispatcher-domain-router.js';
import {
  assertSchematicReadScopeSupported,
  resolveSchematicReadSelector,
} from '../src/schematic-read-scope.js';

function createDependencies() {
  return {
    deviceMetadataOperations: {
      updateDeviceMetadata: vi.fn(async () => ({
        status: 'preview' as const,
        writeOutcome: 'not_attempted' as const,
        libraryUuid: '',
        deviceUuid: '',
        verified: false,
        requested: {},
        changedFields: [],
        preservationChecks: [],
        errors: [],
      })),
    },
    projectOperations: {
      list: vi.fn(async () => ({ status: 'ok', projects: [], complete: true })),
      close: vi.fn(async () => ({ success: false, status: 'dirty_state_unavailable' })),
      open: vi.fn(async (params: Record<string, unknown>) => ({ method: 'project.open', params })),
      save: vi.fn(async (_params: Record<string, unknown>) => undefined),
      export: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'project.export',
        params,
      })),
      activateDocument: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'document.activate',
        params,
      })),
      create: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'project.create',
        params,
      })),
      importSchematicToPcb: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'pcb.importFromSchematic',
        params,
      })),
    },
    boardInspection: {
      requireActivePcbContext: vi.fn(async () => undefined),
      listLayers: vi.fn(async () => 'layers'),
      getStackup: vi.fn(async () => 'stackup'),
      getDesignRules: vi.fn(async () => 'design-rules'),
      getDimensions: vi.fn(async () => 'dimensions'),
      getFeatures: vi.fn(async () => 'features'),
    },
    exportOperations: {
      preview3d: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'preview3d',
        params,
      })),
      export3d: vi.fn(async (params: Record<string, unknown>) => ({ method: '3d', params })),
      exportGerbers: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'gerbers',
        params,
      })),
      exportPcbBom: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'pcb-bom',
        params,
      })),
      exportRouteContext: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'route',
        params,
      })),
      exportPickPlace: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'pick-place',
        params,
      })),
      exportPdf: vi.fn(async (params: Record<string, unknown>) => ({ method: 'pdf', params })),
      exportNetlist: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'netlist',
        params,
      })),
      exportOdb: vi.fn(async (params: Record<string, unknown>) => ({ method: 'odb', params })),
      exportDesignFile: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'design-file',
        params,
      })),
    },
    extensionRpcOperations: {
      call: vi.fn(async (params: Record<string, unknown>) => ({ method: 'extension-rpc', params })),
    },
    designRuleCheckOperations: {
      runDrc: vi.fn(async () => 'drc'),
      runErc: vi.fn(async () => 'erc'),
      runRuleCheck: vi.fn(async () => 'rule-check'),
      runSchematicCheck: vi.fn(async () => 'schematic-check'),
    },
    canvasOperations: {
      capture: vi.fn(async (params: Record<string, unknown>) => ({ method: 'capture', params })),
      captureRegion: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'capture-region',
        params,
      })),
      locate: vi.fn(async (params: Record<string, unknown>) => ({ method: 'locate', params })),
    },
    pcbWriteOperations: {
      addTrack: vi.fn(async (params: Record<string, unknown>) => ({ method: 'track', params })),
      addText: vi.fn(async (params: Record<string, unknown>) => ({ method: 'text', params })),
      addSilkscreenLine: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'silk',
        params,
      })),
      addVia: vi.fn(async (params: Record<string, unknown>) => ({ method: 'via', params })),
    },
    pcbMutationOperations: {
      addZone: vi.fn(async (params: Record<string, unknown>) => ({ method: 'zone', params })),
      rebuildCopper: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'rebuild-copper',
        params,
      })),
      deleteComponents: vi.fn(async (params: Record<string, unknown>) => ({ deleted: params })),
      modifyComponent: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'modify',
        params,
      })),
    },
    pcbReadOperations: {
      readProjectScoped: vi.fn(async (_id: string, read: () => Promise<unknown>) => read()),
      zonePreflight: vi.fn(async (netName: string, layer: number) => ({
        netName,
        layer,
        readyToApply: false,
      })),
      listFills: vi.fn(async (limit?: number, offset?: number) => ({
        method: 'fills',
        limit,
        offset,
      })),
      listPours: vi.fn(async (limit?: number, offset?: number) => ({
        method: 'pours',
        limit,
        offset,
      })),
      listRegions: vi.fn(async (limit?: number, offset?: number) => ({
        method: 'regions',
        limit,
        offset,
      })),
      listComponents: vi.fn(async (limit?: number, offset?: number) => ({
        method: 'components',
        limit,
        offset,
      })),
      listTracks: vi.fn(async (limit?: number, offset?: number) => ({
        method: 'tracks',
        limit,
        offset,
      })),
      listVias: vi.fn(async (limit?: number, offset?: number) => ({
        method: 'vias',
        limit,
        offset,
      })),
      listComponentPadConnections: vi.fn(
        async (componentPrimitiveId: string, padNumber: string) => ({
          method: 'pad-connections',
          componentPrimitiveId,
          padNumber,
        }),
      ),
      listPourAnnulusGeometry: vi.fn(async (declaration: unknown) => ({
        method: 'pour-annulus',
        declaration,
      })),
      listViaLineAdjacency: vi.fn(async (viaPrimitiveId: string, expectedNet: string) => ({
        method: 'via-line-adjacency',
        viaPrimitiveId,
        expectedNet,
      })),
      deletePrimitives: vi.fn(async () => ({ deleted: [], notFound: [] })),
    },
    schematicTransactionOperations: {
      noteNativeWireMutation: vi.fn(),
      beginNativeWireMutation: vi.fn(() => 1),
      finishNativeWireMutation: vi.fn(),
      deletePrimitives: vi.fn(async (primitiveIds: unknown) => ({
        method: 'schematic.deletePrimitive',
        primitiveIds,
      })),
      recreatePrimitiveSnapshot: vi.fn(async (snapshot: unknown) => ({
        method: 'schematic.recreatePrimitiveSnapshot',
        snapshot,
      })),
      restorePrimitiveSnapshot: vi.fn(async (snapshot: unknown) => ({
        method: 'schematic.restorePrimitiveSnapshot',
        snapshot,
      })),
      modifyPrimitive: vi.fn(async (primitiveId: string, property: Record<string, unknown>) => ({
        method: 'schematic.modifyPrimitive',
        primitiveId,
        property,
      })),
      getPrimitiveSnapshot: vi.fn(),
      listPrimitiveIds: vi.fn(),
    },
    readOnlyOperations: {
      listNets: vi.fn(async () => ({ method: 'schematic.listNets' })),
      getNetDetail: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.getNetDetail',
        params,
      })),
      getPrimitiveSnapshot: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.getPrimitiveSnapshot',
        params,
      })),
      listPrimitiveIds: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.listPrimitiveIds',
        params,
      })),
      listComponents: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.listComponents',
        params,
      })),
      getSheetInfo: vi.fn(async () => ({ method: 'schematic.getSheetInfo' })),
      primitiveBounds: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.primitiveBounds',
        params,
      })),
      searchDevice: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.searchDevice',
        params,
      })),
      listRectangles: vi.fn(async () => ({ method: 'schematic.listRectangles' })),
      getPinNoConnect: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'schematic.getPinNoConnect',
        params,
      })),
      validateNetlist: vi.fn(async () => ({ method: 'schematic.validateNetlist' })),
      getDeviceByLcscId: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'library.getDeviceByLcscId',
        params,
      })),
      getDeviceSubParts: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'library.getDeviceSubParts',
        params,
      })),
      generateBom: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'bom.generate',
        params,
      })),
      validateBom: vi.fn(async () => ({ method: 'bom.validate' })),
      inventorySearch: vi.fn(async () => []),
      inventoryGetPrice: vi.fn(async () => null),
    },
    systemApiOperations: {
      apiRead: vi.fn(async (params: Record<string, unknown>) => ({ method: 'api.read', params })),
      apiCall: vi.fn(async (params: Record<string, unknown>) => ({ method: 'api.call', params })),
      apiExecute: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'api.execute',
        params,
      })),
      apiInventory: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'system.apiInventory',
        params,
      })),
      getStatus: vi.fn(async () => 'status'),
      inspectComponents: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'system.inspectComponents',
        params,
      })),
      inspectWires: vi.fn(async (params: Record<string, unknown>) => ({
        method: 'system.inspectWires',
        params,
      })),
    },
  };
}

const expectedMethods = [
  'api.call',
  'api.execute',
  'api.read',
  'board.export3d',
  'board.exportGerbers',
  'board.getDesignRules',
  'board.getDimensions',
  'board.getFeatures',
  'board.getStackup',
  'board.listLayers',
  'board.preview3d',
  'bom.generate',
  'bom.validate',
  'canvas.capture',
  'canvas.captureRegion',
  'canvas.locate',
  'design.drc',
  'design.erc',
  'design.ruleCheck',
  'document.activate',
  'export.designFile',
  'export.netlist',
  'export.odb',
  'export.pdf',
  'export.pickPlace',
  'extension.rpcCall',
  'inventory.getPrice',
  'inventory.search',
  'library.getDeviceByLcscId',
  'library.getDeviceSubParts',
  'library.updateDeviceMetadata',
  'pcb.addSilkscreenLine',
  'pcb.addText',
  'pcb.addTrack',
  'pcb.addVia',
  'pcb.addZone',
  'pcb.deleteComponent',
  'pcb.exportBom',
  'pcb.exportRouteContext',
  'pcb.importFromSchematic',
  'pcb.listComponentPadConnections',
  'pcb.listComponents',
  'pcb.listFills',
  'pcb.listPourAnnulusGeometry',
  'pcb.listPours',
  'pcb.listRegions',
  'pcb.listTracks',
  'pcb.listViaLineAdjacency',
  'pcb.listVias',
  'pcb.modifyComponent',
  'pcb.rebuildCopper',
  'pcb.zonePreflight',
  'project.close',
  'project.create',
  'project.export',
  'project.list',
  'project.open',
  'project.save',
  'schematic.deletePrimitive',
  'schematic.getNetDetail',
  'schematic.getPinNoConnect',
  'schematic.getPrimitiveSnapshot',
  'schematic.getSheetInfo',
  'schematic.listComponents',
  'schematic.listNets',
  'schematic.listPrimitiveIds',
  'schematic.listRectangles',
  'schematic.modifyPrimitive',
  'schematic.primitiveBounds',
  'schematic.recreatePrimitiveSnapshot',
  'schematic.restorePrimitiveSnapshot',
  'schematic.searchDevice',
  'schematic.validateNetlist',
  'system.apiInventory',
  'system.getStatus',
  'system.inspectComponents',
  'system.inspectWires',
];

describe('createDispatcherDomainRouter', () => {
  it('publishes a stable sorted list of every extracted domain method', () => {
    const router = createDispatcherDomainRouter(createDependencies());
    expect(router.methodList).toEqual(expectedMethods);
    expect(router.methodList).toEqual([...router.methodList].sort());
  });

  it.each([
    'pcb.listComponents',
    'pcb.listFills',
    'pcb.listPours',
    'pcb.listRegions',
    'pcb.listTracks',
    'pcb.listVias',
  ])('enforces native project identity for %s before reading primitives', async (method) => {
    const deps = createDependencies();
    const router = createDispatcherDomainRouter(deps);
    await router.tryDispatch(method, { projectId: 'verified-project-uuid', limit: 3, offset: 1 });
    expect(deps.pcbReadOperations.readProjectScoped).toHaveBeenCalledWith(
      'verified-project-uuid',
      expect.any(Function),
      3,
    );
  });

  it('passes the exact selected pour declaration through the focused PCB scope', async () => {
    const deps = createDependencies();
    const router = createDispatcherDomainRouter(deps);
    const request = {
      projectId: 'verified-project-uuid',
      pourPrimitiveId: 'p1',
      expectedNet: 'GND',
      expectedLayer: 1,
      pads: [{ componentPrimitiveId: 'c1', designator: 'U1', padNumber: '3', primitiveId: 'g1' }],
    };
    const result = await router.tryDispatch('pcb.listPourAnnulusGeometry', request);
    expect(result).toEqual({
      handled: true,
      value: { method: 'pour-annulus', declaration: request },
    });
    expect(deps.pcbReadOperations.readProjectScoped).toHaveBeenCalledWith(
      request.projectId,
      expect.any(Function),
      3,
    );
    expect(deps.pcbReadOperations.listPourAnnulusGeometry).toHaveBeenCalledWith(request);
  });

  it.each([
    ['board.getDimensions', 'getDimensions'],
    ['board.getDesignRules', 'getDesignRules'],
    ['board.getFeatures', 'getFeatures'],
    ['board.getStackup', 'getStackup'],
    ['board.listLayers', 'listLayers'],
  ] as const)(
    'verifies the supplied project identity before the %s native read and rejects wrong projects',
    async (method, reader) => {
      const deps = createDependencies();
      deps.pcbReadOperations.readProjectScoped.mockImplementation(async (projectId, read) => {
        if (projectId !== 'focused-project') throw new Error('PCB project identity mismatch');
        return read();
      });
      const router = createDispatcherDomainRouter(deps);

      await expect(router.tryDispatch(method, { projectId: 'unrelated-project' })).rejects.toThrow(
        'PCB project identity mismatch',
      );
      expect(deps.boardInspection[reader]).not.toHaveBeenCalled();

      const expectedValues = {
        getDimensions: 'dimensions',
        getDesignRules: 'design-rules',
        getFeatures: 'features',
        getStackup: 'stackup',
        listLayers: 'layers',
      };
      await expect(router.tryDispatch(method, { projectId: 'focused-project' })).resolves.toEqual({
        handled: true,
        value: expectedValues[reader],
      });
      expect(deps.pcbReadOperations.readProjectScoped).toHaveBeenCalledWith(
        'focused-project',
        expect.any(Function),
        3,
      );
      expect(deps.boardInspection[reader]).toHaveBeenCalledTimes(1);
    },
  );

  it('preserves legacy board reads without a projectId while rejecting an explicit blank identity', async () => {
    const deps = createDependencies();
    deps.pcbReadOperations.readProjectScoped.mockImplementation(async (projectId, read) => {
      if (!projectId) throw new Error('PCB project identity unavailable');
      return read();
    });
    const router = createDispatcherDomainRouter(deps);

    await expect(router.tryDispatch('board.getDimensions')).resolves.toEqual({
      handled: true,
      value: 'dimensions',
    });
    expect(deps.pcbReadOperations.readProjectScoped).not.toHaveBeenCalled();
    await expect(router.tryDispatch('board.getDimensions', { projectId: '' })).rejects.toThrow(
      'PCB project identity unavailable',
    );
    expect(deps.boardInspection.getDimensions).toHaveBeenCalledTimes(1);
  });

  it('delegates exact methods without changing parameters or results', async () => {
    const dependencies = createDependencies();
    const router = createDispatcherDomainRouter(dependencies);
    const params = { value: 'preserved' };

    // Exercise lifecycle dispatch end-to-end; the read and destructive actions
    // must use their respective native project handlers with the exact input.
    await expect(router.tryDispatch('project.list', params)).resolves.toEqual({
      handled: true,
      value: { status: 'ok', projects: [], complete: true },
    });
    expect(dependencies.projectOperations.list).toHaveBeenCalledWith(params);
    await expect(router.tryDispatch('project.close', params)).resolves.toEqual({
      handled: true,
      value: { success: false, status: 'dirty_state_unavailable' },
    });
    expect(dependencies.projectOperations.close).toHaveBeenCalledWith(params);

    await expect(router.tryDispatch('project.open', params)).resolves.toEqual({
      handled: true,
      value: { method: 'project.open', params },
    });
    for (const [method, routed] of [
      ['document.activate', dependencies.projectOperations.activateDocument],
      ['project.create', dependencies.projectOperations.create],
      ['pcb.importFromSchematic', dependencies.projectOperations.importSchematicToPcb],
      ['board.export3d', dependencies.exportOperations.export3d],
      ['board.preview3d', dependencies.exportOperations.preview3d],
    ] as const) {
      await expect(router.tryDispatch(method, params)).resolves.toMatchObject({ handled: true });
      expect(routed).toHaveBeenCalledWith(params);
    }
    await expect(router.tryDispatch('project.save', params)).resolves.toEqual({
      handled: true,
      value: undefined,
    });
    await expect(router.tryDispatch('project.export', params)).resolves.toEqual({
      handled: true,
      value: { method: 'project.export', params },
    });

    await expect(router.tryDispatch('board.listLayers', params)).resolves.toEqual({
      handled: true,
      value: 'layers',
    });
    await expect(router.tryDispatch('board.getStackup', params)).resolves.toEqual({
      handled: true,
      value: 'stackup',
    });
    await expect(router.tryDispatch('board.getDesignRules', params)).resolves.toEqual({
      handled: true,
      value: 'design-rules',
    });
    await expect(router.tryDispatch('board.getDimensions', params)).resolves.toEqual({
      handled: true,
      value: 'dimensions',
    });
    await expect(router.tryDispatch('board.getFeatures', params)).resolves.toEqual({
      handled: true,
      value: 'features',
    });

    await expect(router.tryDispatch('board.exportGerbers', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'gerbers', params },
    });
    await expect(router.tryDispatch('pcb.exportBom', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'pcb-bom', params },
    });
    await expect(router.tryDispatch('pcb.exportRouteContext', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'route', params },
    });
    await expect(router.tryDispatch('export.pickPlace', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'pick-place', params },
    });
    await expect(router.tryDispatch('export.pdf', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'pdf', params },
    });
    await expect(router.tryDispatch('export.netlist', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'netlist', params },
    });
    await expect(router.tryDispatch('export.odb', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'odb', params },
    });
    await expect(router.tryDispatch('export.designFile', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'design-file', params },
    });
    await expect(router.tryDispatch('extension.rpcCall', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'extension-rpc', params },
    });

    await expect(router.tryDispatch('design.ruleCheck', params)).resolves.toEqual({
      handled: true,
      value: 'rule-check',
    });
    await expect(router.tryDispatch('design.erc', params)).resolves.toEqual({
      handled: true,
      value: 'erc',
    });
    await expect(router.tryDispatch('design.drc', params)).resolves.toEqual({
      handled: true,
      value: 'drc',
    });

    await expect(router.tryDispatch('canvas.capture', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'capture', params },
    });
    await expect(router.tryDispatch('canvas.captureRegion', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'capture-region', params },
    });
    await expect(router.tryDispatch('canvas.locate', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'locate', params },
    });

    await expect(router.tryDispatch('pcb.addTrack', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'track', params },
    });
    await expect(router.tryDispatch('pcb.addText', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'text', params },
    });
    await expect(router.tryDispatch('pcb.addSilkscreenLine', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'silk', params },
    });
    await expect(router.tryDispatch('pcb.addVia', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'via', params },
    });
    await expect(router.tryDispatch('pcb.addZone', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'zone', params },
    });
    await expect(router.tryDispatch('pcb.deleteComponent', params)).resolves.toMatchObject({
      handled: true,
      value: { deleted: params },
    });
    await expect(router.tryDispatch('pcb.modifyComponent', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'modify', params },
    });
    await expect(router.tryDispatch('pcb.rebuildCopper', params)).resolves.toMatchObject({
      handled: true,
      value: { method: 'rebuild-copper', params },
    });

    await expect(
      router.tryDispatch('pcb.zonePreflight', { netName: 'GND', layer: 2 }),
    ).resolves.toEqual({
      handled: true,
      value: { netName: 'GND', layer: 2, readyToApply: false },
    });
    expect(dependencies.pcbReadOperations.zonePreflight).toHaveBeenCalledWith('GND', 2);

    await expect(router.tryDispatch('api.call', params)).resolves.toEqual({
      handled: true,
      value: { method: 'api.call', params },
    });
    await expect(router.tryDispatch('api.execute', params)).resolves.toEqual({
      handled: true,
      value: { method: 'api.execute', params },
    });
    await expect(router.tryDispatch('system.apiInventory', params)).resolves.toEqual({
      handled: true,
      value: { method: 'system.apiInventory', params },
    });
    await expect(router.tryDispatch('system.getStatus', params)).resolves.toEqual({
      handled: true,
      value: 'status',
    });
    await expect(router.tryDispatch('system.inspectComponents', params)).resolves.toEqual({
      handled: true,
      value: { method: 'system.inspectComponents', params },
    });
    await expect(router.tryDispatch('system.inspectWires', params)).resolves.toEqual({
      handled: true,
      value: { method: 'system.inspectWires', params },
    });

    await expect(
      router.tryDispatch('schematic.deletePrimitive', { primitiveIds: ['wire-1'] }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.deletePrimitive', primitiveIds: ['wire-1'] },
    });
    const expectedPrimitiveSnapshot = {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId: 'wire-1',
      primitiveKind: 'wire',
      property: { line: [0, 0, 10, 0], net: 'N1' },
    };
    await router.tryDispatch('schematic.deletePrimitive', {
      primitiveIds: ['wire-1'],
      expectedProjectUuid: 'project-1',
      expectedSchematicPageUuid: 'page-1',
      expectedPrimitiveSnapshot,
    });
    expect(dependencies.schematicTransactionOperations.deletePrimitives).toHaveBeenLastCalledWith(
      ['wire-1'],
      expectedPrimitiveSnapshot,
      { projectId: 'project-1', documentId: 'page-1' },
    );

    const snapshot = { schemaVersion: 'schematic-primitive-snapshot/v1' };
    await expect(
      router.tryDispatch('schematic.recreatePrimitiveSnapshot', { snapshot }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.recreatePrimitiveSnapshot', snapshot },
    });
    await expect(
      router.tryDispatch('schematic.restorePrimitiveSnapshot', { snapshot }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.restorePrimitiveSnapshot', snapshot },
    });
    await expect(
      router.tryDispatch('schematic.modifyPrimitive', { primitiveId: 'text-1' }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.modifyPrimitive', primitiveId: 'text-1', property: {} },
    });

    const readOnlyMethods = [
      'schematic.getNetDetail',
      'schematic.getPinNoConnect',
      'schematic.getPrimitiveSnapshot',
      'schematic.listComponents',
      'schematic.listPrimitiveIds',
      'schematic.primitiveBounds',
      'schematic.searchDevice',
      'library.getDeviceByLcscId',
      'library.getDeviceSubParts',
      'bom.generate',
    ];
    for (const readOnlyMethod of readOnlyMethods) {
      await expect(router.tryDispatch(readOnlyMethod, params)).resolves.toEqual({
        handled: true,
        value: { method: readOnlyMethod, params },
      });
    }
    await expect(router.tryDispatch('schematic.listNets', params)).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.listNets' },
    });
    await expect(router.tryDispatch('schematic.getSheetInfo', params)).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.getSheetInfo' },
    });
    await expect(router.tryDispatch('schematic.listRectangles', params)).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.listRectangles' },
    });
    await expect(router.tryDispatch('schematic.validateNetlist', params)).resolves.toEqual({
      handled: true,
      value: { method: 'schematic.validateNetlist' },
    });
    await expect(router.tryDispatch('bom.validate', params)).resolves.toEqual({
      handled: true,
      value: { method: 'bom.validate' },
    });
    await expect(router.tryDispatch('inventory.search', params)).resolves.toEqual({
      handled: true,
      value: [],
    });
    await expect(router.tryDispatch('inventory.getPrice', params)).resolves.toEqual({
      handled: true,
      value: null,
    });
  });

  it.each(['schematic.listNets', 'schematic.listComponents'])(
    'rejects wrong native project identity for %s before reading',
    async (method) => {
      const deps = createDependencies();
      deps.pcbReadOperations.readProjectScoped.mockImplementation(async (projectId, read) => {
        if (projectId !== 'focused-schematic') {
          throw new Error('Schematic project identity mismatch');
        }
        return read();
      });
      const router = createDispatcherDomainRouter(deps);

      await expect(router.tryDispatch(method, { projectId: 'other-project' })).rejects.toThrow(
        'Schematic project identity mismatch',
      );
      expect(deps.pcbReadOperations.readProjectScoped).toHaveBeenCalled();
      const reader =
        method === 'schematic.listNets'
          ? deps.readOnlyOperations.listNets
          : deps.readOnlyOperations.listComponents;
      expect(reader).not.toHaveBeenCalled();
    },
  );

  it('preserves PCB pagination coercion', async () => {
    const dependencies = createDependencies();
    const router = createDispatcherDomainRouter(dependencies);

    await expect(
      router.tryDispatch('pcb.listFills', { projectId: 'proj-123', limit: 5, offset: 1 }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'fills', limit: 5, offset: 1 },
    });
    await expect(
      router.tryDispatch('pcb.listPours', { projectId: 'proj-123', limit: 6, offset: 2 }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'pours', limit: 6, offset: 2 },
    });
    await expect(
      router.tryDispatch('pcb.listRegions', { projectId: 'proj-123', limit: 6, offset: 2 }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'regions', limit: 6, offset: 2 },
    });
    await expect(
      router.tryDispatch('pcb.listComponents', { projectId: 'proj-123', limit: 4, offset: 2 }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'components', limit: 4, offset: 2 },
    });
    await expect(
      router.tryDispatch('pcb.listTracks', { projectId: 'proj-123', limit: '4', offset: '2' }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'tracks', limit: undefined, offset: 0 },
    });
    await expect(
      router.tryDispatch('pcb.listVias', { projectId: 'proj-123', offset: 3 }),
    ).resolves.toEqual({
      handled: true,
      value: { method: 'vias', limit: undefined, offset: 3 },
    });
  });

  it('normalizes direct schematic selector edge cases consistently', () => {
    expect(() =>
      resolveSchematicReadSelector({ scope: 'invalid-scope' }, 'schematic.getSheetInfo'),
    ).toThrowError(
      expect.objectContaining({
        code: 'PAGE_SCOPE_CONFLICT',
        data: expect.objectContaining({ requestedScope: 'invalid-scope' }),
      }),
    );
    expect(() =>
      resolveSchematicReadSelector({ scope: 'focused', pageUuid: '   ' }, 'schematic.getSheetInfo'),
    ).toThrowError(
      expect.objectContaining({
        code: 'PAGE_UUID_REQUIRED',
        data: expect.objectContaining({ requestedScope: 'focused' }),
      }),
    );
    expect(
      assertSchematicReadScopeSupported(
        undefined,
        ['focused'],
        'schematic.listNets',
        'page-aware-net-read',
      ),
    ).toEqual({});
  });

  it('rejects contradictory schematic selectors before route handlers', async () => {
    const dependencies = createDependencies();
    const router = createDispatcherDomainRouter(dependencies);

    await expect(
      router.tryDispatch('schematic.getSheetInfo', { scope: 'focused', pageUuid: 'page-2' }),
    ).rejects.toMatchObject({ code: 'PAGE_SCOPE_CONFLICT' });
    await expect(
      router.tryDispatch('schematic.getSheetInfo', { scope: 'page' }),
    ).rejects.toMatchObject({
      code: 'PAGE_UUID_REQUIRED',
    });
    await expect(
      router.tryDispatch('schematic.getSheetInfo', { pageUuid: '   ' }),
    ).rejects.toMatchObject({ code: 'PAGE_UUID_REQUIRED' });
    expect(dependencies.readOnlyOperations.getSheetInfo).not.toHaveBeenCalled();
  });

  it('describes invalid object scope values without default object stringification', async () => {
    const dependencies = createDependencies();
    const router = createDispatcherDomainRouter(dependencies);

    await expect(
      router.tryDispatch('schematic.getSheetInfo', { scope: { unexpected: true } }),
    ).rejects.toMatchObject({
      code: 'PAGE_SCOPE_CONFLICT',
      data: expect.objectContaining({ requestedScope: 'object' }),
    });
    expect(dependencies.readOnlyOperations.getSheetInfo).not.toHaveBeenCalled();
  });

  it('fails closed on unsupported schematic scopes before invoking focused route handlers', async () => {
    const dependencies = createDependencies();
    const router = createDispatcherDomainRouter(dependencies);
    const pageRequest = { scope: 'page', pageUuid: 'page-2' };

    const cases = [
      ['schematic.listNets', dependencies.readOnlyOperations.listNets],
      ['schematic.getNetDetail', dependencies.readOnlyOperations.getNetDetail],
      ['schematic.validateNetlist', dependencies.readOnlyOperations.validateNetlist],
      ['system.inspectWires', dependencies.systemApiOperations.inspectWires],
      ['design.erc', dependencies.designRuleCheckOperations.runErc],
      ['schematic.listComponents', dependencies.readOnlyOperations.listComponents],
    ] as const;

    for (const [method, handler] of cases) {
      await expect(router.tryDispatch(method, pageRequest)).rejects.toMatchObject({
        code: 'PAGE_SCOPE_UNSUPPORTED',
        data: expect.objectContaining({
          requestedScope: 'page',
          pageUuid: 'page-2',
          operation: method,
        }),
      });
      expect(handler).not.toHaveBeenCalled();
    }
  });

  it.each([{ scope: 'all_pages' }, { scope: 'page', pageUuid: 'page-2' }, { pageUuid: 'page-2' }])(
    'guards explicit sheet metadata scope by project without requiring focus: %j',
    async (selector) => {
      const dependencies = createDependencies();
      const router = createDispatcherDomainRouter(dependencies);
      const params = { projectId: 'verified-project', ...selector };

      await expect(router.tryDispatch('schematic.getSheetInfo', params)).resolves.toEqual({
        handled: true,
        value: { method: 'schematic.getSheetInfo' },
      });
      expect(dependencies.pcbReadOperations.readProjectScoped).toHaveBeenCalledWith(
        'verified-project',
        expect.any(Function),
        null,
      );
      expect(dependencies.readOnlyOperations.getSheetInfo).toHaveBeenCalledWith(params);
    },
  );

  it('forwards supported schematic selector intent to read-only routes', async () => {
    const dependencies = createDependencies();
    const router = createDispatcherDomainRouter(dependencies);

    await expect(
      router.tryDispatch('schematic.listComponents', { scope: 'focused', limit: 5 }),
    ).resolves.toMatchObject({ handled: true });
    expect(dependencies.readOnlyOperations.listComponents).toHaveBeenCalledWith({
      scope: 'focused',
      limit: 5,
    });

    await expect(
      router.tryDispatch('schematic.getSheetInfo', { pageUuid: 'page-2' }),
    ).resolves.toMatchObject({ handled: true });
    expect(dependencies.readOnlyOperations.getSheetInfo).toHaveBeenCalledWith({
      pageUuid: 'page-2',
    });
  });

  it('keeps extracted methods out of the central dispatcher switch', () => {
    const dispatcherSource = readFileSync(
      fileURLToPath(new URL('../src/dispatcher.ts', import.meta.url)),
      'utf8',
    );

    expect(dispatcherSource).toContain('domainRouter.tryDispatch(method, params)');
    for (const method of expectedMethods) {
      expect(dispatcherSource).not.toContain(`case '${method}':`);
    }
  });

  it('returns an explicit unhandled result for methods owned by the central dispatcher', async () => {
    const router = createDispatcherDomainRouter(createDependencies());
    await expect(router.tryDispatch('schematic.addWire', {})).resolves.toEqual({ handled: false });
    await expect(router.tryDispatch('not.real', {})).resolves.toEqual({ handled: false });
    await expect(router.tryDispatch('toString', {})).resolves.toEqual({ handled: false });
    await expect(router.tryDispatch('__proto__', {})).resolves.toEqual({ handled: false });
  });
});
