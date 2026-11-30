import {
  boundsInside,
  boundsOverlap,
  combineBounds,
  inflateBounds,
  translateBounds,
  type SchematicBounds,
  type SchematicPoint,
  type SchematicSheetGeometry,
} from '../schematic-engine/geometry.js';
import {
  compareConnectivityFingerprints,
  type ConnectivityFingerprint,
  type ConnectivityFingerprintDiff,
} from '../schematic-model/connectivity-fingerprint.js';
import { readStable, type StableReadOptions } from '../live/readback.js';
import { operationId, type SchematicOperation } from '../transactions/operation-log.js';
import {
  getPrimitiveSnapshot,
  rollbackEasyedaTransaction,
  type TransactionBridgeCaller,
  type PrimitiveSnapshotResult,
} from '../transactions/easyeda.js';
import { TransactionError, type TransactionManager } from '../transactions/manager.js';
import type { TransactionRecord } from '../transactions/model.js';
import { stableHash } from '../transactions/stable.js';
import { checkPlacement, type PlacementConstraintRegion } from './placement.js';

export type AutofixPrimitiveType =
  | 'component'
  | 'text'
  | 'label'
  | 'annotation'
  | 'section-box'
  | 'section-title'
  | 'wire'
  | 'power-symbol'
  | 'no-connect';

export type AutofixCosmeticProperty = 'position' | 'bounds';

export interface LayoutAutofixPrimitive {
  id: string;
  primitiveType: AutofixPrimitiveType;
  origin: SchematicPoint;
  combinedBounds: SchematicBounds;
  sectionId?: string;
  locked?: boolean;
}

export type LayoutAutofixViolationCode =
  | 'TITLE_BLOCK_OVERLAP'
  | 'PAGE_BOUNDARY_OVERFLOW'
  | 'COMPONENT_OVERLAP'
  | 'TEXT_OVERLAP'
  | 'SECTION_BOX_TOO_SMALL';

export interface LayoutAutofixViolation {
  id: string;
  code: LayoutAutofixViolationCode;
  primitiveIds: string[];
  message: string;
}

export interface LayoutAutofixAllowlist {
  primitiveTypes: readonly AutofixPrimitiveType[];
  properties: readonly AutofixCosmeticProperty[];
}

export interface LayoutAutofixMove {
  id: string;
  primitiveId: string;
  primitiveType: AutofixPrimitiveType;
  property: AutofixCosmeticProperty;
  from: SchematicPoint | SchematicBounds;
  to: SchematicPoint | SchematicBounds;
  reason: string;
  expectedQaImprovement: string;
  resolvesViolationIds: string[];
}

export interface LayoutAutofixPreviewInput {
  sheet: SchematicSheetGeometry;
  primitives: readonly LayoutAutofixPrimitive[];
  allowlist: LayoutAutofixAllowlist;
  hardKeepouts?: readonly PlacementConstraintRegion[];
  callerReservedRegions?: readonly PlacementConstraintRegion[];
  minimumClearance?: number;
  maxMoves?: number;
}

export interface LayoutAutofixReport {
  fixed: string[];
  skipped: Array<{ violationId: string; reason: string }>;
  remaining: string[];
}

export interface LayoutAutofixPreview {
  mode: 'preview';
  requiresConfirmWrite: true;
  violations: LayoutAutofixViolation[];
  moves: LayoutAutofixMove[];
  report: LayoutAutofixReport;
  allowlist: LayoutAutofixAllowlist;
}

export interface ApplyLayoutAutofixOptions {
  confirmWrite: boolean;
  documentId: string;
  transactionManager: TransactionManager;
  bridge: TransactionBridgeCaller;
  readConnectivity: () => Promise<ConnectivityFingerprint>;
  operationFactory?: (move: LayoutAutofixMove, index: number) => SchematicOperation;
  batchSize?: number;
  /** Independently verify the live rendered layout before committing. */
  verifyLayout?: () => Promise<void>;
  /** Independently verify restoration of the live rendered layout after compensation. */
  verifyRollbackLayout?: () => Promise<void>;
  stableRead?: StableReadOptions<ConnectivityFingerprint>;
}

export interface LayoutAutofixApplyResult {
  applied: boolean;
  transaction?: TransactionRecord;
  preview: LayoutAutofixPreview;
  beforeFingerprint?: ConnectivityFingerprint;
  afterFingerprint?: ConnectivityFingerprint;
  connectivityDiff?: ConnectivityFingerprintDiff;
  batchesVerified: number;
  actualStateReadAfterFailure: boolean;
  rollbackVerified?: boolean;
  /** Native refusal cause, distinct from the rollback outcome. */
  nativeFailureCode?: 'CONNECTED_COMPONENT_MOVE_UNSAFE' | 'NATIVE_MODIFY_RESULT_UNVERIFIED';
  report: LayoutAutofixReport;
}

export class LayoutAutofixConnectivityError extends Error {
  constructor(
    message: string,
    readonly result: LayoutAutofixApplyResult,
  ) {
    super(message);
    this.name = 'LayoutAutofixConnectivityError';
  }
}

const TEXT_TYPES = new Set<AutofixPrimitiveType>(['text', 'label', 'annotation', 'section-title']);
const ELECTRICAL_TYPES = new Set<AutofixPrimitiveType>(['wire', 'power-symbol', 'no-connect']);

function violation(
  code: LayoutAutofixViolationCode,
  primitiveIds: readonly string[],
  message: string,
): LayoutAutofixViolation {
  const sortedIds = [...primitiveIds].sort((a, b) => a.localeCompare(b));
  return { id: `${code}:${sortedIds.join(':')}`, code, primitiveIds: sortedIds, message };
}

function detectViolations(input: LayoutAutofixPreviewInput): LayoutAutofixViolation[] {
  const result: LayoutAutofixViolation[] = [];
  const ordered = [...input.primitives].sort((a, b) => a.id.localeCompare(b.id));
  for (const primitive of ordered) {
    if (!boundsInside(primitive.combinedBounds, input.sheet.drawableBounds)) {
      result.push(
        violation(
          'PAGE_BOUNDARY_OVERFLOW',
          [primitive.id],
          `Primitive "${primitive.id}" extends beyond drawable sheet bounds.`,
        ),
      );
    }
    if (
      input.sheet.titleBlockBounds &&
      boundsOverlap(primitive.combinedBounds, input.sheet.titleBlockBounds)
    ) {
      result.push(
        violation(
          'TITLE_BLOCK_OVERLAP',
          [primitive.id],
          `Primitive "${primitive.id}" intersects the title block.`,
        ),
      );
    }
  }
  for (let leftIndex = 0; leftIndex < ordered.length; leftIndex += 1) {
    const left = ordered[leftIndex];
    if (!left || left.primitiveType === 'section-box') continue;
    for (let rightIndex = leftIndex + 1; rightIndex < ordered.length; rightIndex += 1) {
      const right = ordered[rightIndex];
      if (!right || right.primitiveType === 'section-box') continue;
      if (!boundsOverlap(left.combinedBounds, right.combinedBounds)) continue;
      const isText = TEXT_TYPES.has(left.primitiveType) || TEXT_TYPES.has(right.primitiveType);
      result.push(
        violation(
          isText ? 'TEXT_OVERLAP' : 'COMPONENT_OVERLAP',
          [left.id, right.id],
          `Primitives "${left.id}" and "${right.id}" overlap.`,
        ),
      );
    }
  }
  for (const sectionBox of ordered.filter((item) => item.primitiveType === 'section-box')) {
    const children = ordered.filter(
      (item) => item.sectionId === sectionBox.sectionId && item.id !== sectionBox.id,
    );
    const childBounds = combineBounds(children.map((child) => child.combinedBounds));
    if (childBounds && !boundsInside(childBounds, sectionBox.combinedBounds)) {
      result.push(
        violation(
          'SECTION_BOX_TOO_SMALL',
          [sectionBox.id, ...children.map((child) => child.id)],
          `Section box "${sectionBox.id}" does not enclose all section content.`,
        ),
      );
    }
  }
  return result.sort((a, b) => a.id.localeCompare(b.id));
}

function propertyAllowed(
  primitive: LayoutAutofixPrimitive,
  property: AutofixCosmeticProperty,
  allowlist: LayoutAutofixAllowlist,
): boolean {
  if (primitive.locked || ELECTRICAL_TYPES.has(primitive.primitiveType)) return false;
  if (!allowlist.primitiveTypes.includes(primitive.primitiveType)) return false;
  if (!allowlist.properties.includes(property)) return false;
  if (property === 'bounds') return primitive.primitiveType === 'section-box';
  return primitive.primitiveType !== 'section-box';
}

function primitiveRegions(
  primitives: readonly LayoutAutofixPrimitive[],
  excludedIds: ReadonlySet<string>,
): PlacementConstraintRegion[] {
  return primitives
    .filter((primitive) => !excludedIds.has(primitive.id))
    .map((primitive) => ({
      id: `primitive:${primitive.id}`,
      kind: 'existing-object' as const,
      primitiveId: primitive.id,
      bounds: primitive.combinedBounds,
    }));
}

function moveForViolation(
  input: LayoutAutofixPreviewInput,
  target: LayoutAutofixPrimitive,
  issue: LayoutAutofixViolation,
): LayoutAutofixMove | undefined {
  const check = checkPlacement({
    sheet: input.sheet,
    candidate: {
      origin: target.origin,
      rotation: 0,
      combinedBounds: target.combinedBounds,
    },
    hardKeepouts: input.hardKeepouts,
    reservedRegions: input.callerReservedRegions,
    occupiedRegions: primitiveRegions(input.primitives, new Set([target.id])),
    minimumClearance: input.minimumClearance,
    maxAlternatives: 1,
    searchPreference: 'upper-left',
  });
  const alternative = check.suggestedAlternatives[0];
  if (!alternative) return undefined;
  return {
    id: `autofix:${issue.id}:${target.id}`,
    primitiveId: target.id,
    primitiveType: target.primitiveType,
    property: 'position',
    from: target.origin,
    to: alternative.origin,
    reason: issue.message,
    expectedQaImprovement: `Resolve ${issue.code} while preserving rendered clearance constraints.`,
    resolvesViolationIds: [issue.id],
  };
}

function resizeSectionBox(
  input: LayoutAutofixPreviewInput,
  target: LayoutAutofixPrimitive,
  issue: LayoutAutofixViolation,
): LayoutAutofixMove | undefined {
  const children = input.primitives.filter(
    (item) => item.sectionId === target.sectionId && item.id !== target.id,
  );
  const childBounds = combineBounds(children.map((child) => child.combinedBounds));
  if (!childBounds) return undefined;
  const proposed = inflateBounds(
    childBounds,
    Math.max(0, input.minimumClearance ?? input.sheet.grid),
  );
  if (!boundsInside(proposed, input.sheet.drawableBounds)) return undefined;
  if (input.sheet.titleBlockBounds && boundsOverlap(proposed, input.sheet.titleBlockBounds))
    return undefined;
  return {
    id: `autofix:${issue.id}:${target.id}`,
    primitiveId: target.id,
    primitiveType: target.primitiveType,
    property: 'bounds',
    from: target.combinedBounds,
    to: proposed,
    reason: issue.message,
    expectedQaImprovement: 'Resize the cosmetic section box to enclose its section content.',
    resolvesViolationIds: [issue.id],
  };
}

function moveTarget(
  issue: LayoutAutofixViolation,
  primitives: ReadonlyMap<string, LayoutAutofixPrimitive>,
  allowlist: LayoutAutofixAllowlist,
): LayoutAutofixPrimitive | undefined {
  const candidates = issue.primitiveIds
    .map((id) => primitives.get(id))
    .filter((item): item is LayoutAutofixPrimitive => item !== undefined)
    .filter((item) => propertyAllowed(item, 'position', allowlist));
  return candidates.sort((a, b) => {
    const aText = TEXT_TYPES.has(a.primitiveType) ? 0 : 1;
    const bText = TEXT_TYPES.has(b.primitiveType) ? 0 : 1;
    return aText - bText || b.id.localeCompare(a.id);
  })[0];
}

export function previewLayoutAutofix(input: LayoutAutofixPreviewInput): LayoutAutofixPreview {
  const violations = detectViolations(input);
  const byId = new Map(input.primitives.map((primitive) => [primitive.id, primitive]));
  const moves: LayoutAutofixMove[] = [];
  const skipped: LayoutAutofixReport['skipped'] = [];
  const maxMoves = Math.max(0, input.maxMoves ?? 100);
  const movedIds = new Set<string>();
  let remaining = violations;
  for (const issue of violations) {
    if (!remaining.some((entry) => entry.id === issue.id)) continue;
    if (moves.length >= maxMoves) {
      skipped.push({
        violationId: issue.id,
        reason: 'The configured autofix move limit was reached.',
      });
      continue;
    }
    const sectionBox =
      issue.code === 'SECTION_BOX_TOO_SMALL'
        ? issue.primitiveIds
            .map((id) => byId.get(id))
            .find((item) => item?.primitiveType === 'section-box')
        : undefined;
    const projected = { ...input, primitives: [...byId.values()] };
    let move: LayoutAutofixMove | undefined;
    if (
      sectionBox &&
      !movedIds.has(sectionBox.id) &&
      propertyAllowed(sectionBox, 'bounds', input.allowlist)
    ) {
      move = resizeSectionBox(projected, sectionBox, issue);
    } else {
      const target = moveTarget(issue, byId, input.allowlist);
      if (target && !movedIds.has(target.id)) move = moveForViolation(projected, target, issue);
    }
    if (move) {
      const accepted = acceptProjectedMove(projected, remaining, move, issue.id);
      if (accepted) {
        byId.set(move.primitiveId, accepted.primitive);
        remaining = accepted.remaining;
        moves.push(move);
        movedIds.add(move.primitiveId);
        continue;
      }
    }
    skipped.push({
      violationId: issue.id,
      reason: 'No explicitly allowed cosmetic change can resolve this violation safely.',
    });
  }
  const remainingIds = new Set(remaining.map((issue) => issue.id));
  return {
    mode: 'preview',
    requiresConfirmWrite: true,
    violations,
    moves,
    report: {
      fixed: [],
      skipped: skipped.filter((entry) => remainingIds.has(entry.violationId)),
      remaining: remaining.map((issue) => issue.id),
    },
    allowlist: {
      primitiveTypes: [...input.allowlist.primitiveTypes],
      properties: [...input.allowlist.properties],
    },
  };
}

function defaultOperationFactory(move: LayoutAutofixMove, index: number): SchematicOperation {
  if (move.primitiveType !== 'component' || move.property !== 'position') {
    throw new Error('Native autofix supports only verified component position changes.');
  }
  const input: Readonly<Record<string, unknown>> = {
    primitiveId: move.primitiveId,
    cosmeticOnly: true,
    changes: { x: move.to.x, y: move.to.y },
  };
  return {
    operationId: operationId('modifyComponent', input, index),
    kind: 'modifyComponent',
    input,
    targetPrimitiveIds: [move.primitiveId],
    order: index,
  };
}

function batches<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function appliedReport(preview: LayoutAutofixPreview): LayoutAutofixReport {
  const fixed = [...new Set(preview.moves.flatMap((move) => move.resolvesViolationIds))].sort(
    (a, b) => a.localeCompare(b),
  );
  return {
    fixed,
    skipped: preview.report.skipped,
    remaining: preview.violations
      .filter((issue) => !fixed.includes(issue.id))
      .map((issue) => issue.id),
  };
}

async function stableConnectivityRead(
  reader: () => Promise<ConnectivityFingerprint>,
  options: StableReadOptions<ConnectivityFingerprint> | undefined,
): Promise<ConnectivityFingerprint> {
  const read = await readStable(reader, {
    ...options,
    fingerprint: options?.fingerprint ?? ((value) => value.hash),
  });
  if (!read.stable) throw new Error('Connectivity readback did not stabilize.');
  return read.value;
}

function assertUnambiguousConnectivity(beforeFingerprint: ConnectivityFingerprint): void {
  // A stable hash cannot establish safe movement when an endpoint already
  // has multiple plausible pins. Leave inspection available, but refuse writes.
  if (
    beforeFingerprint.normalized.wireEndpoints.some((wire) =>
      wire.endpoints.some((endpoint) => (endpoint.candidatePinIds?.length ?? 0) > 1),
    )
  ) {
    throw new Error(
      'Ambiguous wire endpoint: inspect the connectivity fingerprint and resolve competing pin candidates before applying layout autofix.',
    );
  }
}

async function readStableComponentSnapshot(
  options: ApplyLayoutAutofixOptions,
  targetId: string,
): Promise<PrimitiveSnapshotResult> {
  const read = await readStable(() => getPrimitiveSnapshot(options.bridge, targetId, 'component'), {
    attempts: options.stableRead?.attempts,
    delayMs: options.stableRead?.delayMs,
    fingerprint: stableHash,
  });
  const snapshot = read.value;
  if (
    !read.stable ||
    snapshot?.primitiveId !== targetId ||
    snapshot.primitiveKind !== 'component' ||
    !Number.isFinite(snapshot.property?.x) ||
    !Number.isFinite(snapshot.property?.y)
  ) {
    throw new Error('Native component position or identity could not be verified.');
  }
  return snapshot;
}

/** Native 3.2.209 may normalize attribute whitespace even when writing x/y only.
 * Reject the observed non-reversible attribute risk; this is not a general proof
 * of native move safety. Full snapshot and connectivity verification still apply. */
function assertPositionAttributesSafe(snapshot: PrimitiveSnapshotResult): void {
  const attributes = snapshot.property?.otherProperty;
  if (
    attributes &&
    typeof attributes === 'object' &&
    Object.values(attributes).some((value) => typeof value === 'string' && value.trim() !== value)
  ) {
    throw new Error(
      'Native move refused: whitespace-sensitive component attributes may be altered. Move this component manually.',
    );
  }
}

function assertMoveOrigin(snapshot: PrimitiveSnapshotResult, move: LayoutAutofixMove): void {
  if (snapshot.property?.x !== move.from.x || snapshot.property?.y !== move.from.y) {
    throw new Error('Native component position changed after preview; inspect and preview again.');
  }
}

async function preflightMoveSnapshots(
  options: ApplyLayoutAutofixOptions,
  moves: readonly LayoutAutofixMove[],
): Promise<void> {
  for (const move of moves) {
    const snapshot = await readStableComponentSnapshot(options, move.primitiveId);
    assertPositionAttributesSafe(snapshot);
    assertMoveOrigin(snapshot, move);
  }
}

function assertReviewedPositionOperation(
  move: LayoutAutofixMove,
  operation: SchematicOperation,
): void {
  const targetId = move.primitiveId;
  if (
    operation.targetPrimitiveIds?.length !== 1 ||
    operation.targetPrimitiveIds[0] !== targetId ||
    operation.input.primitiveId !== targetId ||
    operation.input.cosmeticOnly !== true ||
    move.primitiveType !== 'component' ||
    move.property !== 'position' ||
    ![move.from.x, move.from.y, move.to.x, move.to.y].every(Number.isFinite)
  ) {
    throw new Error('Unsupported native autofix move or operation target.');
  }
  const changes = { x: move.to.x, y: move.to.y };
  if (
    operation.kind !== 'modifyComponent' ||
    stableHash(operation.input.changes) !== stableHash(changes)
  ) {
    throw new Error('Native autofix operation does not match the reviewed position move.');
  }
}

async function applyVerifiedMove(
  options: ApplyLayoutAutofixOptions,
  transactionId: string,
  move: LayoutAutofixMove,
  operation: SchematicOperation,
): Promise<void> {
  assertReviewedPositionOperation(move, operation);
  const targetId = move.primitiveId;
  const changes = { x: move.to.x, y: move.to.y };
  const before = await readStableComponentSnapshot(options, targetId);
  assertPositionAttributesSafe(before);
  assertMoveOrigin(before, move);
  const expected = stableHash({ ...before, property: { ...before.property, ...changes } });
  const result = await options.transactionManager.runModify(transactionId, targetId, {
    getSnapshot: () => readStableComponentSnapshot(options, targetId),
    apply: async () => {
      const current = await readStableComponentSnapshot(options, targetId);
      if (stableHash(current) !== stableHash(before)) {
        throw new Error('Native component changed before autofix; preview again.');
      }
      const response = await options.bridge.call('schematic.modifyPrimitive', {
        primitiveId: targetId,
        property: changes,
      });
      if (stableHash(await readStableComponentSnapshot(options, targetId)) !== expected) {
        throw new Error(
          'Native component did not reach the requested position or its properties changed.',
        );
      }
      return response;
    },
    restore: (snapshot) => options.bridge.call('schematic.restorePrimitiveSnapshot', { snapshot }),
  });
  if (
    result.operation.beforeHash !== stableHash(before) ||
    result.operation.afterHash !== expected
  ) {
    throw new Error('Native component position readback changed during autofix.');
  }
}

function recognizedNativeFailureCode(
  error: unknown,
): LayoutAutofixApplyResult['nativeFailureCode'] {
  if (!(error instanceof TransactionError)) return undefined;
  const code = error.details?.causeCode;
  if (code === 'CONNECTED_COMPONENT_MOVE_UNSAFE' || code === 'NATIVE_MODIFY_RESULT_UNVERIFIED') {
    return code;
  }
  return undefined;
}

async function verifyAutofixRollback(
  options: ApplyLayoutAutofixOptions,
  transactionId: string,
  before: ConnectivityFingerprint,
): Promise<boolean> {
  try {
    const transaction = options.transactionManager.get(transactionId);
    // Do not retry a failed compensation against an ambiguous native state.
    if (transaction?.state === 'failed') return false;
    if (transaction?.state !== 'rolled-back') {
      await rollbackEasyedaTransaction(options.transactionManager, transactionId, options.bridge);
    }
    const rolledBack = options.transactionManager.get(transactionId);
    if (rolledBack?.state !== 'rolled-back' || !rolledBack.rollbackComplete) return false;
    for (const operation of rolledBack.operations) {
      if (
        !operation.beforeHash ||
        stableHash(await readStableComponentSnapshot(options, operation.target.id)) !==
          operation.beforeHash
      ) {
        return false;
      }
    }
    const restored = await stableConnectivityRead(options.readConnectivity, options.stableRead);
    if (!compareConnectivityFingerprints(before, restored).equal) return false;
    await options.verifyRollbackLayout?.();
    return true;
  } catch {
    return false;
  }
}

async function verifyBeforeCommit(
  options: ApplyLayoutAutofixOptions,
  transactionId: string,
  before: ConnectivityFingerprint,
): Promise<ConnectivityFingerprint> {
  await options.verifyLayout?.();
  const pending = options.transactionManager.get(transactionId);
  for (const operation of pending?.operations ?? []) {
    if (
      !operation.afterHash ||
      stableHash(await readStableComponentSnapshot(options, operation.target.id)) !==
        operation.afterHash
    ) {
      throw new Error('Native position or component properties changed before autofix commit.');
    }
  }
  const lastFingerprint = await stableConnectivityRead(
    options.readConnectivity,
    options.stableRead,
  );
  if (!compareConnectivityFingerprints(before, lastFingerprint).equal) {
    throw new Error('Layout autofix changed electrical connectivity before commit.');
  }
  return lastFingerprint;
}

export async function applyLayoutAutofix(
  preview: LayoutAutofixPreview,
  options: ApplyLayoutAutofixOptions,
): Promise<LayoutAutofixApplyResult> {
  if (!options.confirmWrite) {
    return {
      applied: false,
      preview,
      batchesVerified: 0,
      actualStateReadAfterFailure: false,
      report: preview.report,
    };
  }
  const beforeFingerprint = await stableConnectivityRead(
    options.readConnectivity,
    options.stableRead,
  );
  if (preview.moves.length === 0) {
    return {
      applied: false,
      preview,
      beforeFingerprint,
      afterFingerprint: beforeFingerprint,
      connectivityDiff: compareConnectivityFingerprints(beforeFingerprint, beforeFingerprint),
      batchesVerified: 0,
      actualStateReadAfterFailure: false,
      report: preview.report,
    };
  }
  assertUnambiguousConnectivity(beforeFingerprint);
  await preflightMoveSnapshots(options, preview.moves);
  const operationFactory = options.operationFactory ?? defaultOperationFactory;
  const operations = preview.moves.map((move, index) => {
    const operation = operationFactory(move, index);
    // Reject a mismatched operation log before acquiring a native transaction.
    assertReviewedPositionOperation(move, operation);
    return { move, operation };
  });
  const operationBatches = batches(operations, Math.max(1, options.batchSize ?? 20));
  const started = options.transactionManager.begin({
    documentId: options.documentId,
    label: 'schematic-layout-autofix',
  });
  let verified = 0;
  try {
    for (const batch of operationBatches) {
      for (const { move, operation } of batch) {
        await applyVerifiedMove(options, started.id, move, operation);
      }
      const batchFingerprint = await stableConnectivityRead(
        options.readConnectivity,
        options.stableRead,
      );
      const diff = compareConnectivityFingerprints(beforeFingerprint, batchFingerprint);
      if (!diff.equal) {
        throw new Error('Layout autofix changed electrical connectivity.');
      }
      verified += 1;
    }
    const lastFingerprint = await verifyBeforeCommit(options, started.id, beforeFingerprint);
    await options.transactionManager.validate(started.id, []);
    const transaction = options.transactionManager.commit(started.id);
    const diff = compareConnectivityFingerprints(beforeFingerprint, lastFingerprint);
    return {
      applied: true,
      transaction,
      preview,
      beforeFingerprint,
      afterFingerprint: lastFingerprint,
      connectivityDiff: diff,
      batchesVerified: verified,
      actualStateReadAfterFailure: false,
      report: appliedReport(preview),
    };
  } catch (error) {
    let afterFingerprint: ConnectivityFingerprint | undefined;
    try {
      afterFingerprint = await stableConnectivityRead(options.readConnectivity, options.stableRead);
    } catch {
      // An unavailable read is not evidence that connectivity is unchanged.
    }
    const rollbackVerified = await verifyAutofixRollback(options, started.id, beforeFingerprint);
    const result: LayoutAutofixApplyResult = {
      applied: false,
      transaction: options.transactionManager.get(started.id),
      preview,
      beforeFingerprint,
      ...(afterFingerprint
        ? {
            afterFingerprint,
            connectivityDiff: compareConnectivityFingerprints(beforeFingerprint, afterFingerprint),
          }
        : {}),
      batchesVerified: verified,
      actualStateReadAfterFailure: afterFingerprint !== undefined,
      rollbackVerified,
      nativeFailureCode: recognizedNativeFailureCode(error),
      report: {
        fixed: [],
        skipped: preview.report.skipped,
        remaining: preview.violations.map((issue) => issue.id),
      },
    };
    const reason = error instanceof Error ? error.message : 'Layout autofix failed.';
    throw new LayoutAutofixConnectivityError(
      rollbackVerified
        ? reason + ' Native rollback verified.'
        : reason + ' Rollback could not be verified; inspect the native document before retrying.',
      result,
    );
  }
}

function projectPrimitiveMove(
  primitive: LayoutAutofixPrimitive,
  move: LayoutAutofixMove,
): LayoutAutofixPrimitive {
  if (move.property === 'bounds') {
    const bounds = move.to as SchematicBounds;
    return { ...primitive, origin: { x: bounds.x, y: bounds.y }, combinedBounds: { ...bounds } };
  }
  const origin = move.to as SchematicPoint;
  return {
    ...primitive,
    origin: { ...origin },
    combinedBounds: translateBounds(primitive.combinedBounds, {
      x: origin.x - primitive.origin.x,
      y: origin.y - primitive.origin.y,
    }),
  };
}

/** Revalidate the projected full sheet before reserving a move's destination. */
function acceptProjectedMove(
  input: LayoutAutofixPreviewInput,
  remaining: readonly LayoutAutofixViolation[],
  move: LayoutAutofixMove,
  violationId: string,
): { primitive: LayoutAutofixPrimitive; remaining: LayoutAutofixViolation[] } | undefined {
  const target = input.primitives.find((primitive) => primitive.id === move.primitiveId);
  if (!target) return undefined;
  const primitive = projectPrimitiveMove(target, move);
  const next = detectViolations({
    ...input,
    primitives: input.primitives.map((item) => (item.id === target.id ? primitive : item)),
  });
  const previousIds = new Set(remaining.map((issue) => issue.id));
  const nextIds = new Set(next.map((issue) => issue.id));
  if (nextIds.has(violationId) || next.some((issue) => !previousIds.has(issue.id)))
    return undefined;
  move.resolvesViolationIds = remaining
    .filter((issue) => !nextIds.has(issue.id))
    .map((issue) => issue.id);
  return { primitive, remaining: next };
}

export function applyPreviewMovesToGeometry(
  primitives: readonly LayoutAutofixPrimitive[],
  preview: LayoutAutofixPreview,
): LayoutAutofixPrimitive[] {
  const moveById = new Map(preview.moves.map((move) => [move.primitiveId, move]));
  return primitives.map((primitive) => {
    const move = moveById.get(primitive.id);
    return move
      ? projectPrimitiveMove(primitive, move)
      : {
          ...primitive,
          origin: { ...primitive.origin },
          combinedBounds: { ...primitive.combinedBounds },
        };
  });
}
