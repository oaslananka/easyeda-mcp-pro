import { z } from 'zod';
import { type ToolDefinition, type ToolContext } from './types.js';
import { type EnvConfig } from '../config/env.js';
import { planWorkflowBlock } from '../workflows/planner.js';
import { reconcilePlacementCollisions } from '../workflows/collision.js';
import {
  classifyPostWriteQa,
  collectNativeRuleRunsForPostWriteQa,
} from '../workflows/schematic-post-write-qa.js';
import { buildNe555AstableTemplate } from '../workflows/ne555-astable-template.js';
import { buildRp2040ServoModuleScaffold } from '../workflows/rp2040-servo-module-scaffold.js';
import {
  buildLedBlinkerTemplate,
  type LedBlinkerTemplateInput,
  type LedBlinkerTemplatePlan,
} from '../workflows/led-blinker-template.js';
import {
  collectSchematicLayoutQa,
  layoutQaOutputSchema,
  type CollectSchematicLayoutQaOptions,
} from './L2_schematic_layout.js';
import {
  computeSectionBounds,
  findOverlappingRectangles,
  checkAgainstPageFrame,
  type SectionBounds,
} from '../workflows/section-layout.js';
import type {
  WorkflowBlockInput,
  WorkflowIssue,
  WorkflowOperation,
  WorkflowPlan,
} from '../workflows/types.js';
import { lookupDecouplingGuidance, type DecouplingCategory } from '../design-rules/decoupling.js';
import { buildSpiceDeck } from '../simulation/netlist.js';
import { detectNgspice, runNgspiceDeck } from '../simulation/runner.js';
import { parseOperatingPointOutput } from '../simulation/parser.js';
import { verifyRailAgainstSpec } from '../simulation/verify.js';
import { listPrimitiveIds } from '../transactions/index.js';
import type { SimCircuit } from '../simulation/types.js';

const deviceItemSchema = z.object({
  libraryUuid: z.string().min(1),
  uuid: z.string().min(1),
});

const pinConnectionSchema = z.object({
  pin: z.string().min(1),
  netName: z.string().min(1),
});

const componentInputSchema = z.object({
  ref: z.string().min(1),
  role: z.string().min(1),
  deviceItem: deviceItemSchema,
  rotation: z.number().optional(),
  mirror: z.boolean().optional(),
  subPartName: z.string().optional(),
  placementOffset: z
    .object({ dx: z.number(), dy: z.number() })
    .optional()
    .describe('Optional offset from workflow anchor for grid/layout-aware templates.'),
  pinConnections: z.array(pinConnectionSchema).default([]),
});

const existingComponentInputSchema = z.object({
  ref: z.string().min(1),
  role: z.string().min(1),
  primitiveId: z.string().min(1),
  pinConnections: z.array(pinConnectionSchema).default([]),
});

const netPortInputSchema = z.object({
  netName: z.string().min(1),
  portType: z.enum(['input', 'output', 'bidirectional', 'triState', 'passive']).optional(),
  rotation: z.number().optional(),
});

const pointSchema = z.object({ x: z.number(), y: z.number() });

const wireInputSchema = z.object({
  ref: z.string().optional(),
  role: z.string().min(1),
  netName: z.string().min(1).optional(),
  points: z.array(pointSchema).min(2),
  lineWidth: z.number().positive().optional(),
});

/** Fields every `easyeda_workflow_*` tool accepts, regardless of its own domain-specific input. */
const workflowIdentitySchema = z.object({
  projectId: z.string().min(1),
  mode: z.enum(['preview', 'apply']).default('preview'),
  anchor: pointSchema,
});

const workflowIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  remediationHint: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

const workflowOperationSchema = z.object({
  kind: z.string(),
  ref: z.string().optional(),
  role: z.string().optional(),
  netName: z.string().optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()),
});

const workflowPlacementSchema = z.object({
  ref: z.string(),
  role: z.string(),
  x: z.number(),
  y: z.number(),
});

const applyResultEntrySchema = z.object({
  method: z.string(),
  ref: z.string().optional(),
  success: z.boolean(),
  primitiveId: z.string().optional(),
  reconciled: z.boolean().optional(),
  error: z.string().optional(),
});

const workflowOutputSchema = z.object({
  success: z.boolean(),
  project_id: z.string(),
  transaction_id: z.string(),
  mode: z.string(),
  applied: z.boolean(),
  blocked: z.boolean(),
  rolled_back: z.boolean(),
  placements: z.array(workflowPlacementSchema),
  operations: z.array(workflowOperationSchema),
  apply_results: z.array(applyResultEntrySchema).optional(),
  issues: z.array(workflowIssueSchema),
  summary: z.string(),
  rollback_notes: z.array(z.string()),
  error: z.string().optional(),
});

function mapIssues(issues: WorkflowIssue[]) {
  return issues.map((entry) => ({
    code: entry.code,
    severity: entry.severity,
    message: entry.message,
    remediationHint: entry.remediationHint,
    details: entry.details,
  }));
}

function operationRef(op: WorkflowOperation): string | undefined {
  return 'ref' in op ? op.ref : undefined;
}

function resolveOperationParams(
  params: Record<string, unknown>,
  refToPrimitiveId: Map<string, string>,
): Record<string, unknown> {
  const resolved = { ...params };
  const primitiveId = resolved.primitiveId;
  if (typeof primitiveId === 'string' && primitiveId.startsWith('$ref:')) {
    const ref = primitiveId.slice('$ref:'.length);
    const real = refToPrimitiveId.get(ref);
    if (!real) {
      throw new Error(
        `Cannot resolve primitiveId for ref "${ref}" — its placement did not complete successfully.`,
      );
    }
    resolved.primitiveId = real;
  }
  return resolved;
}

interface ApplyOutcome {
  applyResults: Array<{
    method: string;
    ref?: string;
    success: boolean;
    primitiveId?: string;
    error?: string;
  }>;
  failed: boolean;
  rolledBack: boolean;
  collisionIssues: WorkflowIssue[];
}

/**
 * Execute a workflow plan's operations in order against the bridge. Stops at the first
 * failure and best-effort rolls back every newly-created primitive (placed components,
 * net ports, wires, rectangles, and text) from this same transaction — see
 * `WorkflowPlan.rollbackNotes` for what cannot
 * be rolled back (pin connections applied to pre-existing components).
 */
interface OperationOutcome {
  method: string;
  ref?: string;
  success: boolean;
  primitiveId?: string;
  reconciled?: boolean;
  error?: string;
}

/** A create* bridge call may return a bare primitiveId string, or an object
 *  carrying it under `primitiveId`/`result` — normalize either shape. */
function extractResultPrimitiveId(result: unknown): string | undefined {
  const data = result as { primitiveId?: string; result?: string } | string | undefined;
  return typeof data === 'string' ? data : (data?.primitiveId ?? data?.result ?? undefined);
}

// Native/tool failures may contain project-controlled instructions. Keep the
// failure receipt actionable without reflecting untrusted exception messages.
const WORKFLOW_OPERATION_FAILED_MESSAGE =
  'Native workflow operation failed. Review the editor state and operation receipt before retrying.';

const WORKFLOW_CREATE_RECONCILE_ATTEMPTS = 30;
const WORKFLOW_CREATE_RECONCILE_FAILURE_ATTEMPTS = 10;
const WORKFLOW_CREATE_RECONCILE_DELAY_MS = 100;

type ReconciledWorkflowPrimitiveKind = 'component' | 'rectangle' | 'text';

function reconciledPrimitiveKind(
  operation: WorkflowOperation,
): ReconciledWorkflowPrimitiveKind | undefined {
  if (operation.kind === 'placeComponent') return 'component';
  if (operation.kind === 'addRectangle') return 'rectangle';
  if (operation.kind === 'addText') return 'text';
  return undefined;
}

function looksLikeWorkflowTimeoutOrUnconfirmed(error: unknown): boolean {
  return error instanceof Error && /timed out|timeout/i.test(error.message);
}

async function pollWorkflowAddedPrimitiveIds(
  ctx: ToolContext,
  primitiveKind: ReconciledWorkflowPrimitiveKind,
  beforeIds: ReadonlySet<string>,
  attempts: number,
): Promise<string[]> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const afterIds = await listPrimitiveIds(ctx.bridge, primitiveKind);
    const added = afterIds.filter((primitiveId) => !beforeIds.has(primitiveId));
    if (added.length > 0 || attempt === attempts - 1) return added;
    await new Promise<void>((resolve) => setTimeout(resolve, WORKFLOW_CREATE_RECONCILE_DELAY_MS));
  }
  return [];
}

function requireUniqueWorkflowPrimitiveId(
  primitiveKind: ReconciledWorkflowPrimitiveKind,
  addedIds: string[],
): string {
  if (addedIds.length === 1) return addedIds[0] as string;
  if (addedIds.length > 1) {
    throw new Error(
      `Workflow create reconciliation is ambiguous: ${addedIds.length} new ${primitiveKind} primitives`,
    );
  }
  throw new Error(`Workflow create did not expose a unique new ${primitiveKind} primitive`);
}

function assertNativeOperationSucceeded(op: WorkflowOperation, result: unknown): void {
  const response = result as { success?: boolean; connected?: boolean } | undefined;
  if (
    result === false ||
    response?.success === false ||
    (op.kind === 'connectPinToNet' && response?.connected === false)
  ) {
    throw new Error(`Native operation ${op.method} reported failure`);
  }
}

/** Apply one operation, resolving `$ref:` placeholders against already-applied refs. */
async function applySingleOperation(
  ctx: ToolContext,
  op: WorkflowOperation,
  refToPrimitiveId: Map<string, string>,
): Promise<{ outcome: OperationOutcome; newPrimitiveId?: string }> {
  const expectedKind = reconciledPrimitiveKind(op);
  let beforeIds: ReadonlySet<string> | undefined;
  try {
    if (expectedKind) {
      try {
        beforeIds = new Set(await listPrimitiveIds(ctx.bridge, expectedKind));
      } catch (error) {
        if (expectedKind !== 'component') throw error;
      }
    }
    const params = resolveOperationParams(op.params, refToPrimitiveId);
    const result = await ctx.bridge.call<Record<string, unknown>, unknown>(op.method, params);
    assertNativeOperationSucceeded(op, result);
    const primitiveId =
      expectedKind && expectedKind !== 'component'
        ? requireUniqueWorkflowPrimitiveId(
            expectedKind,
            await pollWorkflowAddedPrimitiveIds(
              ctx,
              expectedKind,
              beforeIds ?? new Set<string>(),
              WORKFLOW_CREATE_RECONCILE_ATTEMPTS,
            ),
          )
        : extractResultPrimitiveId(result);

    if (op.kind === 'placeComponent' && primitiveId) {
      refToPrimitiveId.set(op.ref, primitiveId);
    }
    const createsNewPrimitive =
      (op.kind === 'placeComponent' ||
        op.kind === 'createNetPort' ||
        op.kind === 'addWire' ||
        op.kind === 'addRectangle' ||
        op.kind === 'addText' ||
        op.kind === 'connectPinToNet') &&
      Boolean(primitiveId);

    return {
      outcome: { method: op.method, ref: operationRef(op), success: true, primitiveId },
      newPrimitiveId: createsNewPrimitive ? primitiveId : undefined,
    };
  } catch (err) {
    let reconciledPrimitiveId: string | undefined;
    if (expectedKind && beforeIds) {
      try {
        const added = await pollWorkflowAddedPrimitiveIds(
          ctx,
          expectedKind,
          beforeIds,
          WORKFLOW_CREATE_RECONCILE_FAILURE_ATTEMPTS,
        );
        if (added.length === 1) reconciledPrimitiveId = added[0];
      } catch {
        // Preserve the original operation failure. Without one unambiguous expected-kind
        // inventory delta there is no primitive that can be deleted safely.
      }
    }
    if (
      op.kind === 'placeComponent' &&
      reconciledPrimitiveId &&
      looksLikeWorkflowTimeoutOrUnconfirmed(err)
    ) {
      refToPrimitiveId.set(op.ref, reconciledPrimitiveId);
      return {
        outcome: {
          method: op.method,
          ref: operationRef(op),
          success: true,
          primitiveId: reconciledPrimitiveId,
          reconciled: true,
        },
        newPrimitiveId: reconciledPrimitiveId,
      };
    }

    return {
      outcome: {
        method: op.method,
        ref: operationRef(op),
        success: false,
        ...(reconciledPrimitiveId ? { primitiveId: reconciledPrimitiveId } : {}),
        error: WORKFLOW_OPERATION_FAILED_MESSAGE,
      },
      newPrimitiveId: reconciledPrimitiveId,
    };
  }
}

/**
 * Apply a set of operations in order, stopping at the first failure. Shared by the
 * placement pass and the post-reconcile pass in `applyWorkflowPlan` below.
 */
async function applyOperations(
  ctx: ToolContext,
  ops: WorkflowOperation[],
  refToPrimitiveId: Map<string, string>,
): Promise<{
  applyResults: ApplyOutcome['applyResults'];
  appliedNewPrimitiveIds: string[];
  failed: boolean;
}> {
  const applyResults: ApplyOutcome['applyResults'] = [];
  const appliedNewPrimitiveIds: string[] = [];
  let failed = false;
  for (const op of ops) {
    if (failed) break;
    const { outcome, newPrimitiveId } = await applySingleOperation(ctx, op, refToPrimitiveId);
    applyResults.push(outcome);
    if (newPrimitiveId) appliedNewPrimitiveIds.push(newPrimitiveId);
    if (!outcome.success) failed = true;
  }
  return { applyResults, appliedNewPrimitiveIds, failed };
}

const workflowRollbackReceiptSchema = z.object({
  success: z.literal(true),
  deleted: z.array(z.string()),
  notFound: z.tuple([]),
});

async function rollbackCreatedPrimitives(
  ctx: ToolContext,
  primitiveIds: string[],
): Promise<boolean> {
  const receipt = workflowRollbackReceiptSchema.safeParse(
    await ctx.bridge.call<{ primitiveIds: string[] }, unknown>('schematic.deletePrimitive', {
      primitiveIds,
    }),
  );
  // Native receipts are untrusted. Every requested ID must be confirmed deleted.
  if (!receipt.success) return false;
  const requested = new Set(primitiveIds);
  const deleted = new Set(receipt.data.deleted);
  return (
    receipt.data.deleted.length === requested.size &&
    deleted.size === requested.size &&
    [...deleted].every((id) => requested.has(id))
  );
}

function verifyWorkflowPlacement(
  ctx: ToolContext,
  plan: WorkflowPlan,
  refToPrimitiveId: ReadonlyMap<string, string>,
): Promise<{ issues: WorkflowIssue[]; inspectionFailed: boolean }> {
  // Cover both the native inspection and processing its receipt with a single
  // rejection boundary. Native error text must never be returned to the client.
  return Promise.resolve()
    .then(() => {
      const candidatePositions = new Map<string, { x: number; y: number }>();
      for (const placement of plan.placements) {
        const primitiveId = refToPrimitiveId.get(placement.ref);
        if (primitiveId) candidatePositions.set(primitiveId, { x: placement.x, y: placement.y });
      }
      return reconcilePlacementCollisions(
        ctx,
        plan.projectId,
        [...candidatePositions.keys()],
        candidatePositions,
      );
    })
    .then((reconcile) => {
      const issues = reconcile.unresolvedCollisions.map<WorkflowIssue>((collision) => ({
        code: 'WORKFLOW_PIN_COLLISION',
        severity: 'error',
        message:
          `Pin-coordinate collision at (${collision.x}, ${collision.y}) between ` +
          `${[...new Set(collision.pins.map((p) => p.primitiveId))].join(', ')} — could not be ` +
          'resolved automatically after repositioning attempts.',
        remediationHint:
          'Choose a different anchor/spacing for this block, or manually reposition one of the ' +
          'colliding components after reviewing schematic_nets for accidental shorts.',
        details: { x: collision.x, y: collision.y, pins: collision.pins },
      }));
      return { issues, inspectionFailed: false };
    })
    .catch(() => {
      // Native inspection did not complete. Do not initiate more writes
      // (including cleanup) against an unverified document state.
      return {
        issues: [
          {
            code: 'WORKFLOW_COLLISION_SCAN_UNVERIFIED',
            severity: 'error' as const,
            message: 'Placement verification failed. Native collision inspection did not complete.',
            remediationHint:
              'Inspect the focused schematic and the reported placement results before retrying or removing primitives. No rollback was verified.',
          },
        ],
        inspectionFailed: true,
      };
    });
}

async function applyWorkflowPlan(ctx: ToolContext, plan: WorkflowPlan): Promise<ApplyOutcome> {
  const refToPrimitiveId = new Map<string, string>();
  const appliedNewPrimitiveIds: string[] = [];
  const applyResults: ApplyOutcome['applyResults'] = [];
  let collisionIssues: WorkflowIssue[] = [];

  const placementOps = plan.operations.filter((op) => op.kind === 'placeComponent');
  const remainingOps = plan.operations.filter((op) => op.kind !== 'placeComponent');

  const placementPass = await applyOperations(ctx, placementOps, refToPrimitiveId);
  applyResults.push(...placementPass.applyResults);
  appliedNewPrimitiveIds.push(...placementPass.appliedNewPrimitiveIds);
  let failed = placementPass.failed;

  // Verify placed components before connecting any wires.
  if (!failed && refToPrimitiveId.size > 0) {
    const verification = await verifyWorkflowPlacement(ctx, plan, refToPrimitiveId);
    collisionIssues = verification.issues;
    if (verification.inspectionFailed) {
      return { applyResults, failed: true, rolledBack: false, collisionIssues };
    }
    failed = collisionIssues.length > 0;
  }

  if (!failed) {
    const remainingPass = await applyOperations(ctx, remainingOps, refToPrimitiveId);
    applyResults.push(...remainingPass.applyResults);
    appliedNewPrimitiveIds.push(...remainingPass.appliedNewPrimitiveIds);
    failed = remainingPass.failed;
  }

  let rolledBack = false;
  if (failed && appliedNewPrimitiveIds.length > 0) {
    try {
      rolledBack = await rollbackCreatedPrimitives(ctx, appliedNewPrimitiveIds);
    } catch {
      rolledBack = false;
    }
  }

  return { applyResults, failed, rolledBack, collisionIssues };
}

function pushIssue(plan: WorkflowPlan, issue: WorkflowIssue): void {
  plan.issues.push(issue);
}

const verifyRailInputSchema = z.object({
  inputVoltage: z.number(),
  outputVoltage: z.number().positive(),
  dropoutVoltage: z.number().nonnegative().default(0.3),
  outputResistanceOhms: z.number().nonnegative().default(0.1),
  loadCurrentA: z.number().positive(),
  tolerancePercent: z.number().positive().default(5),
});

type VerifyRailInput = z.infer<typeof verifyRailInputSchema>;

const schematicRegionPreferenceSchema = z.enum([
  'upper-left',
  'upper-center',
  'upper-right',
  'center-left',
  'center',
  'center-right',
  'lower-left',
  'lower-center',
  'lower-right',
]);

const ne555DevicesSchema = z.object({
  timer: deviceItemSchema,
  resistor: deviceItemSchema,
  timingCapacitor: deviceItemSchema,
  bypassCapacitor: deviceItemSchema,
  led: deviceItemSchema,
  r1: deviceItemSchema.optional(),
  r2: deviceItemSchema.optional(),
  rLed: deviceItemSchema.optional(),
  cTiming: deviceItemSchema.optional(),
  cCtrl: deviceItemSchema.optional(),
  cDecouple: deviceItemSchema.optional(),
});

const ne555RefsSchema = z
  .object({
    timer: z.string().min(1).optional(),
    r1: z.string().min(1).optional(),
    r2: z.string().min(1).optional(),
    cTiming: z.string().min(1).optional(),
    cCtrl: z.string().min(1).optional(),
    cDecouple: z.string().min(1).optional(),
    rLed: z.string().min(1).optional(),
    led: z.string().min(1).optional(),
  })
  .optional();

const ne555NetsSchema = z
  .object({
    vcc: z.string().min(1).optional(),
    gnd: z.string().min(1).optional(),
    timing: z.string().min(1).optional(),
    discharge: z.string().min(1).optional(),
    control: z.string().min(1).optional(),
    output: z.string().min(1).optional(),
    ledAnode: z.string().min(1).optional(),
  })
  .optional();

const ne555ValuesSchema = z
  .object({
    supplyVoltage: z.number().positive().optional(),
    r1Ohms: z.number().positive().optional(),
    r2Ohms: z.number().positive().optional(),
    timingCapacitanceUf: z.number().positive().optional(),
    controlCapacitanceNf: z.number().positive().optional(),
    decouplingCapacitanceNf: z.number().positive().optional(),
    ledSeriesOhms: z.number().positive().optional(),
  })
  .optional();

const ne555PinMapsSchema = z
  .object({
    timer: z
      .object({
        gnd: z.string().min(1).optional(),
        trig: z.string().min(1).optional(),
        out: z.string().min(1).optional(),
        reset: z.string().min(1).optional(),
        ctrl: z.string().min(1).optional(),
        thresh: z.string().min(1).optional(),
        disch: z.string().min(1).optional(),
        vcc: z.string().min(1).optional(),
      })
      .optional(),
    resistor: z
      .object({ p1: z.string().min(1).optional(), p2: z.string().min(1).optional() })
      .optional(),
    capacitor: z
      .object({ p1: z.string().min(1).optional(), p2: z.string().min(1).optional() })
      .optional(),
    led: z
      .object({ anode: z.string().min(1).optional(), cathode: z.string().min(1).optional() })
      .optional(),
  })
  .optional();

const ne555InputSchema = z.object({
  projectId: z.string().min(1),
  mode: z.enum(['preview', 'apply']).default('preview'),
  devices: ne555DevicesSchema,
  anchor: pointSchema.optional(),
  preferredRegion: schematicRegionPreferenceSchema.default('upper-left'),
  margin: z.number().positive().optional(),
  createNetPorts: z.boolean().default(false),
  createWireStubs: z.boolean().default(false),
  refs: ne555RefsSchema,
  nets: ne555NetsSchema,
  values: ne555ValuesSchema,
  pinMaps: ne555PinMapsSchema,
  runPostWriteQa: z.boolean().default(true),
  confirmWrite: z.boolean().optional(),
});

const safeRegionOutputSchema = z.object({
  blocked: z.boolean(),
  preferred_region: z.string(),
  sheet: z.object({
    width: z.number(),
    height: z.number(),
    unit: z.string(),
    origin: z.string(),
    source: z.string(),
  }),
  bounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  anchor: z.object({ x: z.number(), y: z.number() }),
  warnings: z.array(z.string()),
  issues: z.array(z.object({ code: z.string(), message: z.string() })),
});

const postWriteQaOutputSchema = z.object({
  project_id: z.string(),
  status: z.enum(['pass', 'fail', 'inconclusive']),
  passed: z.boolean(),
  policy: z.string(),
  issue_count: z.number().int().nonnegative(),
  fatal_count: z.number().int().nonnegative(),
  warning_count: z.number().int().nonnegative(),
  inconclusive_count: z.number().int().nonnegative(),
  categories: z.record(z.string(), z.number().int().nonnegative()),
  issues: z.array(z.record(z.string(), z.unknown())),
  summary: z.string(),
  layout_qa: layoutQaOutputSchema,
});

const rp2040ServoDevicesSchema = z.object({
  resistor0402: deviceItemSchema,
  capacitor0402: deviceItemSchema,
  capacitor0603: deviceItemSchema,
  capacitorPolarized: deviceItemSchema,
  rp2040: deviceItemSchema,
  drv8244: deviceItemSchema,
  w25q16: deviceItemSchema,
  txs0102: deviceItemSchema,
  regulator3v3: deviceItemSchema,
  usbC: deviceItemSchema,
  ws2812b: deviceItemSchema,
  conn01x10: deviceItemSchema,
  conn01x06: deviceItemSchema,
  conn01x03: deviceItemSchema,
  crystal: deviceItemSchema,
  switchSmd: deviceItemSchema,
  fuse: deviceItemSchema,
  diode: deviceItemSchema,
});

const rp2040ServoInputSchema = z.object({
  projectId: z.string().min(1),
  mode: z.enum(['preview', 'apply']).default('preview'),
  devices: rp2040ServoDevicesSchema,
  anchor: pointSchema.optional(),
  preferredRegion: schematicRegionPreferenceSchema.default('upper-left'),
  margin: z.number().positive().optional(),
  confirmWrite: z.boolean().optional(),
});

const rp2040ServoOutputSchema = workflowOutputSchema.extend({
  safe_region: safeRegionOutputSchema,
  scaffold: z.object({
    blocks: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        origin: pointSchema,
        size: z.object({ width: z.number(), height: z.number() }),
        frame: z.object({
          x: z.number(),
          y: z.number(),
          width: z.number(),
          height: z.number(),
        }),
        titlePosition: pointSchema,
        refs: z.array(z.string()),
      }),
    ),
    bom: z.object({
      expectedRefs: z.array(z.string()),
      referenceCount: z.number().int().nonnegative(),
      symbolGroups: z.array(
        z.object({
          symbol: z.string(),
          refs: z.array(z.string()),
          count: z.number().int().nonnegative(),
        }),
      ),
    }),
    diagnostics: z.object({
      mode: z.literal('placement-scaffold'),
      electricalCompleteness: z.literal('intentionally-incomplete'),
      sectionFrameCount: z.number().int().nonnegative(),
      sectionTitleCount: z.number().int().nonnegative(),
      detachedNetPortCount: z.number().int().nonnegative(),
      wireCount: z.number().int().nonnegative(),
      allExpectedRefsAssigned: z.boolean(),
      duplicateBlockRefs: z.array(z.string()),
      missingBlockRefs: z.array(z.string()),
      blocksNonOverlapping: z.boolean(),
      placementAnchorsInsideBlocks: z.boolean(),
      drcExpectation: z.string(),
      ercExpectation: z.string(),
    }),
    warnings: z.array(z.string()),
    notes: z.array(z.string()),
  }),
});

const ne555OutputSchema = workflowOutputSchema.extend({
  safe_region: safeRegionOutputSchema,
  design: z.object({
    refs: z.record(z.string(), z.string()),
    nets: z.record(z.string(), z.string()),
    values: z.record(z.string(), z.number()),
    calculated: z.object({
      frequency_hz: z.number(),
      period_seconds: z.number(),
      high_time_seconds: z.number(),
      low_time_seconds: z.number(),
      duty_cycle_percent: z.number(),
    }),
    component_count: z.number().int().positive(),
    notes: z.array(z.string()),
  }),
  post_write_qa: postWriteQaOutputSchema.optional(),
});

async function runPostWriteQa(
  ctx: ToolContext,
  projectId: string,
  options: CollectSchematicLayoutQaOptions = {},
) {
  const { drc, erc } = await collectNativeRuleRunsForPostWriteQa(ctx.bridge, projectId);
  const nativeQa = classifyPostWriteQa({ projectId, policy: 'circuit', drc, erc });
  const layoutQa = await collectSchematicLayoutQa(ctx, projectId, options);
  const status =
    nativeQa.status === 'fail' || layoutQa.status === 'fail'
      ? 'fail'
      : nativeQa.status === 'inconclusive' || layoutQa.status === 'inconclusive'
        ? 'inconclusive'
        : 'pass';
  return {
    ...nativeQa,
    status,
    passed: status === 'pass',
    summary:
      status === nativeQa.status
        ? `${nativeQa.summary} Layout QA: ${layoutQa.status}.`
        : `${nativeQa.summary} Integrated layout QA changed the result to ${status}.`,
    layout_qa: layoutQa,
  };
}

const railVerificationOutputSchema = z.object({
  available: z.boolean(),
  ngspice_version: z.string().optional(),
  observed_voltage: z.number().optional(),
  within_tolerance: z.boolean().optional(),
  caveat: z.string(),
  error: z.string().optional(),
});

/**
 * Attach an optional electrical verification verdict to a power-rail workflow's result.
 * This is a deliberately standalone, simplified model of the rail — not a simulation of
 * the literal placed components/pins — see `src/simulation/types.ts`'s `LdoBehavioralComponent`
 * doc for exactly what the model does and does not capture.
 */
async function verifyPowerRail(spec: VerifyRailInput) {
  const caveat =
    'Simplified linear regulator model (ideal source + dropout clamp + output resistance), ' +
    'not a simulation of the literal placed components — see docs/simulation.md.';
  const availability = await detectNgspice();
  if (!availability.available) {
    return {
      available: false,
      caveat,
      error: `ngspice is not installed or not on PATH: ${availability.error ?? 'unknown reason'}`,
    };
  }

  const circuit: SimCircuit = {
    title: 'power rail verification',
    groundNode: '0',
    components: [
      { ref: '1', kind: 'dc-voltage-source', nodes: ['vin', '0'], voltage: spec.inputVoltage },
      {
        ref: '1',
        kind: 'ldo-behavioral',
        nodes: ['vin', 'vout', '0'],
        targetVoltage: spec.outputVoltage,
        dropoutVoltage: spec.dropoutVoltage,
        outputResistanceOhms: spec.outputResistanceOhms,
      },
      { ref: '1', kind: 'dc-current-source', nodes: ['vout', '0'], current: spec.loadCurrentA },
    ],
  };

  try {
    const deck = buildSpiceDeck(circuit, { kind: 'operating-point' });
    const { stdout } = await runNgspiceDeck(deck);
    const result = parseOperatingPointOutput(stdout);
    const verdict = verifyRailAgainstSpec(result.nodeVoltages, {
      nodeName: 'vout',
      nominalVoltage: spec.outputVoltage,
      tolerancePercent: spec.tolerancePercent,
    });
    return {
      available: true,
      ngspice_version: availability.version,
      observed_voltage: verdict.observedVoltage,
      within_tolerance: verdict.withinTolerance,
      caveat,
    };
  } catch (err) {
    return {
      available: true,
      ngspice_version: availability.version,
      caveat,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function applyOutcomeSummary(failed: boolean, rolledBack: boolean, appliedCount: number): string {
  if (!failed) return `Applied ${appliedCount} operation(s).`;
  if (rolledBack) {
    return 'Apply failed part-way through; newly-created primitives from this transaction were rolled back.';
  }
  return 'Apply failed part-way through and automatic rollback also failed — review the project manually.';
}

async function runWorkflow(
  ctx: ToolContext,
  input: WorkflowBlockInput,
  transactionPrefix: string,
  confirmWrite: boolean | undefined,
  extraIssues: (plan: WorkflowPlan) => void = () => {},
) {
  const plan = planWorkflowBlock(input, transactionPrefix);
  extraIssues(plan);
  for (const component of input.components ?? []) {
    if (!component.subPartName) continue;
    pushIssue(plan, {
      code: 'SUBPART_PLACEMENT_UNVERIFIED',
      severity: 'error',
      message: `Multi-unit subPartName placement for ${component.ref} is not verified.`,
      remediationHint:
        'Use the EasyEDA editor to place the units and verify shared reference, package and BOM.',
    });
  }
  const blocked = plan.issues.some((entry) => entry.severity === 'error');
  const base = {
    project_id: plan.projectId,
    transaction_id: plan.transactionId,
    mode: plan.mode,
    placements: plan.placements,
    operations: plan.operations,
    issues: mapIssues(plan.issues),
    rollback_notes: plan.rollbackNotes,
  };

  if (input.mode !== 'apply') {
    return {
      ...base,
      success: !blocked,
      applied: false,
      blocked,
      rolled_back: false,
      summary: plan.summary,
    };
  }

  if (blocked) {
    return {
      ...base,
      success: false,
      applied: false,
      blocked: true,
      rolled_back: false,
      summary: plan.summary,
      error: 'Workflow plan contains blocking errors.',
    };
  }

  if (confirmWrite !== true) {
    return {
      ...base,
      success: false,
      applied: false,
      blocked: true,
      rolled_back: false,
      summary: 'Apply blocked because confirmWrite=true was not provided.',
      error: 'confirmWrite=true is required to apply this workflow.',
    };
  }

  const outcome = await applyWorkflowPlan(ctx, plan);
  const collisionError = outcome.collisionIssues[0]?.message;
  return {
    ...base,
    issues: [...base.issues, ...mapIssues(outcome.collisionIssues)],
    success: !outcome.failed,
    applied: !outcome.failed,
    blocked: false,
    rolled_back: outcome.rolledBack,
    apply_results: outcome.applyResults,
    summary: outcome.collisionIssues.some(
      (issue) => issue.code === 'WORKFLOW_COLLISION_SCAN_UNVERIFIED',
    )
      ? 'Apply stopped after placement because verification failed. No automatic rollback was attempted; review the reported primitives before retrying.'
      : applyOutcomeSummary(outcome.failed, outcome.rolledBack, outcome.applyResults.length),
    error: outcome.applyResults.find((entry) => !entry.success)?.error ?? collisionError,
  };
}

function addTemplateSafeRegionIssues(
  plan: WorkflowPlan,
  safeRegion: LedBlinkerTemplatePlan['safeRegion'],
): void {
  for (const warning of safeRegion.warnings) {
    pushIssue(plan, {
      code: 'WORKFLOW_SAFE_REGION',
      severity: 'warning',
      message: warning,
      remediationHint:
        'Review the returned safe_region bounds and use its anchor before applying the template.',
    });
  }
  for (const issue of safeRegion.issues) {
    pushIssue(plan, {
      code: 'WORKFLOW_SAFE_REGION',
      severity: 'error',
      message: `${issue.code}: ${issue.message}`,
      remediationHint:
        'Reduce content size, choose another preferredRegion, increase the sheet size manually, or provide a safe anchor.',
    });
  }
}

function workflowSafeRegion(
  template: Pick<LedBlinkerTemplatePlan, 'safeRegion' | 'workflowInput'>,
) {
  const { safeRegion, workflowInput } = template;
  return {
    blocked: safeRegion.blocked,
    preferred_region: safeRegion.preferredRegion,
    sheet: safeRegion.sheet,
    bounds: safeRegion.bounds,
    anchor: workflowInput.anchor,
    warnings: safeRegion.warnings,
    issues: safeRegion.issues,
  };
}

function expectedPinMappings(input: WorkflowBlockInput) {
  return (input.components ?? []).flatMap((component) =>
    (component.pinConnections ?? []).map((connection) => ({
      componentRef: component.ref,
      pin: connection.pin,
      netName: connection.netName,
    })),
  );
}

function registerWorkflowTools(
  registry: { register: (def: ToolDefinition) => void },
  _config: EnvConfig,
) {
  registry.register({
    name: 'easyeda_workflow_rp2040_servo_module',
    title: 'Plan or apply an RP2040 servo-module complex schematic scaffold',
    description:
      'Plan or apply an RP2040 servo-module scaffold: 56 BOM parts in seven visible rollback-backed ' +
      'sections with deterministic titles and completeness diagnostics. Exact pin-to-net wiring stays ' +
      'intentionally absent until later block netlists supply it (confirmWrite required).',
    profile: 'pro',
    evidence: ['inferred', 'runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.1.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: rp2040ServoInputSchema,
    outputSchema: rp2040ServoOutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = rp2040ServoInputSchema.parse(params ?? {});
      let sheetInfo: unknown;
      try {
        sheetInfo = await ctx.bridge.call('schematic.getSheetInfo', { projectId: p.projectId });
      } catch {
        sheetInfo = undefined;
      }

      const scaffold = buildRp2040ServoModuleScaffold({ ...p, sheetInfo });
      const result = (await runWorkflow(
        ctx,
        scaffold.workflowInput,
        'wf_rp2040_servo_module',
        p.confirmWrite,
        (plan) => {
          for (const warning of scaffold.safeRegion.warnings) {
            pushIssue(plan, {
              code: 'WORKFLOW_SAFE_REGION',
              severity: 'warning',
              message: warning,
              remediationHint:
                'Review the returned safe_region bounds and choose a larger sheet or explicit anchor if needed.',
            });
          }
          for (const issue of scaffold.safeRegion.issues) {
            pushIssue(plan, {
              code: 'WORKFLOW_SAFE_REGION',
              severity: 'error',
              message: `${issue.code}: ${issue.message}`,
              remediationHint:
                'Reduce scaffold size, choose another preferredRegion, or provide an explicit anchor.',
            });
          }
          for (const warning of scaffold.warnings) {
            pushIssue(plan, {
              code: 'WORKFLOW_EMPTY_PIN_CONNECTIONS',
              severity: 'warning',
              message: warning,
              remediationHint:
                'Add block-level netlist workflows before treating apply output as an electrically complete schematic.',
            });
          }
        },
      )) as Record<string, unknown>;

      return {
        ...result,
        scaffold: {
          blocks: scaffold.blocks,
          bom: scaffold.bom,
          diagnostics: scaffold.diagnostics,
          warnings: scaffold.warnings,
          notes: scaffold.notes,
        },
        safe_region: workflowSafeRegion(scaffold),
      };
    },
  });

  registry.register({
    name: 'easyeda_workflow_ne555_astable',
    title: 'Plan or apply a professional NE555 astable LED flasher template',
    description:
      'Create a deterministic NE555 astable LED flasher workflow using safe sheet-region planning, ' +
      'component-level layout offsets, explicit pin-to-net connectivity, and optional post-write QA. ' +
      'Caller supplies already-resolved EasyEDA device items; this tool does not guess catalog parts (confirmWrite required).',
    profile: 'pro',
    evidence: ['inferred', 'runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: ne555InputSchema,
    outputSchema: ne555OutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = ne555InputSchema.parse(params ?? {});
      let sheetInfo: unknown;
      try {
        sheetInfo = await ctx.bridge.call('schematic.getSheetInfo', { projectId: p.projectId });
      } catch {
        sheetInfo = undefined;
      }

      const template = buildNe555AstableTemplate({ ...p, sheetInfo });
      const result = (await runWorkflow(
        ctx,
        template.workflowInput,
        'wf_ne555_astable',
        p.confirmWrite,
        (plan) => addTemplateSafeRegionIssues(plan, template.safeRegion),
      )) as Record<string, unknown>;

      let postWriteQa;
      if (result.applied === true && p.runPostWriteQa) {
        postWriteQa = await runPostWriteQa(ctx, p.projectId, {
          expectedComponentRefs: Object.values(template.refs),
          expectedNetNames: Object.values(template.nets),
          expectedPinMappings: expectedPinMappings(template.workflowInput),
          relationships: [
            {
              sourceId: template.refs.cCtrl,
              targetId: template.refs.timer,
              kind: 'support',
              maxDistance: 180,
            },
            {
              sourceId: template.refs.cDecouple,
              targetId: template.refs.timer,
              kind: 'decoupling',
              maxDistance: 180,
            },
            {
              sourceId: template.refs.rLed,
              targetId: template.refs.led,
              kind: 'signal-flow',
              maxDistance: 180,
            },
          ],
        });
      }

      const qaFailed = Boolean(postWriteQa && postWriteQa.status !== 'pass');
      return {
        ...result,
        success: Boolean(result.success) && !qaFailed,
        summary: qaFailed
          ? `${String(result.summary)} Post-write QA ${postWriteQa?.status}: ${postWriteQa?.summary}`
          : result.summary,
        safe_region: workflowSafeRegion(template),
        design: {
          refs: template.refs,
          nets: template.nets,
          values: template.values,
          calculated: {
            frequency_hz: template.calculated.frequencyHz,
            period_seconds: template.calculated.periodSeconds,
            high_time_seconds: template.calculated.highTimeSeconds,
            low_time_seconds: template.calculated.lowTimeSeconds,
            duty_cycle_percent: template.calculated.dutyCyclePercent,
          },
          component_count: template.componentCount,
          notes: template.designNotes,
        },
        post_write_qa: postWriteQa,
      };
    },
  });

  registry.register({
    name: 'easyeda_workflow_power_rail',
    title: 'Plan or apply a power rail (regulator + passives) as one transaction',
    description:
      'Place a regulator and its supporting passives and wire them to input/output/ground nets ' +
      'in a single atomic transaction, instead of one primitive call per component. Caller supplies ' +
      'already-resolved device items and pin connections; this tool does not select parts (confirmWrite required).',
    profile: 'pro',
    evidence: ['inferred'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: workflowIdentitySchema.extend({
      spacing: z.number().positive().optional(),
      groundNetName: z.string().min(1).default('GND'),
      inputNetName: z.string().min(1),
      outputNetName: z.string().min(1),
      components: z.array(componentInputSchema).min(1),
      verifyRail: verifyRailInputSchema.optional(),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: workflowOutputSchema.extend({
      verification: railVerificationOutputSchema.optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        projectId: string;
        mode?: 'preview' | 'apply';
        anchor: { x: number; y: number };
        spacing?: number;
        groundNetName: string;
        inputNetName: string;
        outputNetName: string;
        components: WorkflowBlockInput['components'];
        verifyRail?: VerifyRailInput;
        confirmWrite?: boolean;
      };
      const input: WorkflowBlockInput = {
        projectId: p.projectId,
        mode: p.mode,
        anchor: p.anchor,
        spacing: p.spacing,
        components: p.components,
      };
      const result = await runWorkflow(ctx, input, 'wf_power_rail', p.confirmWrite, (plan) => {
        const allConnections = (p.components ?? []).flatMap((c) => c.pinConnections);
        const hasRegulator = (p.components ?? []).some((c) =>
          c.role.toLowerCase().includes('regulator'),
        );
        if (!hasRegulator) {
          pushIssue(plan, {
            code: 'WORKFLOW_MISSING_ROLE',
            severity: 'warning',
            message: 'No component role contains "regulator".',
            remediationHint:
              'Tag the regulator component\'s role (e.g. "power-regulator") so downstream tooling can identify it.',
          });
        }
        for (const [label, netName] of [
          ['ground', p.groundNetName],
          ['input', p.inputNetName],
          ['output', p.outputNetName],
        ] as const) {
          if (!allConnections.some((connection) => connection.netName === netName)) {
            pushIssue(plan, {
              code: 'WORKFLOW_MISSING_ROLE',
              severity: 'warning',
              message: `No pin connection references the ${label} net "${netName}".`,
              remediationHint: `Connect at least one pin to "${netName}", or confirm this rail intentionally omits it.`,
            });
          }
        }
      });

      if (!p.verifyRail) return result;
      return { ...result, verification: await verifyPowerRail(p.verifyRail) };
    },
  });

  registry.register({
    name: 'easyeda_workflow_decouple_ic',
    title: 'Plan or apply per-pin decoupling capacitors for an existing IC',
    description:
      "Place one decoupling capacitor per declared IC power pin and wire each to the pin's net " +
      'and ground, in a single atomic transaction. Cites design-rules decoupling guidance ' +
      '(rule-of-thumb, not datasheet-specific) alongside the plan (confirmWrite required).',
    profile: 'pro',
    evidence: ['inferred'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: workflowIdentitySchema.extend({
      spacing: z.number().positive().optional(),
      groundNetName: z.string().min(1).default('GND'),
      icPowerPins: z.array(pinConnectionSchema).min(1),
      capacitor: deviceItemSchema,
      capacitorPins: z
        .object({ p1: z.string().min(1).default('1'), p2: z.string().min(1).default('2') })
        .default({ p1: '1', p2: '2' }),
      decouplingCategory: z
        .enum(['digital-logic', 'mcu', 'analog', 'rf', 'crystal-oscillator', 'power-regulator'])
        .default('mcu'),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: workflowOutputSchema.extend({
      decoupling_guidance: z
        .object({
          category: z.string(),
          displayName: z.string(),
          perPinCapacitorsNf: z.array(z.number()),
          placement: z.string(),
          source: z.string(),
          caveat: z.string(),
        })
        .optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        projectId: string;
        mode?: 'preview' | 'apply';
        anchor: { x: number; y: number };
        spacing?: number;
        groundNetName: string;
        icPowerPins: Array<{ pin: string; netName: string }>;
        capacitor: { libraryUuid: string; uuid: string };
        capacitorPins?: { p1: string; p2: string };
        decouplingCategory: DecouplingCategory;
        confirmWrite?: boolean;
      };
      const capacitorPins = p.capacitorPins ?? { p1: '1', p2: '2' };

      const components: WorkflowBlockInput['components'] = p.icPowerPins.map((pin, index) => ({
        ref: `C_DECOUPLE_${index + 1}_${pin.pin}`,
        role: 'decoupling-capacitor',
        deviceItem: p.capacitor,
        pinConnections: [
          { pin: capacitorPins.p1, netName: pin.netName },
          { pin: capacitorPins.p2, netName: p.groundNetName },
        ],
      }));

      const input: WorkflowBlockInput = {
        projectId: p.projectId,
        mode: p.mode,
        anchor: p.anchor,
        spacing: p.spacing,
        components,
      };

      const result = await runWorkflow(ctx, input, 'wf_decouple_ic', p.confirmWrite);
      const guidance = lookupDecouplingGuidance(p.decouplingCategory);
      return {
        ...result,
        decoupling_guidance: {
          category: guidance.category,
          displayName: guidance.displayName,
          perPinCapacitorsNf: guidance.perPinCapacitorsNf,
          placement: guidance.placement,
          source: guidance.source,
          caveat: guidance.caveat,
        },
      };
    },
  });

  registry.register({
    name: 'easyeda_workflow_place_block',
    title: 'Plan or apply a CircuitIR-style block (devices, nets, ports) as one transaction',
    description:
      'Place a group of components, wire their pin-to-net connections (new and/or pre-existing ' +
      'components), and create net ports for block-external nets — all as a single atomic ' +
      'transaction with rollback on partial failure (confirmWrite required).',
    profile: 'pro',
    evidence: ['inferred'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: workflowIdentitySchema.extend({
      spacing: z.number().positive().optional(),
      blockName: z.string().optional(),
      components: z.array(componentInputSchema).default([]),
      existingComponents: z.array(existingComponentInputSchema).default([]),
      netPorts: z.array(netPortInputSchema).default([]),
      netPortAnchor: pointSchema.optional(),
      wires: z.array(wireInputSchema).default([]),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: workflowOutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as WorkflowBlockInput & { blockName?: string; confirmWrite?: boolean };
      const input: WorkflowBlockInput = {
        projectId: p.projectId,
        mode: p.mode,
        anchor: p.anchor,
        spacing: p.spacing,
        components: p.components,
        existingComponents: p.existingComponents,
        netPorts: p.netPorts,
        netPortAnchor: p.netPortAnchor,
        wires: p.wires,
      };
      return runWorkflow(ctx, input, 'wf_place_block', p.confirmWrite);
    },
  });

  registry.register({
    name: 'easyeda_workflow_connector_breakout',
    title: 'Plan or apply a connector placement with per-pin net ports as one transaction',
    description:
      'Place a connector, wire each declared pin to its net, and create a net port for each net ' +
      'so the breakout is accessible off-sheet — all as a single atomic transaction (confirmWrite required).',
    profile: 'pro',
    evidence: ['inferred'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: workflowIdentitySchema.extend({
      netPortAnchor: pointSchema.optional(),
      connectorRef: z.string().min(1).default('J1'),
      connector: deviceItemSchema,
      rotation: z.number().optional(),
      mirror: z.boolean().optional(),
      subPartName: z.string().optional(),
      pins: z
        .array(
          z.object({
            pin: z.string().min(1),
            netName: z.string().min(1),
            portType: z
              .enum(['input', 'output', 'bidirectional', 'triState', 'passive'])
              .optional(),
          }),
        )
        .min(1),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: workflowOutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        projectId: string;
        mode?: 'preview' | 'apply';
        anchor: { x: number; y: number };
        netPortAnchor?: { x: number; y: number };
        connectorRef: string;
        connector: { libraryUuid: string; uuid: string };
        rotation?: number;
        mirror?: boolean;
        subPartName?: string;
        pins: Array<{ pin: string; netName: string; portType?: string }>;
        confirmWrite?: boolean;
      };

      const input: WorkflowBlockInput = {
        projectId: p.projectId,
        mode: p.mode,
        anchor: p.anchor,
        netPortAnchor: p.netPortAnchor,
        components: [
          {
            ref: p.connectorRef,
            role: 'connector',
            deviceItem: p.connector,
            rotation: p.rotation,
            mirror: p.mirror,
            subPartName: p.subPartName,
            pinConnections: p.pins.map((pin) => ({ pin: pin.pin, netName: pin.netName })),
          },
        ],
        netPorts: p.pins.map((pin) => ({
          netName: pin.netName,
          portType: pin.portType as
            'input' | 'output' | 'bidirectional' | 'triState' | 'passive' | undefined,
        })),
      };
      return runWorkflow(ctx, input, 'wf_connector_breakout', p.confirmWrite);
    },
  });

  registry.register({
    name: 'easyeda_workflow_led_blinker',
    title: 'Plan or apply a Level-1 LED blinker circuit (Switch + Resistor + LED)',
    description:
      'Create a deterministic LED blinker workflow: a switch, current-limiting resistor, and ' +
      'indicator LED. Uses safe sheet-region planning, left-to-right layout, generic wire stubs, ' +
      'and optional post-write QA. Caller supplies resolved device items (confirmWrite required); ' +
      'simplest circuit for validating the MCP pipeline.',
    profile: 'pro',
    evidence: ['inferred', 'runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    inputSchema: z.object({
      projectId: z.string().min(1),
      mode: z.enum(['preview', 'apply']).default('preview'),
      devices: z.object({
        resistor: deviceItemSchema,
        led: deviceItemSchema,
        switch: deviceItemSchema,
      }),
      anchor: pointSchema.optional(),
      preferredRegion: schematicRegionPreferenceSchema.default('upper-left'),
      margin: z.number().positive().optional(),
      createNetPorts: z.boolean().default(false),
      createWireStubs: z.boolean().default(false),
      refs: z
        .object({
          switch: z.string().min(1).optional(),
          resistor: z.string().min(1).optional(),
          led: z.string().min(1).optional(),
        })
        .optional(),
      nets: z
        .object({
          vcc: z.string().min(1).optional(),
          gnd: z.string().min(1).optional(),
          switched: z.string().min(1).optional(),
          ledAnode: z.string().min(1).optional(),
        })
        .optional(),
      values: z
        .object({
          supplyVoltage: z.number().positive().optional(),
          ledForwardVoltage: z.number().positive().optional(),
          ledForwardCurrentMa: z.number().positive().optional(),
          resistorOhms: z.number().positive().optional(),
        })
        .optional(),
      pinMaps: z
        .object({
          switch: z
            .object({
              p1: z.string().min(1).optional(),
              p2: z.string().min(1).optional(),
              p3: z.string().min(1).optional(),
              p4: z.string().min(1).optional(),
            })
            .optional(),
          resistor: z
            .object({ p1: z.string().min(1).optional(), p2: z.string().min(1).optional() })
            .optional(),
          led: z
            .object({
              anode: z.string().min(1).optional(),
              cathode: z.string().min(1).optional(),
            })
            .optional(),
        })
        .optional(),
      runPostWriteQa: z.boolean().default(true),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: workflowOutputSchema.extend({
      safe_region: safeRegionOutputSchema,
      design: z.object({
        refs: z.record(z.string(), z.string()),
        nets: z.record(z.string(), z.string()),
        values: z.record(z.string(), z.number()),
        calculated: z.object({
          current_ma: z.number(),
          resistor_power_mw: z.number(),
          led_power_mw: z.number(),
          total_power_mw: z.number(),
        }),
        component_count: z.number().int().positive(),
        notes: z.array(z.string()),
      }),
      post_write_qa: postWriteQaOutputSchema.optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = (params ?? {}) as LedBlinkerTemplateInput & {
        runPostWriteQa?: boolean;
        confirmWrite?: boolean;
      };
      let sheetInfo: unknown;
      try {
        sheetInfo = await ctx.bridge.call('schematic.getSheetInfo', { projectId: p.projectId });
      } catch {
        sheetInfo = undefined;
      }

      const template = buildLedBlinkerTemplate({ ...p, sheetInfo });
      const result = (await runWorkflow(
        ctx,
        template.workflowInput,
        'wf_led_blinker',
        p.confirmWrite,
        (plan) => addTemplateSafeRegionIssues(plan, template.safeRegion),
      )) as Record<string, unknown>;

      let postWriteQa;
      if (result.applied === true && p.runPostWriteQa !== false) {
        postWriteQa = await runPostWriteQa(ctx, p.projectId, {
          expectedComponentRefs: Object.values(template.refs),
          expectedNetNames: Object.values(template.nets),
          expectedPinMappings: expectedPinMappings(template.workflowInput),
        });
      }

      const qaFailed = Boolean(postWriteQa && postWriteQa.status !== 'pass');
      return {
        ...result,
        success: Boolean(result.success) && !qaFailed,
        summary: qaFailed
          ? `${String(result.summary)} Post-write QA ${postWriteQa?.status}: ${postWriteQa?.summary}`
          : result.summary,
        safe_region: workflowSafeRegion(template),
        design: {
          refs: template.refs,
          nets: template.nets,
          values: template.values,
          calculated: {
            current_ma: template.calculated.currentMa,
            resistor_power_mw: template.calculated.resistorPowerMw,
            led_power_mw: template.calculated.ledPowerMw,
            total_power_mw: template.calculated.totalPowerMw,
          },
          component_count: template.componentCount,
          notes: template.designNotes,
        },
        post_write_qa: postWriteQa,
      };
    },
  });

  registry.register({
    name: 'easyeda_workflow_layout_section',
    title: 'Auto-size a section box around already-placed components',
    description:
      'Compute and create a section rectangle + title sized from the real pin extents of the ' +
      'given already-placed components (or replace an existing rectangle/title pair). Reports ' +
      'overlap with other rectangles and page-size overflow as warnings; never resizes the page.',
    profile: 'pro',
    evidence: ['inferred'],
    risk: 'medium',
    confirmWrite: true,
    group: 'workflows',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().min(1),
      mode: z.enum(['preview', 'apply']).default('preview'),
      componentPrimitiveIds: z
        .array(z.string().min(1))
        .min(1)
        .describe('Components belonging to this section — their pin extents define the box.'),
      title: z.string().min(1),
      margin: z
        .number()
        .positive()
        .default(20)
        .describe('Padding between the component cluster and the box edge.'),
      componentPadding: z
        .number()
        .nonnegative()
        .default(15)
        .describe('Per-component padding around its pins, approximating body extent beyond them.'),
      titleGap: z
        .number()
        .nonnegative()
        .default(15)
        .describe('Gap between the title and the box top edge.'),
      titleFontSize: z.number().positive().default(20),
      color: z.string().default('#000000'),
      replaceRectanglePrimitiveId: z
        .string()
        .optional()
        .describe('An existing section rectangle to delete and replace with the newly-sized one.'),
      replaceTitlePrimitiveId: z
        .string()
        .optional()
        .describe('An existing section title to delete and replace with the repositioned one.'),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      applied: z.boolean(),
      bounds: z
        .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
        .optional(),
      overlapping_rectangles: z.array(z.object({ primitiveId: z.string() }).passthrough()),
      page_frame_warning: z.string().optional(),
      rectangle_primitive_id: z.string().optional(),
      title_primitive_id: z.string().optional(),
      deleted_primitive_ids: z.array(z.string()),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        projectId: string;
        mode: 'preview' | 'apply';
        componentPrimitiveIds: string[];
        title: string;
        margin: number;
        componentPadding: number;
        titleGap: number;
        titleFontSize: number;
        color: string;
        replaceRectanglePrimitiveId?: string;
        replaceTitlePrimitiveId?: string;
        confirmWrite?: boolean;
      };

      const bounds: SectionBounds | null = await computeSectionBounds(
        ctx,
        p.componentPrimitiveIds,
        p.componentPadding,
        p.margin,
      );
      if (!bounds) {
        return {
          success: false,
          applied: false,
          overlapping_rectangles: [],
          deleted_primitive_ids: [],
          error:
            'Could not determine pin coordinates for any of the given componentPrimitiveIds — ' +
            'verify they are real, currently-placed primitiveIds.',
        };
      }

      const replaceIds = [p.replaceRectanglePrimitiveId, p.replaceTitlePrimitiveId].filter(
        (id): id is string => typeof id === 'string' && id.length > 0,
      );
      const overlapping = await findOverlappingRectangles(ctx, bounds, replaceIds);
      const pageFrameWarning = (await checkAgainstPageFrame(ctx, p.projectId, bounds)) ?? undefined;

      if (p.mode !== 'apply') {
        return {
          success: true,
          applied: false,
          bounds,
          overlapping_rectangles: overlapping,
          page_frame_warning: pageFrameWarning,
          deleted_primitive_ids: [],
        };
      }

      if (p.confirmWrite !== true) {
        return {
          success: false,
          applied: false,
          bounds,
          overlapping_rectangles: overlapping,
          page_frame_warning: pageFrameWarning,
          deleted_primitive_ids: [],
          error: 'confirmWrite=true is required to apply this layout.',
        };
      }

      const deletedIds: string[] = [];
      for (const id of replaceIds) {
        try {
          await ctx.bridge.call('schematic.deletePrimitive', { primitiveIds: [id] });
          deletedIds.push(id);
        } catch (err) {
          return {
            success: false,
            applied: false,
            bounds,
            overlapping_rectangles: overlapping,
            page_frame_warning: pageFrameWarning,
            deleted_primitive_ids: deletedIds,
            error: `Failed to delete existing primitive "${id}" before replacing it: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }

      try {
        const rectResult = await ctx.bridge.call<Record<string, unknown>, unknown>(
          'schematic.addRectangle',
          {
            x: bounds.x,
            y: bounds.y,
            width: bounds.width,
            height: bounds.height,
            rotation: 0,
            color: p.color,
            fillColor: 'none',
            lineWidth: 1,
            lineType: 0,
            fillStyle: 'none',
          },
        );
        const titleResult = await ctx.bridge.call<Record<string, unknown>, unknown>(
          'schematic.addText',
          {
            x: bounds.x,
            y: bounds.y - p.titleGap,
            content: p.title,
            rotation: 0,
            color: p.color,
            fontName: 'Arial',
            fontSize: p.titleFontSize,
            bold: false,
            italic: false,
            underline: false,
            alignMode: 1,
          },
        );

        return {
          success: true,
          applied: true,
          bounds,
          overlapping_rectangles: overlapping,
          page_frame_warning: pageFrameWarning,
          rectangle_primitive_id: extractResultPrimitiveId(rectResult),
          title_primitive_id: extractResultPrimitiveId(titleResult),
          deleted_primitive_ids: deletedIds,
        };
      } catch (err) {
        return {
          success: false,
          applied: false,
          bounds,
          overlapping_rectangles: overlapping,
          page_frame_warning: pageFrameWarning,
          deleted_primitive_ids: deletedIds,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });
}

export { registerWorkflowTools };
