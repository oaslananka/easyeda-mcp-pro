import { type ToolContext } from '../tools/types.js';
import { fetchComponentPins, type BridgeSchematicPin } from '../tools/schematic-helpers.js';
import { requireNativePrimitiveId } from './model-identity.js';
import type {
  Point,
  RawComponentInput,
  RawNetInput,
  RawNoConnectInput,
  RawSchematicSnapshot,
  RawWireInput,
} from './geometry-model.js';

interface BridgeComponentItem {
  primitiveId?: string;
  reference?: string;
  deviceUuid?: string;
  deviceLibraryUuid?: string;
  deviceName?: string;
  symbolName?: string;
  x?: number;
  y?: number;
  rotation?: number;
}

interface BridgeComponentPage {
  total?: number;
  items?: BridgeComponentItem[];
}

interface BridgeNetNode {
  component?: string;
  pin?: string;
}

interface BridgeNet {
  netName?: string;
  nodes?: BridgeNetNode[];
}

interface BridgeWireSample {
  primitiveId?: string;
  line?: number[];
  net?: string;
}

interface BridgeWirePage {
  total?: number;
  samples?: BridgeWireSample[];
}

/** `system.inspectWires` returns a flat [x1,y1,x2,y2,...] polyline per wire. */
function wirePointsFromLine(line: number[] | undefined): Point[] {
  const points: Point[] = [];
  if (!line) return points;
  for (let i = 0; i + 1 < line.length; i += 2) {
    const x = line[i];
    const y = line[i + 1];
    if (x === undefined || y === undefined) continue;
    points.push({ x, y });
  }
  return points;
}

/** Retain explicit native pin-state evidence without guessing a marker identity. */
function collectNativeNoConnects(
  pins: readonly BridgeSchematicPin[],
  componentReference: string | undefined,
  nativePinIds: Set<string>,
  noConnects: RawNoConnectInput[],
): void {
  for (const pin of pins) {
    if (pin.primitiveId) {
      if (nativePinIds.has(pin.primitiveId)) {
        throw new Error('Duplicate native pin identity in live schematic snapshot.');
      }
      nativePinIds.add(pin.primitiveId);
    }
    if (pin.noConnected !== true) continue;
    if (!pin.primitiveId) {
      throw new Error('Native no-connect evidence is missing an exact pin identity.');
    }
    noConnects.push({
      // A pin-state witness, not an independently addressable native marker ID.
      runtimePrimitiveId: `native-pin-no-connect:${pin.primitiveId}`,
      pinPrimitiveId: pin.primitiveId,
      componentReference: componentReference,
      pinNumber: pin.pinNumber,
      raw: { source: 'native-pin-state' },
    });
  }
}

export interface GatherLiveSchematicSnapshotOptions {
  /** Page size used when paging schematic.listComponents. */
  pageSize?: number;
}

/**
 * Reads every component (with per-component pins) and net from the live bridge and
 * assembles a RawSchematicSnapshot suitable for buildSchematicModel.
 *
 * There is no bulk pins-for-all-components bridge method, so this issues one
 * `api.call SCH_PrimitiveComponent.getAllPinsByPrimitiveId` round-trip per component
 * (via fetchComponentPins) -- the same sequential pattern already used in production
 * by scanSheetForPinCollisions (src/workflows/collision.ts) for the same reason.
 */
export async function gatherLiveSchematicSnapshot(
  ctx: ToolContext,
  projectId: string,
  options: GatherLiveSchematicSnapshotOptions = {},
): Promise<RawSchematicSnapshot> {
  const pageSize = options.pageSize ?? 500;
  const componentItems: BridgeComponentItem[] = [];
  let offset = 0;
  for (;;) {
    const page = await ctx.bridge.call<
      { projectId: string; limit: number; offset: number },
      BridgeComponentPage
    >('schematic.listComponents', { projectId, limit: pageSize, offset });
    const items = page?.items ?? [];
    componentItems.push(...items);
    const total = page?.total ?? items.length;
    offset += items.length;
    if (items.length === 0 || offset >= total) break;
  }

  const components: RawComponentInput[] = [];
  const noConnects: RawNoConnectInput[] = [];
  const nativePinIds = new Set<string>();
  for (const item of componentItems) {
    const primitiveId = requireNativePrimitiveId(item.primitiveId, 'component');
    const pins = await fetchComponentPins(ctx, primitiveId);
    collectNativeNoConnects(pins, item.reference, nativePinIds, noConnects);
    components.push({
      runtimePrimitiveId: primitiveId,
      reference: item.reference,
      deviceName: item.deviceName,
      symbolName: item.symbolName,
      position: item.x !== undefined && item.y !== undefined ? { x: item.x, y: item.y } : undefined,
      pins: pins.map((pin) => ({
        runtimePrimitiveId: pin.primitiveId || undefined,
        number: pin.pinNumber,
        name: pin.pinName,
        electricalType: pin.pinType,
        position: { x: pin.x, y: pin.y },
        raw: { rotation: pin.rotation, pinLength: pin.pinLength },
      })),
      raw: {
        rotation: item.rotation,
        deviceUuid: item.deviceUuid,
        deviceLibraryUuid: item.deviceLibraryUuid,
      },
    });
  }

  const rawNets = await ctx.bridge.call<{ projectId: string }, BridgeNet[]>('schematic.listNets', {
    projectId,
  });

  const nets: RawNetInput[] = (rawNets ?? []).map((net) => ({
    name: net.netName,
    nodes: (net.nodes ?? []).map((node) => ({
      componentReference: node.component,
      pinNumber: node.pin,
    })),
  }));

  const wireSamples: BridgeWireSample[] = [];
  const wirePageSize = 50;
  let wireOffset = 0;
  for (;;) {
    const page = await ctx.bridge.call<{ limit: number; offset: number }, BridgeWirePage>(
      'system.inspectWires',
      { limit: wirePageSize, offset: wireOffset },
    );
    const samples = page?.samples ?? [];
    wireSamples.push(...samples);
    const total = page?.total ?? samples.length;
    wireOffset += samples.length;
    if (samples.length === 0 || wireOffset >= total) break;
  }

  const wires: RawWireInput[] = wireSamples.map((wire) => ({
    runtimePrimitiveId: requireNativePrimitiveId(wire.primitiveId, 'wire'),
    netName: wire.net || undefined,
    points: wirePointsFromLine(wire.line),
  }));

  return {
    document: { projectId },
    components,
    nets,
    wires,
    noConnects: noConnects.sort((a, b) => a.runtimePrimitiveId.localeCompare(b.runtimePrimitiveId)),
  };
}
