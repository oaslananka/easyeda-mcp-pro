import { verifyWireInventoryReadback } from './schematic-wire-inventory.js';
import {
  verifiedNativeGroundDescriptor,
  type PrivateGroundProfile,
} from './schematic-native-ground-identity.js';
import { inspectVerifiedNativeInPort } from './schematic-native-in-port-identity.js';
import {
  inspectReconstructableNativeGround,
  parseNativeGroundIsolation,
  type NativeGroundIsolationEvidence,
} from './schematic-native-ground-isolation.js';
import type { ApiRuntime } from './api-runtime.js';
import { createSchematicSnapshotRecreator } from './schematic-snapshot-recreation.js';
import {
  readNativeMarkerContext,
  parseNativeMarkerContext,
  sameNativeMarkerContext,
} from './schematic-marker-scope.js';
import { isRecord } from './utils.js';
import {
  createNativeTransactionalDeleteGuard,
  witnessedSnapshotMatches,
} from './schematic-native-delete-guard.js';

export type PublicTextAlignMode = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type SchematicPrimitiveSnapshotKind =
  'component' | 'netflag' | 'netport' | 'wire' | 'text' | 'rectangle' | 'circle' | 'polygon';

export interface SchematicPrimitiveSnapshot {
  schemaVersion: 'schematic-primitive-snapshot/v1';
  primitiveId: string;
  primitiveKind: SchematicPrimitiveSnapshotKind;
  componentType?: string;
  property: Record<string, unknown>;
  /** Native-scoped origin required for experimental marker reconstruction. */
  nativeContext?: { projectId: string; documentId: string; editorVersion: string };
  /** Read-only evidence for an isolated V4 Ground fixture, NOT delete permission. */
  nativeIsolation?: NativeGroundIsolationEvidence;
}

export interface SchematicTransactionDependencies {
  callFirst: ApiRuntime['callFirst'];
  readFirstPath: ApiRuntime['readFirstPath'];
  readState(source: unknown, key: string): unknown;
  extractPrimitiveId(source: unknown): string;
  readComponentType(source: unknown): string;
  readPinPoint(source: unknown): { x?: number; y?: number; rotation?: number };
  createBridgeError(code: string, message: string, suggestion: string, data?: unknown): Error;
  logRecoverableError(message: string, error: unknown): void;
  asPublicTextAlignMode(value: unknown): PublicTextAlignMode | undefined;
  requirePublicTextAlignMode(value: unknown, field?: string): PublicTextAlignMode;
  getCachedTextAlignMode(primitiveId: string): PublicTextAlignMode | undefined;
  setCachedTextAlignMode(primitiveId: string, alignMode: PublicTextAlignMode): void;
  deleteCachedTextAlignMode(primitiveId: string): void;
  /** Native editor version from SYS_Environment, never the untrusted MCP request. */
  getEasyedaVersion?(): string | undefined;
  /** Unit-fixture-only capability. The actual dispatcher never opts in to marker recreation. */
  allowExperimentalPowerNetFlagRecreation?(): boolean;
  /** Internal host-bound profile; ordinary dispatcher never sets this. */
  privateGroundProfile?: PrivateGroundProfile;
}

export interface SchematicTransactionOperations {
  noteNativeWireMutation(kind: 'create' | 'delete' | 'unknown', ids: string[]): void;
  beginNativeWireMutation(): number;
  finishNativeWireMutation(token: number, kind: 'create' | 'delete', ids: string[]): void;
  getPrimitiveSnapshot(
    primitiveId: string,
    expectedPrimitiveKind?: SchematicPrimitiveSnapshotKind,
  ): Promise<SchematicPrimitiveSnapshot>;
  listPrimitiveIds(
    primitiveKind: unknown,
    includeNativeParts?: boolean,
    requireVerifiedInventory?: boolean,
  ): Promise<{
    primitiveKind: SchematicPrimitiveSnapshotKind;
    primitiveIds: string[];
    inventoryVerified?: true;
  }>;
  deletePrimitives(
    primitiveIds: unknown,
    expectedPrimitiveSnapshot?: unknown,
    expectedNativeScope?: { projectId: string; documentId: string },
  ): Promise<{ success: boolean; deleted: string[]; notFound: string[] }>;
  recreatePrimitiveSnapshot(
    snapshot: unknown,
  ): Promise<{ primitiveId: string; snapshot: SchematicPrimitiveSnapshot }>;
  restorePrimitiveSnapshot(
    snapshot: unknown,
  ): Promise<{ restored: true; snapshot: SchematicPrimitiveSnapshot }>;
  modifyPrimitive(primitiveId: string, property: Record<string, unknown>): Promise<unknown>;
}

interface TextPrimitiveRead {
  publicCurrent?: unknown;
  persistentCurrent?: unknown;
  className: string;
}

type SchematicPoint = { x: number; y: number };

interface TextSnapshotRead {
  candidateFound: boolean;
  snapshot?: SchematicPrimitiveSnapshot;
}

type ModifyAttempt = { handled: false } | { handled: true; value: unknown };

const NOT_HANDLED: ModifyAttempt = { handled: false };

const COMPONENT_CLASS_PATHS = [
  'SCH_PrimitiveComponent',
  'SCH_PrimitiveComponent3',
  'sch_PrimitiveComponent',
];
const WIRE_CLASS_PATHS = ['SCH_PrimitiveWire', 'SCH_PrimitiveWire3', 'sch_PrimitiveWire'];
const TEXT_CLASS_PATHS = ['SCH_PrimitiveText', 'sch_PrimitiveText'];
const RECTANGLE_CLASS_PATHS = ['SCH_PrimitiveRectangle', 'sch_PrimitiveRectangle'];
const CIRCLE_CLASS_PATHS = ['SCH_PrimitiveCircle', 'sch_PrimitiveCircle'];
const POLYGON_CLASS_PATHS = ['SCH_PrimitivePolygon', 'sch_PrimitivePolygon'];

function handled(value: unknown): ModifyAttempt {
  return { handled: true, value };
}

/** A pin may touch a wire *between* native vertices (T-junction or stub).
 * Endpoint-only checks can silently treat that connected pin as unwired.
 * Keep this conservative: near-contact or non-finite arithmetic refuses moves.
 */
function pinTouchesSegment(pin: SchematicPoint, a: SchematicPoint, b: SchematicPoint): boolean {
  const x = pin.x - a.x;
  const y = pin.y - a.y;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const cross = x * dy - y * dx;
  const along = x * dx + y * dy;
  if (!Number.isFinite(length + cross + along)) return true;
  // Repeated vertices are common in real EasyEDA wires. A zero-length
  // segment can touch a pin only at THAT point, not every pin in the document.
  if (length <= Number.EPSILON) return Math.hypot(x, y) <= 0.001;
  const edge = 0.001 * length;
  return Math.abs(cross) <= edge && Math.min(along, length * length - along) >= -edge;
}

/** Inspect actual wire geometry without trying to rewrite wires. The native
 * modify API can return success while dropping/merging wire segments (#945).
 * Unknown shapes must not be mistaken for an unconnected schematic. */
function readWirePoints(rawLine: unknown): SchematicPoint[] | undefined {
  if (!Array.isArray(rawLine) || rawLine.length < 2) return undefined;
  const values = Array.isArray(rawLine[0])
    ? rawLine.map((pair: unknown) => (Array.isArray(pair) && pair.length === 2 ? pair : undefined))
    : rawLine.length >= 4 && rawLine.length % 2 === 0
      ? Array.from({ length: rawLine.length / 2 }, (_, i) => [rawLine[i * 2], rawLine[i * 2 + 1]])
      : [];
  if (
    values.length < 2 ||
    values.some((v) => !v || !v.every((n: unknown) => typeof n === 'number' && Number.isFinite(n)))
  ) {
    return undefined;
  }
  return (values as number[][]).map(([x, y]) => ({ x, y }));
}

function compactDefinedRecord(input: Record<string, unknown>): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) output[key] = value;
  }
  return output;
}

function componentKindFromType(componentType: string): SchematicPrimitiveSnapshotKind {
  if (componentType === 'netflag') return 'netflag';
  if (componentType === 'netport') return 'netport';
  return 'component';
}

function schematicPrimitiveClassPaths(kind: SchematicPrimitiveSnapshotKind): string[] {
  switch (kind) {
    case 'component':
    case 'netflag':
    case 'netport':
      return COMPONENT_CLASS_PATHS;
    case 'wire':
      return WIRE_CLASS_PATHS;
    case 'text':
      return TEXT_CLASS_PATHS;
    case 'rectangle':
      return RECTANGLE_CLASS_PATHS;
    case 'circle':
      return CIRCLE_CLASS_PATHS;
    case 'polygon':
      return POLYGON_CLASS_PATHS;
  }
}

async function primitiveExistsInClass(primitiveClass: any, primitiveId: string): Promise<boolean> {
  if (typeof primitiveClass.get === 'function') {
    try {
      return Boolean(await primitiveClass.get(primitiveId));
    } catch {
      return false;
    }
  }
  if (typeof primitiveClass.getAllPrimitiveId === 'function') {
    try {
      return ((await primitiveClass.getAllPrimitiveId()) || []).includes(primitiveId);
    } catch {
      return false;
    }
  }
  return false;
}

function supportsGetAndModify(primitiveClass: any): boolean {
  return (
    Boolean(primitiveClass) &&
    typeof primitiveClass.get === 'function' &&
    typeof primitiveClass.modify === 'function'
  );
}

function supportsTextModify(primitiveClass: any): boolean {
  return (
    Boolean(primitiveClass) &&
    typeof primitiveClass.modify === 'function' &&
    (typeof primitiveClass.getAll === 'function' || typeof primitiveClass.get === 'function')
  );
}

function componentMoveOrigin(
  oldX: unknown,
  oldY: unknown,
  property: Record<string, unknown>,
): SchematicPoint | undefined {
  const changesCoordinate =
    (typeof property.x === 'number' && property.x !== oldX) ||
    (typeof property.y === 'number' && property.y !== oldY);
  if (typeof oldX === 'number' && typeof oldY === 'number' && changesCoordinate) {
    return { x: oldX, y: oldY };
  }
  return undefined;
}

/** The native beta modify API accepts partial properties. Replaying unrelated
 * attributes can normalize user text (observed Description trailing space loss). */
function isPositionOnlyModification(property: Record<string, unknown>): boolean {
  const keys = Object.keys(property);
  return keys.length > 0 && keys.every((key) => key === 'x' || key === 'y');
}

function componentPositionRestore(
  expected: SchematicPrimitiveSnapshot,
  current: SchematicPrimitiveSnapshot,
): Record<string, unknown> | undefined {
  const { x, y } = expected.property;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  return witnessedSnapshotMatches(expected, { ...current, property: { ...current.property, x, y } })
    ? { x, y }
    : undefined;
}

export function createSchematicTransactionOperations(
  dependencies: SchematicTransactionDependencies,
): SchematicTransactionOperations {
  const {
    callFirst,
    readFirstPath,
    readState: safeGetState,
    extractPrimitiveId,
    readComponentType,
    readPinPoint,
    createBridgeError: newBridgeError,
    logRecoverableError,
    asPublicTextAlignMode,
    requirePublicTextAlignMode,
  } = dependencies;
  const snapshotRecreator = createSchematicSnapshotRecreator({
    callFirst,
    createBridgeError: newBridgeError,
    requirePublicTextAlignMode,
    getEasyedaVersion: dependencies.getEasyedaVersion,
    // Unit-fixture-only. The production dispatcher never supplies this flag.
    allowExperimentalPowerNetFlagRecreation: dependencies.allowExperimentalPowerNetFlagRecreation,
    privateGroundProfile: dependencies.privateGroundProfile,
  });

  // Native Pro 3.2.209 can return matching *stale* getAll/getAllPrimitiveId
  // snapshots immediately after a successful wire create/delete (#945).
  // Track the exact write IDs rather than trusting matching collection sizes.
  const pendingWireState = new Map<string, 'create' | 'delete'>();
  const unresolvedNativeMutations = new Set<number>();
  let nextNativeMutationToken = 0;

  function noteNativeWireMutation(kind: 'create' | 'delete' | 'unknown', ids: string[]): void {
    if (kind === 'unknown' || ids.length === 0) {
      unresolvedNativeMutations.add(++nextNativeMutationToken);
      return;
    }
    for (const id of ids) {
      if (!id || typeof id !== 'string') {
        unresolvedNativeMutations.add(++nextNativeMutationToken);
        continue;
      }
      pendingWireState.set(id, kind);
    }
  }

  function beginNativeWireMutation(): number {
    const token = ++nextNativeMutationToken;
    unresolvedNativeMutations.add(token);
    return token;
  }

  function finishNativeWireMutation(token: number, kind: 'create' | 'delete', ids: string[]): void {
    // Never clear the uncertain-write latch without an addressable native ID.
    if (!unresolvedNativeMutations.has(token) || ids.length === 0 || ids.some((id) => !id)) {
      return;
    }
    unresolvedNativeMutations.delete(token);
    noteNativeWireMutation(kind, ids);
  }

  function readTextState(text: TextPrimitiveRead, key: string): unknown {
    const publicValue = safeGetState(text.publicCurrent, key);
    if (publicValue !== undefined) return publicValue;
    return safeGetState(text.persistentCurrent, key);
  }

  function resolvePublicTextAlignMode(
    text: TextPrimitiveRead,
    primitiveId: string,
  ): PublicTextAlignMode | undefined {
    const publicAlignMode = asPublicTextAlignMode(safeGetState(text.publicCurrent, 'AlignMode'));
    if (publicAlignMode !== undefined) {
      dependencies.setCachedTextAlignMode(primitiveId, publicAlignMode);
      return publicAlignMode;
    }
    return dependencies.getCachedTextAlignMode(primitiveId);
  }

  async function applyNetFlagState(
    current: unknown,
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<unknown> {
    // Net markers cannot change electrical attachment without a native
    // pin/network read-back. Reuse the component orientation guard.
    const { merged, oldX, oldY } = componentModificationProperties(current, property);
    if (merged.x !== oldX || merged.y !== oldY) {
      failUnverifiedMove('Net marker move unsafe.');
    }
    const c = current as Record<string, (arg?: unknown) => unknown>;
    const applied: Record<string, unknown> = {};
    if (property.net !== undefined && typeof c.setState_Net === 'function') {
      c.setState_Net(property.net);
      applied.net = property.net;
    }
    if (typeof c.done === 'function') {
      await c.done();
    }
    return { primitiveId, componentType: readComponentType(current), applied };
  }

  async function readPrimitiveFromClass(
    paths: string[],
    primitiveId: string,
  ): Promise<{ current: unknown; className: string } | null> {
    for (const path of paths) {
      const primitiveClass = readFirstPath<any>([path]);
      if (!primitiveClass || typeof primitiveClass.get !== 'function') continue;
      try {
        const current = await primitiveClass.get(primitiveId);
        if (current) return { current, className: path };
      } catch (error) {
        logRecoverableError(`${path}.get(${primitiveId}) failed while creating snapshot`, error);
      }
    }
    return null;
  }

  /**
   * Read a schematic text through both documented public access paths.
   *
   * `get(id)` is authoritative for public enum values. In EasyEDA Pro 3.2.x it
   * can become lossy for individual fields after modify(), while `getAll()` may
   * expose internal encoded values. We therefore use getAll() only to fill
   * non-enum fields that are missing from get(id).
   */
  async function readPublicTextPrimitive(primitiveClass: any, path: string, primitiveId: string) {
    if (typeof primitiveClass.get !== 'function') return undefined;
    try {
      return await primitiveClass.get(primitiveId);
    } catch (error) {
      logRecoverableError(`${path}.get(${primitiveId}) failed while reading text`, error);
      return undefined;
    }
  }

  async function readPersistentTextPrimitive(
    primitiveClass: any,
    path: string,
    primitiveId: string,
  ) {
    if (typeof primitiveClass.getAll !== 'function') return undefined;
    try {
      const all = (await primitiveClass.getAll()) || [];
      if (!Array.isArray(all)) return undefined;
      return all.find((item) => extractPrimitiveId(item) === primitiveId);
    } catch (error) {
      logRecoverableError(`${path}.getAll() failed while reading text fallback state`, error);
      return undefined;
    }
  }

  function validatedPublicTextPrimitive(
    publicCurrent: unknown,
    persistentCurrent: unknown,
    primitiveId: string,
  ): unknown {
    if (!publicCurrent) return undefined;
    const publicPrimitiveId = extractPrimitiveId(publicCurrent);
    const identifiesRequestedPrimitive = publicPrimitiveId === primitiveId;
    const confirmedByInventory = !publicPrimitiveId && Boolean(persistentCurrent);
    return identifiesRequestedPrimitive || confirmedByInventory ? publicCurrent : undefined;
  }

  async function readTextPrimitiveFromClass(
    paths: string[],
    primitiveId: string,
  ): Promise<TextPrimitiveRead | null> {
    for (const path of paths) {
      const primitiveClass = readFirstPath<any>([path]);
      if (!primitiveClass) continue;
      const persistentCurrent = await readPersistentTextPrimitive(
        primitiveClass,
        path,
        primitiveId,
      );
      const publicCandidate = await readPublicTextPrimitive(primitiveClass, path, primitiveId);
      const publicCurrent = validatedPublicTextPrimitive(
        publicCandidate,
        persistentCurrent,
        primitiveId,
      );
      if (publicCurrent || persistentCurrent) {
        return { publicCurrent, persistentCurrent, className: path };
      }
    }
    return null;
  }

  /**
   * EasyEDA 4.1.105 materializes absent vendor strings as empty strings on a
   * position-only component modify. Both encode no vendor metadata. Canonicalize
   * only the four documented optional getters on the witnessed runtime, and
   * only after a successful getter read. Never infer a value from a missing or
   * throwing getter, trim text, or normalize nonempty/custom properties.
   */
  function readComponentVendorMetadata(
    current: unknown,
    key: 'Manufacturer' | 'ManufacturerId' | 'Supplier' | 'SupplierId',
    normalizeBlank: boolean,
  ): unknown {
    const value = safeGetState(current, key);
    if (value !== undefined || !normalizeBlank || !isRecord(current)) return value;
    const getter = current[`getState_${key}`];
    if (typeof getter !== 'function') return value;
    try {
      const observed = getter.call(current);
      return observed === undefined ? '' : observed;
    } catch (error) {
      logRecoverableError(`Failed to verify optional component metadata ${key}`, error);
      return value;
    }
  }

  function componentSnapshotProperty(
    current: unknown,
    componentType: string,
  ): Record<string, unknown> {
    if (componentType === 'netflag' || componentType === 'netport') {
      const nativeNet = safeGetState(current, 'Net');
      const ground =
        componentType === 'netflag'
          ? verifiedNativeGroundDescriptor(
              safeGetState(current, 'Component'),
              dependencies.getEasyedaVersion?.(),
              nativeNet,
              dependencies.privateGroundProfile,
            )
          : undefined;
      return compactDefinedRecord({
        x: safeGetState(current, 'X'),
        y: safeGetState(current, 'Y'),
        rotation: safeGetState(current, 'Rotation'),
        mirror: safeGetState(current, 'Mirror'),
        net: nativeNet,
        nativeSymbol: ground?.nativeSymbol,
        // These native getters are not in the public component API contract.
        // If the live runtime does not expose them, omit the discriminators:
        // do not guess from a net name, marker appearance or MCP input.
        identification:
          componentType === 'netflag'
            ? (ground?.identification ?? safeGetState(current, 'Identification'))
            : undefined,
        direction: componentType === 'netport' ? safeGetState(current, 'Direction') : undefined,
      });
    }
    const normalizeBlank =
      (componentType === 'part' || componentType === 'component') &&
      dependencies.getEasyedaVersion?.() === '4.1.105';
    return compactDefinedRecord({
      x: safeGetState(current, 'X'),
      y: safeGetState(current, 'Y'),
      rotation: safeGetState(current, 'Rotation'),
      mirror: safeGetState(current, 'Mirror'),
      addIntoBom: safeGetState(current, 'AddIntoBom'),
      addIntoPcb: safeGetState(current, 'AddIntoPcb'),
      designator: safeGetState(current, 'Designator'),
      name: safeGetState(current, 'Name'),
      uniqueId: safeGetState(current, 'UniqueId'),
      manufacturer: readComponentVendorMetadata(current, 'Manufacturer', normalizeBlank),
      manufacturerId: readComponentVendorMetadata(current, 'ManufacturerId', normalizeBlank),
      supplier: readComponentVendorMetadata(current, 'Supplier', normalizeBlank),
      supplierId: readComponentVendorMetadata(current, 'SupplierId', normalizeBlank),
      otherProperty:
        (safeGetState(current, 'OtherProperty') as Record<string, unknown> | undefined) || {},
    });
  }

  function componentSnapshot(primitiveId: string, current: unknown): SchematicPrimitiveSnapshot {
    const componentType = readComponentType(current);
    return {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId,
      primitiveKind: componentKindFromType(componentType),
      componentType,
      property: componentSnapshotProperty(current, componentType),
    };
  }

  function wireSnapshot(primitiveId: string, current: unknown): SchematicPrimitiveSnapshot {
    return {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId,
      primitiveKind: 'wire',
      property: compactDefinedRecord({
        line: safeGetState(current, 'Line'),
        net: safeGetState(current, 'Net'),
        color: safeGetState(current, 'Color'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
      }),
    };
  }

  function textSnapshot(
    primitiveId: string,
    text: TextPrimitiveRead,
    alignMode: PublicTextAlignMode,
  ): SchematicPrimitiveSnapshot {
    return {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId,
      primitiveKind: 'text',
      property: compactDefinedRecord({
        x: readTextState(text, 'X'),
        y: readTextState(text, 'Y'),
        content: readTextState(text, 'Content'),
        rotation: readTextState(text, 'Rotation'),
        color: readTextState(text, 'TextColor') ?? readTextState(text, 'Color'),
        fontName: readTextState(text, 'FontName'),
        fontSize: readTextState(text, 'FontSize'),
        bold: readTextState(text, 'Bold'),
        italic: readTextState(text, 'Italic'),
        underline: readTextState(text, 'UnderLine'),
        alignMode,
      }),
    };
  }

  function rectangleSnapshot(primitiveId: string, current: unknown): SchematicPrimitiveSnapshot {
    return {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId,
      primitiveKind: 'rectangle',
      property: compactDefinedRecord({
        x: safeGetState(current, 'TopLeftX') ?? safeGetState(current, 'X'),
        y: safeGetState(current, 'TopLeftY') ?? safeGetState(current, 'Y'),
        width: safeGetState(current, 'Width'),
        height: safeGetState(current, 'Height'),
        cornerRadius: safeGetState(current, 'CornerRadius'),
        rotation: safeGetState(current, 'Rotation'),
        color: safeGetState(current, 'Color'),
        fillColor: safeGetState(current, 'FillColor'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
        fillStyle: safeGetState(current, 'FillStyle'),
      }),
    };
  }

  function circleSnapshot(primitiveId: string, current: unknown): SchematicPrimitiveSnapshot {
    return {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId,
      primitiveKind: 'circle',
      property: compactDefinedRecord({
        centerX: safeGetState(current, 'CenterX'),
        centerY: safeGetState(current, 'CenterY'),
        radius: safeGetState(current, 'Radius'),
        color: safeGetState(current, 'Color'),
        fillColor: safeGetState(current, 'FillColor'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
        fillStyle: safeGetState(current, 'FillStyle'),
      }),
    };
  }

  function polygonSnapshot(primitiveId: string, current: unknown): SchematicPrimitiveSnapshot {
    return {
      schemaVersion: 'schematic-primitive-snapshot/v1',
      primitiveId,
      primitiveKind: 'polygon',
      property: compactDefinedRecord({
        line: safeGetState(current, 'Line'),
        color: safeGetState(current, 'Color'),
        fillColor: safeGetState(current, 'FillColor'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
      }),
    };
  }

  async function readComponentSnapshot(
    primitiveId: string,
    expectedKind?: SchematicPrimitiveSnapshotKind,
  ): Promise<SchematicPrimitiveSnapshot | null> {
    const primitive = await readPrimitiveFromClass(COMPONENT_CLASS_PATHS, primitiveId);
    if (!primitive) return null;
    const snapshot = componentSnapshot(primitiveId, primitive.current);
    return expectedKind && snapshot.primitiveKind !== expectedKind ? null : snapshot;
  }

  async function readClassSnapshot(
    primitiveId: string,
    paths: string[],
    factory: (primitiveId: string, current: unknown) => SchematicPrimitiveSnapshot,
  ): Promise<SchematicPrimitiveSnapshot | null> {
    const primitive = await readPrimitiveFromClass(paths, primitiveId);
    return primitive ? factory(primitiveId, primitive.current) : null;
  }

  async function readTextSnapshot(primitiveId: string): Promise<TextSnapshotRead> {
    const text = await readTextPrimitiveFromClass(TEXT_CLASS_PATHS, primitiveId);
    if (!text) return { candidateFound: false };
    const alignMode = resolvePublicTextAlignMode(text, primitiveId);
    return {
      candidateFound: true,
      snapshot: alignMode === undefined ? undefined : textSnapshot(primitiveId, text, alignMode),
    };
  }

  function throwUnsupportedTextSnapshot(primitiveId: string): never {
    throw newBridgeError(
      'UNSUPPORTED_RUNTIME',
      `Text ${primitiveId} did not expose a public alignMode`,
      'Retry after reloading the document. Exact text rollback requires a documented ESCH_PrimitiveTextAlignMode value from 1 through 9.',
    );
  }

  async function readSnapshotByKind(
    primitiveId: string,
    kind: SchematicPrimitiveSnapshotKind,
  ): Promise<SchematicPrimitiveSnapshot | null> {
    switch (kind) {
      case 'component':
      case 'netflag':
      case 'netport':
        return readComponentSnapshot(primitiveId, kind);
      case 'wire':
        return readClassSnapshot(primitiveId, WIRE_CLASS_PATHS, wireSnapshot);
      case 'text': {
        const text = await readTextSnapshot(primitiveId);
        if (text.candidateFound && !text.snapshot) throwUnsupportedTextSnapshot(primitiveId);
        return text.snapshot ?? null;
      }
      case 'rectangle':
        return readClassSnapshot(primitiveId, RECTANGLE_CLASS_PATHS, rectangleSnapshot);
      case 'circle':
        return readClassSnapshot(primitiveId, CIRCLE_CLASS_PATHS, circleSnapshot);
      case 'polygon':
        return readClassSnapshot(primitiveId, POLYGON_CLASS_PATHS, polygonSnapshot);
    }
  }

  async function readUnconstrainedSnapshot(
    primitiveId: string,
  ): Promise<SchematicPrimitiveSnapshot | null> {
    const component = await readComponentSnapshot(primitiveId);
    if (component) return component;
    const wire = await readClassSnapshot(primitiveId, WIRE_CLASS_PATHS, wireSnapshot);
    if (wire) return wire;

    const text = await readTextSnapshot(primitiveId);
    if (text.snapshot) return text.snapshot;
    const rectangle = await readClassSnapshot(
      primitiveId,
      RECTANGLE_CLASS_PATHS,
      rectangleSnapshot,
    );
    if (rectangle) return rectangle;
    const circle = await readClassSnapshot(primitiveId, CIRCLE_CLASS_PATHS, circleSnapshot);
    if (circle) return circle;
    const polygon = await readClassSnapshot(primitiveId, POLYGON_CLASS_PATHS, polygonSnapshot);
    if (polygon) return polygon;
    if (text.candidateFound) throwUnsupportedTextSnapshot(primitiveId);
    return null;
  }

  async function attachNativeMarkerEvidence(
    snapshot: SchematicPrimitiveSnapshot,
    beforeContext: NonNullable<SchematicPrimitiveSnapshot['nativeContext']>,
  ): Promise<void> {
    const primitiveId = snapshot.primitiveId;
    // Only an independently proven Ground-GND symbol receives the strict
    // zero-wire/pin and exact native component/attribute inventory check.
    // A missing reader or a changing page remains readable but earns NO
    // isolation evidence and NEVER authorizes a production deletion.
    const isolation =
      snapshot.primitiveKind === 'netflag' &&
      snapshot.property.identification === 'Ground' &&
      snapshot.property.nativeSymbol
        ? await inspectReconstructableNativeGround({
            markerId: primitiveId,
            readFirstPath,
            readState: safeGetState,
            extractPrimitiveId,
            privateGroundProfile: dependencies.privateGroundProfile,
          })
        : undefined;
    const portIdentity =
      snapshot.primitiveKind === 'netport'
        ? await inspectVerifiedNativeInPort(
            { readFirstPath, readState: safeGetState, extractPrimitiveId },
            primitiveId,
            snapshot.property,
          )
        : undefined;
    const afterContext = await readNativeMarkerContext(callFirst, dependencies.getEasyedaVersion);
    if (sameNativeMarkerContext(beforeContext, afterContext)) {
      snapshot.nativeContext = beforeContext;
      if (isolation) snapshot.nativeIsolation = isolation;
      if (portIdentity) Object.assign(snapshot.property, portIdentity);
    }
  }

  async function getSchematicPrimitiveSnapshot(
    primitiveId: string,
    expectedPrimitiveKind?: SchematicPrimitiveSnapshotKind,
  ): Promise<SchematicPrimitiveSnapshot> {
    if (!primitiveId) {
      throw newBridgeError(
        'INVALID_PARAMS',
        'primitiveId is required',
        'Provide the primitive ID returned by a schematic read or write operation.',
      );
    }

    // Only an explicitly typed marker query can earn native rollback scope.
    // Capture focus on BOTH sides of the primitive read to reject tab/project
    // switches that otherwise could bind a primitive to the wrong page.
    const markerKindRequested =
      expectedPrimitiveKind === 'netflag' || expectedPrimitiveKind === 'netport';
    const beforeContext = markerKindRequested
      ? await readNativeMarkerContext(callFirst, dependencies.getEasyedaVersion)
      : undefined;

    const snapshot = expectedPrimitiveKind
      ? await readSnapshotByKind(primitiveId, expectedPrimitiveKind)
      : await readUnconstrainedSnapshot(primitiveId);
    if (snapshot === null) {
      if (expectedPrimitiveKind) {
        throw newBridgeError(
          'PRIMITIVE_NOT_FOUND',
          `Primitive ${primitiveId} was not found as expected kind ${expectedPrimitiveKind}`,
          'Refresh the expected primitive inventory and retry the transaction.',
        );
      }
      throw newBridgeError(
        'PRIMITIVE_NOT_FOUND',
        `Primitive ${primitiveId} was not found in a transaction-safe schematic class`,
        'Use a component, net flag/port, wire, text, rectangle, circle, or polygon primitive ID.',
      );
    }
    if (beforeContext && snapshot.primitiveKind === expectedPrimitiveKind) {
      await attachNativeMarkerEvidence(snapshot, beforeContext);
    }
    return snapshot;
  }

  function parseSchematicPrimitiveSnapshot(input: unknown): SchematicPrimitiveSnapshot {
    if (!isRecord(input)) {
      throw newBridgeError(
        'INVALID_PARAMS',
        'snapshot must be an object',
        'Pass the exact object returned by schematic.getPrimitiveSnapshot.',
      );
    }
    const schemaVersion = input.schemaVersion;
    const primitiveId = input.primitiveId;
    const primitiveKind = input.primitiveKind;
    const property = input.property;
    const allowedKinds = new Set<SchematicPrimitiveSnapshotKind>([
      'component',
      'netflag',
      'netport',
      'wire',
      'text',
      'rectangle',
      'circle',
      'polygon',
    ]);
    if (
      schemaVersion !== 'schematic-primitive-snapshot/v1' ||
      typeof primitiveId !== 'string' ||
      !allowedKinds.has(primitiveKind as SchematicPrimitiveSnapshotKind) ||
      !isRecord(property)
    ) {
      throw newBridgeError(
        'INVALID_PARAMS',
        'snapshot does not match schematic-primitive-snapshot/v1',
        'Pass an unmodified snapshot returned by schematic.getPrimitiveSnapshot.',
      );
    }
    const nativeContext = parseNativeMarkerContext(input.nativeContext, (message) =>
      newBridgeError(
        'INVALID_PARAMS',
        message,
        'Use an unmodified native-scoped snapshot from the focused schematic.',
      ),
    );
    const nativeIsolation = parseNativeGroundIsolation(
      input.nativeIsolation,
      primitiveId,
      (message) =>
        newBridgeError(
          'INVALID_PARAMS',
          message,
          'Obtain the descriptor through a fresh typed native marker snapshot; caller-provided claims are not proof of disconnection.',
        ),
      dependencies.privateGroundProfile,
    );
    if (
      nativeIsolation !== undefined &&
      (primitiveKind !== 'netflag' || input.componentType !== 'netflag' || !nativeContext)
    ) {
      throw newBridgeError(
        'INVALID_PARAMS',
        'Native Ground isolation is only applicable to a scoped netflag snapshot',
        'Use an unmodified native-scoped netflag snapshot from the focused project and schematic page.',
      );
    }
    return {
      schemaVersion,
      primitiveId,
      primitiveKind: primitiveKind as SchematicPrimitiveSnapshotKind,
      componentType: typeof input.componentType === 'string' ? input.componentType : undefined,
      property: { ...property },
      ...(nativeContext !== undefined && isRecord(nativeContext)
        ? {
            nativeContext: {
              projectId: nativeContext.projectId as string,
              documentId: nativeContext.documentId as string,
              editorVersion: '4.1.105' as const,
            },
          }
        : {}),
      ...(nativeIsolation === undefined ? {} : { nativeIsolation }),
    };
  }

  function parseSchematicPrimitiveKind(value: unknown): SchematicPrimitiveSnapshotKind {
    const allowed = new Set<SchematicPrimitiveSnapshotKind>([
      'component',
      'netflag',
      'netport',
      'wire',
      'text',
      'rectangle',
      'circle',
      'polygon',
    ]);
    if (typeof value !== 'string' || !allowed.has(value as SchematicPrimitiveSnapshotKind)) {
      throw newBridgeError(
        'INVALID_PARAMS',
        `Unsupported schematic primitive kind: ${String(value)}`,
        `Use one of: ${Array.from(allowed).join(', ')}.`,
      );
    }
    return value as SchematicPrimitiveSnapshotKind;
  }

  function primitiveIdFromValue(value: unknown): string {
    const direct = extractPrimitiveId(value);
    if (direct) return direct;
    const fallback = safeGetState(value, 'PrimitiveId');
    if (typeof fallback === 'string') return fallback;
    if (typeof fallback === 'number' || typeof fallback === 'bigint') return String(fallback);
    return '';
  }

  async function exactNativeComponentKind(
    owner: any,
    id: string,
    invalid: () => never,
    includeNativeParts: boolean,
  ): Promise<string> {
    let item: unknown;
    try {
      item = await owner.get(id);
    } catch {
      return invalid();
    }
    if (!item || primitiveIdFromValue(item) !== id) return invalid();
    const nativeKind = readComponentType(item);
    // Native V4 physical parts report "part". Canonicalize only inventory reads,
    // not raw snapshots or the independent native deletion permission checks.
    const kind = includeNativeParts && nativeKind === 'part' ? 'component' : nativeKind;
    if (!['sheet', 'component', 'netflag', 'netport'].includes(kind)) return invalid();
    return kind;
  }

  /** A native component ID inventory contains sheet, component, netflag and
   * netport IDs together. Empty/stale getAll() is not proof of a requested kind.
   * Reconcile each candidate by exact native ID and verified runtime type.
   */
  async function typedComponentIdsFromFallback(
    owner: any,
    primitiveIds: string[],
    requestedKind: 'component' | 'netflag' | 'netport',
    includeNativeParts: boolean,
  ): Promise<string[]> {
    const invalid = (): never => {
      throw newBridgeError(
        'NATIVE_INVENTORY_UNVERIFIED',
        'Native component ID inventory cannot be classified by exact primitive kind',
        'Inspect the focused schematic; retry only after native inventories settle.',
      );
    };
    if (primitiveIds.length === 0) return [];
    if (typeof owner.get !== 'function' || new Set(primitiveIds).size !== primitiveIds.length)
      invalid();

    const matched: string[] = [];
    for (const id of primitiveIds) {
      if (
        (await exactNativeComponentKind(owner, id, invalid, includeNativeParts)) === requestedKind
      )
        matched.push(id);
    }
    return matched;
  }

  function verifiedTypedIdList(raw: unknown): string[] {
    if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string' || id.length === 0)) {
      throw newBridgeError(
        'NATIVE_INVENTORY_UNVERIFIED',
        'Native component ID inventory has malformed entries',
        'Inspect the focused schematic; wait for a complete native ID inventory.',
      );
    }
    return [...raw].sort((a, b) => a.localeCompare(b));
  }

  async function verifiedFallbackIds(
    owner: any,
    kind: SchematicPrimitiveSnapshotKind,
    includeNativeParts: boolean,
  ): Promise<string[] | undefined> {
    if (typeof owner.getAllPrimitiveId !== 'function') return undefined;
    let raw: unknown;
    try {
      raw = await owner.getAllPrimitiveId();
    } catch (error) {
      logRecoverableError('failed to list ' + kind + ' primitive IDs', error);
      return undefined;
    }
    if (kind === 'component' || kind === 'netflag' || kind === 'netport') {
      return typedComponentIdsFromFallback(
        owner,
        verifiedTypedIdList(raw),
        kind,
        includeNativeParts,
      );
    }
    const primitiveIds = Array.isArray(raw)
      ? raw
          .filter(
            (value: unknown): value is string => typeof value === 'string' && value.length > 0,
          )
          .sort((a: string, b: string) => a.localeCompare(b))
      : [];
    return Array.from(new Set(primitiveIds));
  }

  async function strictDrawingInventory(kind: SchematicPrimitiveSnapshotKind) {
    const fail = () =>
      newBridgeError(
        'NATIVE_INVENTORY_UNVERIFIED',
        'Strict native drawing inventory unavailable or malformed.',
        'Inspect the intended schematic; do not create with an unverified inventory.',
      );
    if (kind === 'component' || kind === 'netflag' || kind === 'netport') throw fail();
    const owner = readFirstPath<any>(schematicPrimitiveClassPaths(kind));
    if (!owner || typeof owner.getAllPrimitiveId !== 'function') throw fail();
    let raw: unknown;
    try {
      raw = await owner.getAllPrimitiveId();
    } catch {
      throw fail();
    }
    if (
      !Array.isArray(raw) ||
      raw.some((id) => typeof id !== 'string' || !id || id.trim() !== id) ||
      new Set(raw).size !== raw.length
    )
      throw fail();
    return {
      primitiveKind: kind,
      primitiveIds: [...raw].sort((a, b) => a.localeCompare(b)),
      inventoryVerified: true as const,
    };
  }

  async function listSchematicPrimitiveIds(
    kindInput: unknown,
    includeNativeParts = false,
    requireVerifiedInventory = false,
  ): Promise<{
    primitiveKind: SchematicPrimitiveSnapshotKind;
    primitiveIds: string[];
    inventoryVerified?: true;
  }> {
    const primitiveKind = parseSchematicPrimitiveKind(kindInput);
    if (requireVerifiedInventory) return strictDrawingInventory(primitiveKind);
    const primitiveClass = readFirstPath<any>(schematicPrimitiveClassPaths(primitiveKind));
    if (!primitiveClass) return { primitiveKind, primitiveIds: [] };

    let values: unknown[] = [];
    if (typeof primitiveClass.getAll === 'function') {
      try {
        values =
          primitiveKind === 'component' ||
          primitiveKind === 'netflag' ||
          primitiveKind === 'netport'
            ? (await primitiveClass.getAll(undefined, true)) || []
            : (await primitiveClass.getAll()) || [];
      } catch (error) {
        logRecoverableError(`failed to list ${primitiveKind} primitives`, error);
      }
    }

    if (values.length === 0) {
      const fallback = await verifiedFallbackIds(primitiveClass, primitiveKind, includeNativeParts);
      if (fallback !== undefined) return { primitiveKind, primitiveIds: fallback };
    }

    const primitiveIds = values
      .filter((value) => {
        if (primitiveKind === 'component') {
          const nativeKind = readComponentType(value);
          return nativeKind === 'component' || (includeNativeParts && nativeKind === 'part');
        }
        if (primitiveKind === 'netflag' || primitiveKind === 'netport') {
          return readComponentType(value) === primitiveKind;
        }
        return true;
      })
      .map(primitiveIdFromValue)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    return { primitiveKind, primitiveIds: Array.from(new Set(primitiveIds)) };
  }

  // Native 3.2.209 BETA text deletion did not survive a cold reopen. A
  // disposable 4.1.105 .eprj2 proved single-id BETA deletion + native save
  // does survive. Never extend this evidence to other versions or batches.
  function isVerifiedV4BetaTextRuntime(): boolean {
    return dependencies.getEasyedaVersion?.() === '4.1.105';
  }

  // Probe the ENTIRE request before any unrelated primitive can be deleted.
  async function refuseUnpersistedTextDeletion(primitiveIds: string[]): Promise<void> {
    for (const path of TEXT_CLASS_PATHS) {
      const owner = readFirstPath<any>([path]);
      if (!owner || typeof owner.delete !== 'function') continue;
      for (const primitiveId of primitiveIds) {
        if (!(await primitiveExistsInClass(owner, primitiveId))) continue;
        if (!isVerifiedV4BetaTextRuntime() || primitiveIds.length !== 1) {
          throw newBridgeError(
            'UNSUPPORTED_RUNTIME',
            'Native text deletion requires the verified EasyEDA Pro 4.1.105 single-text workflow',
            'Use the editor Delete and Save workflow on other runtimes; reopen to confirm persistence.',
          );
        }
      }
    }
  }

  async function deleteAcceptedV4Text(owner: any, primitiveId: string): Promise<void> {
    // The BETA text API takes a scalar ID, unlike the other delete classes.
    // Immediate inventory checks are necessary but never prove disk persistence.
    if (!isVerifiedV4BetaTextRuntime()) {
      throw newBridgeError(
        'UNSUPPORTED_RUNTIME',
        'Native text deletion is restricted to the accepted EasyEDA Pro 4.1.105 runtime',
        'Use the editor Delete and Save workflow on other runtimes.',
      );
    }
    if (typeof owner.getAll !== 'function') {
      throw newBridgeError(
        'NATIVE_DELETE_UNVERIFIED',
        'Native text inventory cannot be verified before deletion',
        'Inspect the focused schematic; do not retry blindly.',
      );
    }
    const acknowledged = await owner.delete(primitiveId);
    const remaining: unknown = await owner.getAll();
    if (
      acknowledged !== true ||
      !Array.isArray(remaining) ||
      remaining.some((text) => primitiveIdFromValue(text) === primitiveId)
    ) {
      throw newBridgeError(
        'NATIVE_DELETE_UNVERIFIED',
        'Native text deletion did not pass immediate exact-ID readback',
        'Inspect the schematic, save, and independently cold reopen before another write.',
      );
    }
  }

  // V4.1.105 throws from Component.get() for an ordinary drawing primitive ID.
  // A failed lookup alone does not establish absence: require two matching complete
  // native component inventories, including markers, before considering another owner.
  async function verifiedNonComponentId(owner: any, primitiveId: string): Promise<boolean> {
    if (typeof owner.getAllPrimitiveId !== 'function' || typeof owner.getAll !== 'function')
      return false;
    try {
      const ids = verifiedTypedIdList(await owner.getAllPrimitiveId());
      const rows: unknown = await owner.getAll(undefined, true);
      if (!Array.isArray(rows)) return false;
      const listed = verifiedTypedIdList(rows.map(primitiveIdFromValue));
      return (
        new Set(ids).size === ids.length &&
        ids.length === listed.length &&
        ids.every((id, index) => id === listed[index]) &&
        !ids.includes(primitiveId)
      );
    } catch {
      return false;
    }
  }

  async function readComponentDeletionCandidate(
    owner: any,
    primitiveId: string,
    unsafe: (id: string, reason: string) => never,
  ): Promise<unknown> {
    try {
      return await owner.get(primitiveId);
    } catch {
      if (isVerifiedV4BetaTextRuntime() && (await verifiedNonComponentId(owner, primitiveId)))
        return undefined;
      return unsafe(primitiveId, 'native component type read failed');
    }
  }

  /** The native Component class also owns net flags, ports, and sheet symbols.
   * Inspect the entire standalone request before any primitive is removed.
   */
  async function refuseUnsafeStandaloneComponentDeletion(primitiveIds: string[]): Promise<void> {
    const owner = readFirstPath<any>(COMPONENT_CLASS_PATHS);
    if (!owner || primitiveIds.length === 0) return;
    const unsafe = (primitiveId: string, reason: string): never => {
      throw newBridgeError(
        'UNSUPPORTED_RUNTIME',
        'Standalone delete refused for ' + primitiveId + ': ' + reason,
        'Use a verified rollback-capable workflow; net flags, ports, sheets, and unknown component kinds cannot be deleted standalone.',
      );
    };

    if (typeof owner.get !== 'function') {
      if (typeof owner.getAllPrimitiveId === 'function') {
        let knownIds: unknown;
        try {
          knownIds = await owner.getAllPrimitiveId();
        } catch {
          unsafe('component inventory', 'native component type inventory is unavailable');
        }
        if (!Array.isArray(knownIds)) {
          return unsafe('component inventory', 'native component type inventory is invalid');
        }
        for (const id of primitiveIds) {
          if (knownIds.includes(id)) unsafe(id, 'native component type cannot be confirmed');
        }
      }
      return;
    }

    for (const id of primitiveIds) {
      const component = await readComponentDeletionCandidate(owner, id, unsafe);
      if (!component) continue;
      if (extractPrimitiveId(component) !== id) {
        unsafe(id, 'native component identity is missing or inconsistent');
      }
      const type = readComponentType(component);
      if (type !== 'component') {
        unsafe(
          id,
          type ? 'unsupported native component type ' + type : 'native component type is missing',
        );
      }
    }
  }

  /** Plan a single ownership read, rechecking native component type before any batch mutation. */
  async function resolveStandaloneDeletionOwner(
    primitiveId: string,
  ): Promise<{ primitiveId: string; owner?: any; kind?: SchematicPrimitiveSnapshotKind }> {
    const kinds: SchematicPrimitiveSnapshotKind[] = [
      'component',
      'wire',
      'text',
      'rectangle',
      'circle',
      'polygon',
    ];
    for (const kind of kinds) {
      const primitiveClass = readFirstPath<any>(schematicPrimitiveClassPaths(kind));
      if (!primitiveClass || typeof primitiveClass.delete !== 'function') continue;
      if (!(await primitiveExistsInClass(primitiveClass, primitiveId))) continue;
      if (kind === 'component') {
        const current = await primitiveClass.get?.(primitiveId);
        if (
          !current ||
          extractPrimitiveId(current) !== primitiveId ||
          readComponentType(current) !== 'component'
        ) {
          throw newBridgeError(
            'UNSUPPORTED_RUNTIME',
            'Native component type or identity changed during standalone delete preflight',
            'Inspect the current schematic and retry only after confirming the intended ordinary component.',
          );
        }
      }
      return { primitiveId, owner: primitiveClass, kind };
    }
    return { primitiveId };
  }

  function unverifiedDrawingOwner() {
    return newBridgeError(
      'NATIVE_DELETE_PRECONDITION_CHANGED',
      'Native transactional delete refused: native drawing ownership unavailable or ambiguous',
      'Reinspect the focused schematic and exact primitive before retrying.',
    );
  }

  async function assertDrawingMembership(
    owner: any,
    kind: SchematicPrimitiveSnapshotKind,
    primitiveId: string,
  ): Promise<void> {
    const inventory = await strictDrawingInventory(kind);
    let rows: unknown;
    try {
      rows = await owner.getAll();
    } catch {
      throw unverifiedDrawingOwner();
    }
    if (!Array.isArray(rows)) throw unverifiedDrawingOwner();
    const ids = rows.map(primitiveIdFromValue);
    if (
      ids.some((id) => !id) ||
      new Set(ids).size !== ids.length ||
      ids.length !== inventory.primitiveIds.length ||
      !inventory.primitiveIds.every((id) => ids.includes(id)) ||
      !ids.includes(primitiveId)
    )
      throw unverifiedDrawingOwner();
  }

  async function assertNoCompetingDrawingOwner(
    primitiveId: string,
    kind: SchematicPrimitiveSnapshotKind,
  ): Promise<void> {
    const componentOwner = readFirstPath<any>(COMPONENT_CLASS_PATHS);
    if (componentOwner && !(await verifiedNonComponentId(componentOwner, primitiveId)))
      throw unverifiedDrawingOwner();
    // An exposed class with an unreadable inventory is ambiguous.
    for (const other of ['wire', 'text', 'rectangle', 'circle', 'polygon'] as const) {
      if (other === kind || !readFirstPath(schematicPrimitiveClassPaths(other))) continue;
      const competing = await strictDrawingInventory(other);
      if (competing.primitiveIds.includes(primitiveId)) throw unverifiedDrawingOwner();
    }
  }

  /** Exact typed membership, not a truthy cross-class native get(), proves the
   * native owner of a scoped drawing. V4 Text.get can return a drawing ID
   * outside its own inventory. Never route a scoped delete through it.
   */
  async function resolveScopedDrawingOwner(
    primitiveId: string,
    kind: SchematicPrimitiveSnapshotKind,
  ) {
    const owner = readFirstPath<any>(schematicPrimitiveClassPaths(kind));
    if (!owner || typeof owner.delete !== 'function' || typeof owner.getAll !== 'function')
      throw unverifiedDrawingOwner();
    await assertDrawingMembership(owner, kind, primitiveId);
    await assertNoCompetingDrawingOwner(primitiveId, kind);
    return { primitiveId, owner, kind };
  }

  async function deleteSchematicPrimitives(
    primitiveIdsInput: unknown,
    expectedPrimitiveSnapshot?: unknown,
    expectedNativeScope?: { projectId: string; documentId: string },
  ): Promise<{ success: boolean; deleted: string[]; notFound: string[] }> {
    const primitiveIds = Array.isArray(primitiveIdsInput)
      ? primitiveIdsInput.filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        )
      : [];
    const deleted: string[] = [];
    const notFound: string[] = [];

    const nativeGuard = createNativeTransactionalDeleteGuard(
      primitiveIds,
      expectedPrimitiveSnapshot,
      expectedNativeScope,
      {
        parseSnapshot: parseSchematicPrimitiveSnapshot,
        getSnapshot: getSchematicPrimitiveSnapshot,
        callFirst,
        createBridgeError: newBridgeError,
      },
    );
    if (new Set(primitiveIds).size !== primitiveIds.length) {
      throw newBridgeError(
        'INVALID_PARAMS',
        'Standalone delete requires unique primitive IDs',
        'Provide each exact native primitive ID at most once per request.',
      );
    }

    await refuseUnsafeStandaloneComponentDeletion(primitiveIds);
    if (!nativeGuard || nativeGuard.kind === 'text')
      await refuseUnpersistedTextDeletion(primitiveIds);

    // Resolve every target before the first write. A native component can
    // change type after the initial preflight, so recheck the exact kind and
    // identity when ownership is resolved. Never partially delete a mixed
    // wire/marker batch due to a stale component lookup.
    const planned = [];
    for (const primitiveId of primitiveIds) {
      planned.push(
        nativeGuard
          ? await resolveScopedDrawingOwner(primitiveId, nativeGuard.kind)
          : await resolveStandaloneDeletionOwner(primitiveId),
      );
    }

    for (const { primitiveId, owner, kind } of planned) {
      if (!owner) {
        notFound.push(primitiveId);
        continue;
      }
      if (nativeGuard) await nativeGuard.assertBeforeDelete(primitiveId, kind);
      if (kind === 'text') {
        await deleteAcceptedV4Text(owner, primitiveId);
      } else {
        await owner.delete([primitiveId]);
      }
      dependencies.deleteCachedTextAlignMode(primitiveId);
      deleted.push(primitiveId);
    }
    return { success: notFound.length === 0, deleted, notFound };
  }

  async function recreateSchematicPrimitiveSnapshot(
    input: unknown,
  ): Promise<{ primitiveId: string; snapshot: SchematicPrimitiveSnapshot }> {
    const snapshot = parseSchematicPrimitiveSnapshot(input);
    const before = new Set((await listSchematicPrimitiveIds(snapshot.primitiveKind)).primitiveIds);
    const result = await snapshotRecreator.create(snapshot);

    let primitiveId = extractPrimitiveId(result);
    if (!primitiveId) {
      const after = (await listSchematicPrimitiveIds(snapshot.primitiveKind)).primitiveIds;
      const added = after.filter((id) => !before.has(id));
      if (added.length === 1) primitiveId = added[0];
    }
    if (!primitiveId) {
      throw newBridgeError(
        'CREATE_UNCONFIRMED',
        `Recreated ${snapshot.primitiveKind} did not expose a unique primitive ID`,
        'Inspect the sheet before retrying; the primitive may have been created without an addressable result.',
      );
    }
    return { primitiveId, snapshot: await getSchematicPrimitiveSnapshot(primitiveId) };
  }

  function failUnverifiedMove(reason: string): never {
    throw newBridgeError(
      'MOVE_CONNECTIVITY_UNVERIFIED',
      reason,
      'Inspect the schematic before moving.',
    );
  }

  /** No mutation starts until the native pin inventory is complete. */
  async function getComponentPinCoordinates(primitiveId: string): Promise<SchematicPoint[]> {
    let pins: unknown;
    try {
      pins = await callFirst(
        [
          'SCH_PrimitiveComponent.getAllPinsByPrimitiveId',
          'sch_PrimitiveComponent.getAllPinsByPrimitiveId',
        ],
        primitiveId,
      );
    } catch (error) {
      logRecoverableError(`failed to read pins for ${primitiveId}`, error);
      failUnverifiedMove('Cannot verify native pins; move refused.');
    }
    if (!Array.isArray(pins) || pins.length === 0) {
      failUnverifiedMove('Pin inventory incomplete; move refused.');
    }
    const points: SchematicPoint[] = [];
    for (const pin of pins) {
      const point = readPinPoint(pin);
      if (
        typeof point.x !== 'number' ||
        typeof point.y !== 'number' ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y)
      ) {
        failUnverifiedMove('Pin coordinates unknown; move refused.');
      }
      points.push({ x: point.x, y: point.y });
    }
    return points;
  }

  function validatePendingNativeWire(
    id: string,
    expected: 'create' | 'delete',
    listed: unknown,
    direct: unknown,
  ): void {
    if (expected === 'create') {
      const listLine = listed && safeGetState(listed, 'Line');
      const directLine = direct && safeGetState(direct, 'Line');
      if (
        !listed ||
        extractPrimitiveId(direct) !== id ||
        !readWirePoints(listLine) ||
        !readWirePoints(directLine) ||
        JSON.stringify(listLine) !== JSON.stringify(directLine)
      ) {
        failUnverifiedMove(
          'A newly created wire is not yet visible in the complete native inventory; move refused.',
        );
      }
    } else if (listed || direct) {
      failUnverifiedMove('A deleted wire still appears in native reads; move refused.');
    }
  }

  /** Reconcile tracked writes against both the batch list and exact-ID getter. */
  async function reconcileNativeWireState(wireApi: any, wires: unknown[]): Promise<void> {
    if (unresolvedNativeMutations.size > 0) {
      failUnverifiedMove(
        'A native wire write had an uncertain outcome; restart EasyEDA and reopen the schematic before moving components.',
      );
    }
    if (pendingWireState.size > 0) {
      if (typeof wireApi.get !== 'function') {
        failUnverifiedMove('Exact native wire read unavailable after a recent edit; move refused.');
      }
      for (const [id, expected] of pendingWireState) {
        const listed = wires.find((wire) => extractPrimitiveId(wire) === id);
        let direct: unknown;
        try {
          direct = await wireApi.get(id);
        } catch (error) {
          logRecoverableError('native fresh-wire read failed', error);
          failUnverifiedMove('Native wire edit could not be reconciled; move refused.');
        }
        validatePendingNativeWire(id, expected, listed, direct);
      }
      pendingWireState.clear();
    }
  }

  /**
   * Conservative preflight for #945. Native wire.modify reportedly re-routes
   * nets even when it reports success; do not move a connected component and
   * then attempt to repair connections using that API. Refuse before ANY write.
   * Inspect every wire segment, not only vertices: a pin may land at a T-junction.
   * Unwired moves remain possible when pin and wire inventories are complete.
   */
  async function assertSafeUnwiredMove(
    oldPinPoints: SchematicPoint[],
    dx: number,
    dy: number,
  ): Promise<void> {
    const wireApi = readFirstPath<any>(WIRE_CLASS_PATHS);
    if (!wireApi || typeof wireApi.getAll !== 'function') {
      failUnverifiedMove('Native wire API unavailable; move refused.');
    }
    let wires: unknown[];
    try {
      const firstWires = await wireApi.getAll();
      if (!Array.isArray(firstWires)) {
        throw new Error('Wire inventory incomplete');
      }
      wires = await verifyWireInventoryReadback({
        wireApi,
        firstWires,
        extractPrimitiveId,
        readState: safeGetState,
      });
    } catch (error) {
      logRecoverableError('failed to preflight wires before a component move', error);
      failUnverifiedMove('Wire inventory freshness could not be verified; move refused.');
    }
    await reconcileNativeWireState(wireApi, wires);
    const candidatePinPoints = [
      ...oldPinPoints,
      ...oldPinPoints.map(({ x, y }) => ({ x: x + dx, y: y + dy })),
    ];
    for (const wire of wires) {
      const wirePoints = readWirePoints(safeGetState(wire, 'Line'));
      if (!wirePoints) {
        failUnverifiedMove('Wire geometry unknown; move refused.');
      }
      if (
        candidatePinPoints.some((pin) =>
          wirePoints.some(
            (point, index) => index > 0 && pinTouchesSegment(pin, wirePoints[index - 1], point),
          ),
        )
      ) {
        const wireId = extractPrimitiveId(wire);
        throw newBridgeError(
          'CONNECTED_COMPONENT_MOVE_UNSAFE',
          'Connected move blocked: native wire-follow can corrupt nets.',
          'Place before wiring, or reconnect manually.',
          { wireId: wireId || '<unknown>' },
        );
      }
    }
  }

  async function readModificationCurrent(
    primitiveClass: any,
    primitiveId: string,
    className: string,
  ): Promise<unknown> {
    try {
      return await primitiveClass.get(primitiveId);
    } catch (error) {
      logRecoverableError(`${className}.get(${primitiveId}) failed`, error);
      return undefined;
    }
  }

  function componentModificationProperties(
    current: unknown,
    property: Record<string, unknown>,
  ): { merged: Record<string, unknown>; oldX: unknown; oldY: unknown } {
    const existingOther =
      (safeGetState(current, 'OtherProperty') as Record<string, unknown> | undefined) || {};
    const incomingOther = property.otherProperty as Record<string, unknown> | undefined;
    const oldX = safeGetState(current, 'X');
    const oldY = safeGetState(current, 'Y');
    const rotation = safeGetState(current, 'Rotation');
    const mirror = safeGetState(current, 'Mirror');
    const merged = {
      x: oldX,
      y: oldY,
      rotation,
      mirror,
      addIntoBom: safeGetState(current, 'AddIntoBom'),
      addIntoPcb: safeGetState(current, 'AddIntoPcb'),
      designator: safeGetState(current, 'Designator'),
      name: safeGetState(current, 'Name'),
      uniqueId: safeGetState(current, 'UniqueId'),
      manufacturer: safeGetState(current, 'Manufacturer'),
      manufacturerId: safeGetState(current, 'ManufacturerId'),
      supplier: safeGetState(current, 'Supplier'),
      supplierId: safeGetState(current, 'SupplierId'),
      ...property,
      otherProperty: incomingOther ? { ...existingOther, ...incomingOther } : existingOther,
    };
    // Native rotation/mirror remapping is not source-bound verified for wired pins.
    if (merged.rotation !== rotation || merged.mirror !== mirror)
      failUnverifiedMove('Unsafe orient');
    return { oldX, oldY, merged };
  }

  function requireNativeComponentModifyResult(result: unknown): void {
    if (result == null) {
      // The beta API permits an undefined result. A write may already have
      // occurred, so report ambiguity without silently succeeding or retrying.
      throw newBridgeError(
        'NATIVE_MODIFY_RESULT_UNVERIFIED',
        'Native component modification returned no result; the document state is uncertain.',
        'Inspect the component in EasyEDA and read its saved state before any retry.',
      );
    }
  }

  async function tryModifyComponent(
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<ModifyAttempt> {
    const primitiveClass = readFirstPath<any>(COMPONENT_CLASS_PATHS);
    if (!supportsGetAndModify(primitiveClass)) return NOT_HANDLED;

    const current = await readModificationCurrent(
      primitiveClass,
      primitiveId,
      'SCH_PrimitiveComponent',
    );
    if (!current) return NOT_HANDLED;

    const componentType = readComponentType(current);
    if (componentType === 'netflag' || componentType === 'netport') {
      return handled(await applyNetFlagState(current, primitiveId, property));
    }

    const { merged, oldX, oldY } = componentModificationProperties(current, property);
    // Both existing and requested coordinates must be finite before any native write.
    if (
      (property.x !== undefined || property.y !== undefined) &&
      (!Number.isFinite(oldX) ||
        !Number.isFinite(oldY) ||
        !Number.isFinite(merged.x) ||
        !Number.isFinite(merged.y))
    )
      failUnverifiedMove('Component position or identity unavailable; move refused.');
    const moveOrigin = componentMoveOrigin(oldX, oldY, property);
    if (moveOrigin) {
      const attributes = safeGetState(current, 'OtherProperty');
      if (
        isRecord(attributes) &&
        Object.values(attributes).some(
          (value) => typeof value === 'string' && value.trim() !== value,
        )
      ) {
        throw newBridgeError(
          'MOVE_ATTRIBUTE_PRESERVATION_UNVERIFIED',
          'Native move refused: whitespace-sensitive component attributes may be altered.',
          'Move the component manually without changing its attributes.',
        );
      }
      const pins = await getComponentPinCoordinates(primitiveId);
      await assertSafeUnwiredMove(
        pins,
        (merged.x as number) - moveOrigin.x,
        (merged.y as number) - moveOrigin.y,
      );
    }
    const result = await primitiveClass.modify(
      primitiveId,
      isPositionOnlyModification(property) ? property : merged,
    );
    requireNativeComponentModifyResult(result);
    return handled({ result, followedWireIds: [], wireFollowFailures: [] });
  }

  async function tryModifyWire(
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<ModifyAttempt> {
    const primitiveClass = readFirstPath<any>(WIRE_CLASS_PATHS);
    if (!supportsGetAndModify(primitiveClass)) return NOT_HANDLED;

    const current = await readModificationCurrent(primitiveClass, primitiveId, 'SCH_PrimitiveWire');
    if (!current) return NOT_HANDLED;

    return handled(
      await primitiveClass.modify(primitiveId, {
        line: safeGetState(current, 'Line'),
        net: safeGetState(current, 'Net'),
        color: safeGetState(current, 'Color'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
        ...property,
      }),
    );
  }

  function textModificationProperties(
    text: TextPrimitiveRead,
    property: Record<string, unknown>,
    alignMode: PublicTextAlignMode,
  ): Record<string, unknown> {
    const incoming: Record<string, unknown> = { ...property };
    if (incoming.color !== undefined) incoming.textColor = incoming.color;
    if (incoming.underline !== undefined) incoming.underLine = incoming.underline;
    delete incoming.color;
    delete incoming.underline;
    incoming.alignMode = alignMode;

    return {
      x: readTextState(text, 'X'),
      y: readTextState(text, 'Y'),
      content: readTextState(text, 'Content'),
      rotation: readTextState(text, 'Rotation'),
      textColor: readTextState(text, 'TextColor') ?? readTextState(text, 'Color'),
      fontName: readTextState(text, 'FontName'),
      fontSize: readTextState(text, 'FontSize'),
      bold: readTextState(text, 'Bold'),
      italic: readTextState(text, 'Italic'),
      underLine: readTextState(text, 'UnderLine'),
      ...incoming,
    };
  }

  async function tryModifyText(
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<ModifyAttempt> {
    const primitiveClass = readFirstPath<any>(TEXT_CLASS_PATHS);
    if (!supportsTextModify(primitiveClass)) return NOT_HANDLED;

    const text = await readTextPrimitiveFromClass(TEXT_CLASS_PATHS, primitiveId);
    if (!text) return NOT_HANDLED;

    let requestedAlignMode: PublicTextAlignMode | undefined;
    if (Object.prototype.hasOwnProperty.call(property, 'alignMode')) {
      requestedAlignMode = requirePublicTextAlignMode(property.alignMode);
    }
    const alignMode = requestedAlignMode ?? resolvePublicTextAlignMode(text, primitiveId);
    if (alignMode === undefined) {
      throw newBridgeError(
        'UNSUPPORTED_RUNTIME',
        `Text ${primitiveId} did not expose a public alignMode`,
        'Read the text after reloading the document, or provide alignMode explicitly using a value from 1 through 9.',
      );
    }

    const result = await primitiveClass.modify(
      primitiveId,
      textModificationProperties(text, property, alignMode),
    );
    const resultAlignMode = asPublicTextAlignMode(safeGetState(result, 'AlignMode'));
    dependencies.setCachedTextAlignMode(primitiveId, resultAlignMode ?? alignMode);
    return handled(result);
  }

  async function tryModifyCircle(
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<ModifyAttempt> {
    const primitiveClass = readFirstPath<any>(CIRCLE_CLASS_PATHS);
    if (!supportsGetAndModify(primitiveClass)) return NOT_HANDLED;

    const current = await readModificationCurrent(
      primitiveClass,
      primitiveId,
      'SCH_PrimitiveCircle',
    );
    if (!current) return NOT_HANDLED;

    return handled(
      await primitiveClass.modify(primitiveId, {
        centerX: safeGetState(current, 'CenterX'),
        centerY: safeGetState(current, 'CenterY'),
        radius: safeGetState(current, 'Radius'),
        color: safeGetState(current, 'Color'),
        fillColor: safeGetState(current, 'FillColor'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
        fillStyle: safeGetState(current, 'FillStyle'),
        ...property,
      }),
    );
  }

  async function tryModifyPolygon(
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<ModifyAttempt> {
    const primitiveClass = readFirstPath<any>(POLYGON_CLASS_PATHS);
    if (!supportsGetAndModify(primitiveClass)) return NOT_HANDLED;

    const current = await readModificationCurrent(
      primitiveClass,
      primitiveId,
      'SCH_PrimitivePolygon',
    );
    if (!current) return NOT_HANDLED;

    return handled(
      await primitiveClass.modify(primitiveId, {
        line: safeGetState(current, 'Line'),
        color: safeGetState(current, 'Color'),
        fillColor: safeGetState(current, 'FillColor'),
        lineWidth: safeGetState(current, 'LineWidth'),
        lineType: safeGetState(current, 'LineType'),
        ...property,
      }),
    );
  }

  async function modifyPrimitive(
    primitiveId: string,
    property: Record<string, unknown>,
  ): Promise<unknown> {
    for (const handler of [
      tryModifyComponent,
      tryModifyWire,
      tryModifyText,
      tryModifyCircle,
      tryModifyPolygon,
    ]) {
      const attempt = await handler(primitiveId, property);
      if (attempt.handled) return attempt.value;
    }

    // Unknown primitive identity must not bypass component position/orientation guards.
    if (['x', 'y', 'rotation', 'mirror'].some((key) => key in property))
      failUnverifiedMove('Component position or identity unavailable; move refused.');
    return callFirst(
      [
        'SCH_PrimitiveComponent.modify',
        'SCH_PrimitiveWire.modify',
        'sch_PrimitiveComponent.modify',
        'sch_PrimitiveWire.modify',
      ],
      primitiveId,
      property,
    );
  }

  async function restorePrimitiveSnapshot(
    input: unknown,
  ): Promise<{ restored: true; snapshot: SchematicPrimitiveSnapshot }> {
    const snapshot = parseSchematicPrimitiveSnapshot(input);
    let property = snapshot.property;
    if (snapshot.primitiveKind === 'component') {
      const current = await getSchematicPrimitiveSnapshot(snapshot.primitiveId, 'component');
      if (witnessedSnapshotMatches(snapshot, current)) return { restored: true, snapshot: current };
      property = componentPositionRestore(snapshot, current) ?? property;
    }
    await modifyPrimitive(snapshot.primitiveId, property);
    return {
      restored: true,
      snapshot: await getSchematicPrimitiveSnapshot(snapshot.primitiveId),
    };
  }

  return {
    noteNativeWireMutation,
    beginNativeWireMutation,
    finishNativeWireMutation,
    getPrimitiveSnapshot: getSchematicPrimitiveSnapshot,
    listPrimitiveIds: listSchematicPrimitiveIds,
    deletePrimitives: deleteSchematicPrimitives,
    recreatePrimitiveSnapshot: recreateSchematicPrimitiveSnapshot,
    restorePrimitiveSnapshot,
    modifyPrimitive,
  };
}
