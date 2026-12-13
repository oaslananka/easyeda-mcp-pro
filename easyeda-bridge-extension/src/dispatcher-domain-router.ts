import type { BoardInspectionOperations } from './board-inspection.js';
import type { CanvasOperations } from './canvas-operations.js';
import type { DesignRuleCheckOperations } from './design-rule-check-operations.js';
import type { ExportOperations } from './export-operations.js';
import type { ExtensionRpcOperations } from './extension-rpc-operations.js';
import type { PcbMutationOperations } from './pcb-mutation-operations.js';
import type { PcbReadOperations } from './pcb-read-operations.js';
import type { PcbWriteOperations } from './pcb-write-operations.js';
import type { ProjectOperations } from './project-operations.js';
import type { createDeviceMetadataOperations } from './device-metadata-operations.js';
import type { ReadOnlyOperations } from './read-only-operations.js';
import type { SchematicTransactionOperations } from './schematic-transaction-operations.js';
import { assertSchematicReadOperationScope } from './schematic-read-scope.js';
import type { SystemApiOperations } from './system-api-operations.js';

export interface DispatcherDomainRouterDependencies {
  deviceMetadataOperations: ReturnType<typeof createDeviceMetadataOperations>;
  projectOperations: ProjectOperations;
  readOnlyOperations: ReadOnlyOperations;
  schematicTransactionOperations: SchematicTransactionOperations;
  systemApiOperations: SystemApiOperations;
  boardInspection: BoardInspectionOperations;
  exportOperations: ExportOperations;
  extensionRpcOperations: ExtensionRpcOperations;
  designRuleCheckOperations: DesignRuleCheckOperations;
  canvasOperations: CanvasOperations;
  pcbWriteOperations: PcbWriteOperations;
  pcbMutationOperations: PcbMutationOperations;
  pcbReadOperations: PcbReadOperations;
}

export type DispatcherDomainRouteResult = { handled: false } | { handled: true; value: unknown };

export interface DispatcherDomainRouter {
  methodList: readonly string[];
  tryDispatch(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<DispatcherDomainRouteResult>;
}

type DomainMethodHandler = (params: Record<string, unknown>) => Promise<unknown>;

interface DomainRoute {
  method: string;
  handle: DomainMethodHandler;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

function offsetNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function assertRouterSchematicScope(method: string, params: Record<string, unknown>): void {
  assertSchematicReadOperationScope(params, method);
}

export function createDispatcherDomainRouter(
  dependencies: DispatcherDomainRouterDependencies,
): DispatcherDomainRouter {
  const pcbListRoutes: DomainRoute[] = Object.entries({
    'pcb.listComponents': dependencies.pcbReadOperations.listComponents,
    'pcb.listFills': dependencies.pcbReadOperations.listFills,
    'pcb.listPours': dependencies.pcbReadOperations.listPours,
    'pcb.listRegions': dependencies.pcbReadOperations.listRegions,
    'pcb.listTracks': dependencies.pcbReadOperations.listTracks,
    'pcb.listVias': dependencies.pcbReadOperations.listVias,
  }).map(([method, read]) => ({
    method,
    handle: (params) => read(optionalNumber(params.limit), offsetNumber(params.offset)),
  }));

  const routes: DomainRoute[] = Object.entries({
    'library.updateDeviceMetadata': (params) =>
      dependencies.deviceMetadataOperations.updateDeviceMetadata(params),
    'api.call': (params) => dependencies.systemApiOperations.apiCall(params),
    'api.read': (params) => dependencies.systemApiOperations.apiRead(params),
    'api.execute': (params) => dependencies.systemApiOperations.apiExecute(params),
    'board.preview3d': (params) => dependencies.exportOperations.preview3d(params),
    'board.export3d': (params) => dependencies.exportOperations.export3d(params),
    'board.exportGerbers': (params) => dependencies.exportOperations.exportGerbers(params),
    'document.activate': (params) => dependencies.projectOperations.activateDocument(params),
    'board.getDimensions': () => dependencies.boardInspection.getDimensions(),
    'board.getDesignRules': () => dependencies.boardInspection.getDesignRules(),
    'board.getFeatures': () => dependencies.boardInspection.getFeatures(),
    'board.getStackup': () => dependencies.boardInspection.getStackup(),
    'board.listLayers': () => dependencies.boardInspection.listLayers(),
    'canvas.capture': (params) => dependencies.canvasOperations.capture(params),
    'canvas.captureRegion': (params) => dependencies.canvasOperations.captureRegion(params),
    'canvas.locate': (params) => dependencies.canvasOperations.locate(params),
    'design.drc': () => dependencies.designRuleCheckOperations.runDrc(),
    'design.erc': () => dependencies.designRuleCheckOperations.runErc(),
    'design.ruleCheck': () => dependencies.designRuleCheckOperations.runRuleCheck(),
    'export.designFile': (params) => dependencies.exportOperations.exportDesignFile(params),
    'export.netlist': (params) => dependencies.exportOperations.exportNetlist(params),
    'export.odb': (params) => dependencies.exportOperations.exportOdb(params),
    'export.pdf': (params) => dependencies.exportOperations.exportPdf(params),
    'export.pickPlace': (params) => dependencies.exportOperations.exportPickPlace(params),
    'extension.rpcCall': (params) => dependencies.extensionRpcOperations.call(params),
    'pcb.addSilkscreenLine': (params) => dependencies.pcbWriteOperations.addSilkscreenLine(params),
    'pcb.addText': (params) => dependencies.pcbWriteOperations.addText(params),
    'pcb.addTrack': (params) => dependencies.pcbWriteOperations.addTrack(params),
    'pcb.addVia': (params) => dependencies.pcbWriteOperations.addVia(params),
    'pcb.addZone': (params) => dependencies.pcbMutationOperations.addZone(params),
    'pcb.deleteComponent': (params) => dependencies.pcbMutationOperations.deleteComponents(params),
    'pcb.exportBom': (params) => dependencies.exportOperations.exportPcbBom(params),
    'pcb.exportRouteContext': (params) => dependencies.exportOperations.exportRouteContext(params),
    'pcb.listComponentPadConnections': (params) =>
      dependencies.pcbReadOperations.listComponentPadConnections(
        params.componentPrimitiveId as string,
        params.padNumber as string,
        params.onlyCentreConnection,
      ),
    'pcb.listPourAnnulusGeometry': (params) =>
      dependencies.pcbReadOperations.listPourAnnulusGeometry(params),
    'pcb.listViaLineAdjacency': (params) =>
      dependencies.pcbReadOperations.listViaLineAdjacency(
        params.viaPrimitiveId as string,
        params.expectedNet as string,
        params.includeViaTypeMetadata,
      ),
    'pcb.zonePreflight': (params) =>
      params.rectangle === undefined
        ? dependencies.pcbReadOperations.zonePreflight(
            params.netName as string,
            params.layer as number,
          )
        : dependencies.pcbReadOperations.zonePreflight(
            params.netName as string,
            params.layer as number,
            params.rectangle as { x: number; y: number; width: number; height: number },
          ),
    ...Object.fromEntries(pcbListRoutes.map(({ method, handle }) => [method, handle])),
    'pcb.modifyComponent': (params) => dependencies.pcbMutationOperations.modifyComponent(params),
    'pcb.rebuildCopper': (params) => dependencies.pcbMutationOperations.rebuildCopper(params),
    'project.list': (params) => dependencies.projectOperations.list(params),
    'project.close': (params) => dependencies.projectOperations.close(params),
    'project.export': (params) => dependencies.projectOperations.export(params),
    'project.open': (params) => dependencies.projectOperations.open(params),
    'project.create': (params) => dependencies.projectOperations.create(params),
    'pcb.importFromSchematic': (params) =>
      dependencies.projectOperations.importSchematicToPcb(params),
    'project.save': (params) => dependencies.projectOperations.save(params),
    'bom.generate': (params) => dependencies.readOnlyOperations.generateBom(params),
    'bom.validate': () => dependencies.readOnlyOperations.validateBom(),
    'inventory.getPrice': () => dependencies.readOnlyOperations.inventoryGetPrice(),
    'inventory.search': () => dependencies.readOnlyOperations.inventorySearch(),
    'library.getDeviceByLcscId': (params) =>
      dependencies.readOnlyOperations.getDeviceByLcscId(params),
    'library.getDeviceSubParts': (params) =>
      dependencies.readOnlyOperations.getDeviceSubParts(params),
    'schematic.deletePrimitive': async (params) => {
      const token = dependencies.schematicTransactionOperations.beginNativeWireMutation();
      const result =
        params.expectedPrimitiveSnapshot === undefined
          ? await dependencies.schematicTransactionOperations.deletePrimitives(params.primitiveIds)
          : await dependencies.schematicTransactionOperations.deletePrimitives(
              params.primitiveIds,
              params.expectedPrimitiveSnapshot,
              {
                projectId: params.expectedProjectUuid as string,
                documentId: params.expectedSchematicPageUuid as string,
              },
            );
      dependencies.schematicTransactionOperations.finishNativeWireMutation(
        token,
        'delete',
        result.deleted,
      );
      return result;
    },
    'schematic.getNetDetail': (params) => dependencies.readOnlyOperations.getNetDetail(params),
    'schematic.getPinNoConnect': (params) =>
      dependencies.readOnlyOperations.getPinNoConnect(params),
    'schematic.getPrimitiveSnapshot': (params) =>
      dependencies.readOnlyOperations.getPrimitiveSnapshot(params),
    'schematic.getSheetInfo': (params) => dependencies.readOnlyOperations.getSheetInfo(params),
    'schematic.listComponents': (params) => dependencies.readOnlyOperations.listComponents(params),
    'schematic.listNets': (params) => dependencies.readOnlyOperations.listNets(params),
    'schematic.listPrimitiveIds': (params) =>
      dependencies.readOnlyOperations.listPrimitiveIds(params),
    'schematic.listRectangles': () => dependencies.readOnlyOperations.listRectangles(),
    'schematic.modifyPrimitive': (params) =>
      dependencies.schematicTransactionOperations.modifyPrimitive(
        params.primitiveId as string,
        (params.property as Record<string, unknown>) || {},
      ),
    'schematic.primitiveBounds': (params) =>
      dependencies.readOnlyOperations.primitiveBounds(params),
    'schematic.recreatePrimitiveSnapshot': (params) =>
      dependencies.schematicTransactionOperations.recreatePrimitiveSnapshot(params.snapshot),
    'schematic.restorePrimitiveSnapshot': (params) =>
      dependencies.schematicTransactionOperations.restorePrimitiveSnapshot(params.snapshot),
    'schematic.searchDevice': (params) => dependencies.readOnlyOperations.searchDevice(params),
    'schematic.validateNetlist': (params) =>
      dependencies.readOnlyOperations.validateNetlist(params),
    'system.apiInventory': (params) => dependencies.systemApiOperations.apiInventory(params),
    'system.getStatus': () => dependencies.systemApiOperations.getStatus(),
    'system.inspectComponents': (params) =>
      dependencies.systemApiOperations.inspectComponents(params),
    'system.inspectWires': (params) => dependencies.systemApiOperations.inspectWires(params),
  } satisfies Record<string, DomainMethodHandler>).map(([method, handle]) => ({ method, handle }));
  const methodList = Object.freeze(
    routes.map((route) => route.method).sort((left, right) => left.localeCompare(right)),
  );

  return {
    methodList,
    async tryDispatch(method, params = {}) {
      const route = routes.find((candidate) => candidate.method === method);
      if (!route) return { handled: false };
      assertRouterSchematicScope(method, params);
      const schematicScoped =
        params.projectId !== undefined &&
        (method.startsWith('schematic.list') ||
          method === 'system.inspectWires' ||
          method === 'schematic.getSheetInfo');
      const scoped =
        schematicScoped ||
        method.startsWith('pcb.list') ||
        (params.projectId !== undefined && /^board\.(get|list)/.test(method));
      return {
        handled: true,
        value: await (scoped
          ? dependencies.pcbReadOperations.readProjectScoped(
              params.projectId as string,
              () => route.handle(params),
              schematicScoped
                ? method === 'schematic.getSheetInfo' &&
                  (params.scope === 'all_pages' ||
                    params.scope === 'page' ||
                    params.pageUuid !== undefined)
                  ? null
                  : 1
                : 3,
            )
          : route.handle(params)),
      };
    },
  };
}
