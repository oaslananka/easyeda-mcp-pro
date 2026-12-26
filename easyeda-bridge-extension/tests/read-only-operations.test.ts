import { describe, expect, it, vi } from 'vitest';
import { createReadOnlyOperations } from '../src/read-only-operations.js';

function createDependencies(overrides: Record<string, unknown> = {}) {
  return {
    callFirst: vi.fn(async (paths: string[], ...args: unknown[]) => ({ paths, args })),
    schematicTransactionOperations: {
      getPrimitiveSnapshot: vi.fn(async (primitiveId: string, kind?: string) => ({
        primitiveId,
        kind,
      })),
      listPrimitiveIds: vi.fn(async (primitiveKind: unknown) => ({ primitiveKind })),
    },
    schematicComponentInspection: {
      listComponents: vi.fn(async (limit?: number, offset?: number, allPages?: unknown) => ({
        limit,
        offset,
        allPages,
        items: [],
      })),
    },
    schematicInspection: {
      getSheetInfo: vi.fn(async () => ({ sheet: true })),
      primitiveBounds: vi.fn(async (primitiveIds: unknown) => ({ primitiveIds })),
      listRectangles: vi.fn(async () => [{ id: 'rect-1' }]),
    },
    listNets: vi.fn(async () => []),
    getNetDetail: vi.fn(async (netName: string, operationTimeoutMs: unknown) => ({
      netName,
      operationTimeoutMs,
    })),
    getPinNoConnect: vi.fn(async (componentPrimitiveId: string, pinNumber: string) => ({
      componentPrimitiveId,
      pinNumber,
      noConnected: true,
    })),
    findFloatingPins: vi.fn(async () => ({ floatingPins: [], partRefs: [] })),
    runSchematicCheck: vi.fn(async () => ({ errorCount: 0, warningCount: 0, passed: true })),
    logRecoverableError: vi.fn(),
    ...overrides,
  };
}

describe('read-only dispatcher operations', () => {
  it('delegates schematic inspection and transaction reads with existing coercion semantics', async () => {
    const dependencies = createDependencies();
    const operations = createReadOnlyOperations(dependencies as any);

    await expect(operations.listNets()).resolves.toEqual([]);
    await expect(
      operations.getNetDetail({ netName: 'VBUS', operationTimeoutMs: 1234 }),
    ).resolves.toEqual({ netName: 'VBUS', operationTimeoutMs: 1234 });
    await expect(
      operations.getPrimitiveSnapshot({ primitiveId: 'p1', expectedPrimitiveKind: 'text' }),
    ).resolves.toEqual({ primitiveId: 'p1', kind: 'text' });
    await expect(
      operations.getPrimitiveSnapshot({ primitiveId: 'p2', expectedPrimitiveKind: 42 }),
    ).resolves.toEqual({ primitiveId: 'p2', kind: undefined });
    await expect(operations.listPrimitiveIds({ primitiveKind: 'wire' })).resolves.toEqual({
      primitiveKind: 'wire',
    });
    await operations.listPrimitiveIds({
      primitiveKind: 'text',
      requireVerifiedInventory: true,
      includeNativeParts: true,
    });
    expect(dependencies.schematicTransactionOperations.listPrimitiveIds).toHaveBeenLastCalledWith(
      'text',
      false,
      true,
    );
    await operations.listPrimitiveIds({ primitiveKind: 'text', requireVerifiedInventory: 'true' });
    expect(dependencies.schematicTransactionOperations.listPrimitiveIds).toHaveBeenLastCalledWith(
      'text',
      false,
    );
    await operations.listPrimitiveIds({ primitiveKind: 'component', includeNativeParts: true });
    expect(dependencies.schematicTransactionOperations.listPrimitiveIds).toHaveBeenLastCalledWith(
      'component',
      true,
    );
    await operations.listPrimitiveIds({ primitiveKind: 'component', includeNativeParts: 'true' });
    expect(dependencies.schematicTransactionOperations.listPrimitiveIds).toHaveBeenLastCalledWith(
      'component',
      false,
    );
    await expect(
      operations.listComponents({ limit: 2, offset: 3, allPages: false }),
    ).resolves.toMatchObject({
      limit: 2,
      offset: 3,
      allPages: false,
    });
    await expect(operations.listComponents({ limit: 'bad', offset: 'bad' })).resolves.toMatchObject(
      {
        limit: undefined,
        offset: 0,
      },
    );
    await expect(operations.getSheetInfo()).resolves.toEqual({ sheet: true });
    await expect(operations.getSheetInfo({ pageUuid: 'page-2' })).resolves.toEqual({ sheet: true });
    expect(dependencies.schematicInspection.getSheetInfo).toHaveBeenLastCalledWith({
      pageUuid: 'page-2',
    });
    await expect(operations.primitiveBounds({ primitiveIds: ['p1'] })).resolves.toEqual({
      primitiveIds: ['p1'],
    });
    await expect(operations.listRectangles()).resolves.toEqual([{ id: 'rect-1' }]);
    await expect(
      operations.getPinNoConnect({ primitiveId: 'cmp-1', pinNumber: '2' }),
    ).resolves.toEqual({ componentPrimitiveId: 'cmp-1', pinNumber: '2', noConnected: true });
  });

  it('enforces schematic scope support before direct focused reads', async () => {
    const dependencies = createDependencies();
    const operations = createReadOnlyOperations(dependencies as any);

    await expect(operations.listNets({ scope: 'page', pageUuid: 'page-2' })).rejects.toMatchObject({
      code: 'PAGE_SCOPE_UNSUPPORTED',
      data: expect.objectContaining({ operation: 'schematic.listNets' }),
    });
    expect(dependencies.listNets).not.toHaveBeenCalled();

    await expect(
      operations.getNetDetail({ netName: 'VBUS', scope: 'all_pages' }),
    ).rejects.toMatchObject({
      code: 'PAGE_SCOPE_UNSUPPORTED',
      data: expect.objectContaining({ operation: 'schematic.getNetDetail' }),
    });
    expect(dependencies.getNetDetail).not.toHaveBeenCalled();

    await expect(
      operations.validateNetlist({ scope: 'page', pageUuid: 'page-2' }),
    ).rejects.toMatchObject({
      code: 'PAGE_SCOPE_UNSUPPORTED',
      data: expect.objectContaining({ operation: 'schematic.validateNetlist' }),
    });
    expect(dependencies.findFloatingPins).not.toHaveBeenCalled();
  });

  it('maps component scope without changing selector-less legacy all-pages behavior', async () => {
    const dependencies = createDependencies();
    const operations = createReadOnlyOperations(dependencies as any);

    await operations.listComponents({ limit: 2, offset: 1 });
    expect(dependencies.schematicComponentInspection.listComponents).toHaveBeenNthCalledWith(
      1,
      2,
      1,
      undefined,
    );

    await operations.listComponents({ scope: 'focused', limit: 2, offset: 1 });
    expect(dependencies.schematicComponentInspection.listComponents).toHaveBeenNthCalledWith(
      2,
      2,
      1,
      false,
    );

    await operations.listComponents({ scope: 'all_pages', limit: 2, offset: 1 });
    expect(dependencies.schematicComponentInspection.listComponents).toHaveBeenNthCalledWith(
      3,
      2,
      1,
      true,
    );

    await expect(
      operations.listComponents({ scope: 'page', pageUuid: 'page-2' }),
    ).rejects.toMatchObject({ code: 'PAGE_SCOPE_UNSUPPORTED' });
    expect(dependencies.schematicComponentInspection.listComponents).toHaveBeenCalledTimes(3);
  });

  it('preserves device search and LCSC lookup argument order/defaults', async () => {
    const dependencies = createDependencies();
    const operations = createReadOnlyOperations(dependencies as any);

    await operations.searchDevice({
      key: 'NE555',
      libraryUuid: 'lib-1',
      classification: 'IC',
      symbolType: 'symbol',
      itemsOfPage: 20,
      page: 2,
    });
    expect(dependencies.callFirst).toHaveBeenNthCalledWith(
      1,
      ['LIB_Device.search', 'lib_Device.search'],
      'NE555',
      'lib-1',
      'IC',
      'symbol',
      20,
      2,
    );

    await operations.getDeviceByLcscId({ lcscId: 123, libraryUuid: 'lib-2' });
    expect(dependencies.callFirst).toHaveBeenNthCalledWith(
      2,
      ['LIB_Device.getByLcscIds'],
      ['123'],
      'lib-2',
      false,
    );

    await operations.getDeviceByLcscId({});
    expect(dependencies.callFirst).toHaveBeenNthCalledWith(
      3,
      ['LIB_Device.getByLcscIds'],
      [''],
      undefined,
      false,
    );
  });

  it('reads #995 exact library subparts without any design mutation', async () => {
    const callFirst = vi.fn(async () => ({
      uuid: 'dev-1',
      libraryUuid: 'lib-1',
      name: 'OPA2333AIDR',
      subPartNames: ['A', 'B'],
      association: { footprintUuid: 'footprint-1' },
    }));
    const ops = createReadOnlyOperations(createDependencies({ callFirst }) as any);
    const result = await ops.getDeviceSubParts({ deviceUuid: 'dev-1', libraryUuid: 'lib-1' });

    expect(callFirst).toHaveBeenCalledExactlyOnceWith(
      ['LIB_Device.get', 'lib_Device.get'],
      'dev-1',
      'lib-1',
    );
    expect(result).toEqual({
      deviceUuid: 'dev-1',
      libraryUuid: 'lib-1',
      name: 'OPA2333AIDR',
      subPartNames: ['A', 'B'],
      multiUnit: true,
      declaredFootprintUuid: 'footprint-1',
      evidenceScope: 'library-metadata',
    });
  });

  it('does not misrepresent missing #995 subpart metadata as a verified single-part device', async () => {
    const callFirst = vi.fn(async () => ({ uuid: 'dev-2', libraryUuid: 'lib-1', name: 'Unknown' }));
    const ops = createReadOnlyOperations(createDependencies({ callFirst }) as any);
    await expect(
      ops.getDeviceSubParts({ deviceUuid: 'dev-2', libraryUuid: 'lib-1' }),
    ).resolves.toMatchObject({ not_available: true, reason: 'SUBPART_METADATA_UNAVAILABLE' });
  });

  it('refuses #995 a library getter that returns another device identity', async () => {
    const callFirst = vi.fn(async () => ({
      uuid: 'wrong-device',
      libraryUuid: 'lib-1',
      subPartNames: ['A', 'B'],
    }));
    const ops = createReadOnlyOperations(createDependencies({ callFirst }) as any);
    await expect(
      ops.getDeviceSubParts({ deviceUuid: 'dev-1', libraryUuid: 'lib-1' }),
    ).resolves.toMatchObject({ not_available: true, reason: 'LIBRARY_SOURCE_MISMATCH' });
  });

  it.each([
    ['missing device', undefined, 'DEVICE_NOT_FOUND'],
    ['array response', [], 'DEVICE_NOT_FOUND'],
    ['string response', 'untrusted', 'DEVICE_NOT_FOUND'],
    [
      'wrong library',
      { uuid: 'dev-1', libraryUuid: 'wrong-lib', subPartNames: ['A'] },
      'LIBRARY_SOURCE_MISMATCH',
    ],
    [
      'non-array units',
      { uuid: 'dev-1', libraryUuid: 'lib-1', subPartNames: 'A' },
      'SUBPART_METADATA_UNAVAILABLE',
    ],
    [
      'mixed units',
      { uuid: 'dev-1', libraryUuid: 'lib-1', subPartNames: ['A', 42] },
      'SUBPART_METADATA_UNAVAILABLE',
    ],
    [
      'empty unit name',
      { uuid: 'dev-1', libraryUuid: 'lib-1', subPartNames: ['A', ''] },
      'SUBPART_METADATA_UNAVAILABLE',
    ],
  ])('does not turn #995 %s into success', async (_, raw, reason) => {
    const callFirst = vi.fn(async () => raw);
    const ops = createReadOnlyOperations(createDependencies({ callFirst }) as any);
    await expect(
      ops.getDeviceSubParts({ deviceUuid: 'dev-1', libraryUuid: 'lib-1' }),
    ).resolves.toMatchObject({ not_available: true, reason });
    expect(callFirst).toHaveBeenCalledOnce();
  });

  it.each([
    ['no association', undefined, undefined],
    ['invalid association', ['not-a-map'], undefined],
    ['non-string footprint', { footprintUuid: 42 }, undefined],
    ['valid footprint', { footprintUuid: 'foot-2' }, 'foot-2'],
  ])(
    'reports #995 single-unit source metadata with %s',
    async (_, association, expectedFootprint) => {
      const callFirst = vi.fn(async () => ({
        uuid: 'dev-1',
        libraryUuid: 'lib-1',
        name: 42,
        subPartNames: [],
        association,
      }));
      const ops = createReadOnlyOperations(createDependencies({ callFirst }) as any);
      await expect(
        ops.getDeviceSubParts({ deviceUuid: 'dev-1', libraryUuid: 'lib-1' }),
      ).resolves.toMatchObject({
        deviceUuid: 'dev-1',
        libraryUuid: 'lib-1',
        subPartNames: [],
        multiUnit: false,
        declaredFootprintUuid: expectedFootprint,
        evidenceScope: 'library-metadata',
      });
    },
  );

  it('builds netlist validation output and surfaces inferred/native warnings', async () => {
    const floatingPins = [{ primitiveId: 'u2', designator: 'U2', pinNumber: '3' }];
    const dependencies = createDependencies({
      listNets: vi.fn(async () => [
        {
          netName: 'GND',
          nodes: [
            { component: 'U1', pin: '1' },
            { component: 'U1', pin: '2' },
          ],
        },
      ]),
      findFloatingPins: vi.fn(async () => ({ floatingPins, partRefs: ['U1', 'U2'] })),
      runSchematicCheck: vi.fn(async () => ({ errorCount: 2, warningCount: 1, passed: false })),
    });
    const operations = createReadOnlyOperations(dependencies as any);

    await expect(operations.validateNetlist()).resolves.toEqual({
      nets: [
        {
          netName: 'GND',
          refs: ['U1'],
          pins: ['1', '2'],
          hasNetFlag: true,
        },
      ],
      floatingPins,
      wiresWithoutNetlist: [],
      nativeErc: { errorCount: 2, warningCount: 1, passed: false },
      warnings: [
        '1 pin(s) are not connected to any net.',
        '1 component(s) have no net connections.',
        expect.stringContaining('Native ERC reports 2 error(s)'),
      ],
    });
  });

  it('keeps validation conclusive when there are no inferred/native findings', async () => {
    const dependencies = createDependencies({
      listNets: vi.fn(async () => [{ netName: 'VCC', nodes: [{ component: 'U1', pin: '1' }] }]),
      findFloatingPins: vi.fn(async () => ({ floatingPins: [], partRefs: ['U1'] })),
      runSchematicCheck: vi.fn(async () => ({ errorCount: 0, warningCount: 2, passed: true })),
    });
    const operations = createReadOnlyOperations(dependencies as any);

    await expect(operations.validateNetlist()).resolves.toMatchObject({
      nativeErc: { errorCount: 0, warningCount: 2, passed: true },
      warnings: [],
    });
  });

  it('logs a native ERC read failure without discarding inferred validation evidence', async () => {
    const nativeError = new Error('native ERC unavailable');
    const dependencies = createDependencies({
      listNets: vi.fn(async () => []),
      findFloatingPins: vi.fn(async () => ({
        floatingPins: [{ primitiveId: 'r1', designator: 'R1', pinNumber: '1' }],
        partRefs: ['R1'],
      })),
      runSchematicCheck: vi.fn(async () => {
        throw nativeError;
      }),
    });
    const operations = createReadOnlyOperations(dependencies as any);

    await expect(operations.validateNetlist()).resolves.toMatchObject({
      nativeErc: undefined,
      warnings: [
        '1 pin(s) are not connected to any net.',
        '1 component(s) have no net connections.',
      ],
    });
    expect(dependencies.logRecoverableError).toHaveBeenCalledWith(
      'validateNetlist: native ERC cross-check failed',
      nativeError,
    );
  });

  it('groups BOM entries by value, LCSC, and footprint while preserving fallback keys', async () => {
    const items = [
      {
        reference: 'R1',
        value: '10k',
        footprint: '0603',
        lcsc: 'C1',
        manufacturer: 'Maker',
      },
      {
        reference: 'R2',
        value: '10k',
        footprint: '0603',
        lcsc: 'C1',
        manufacturer: 'Maker',
      },
      {
        reference: 'C1',
        value: '',
        footprint: '',
        lcsc: '',
        manufacturer: undefined,
      },
    ];
    const dependencies = createDependencies({
      schematicComponentInspection: {
        listComponents: vi.fn(async () => ({ items })),
      },
    });
    const operations = createReadOnlyOperations(dependencies as any);

    await expect(operations.generateBom({})).resolves.toEqual([
      {
        reference: 'R1, R2',
        value: '10k',
        footprint: '0603',
        lcsc: 'C1',
        quantity: 2,
        manufacturer: 'Maker',
      },
      {
        reference: 'C1',
        value: '',
        footprint: '',
        lcsc: '',
        quantity: 1,
        manufacturer: undefined,
      },
    ]);
    await operations.generateBom({ groupBy: 'lcsc' });
    await operations.generateBom({ groupBy: 'footprint' });
    await expect(operations.validateBom()).resolves.toEqual({
      totalParts: 3,
      missing: [],
      obsolete: [],
      alternates: [],
    });
  });

  it('reads the BOM from the focused page of a one-page schematic', async () => {
    const listComponents = vi.fn(async () => ({
      items: [{ reference: 'R1', value: '10k', footprint: '0603', lcsc: 'C1' }],
    }));
    const operations = createReadOnlyOperations(
      createDependencies({
        callFirst: vi.fn(async ([path]: string[]) => {
          if (path !== 'DMT_Schematic.getCurrentSchematicInfo') throw new Error(path);
          return { uuid: 's1', name: 'Main', page: [{ uuid: 'p1', name: 'P1' }] };
        }),
        schematicComponentInspection: { listComponents },
      }) as any,
    );
    await expect(operations.generateBom({})).resolves.toMatchObject([
      { reference: 'R1', quantity: 1 },
    ]);
    await expect(operations.validateBom()).resolves.toMatchObject({ totalParts: 1 });
    expect(listComponents.mock.calls).toEqual([
      [undefined, 0, false],
      [undefined, 0, false],
    ]);
  });

  it('does not read any part when the open pages belong to different schematics', async () => {
    const listComponents = vi.fn(async () => ({ items: [] }));
    const operations = createReadOnlyOperations(
      createDependencies({
        callFirst: vi.fn(async ([path]: string[]) => {
          if (path !== 'DMT_Schematic.getAllSchematicsInfo') return undefined;
          return [
            { uuid: 's1', name: 'Main' },
            { uuid: 's2', name: 'Power' },
          ];
        }),
        schematicComponentInspection: { listComponents },
      }) as any,
    );
    await expect(operations.generateBom({})).rejects.toThrow('BOM_SCHEMATIC_NOT_FOCUSED');
    await expect(operations.validateBom()).rejects.toThrow('BOM_SCHEMATIC_NOT_FOCUSED');
    expect(listComponents).not.toHaveBeenCalled();
  });

  it('counts a real two-unit schematic device as one physical BOM component', async () => {
    const units = [
      {
        primitiveId: 'symbol-1',
        reference: 'U7',
        value: 'AMP',
        footprint: 'SOIC-8',
        lcsc: 'C100',
        manufacturer: 'TI',
        manufacturerId: 'AMP-8',
        uniqueId: 'physical-7',
        deviceUuid: 'device-7',
        deviceLibraryUuid: 'library-7',
        subPartName: 'AMP.1',
      },
      {
        primitiveId: 'symbol-2',
        reference: 'U7',
        value: 'AMP',
        footprint: 'SOIC-8',
        lcsc: 'C100',
        manufacturer: 'TI',
        manufacturerId: 'AMP-8',
        uniqueId: 'physical-7',
        deviceUuid: 'device-7',
        deviceLibraryUuid: 'library-7',
        subPartName: 'AMP.2',
      },
    ];
    const dependencies = createDependencies({
      schematicComponentInspection: {
        listComponents: vi.fn(async () => ({ total: 2, items: units })),
      },
    });
    const operations = createReadOnlyOperations(dependencies as any);
    await expect(operations.generateBom({})).resolves.toMatchObject([
      { reference: 'U7', quantity: 1, value: 'AMP', footprint: 'SOIC-8' },
    ]);
    await expect(operations.validateBom()).resolves.toMatchObject({ totalParts: 1 });
  });

  it.each([
    ['distinct physical IDs with a duplicate reference', { uniqueId: 'physical-8' }],
    ['mismatched physical device', { deviceUuid: 'wrong-device' }],
    ['mismatched library', { deviceLibraryUuid: 'other-library' }],
    ['mismatched BOM part identity', { manufacturerId: 'different-part' }],
    ['repeated same unit', { subPartName: 'AMP.1' }],
    ['missing unit identity', { subPartName: undefined }],
  ])('refuses ambiguous BOM identity: %s', async (_reason, override) => {
    const first = {
      primitiveId: 'symbol-1',
      reference: 'U7',
      value: 'AMP',
      footprint: 'SOIC-8',
      lcsc: 'C100',
      manufacturer: 'TI',
      manufacturerId: 'AMP-8',
      uniqueId: 'physical-7',
      deviceUuid: 'device-7',
      deviceLibraryUuid: 'library-7',
      subPartName: 'AMP.1',
    };
    const second = { ...first, primitiveId: 'symbol-2', subPartName: 'AMP.2', ...override };
    const operations = createReadOnlyOperations(
      createDependencies({
        schematicComponentInspection: {
          listComponents: vi.fn(async () => ({ items: [first, second] })),
        },
      }) as any,
    );
    await expect(operations.generateBom({})).rejects.toThrow(/BOM.*IDENTITY|BOM.*AMBIGUOUS/);
  });

  it('groups native units without library UUIDs only when both share a verified symbol UUID', async () => {
    const first = {
      reference: 'U7',
      uniqueId: 'physical-7',
      deviceUuid: 'device-7',
      deviceLibraryUuid: '',
      symbolUuid: 'symbol-7',
      subPartName: 'AMP.1',
      value: 'AMP',
      footprint: 'SOIC-8',
      lcsc: 'C100',
    };
    const operations = createReadOnlyOperations(
      createDependencies({
        schematicComponentInspection: {
          listComponents: vi.fn(async () => ({
            items: [first, { ...first, subPartName: 'AMP.2' }],
          })),
        },
      }) as any,
    );
    await expect(operations.generateBom({})).resolves.toMatchObject([
      { reference: 'U7', quantity: 1, value: 'AMP' },
    ]);
    await expect(operations.validateBom()).resolves.toMatchObject({ totalParts: 1 });
  });

  it.each([
    ['missing symbol UUID', { symbolUuid: '' }],
    ['different symbol UUID', { symbolUuid: 'other-symbol' }],
    ['one library UUID supplied', { deviceLibraryUuid: 'library-7' }],
    ['different device UUID', { deviceUuid: 'other-device' }],
    ['different physical ID', { uniqueId: 'physical-8' }],
    ['conflicting footprint', { footprint: 'QFN-16' }],
    ['repeated subpart', { subPartName: 'AMP.1' }],
  ])('does not merge native multi-unit identity with %s', async (_, changed) => {
    const first = {
      reference: 'U7',
      uniqueId: 'physical-7',
      deviceUuid: 'device-7',
      deviceLibraryUuid: '',
      symbolUuid: 'symbol-7',
      subPartName: 'AMP.1',
      value: 'AMP',
      footprint: 'SOIC-8',
      lcsc: 'C100',
    };
    const operations = createReadOnlyOperations(
      createDependencies({
        schematicComponentInspection: {
          listComponents: vi.fn(async () => ({
            items: [first, { ...first, subPartName: 'AMP.2', ...changed }],
          })),
        },
      }) as any,
    );
    await expect(operations.generateBom({})).rejects.toThrow('BOM_IDENTITY_AMBIGUOUS');
  });

  it('preserves distinct physical units even when their part numbers match', async () => {
    const base = {
      value: 'AMP',
      footprint: 'SOIC-8',
      lcsc: 'C100',
      manufacturer: 'TI',
      manufacturerId: 'AMP-8',
      deviceUuid: 'device-7',
      deviceLibraryUuid: 'library-7',
      subPartName: 'AMP.1',
    };
    const operations = createReadOnlyOperations(
      createDependencies({
        schematicComponentInspection: {
          listComponents: vi.fn(async () => ({
            items: [
              { ...base, reference: 'U7', uniqueId: 'physical-7' },
              { ...base, reference: 'U8', uniqueId: 'physical-8' },
            ],
          })),
        },
      }) as any,
    );
    await expect(operations.generateBom({})).resolves.toMatchObject([
      { reference: 'U7, U8', quantity: 2 },
    ]);
  });

  it('refuses to merge two symbols when the first unit identity is absent', async () => {
    const primary = {
      reference: 'U7',
      uniqueId: 'physical-7',
      deviceUuid: 'device-7',
      deviceLibraryUuid: 'library-7',
      subPartName: undefined,
      value: 'AMP',
      footprint: 'SOIC-8',
      lcsc: 'C100',
    };
    const ops = createReadOnlyOperations(
      createDependencies({
        schematicComponentInspection: {
          listComponents: vi.fn(async () => ({
            items: [primary, { ...primary, subPartName: 'AMP.2' }],
          })),
        },
      }) as any,
    );
    await expect(ops.generateBom({})).rejects.toThrow(/BOM_IDENTITY_AMBIGUOUS/);
  });

  it('excludes explicit non-BOM units without changing the physical quantity', async () => {
    const primary = {
      reference: 'U7',
      uniqueId: 'physical-7',
      deviceUuid: 'device-7',
      deviceLibraryUuid: 'library-7',
      subPartName: 'AMP.1',
      addIntoBom: true,
      value: 'AMP',
      footprint: 'SOIC-8',
      lcsc: 'C100',
    };
    const noBom = {
      reference: 'TP1',
      uniqueId: 'physical-tp',
      deviceUuid: 'device-tp',
      deviceLibraryUuid: 'library-tp',
      subPartName: 'TP.1',
      addIntoBom: false,
      value: 'TP',
      footprint: 'PAD',
      lcsc: '',
    };
    const ops = createReadOnlyOperations(
      createDependencies({
        schematicComponentInspection: {
          listComponents: vi.fn(async () => ({
            items: [primary, { ...primary, subPartName: 'AMP.2', addIntoBom: false }, noBom],
          })),
        },
      }) as any,
    );
    await expect(ops.generateBom({})).resolves.toMatchObject([{ reference: 'U7', quantity: 1 }]);
    await expect(ops.validateBom()).resolves.toMatchObject({ totalParts: 1 });
  });

  it('keeps inventory placeholders explicitly empty', async () => {
    const operations = createReadOnlyOperations(createDependencies() as any);

    await expect(operations.inventorySearch()).resolves.toEqual([]);
    await expect(operations.inventoryGetPrice()).resolves.toBeNull();
  });
});
