import { z } from 'zod';
import { type ToolDefinition, type ToolContext } from './types.js';
import { type EnvConfig } from '../config/env.js';
import {
  nativePcbComponentRestoreProperty,
  parsePcbComponentTransformState,
  pcbComponentStateMatches,
  planComponentGroupPlacement,
  planPcbComponentTransform,
  planRoutePath,
  type PcbComponentTransformPlan,
  type PcbComponentTransformRequest,
  type PcbComponentTransformState,
} from '../pcb-layout/index.js';
import { getGlobalTransactionManager, type TransactionManager } from '../transactions/manager.js';
import {
  pcbZonePreviewSchema,
  pcbZoneRectangleSchema,
  previewPcbZone,
  summarizeTargetBoundZoneLiveReadiness,
  zonePreviewTargetDocumentSchema,
  type ZoneLiveReadiness,
} from './pcb-zone-preview.js';

const layoutPointSchema = z.object({
  x: z.number().describe('X coordinate in millimetres in the layout-planning coordinate space.'),
  y: z.number().describe('Y coordinate in millimetres in the layout-planning coordinate space.'),
});
const layoutBoardSchema = z.object({
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
});
const layoutRectSchema = z.object({
  x: z.number().describe('Rectangle X coordinate in millimetres.'),
  y: z.number().describe('Rectangle Y coordinate in millimetres.'),
  widthMm: z.number().positive().describe('Rectangle width in millimetres.'),
  heightMm: z.number().positive().describe('Rectangle height in millimetres.'),
  name: z.string().optional(),
});

const nativePcbPointSchema = z.object({
  x: z.number().describe('EasyEDA native PCB X coordinate in mil (1 mil = 0.0254 mm).'),
  y: z
    .number()
    .describe('EasyEDA native PCB Y coordinate in mil; preserve the active board Y direction.'),
});
const nativePcbBoardSchema = z
  .object({
    minX: z.number().describe('Minimum native PCB X coordinate in mil.'),
    maxX: z.number().describe('Maximum native PCB X coordinate in mil.'),
    minY: z.number().describe('Minimum native PCB Y coordinate in mil.'),
    maxY: z.number().describe('Maximum native PCB Y coordinate in mil.'),
  })
  .refine((board) => board.minX < board.maxX && board.minY < board.maxY, {
    message: 'Native PCB board bounds must satisfy minX < maxX and minY < maxY.',
  });
const nativePcbRectSchema = z.object({
  x: z.number().describe('Keepout minimum X coordinate in native PCB mil.'),
  y: z.number().describe('Keepout minimum Y coordinate in native PCB mil.'),
  width: z.number().positive().describe('Keepout width in native PCB mil.'),
  height: z.number().positive().describe('Keepout height in native PCB mil.'),
  name: z.string().optional(),
});
export const layoutIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  remediationHint: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export const layoutOperationSchema = z.object({
  method: z.string(),
  params: z.record(z.string(), z.unknown()),
});
export const layoutApplyResultSchema = z.object({
  method: z.string(),
  success: z.boolean(),
  primitiveId: z.string().optional(),
  error: z.string().optional(),
});

const failClosedPcbWriteMetadata = {
  profile: 'full',
  evidence: ['runtime-probe'],
  risk: 'high',
  confirmWrite: true,
  group: 'pcb-write',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
} satisfies Pick<
  ToolDefinition,
  'profile' | 'evidence' | 'risk' | 'confirmWrite' | 'group' | 'annotations'
>;

const pcbRebuildCopperInputSchema = z
  .object({
    pourIds: z
      .array(z.string().trim().min(1))
      .min(1)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length, {
        message: 'pourIds must not contain duplicates.',
      })
      .optional()
      .describe('Optional existing PCB_PrimitivePour primitive ids to rebuild.'),
    net: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional exact net-name filter. Combined with pourIds/layer when provided.'),
    layer: z
      .union([z.literal(1), z.literal(2), z.number().int().min(15).max(44)])
      .optional()
      .describe('Optional copper-layer filter: TOP=1, BOTTOM=2, INNER_1..INNER_30=15..44.'),
    confirmWrite: z
      .literal(true)
      .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
  })
  .strict();

const pcbRebuildCopperItemSchema = z.object({
  pourId: z.string(),
  pouredId: z.string().nullable(),
  status: z.enum(['rebuilt', 'no-copper', 'error', 'readback-missing', 'readback-mismatch']),
  verified: z.boolean(),
  error: z.string().optional(),
  warning: z.string().optional(),
});

const pcbRebuildCopperOutputSchema = z.object({
  success: z.boolean(),
  matchedCount: z.number().int().nonnegative(),
  attemptedCount: z.number().int().nonnegative(),
  rebuiltCount: z.number().int().nonnegative(),
  noCopperCount: z.number().int().nonnegative(),
  transactionCovered: z.literal(false),
  planeZonesSupported: z.literal(false),
  results: z.array(pcbRebuildCopperItemSchema),
  error: z.string().optional(),
});

const failClosedPcbZoneInputSchema = z
  .object({
    mode: z.enum(['preview', 'apply']).default('apply'),
    rectangle: pcbZoneRectangleSchema
      .optional()
      .describe('Native PCB rectangle. Required in preview mode.'),
    points: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
    layer: z.number(),
    netName: z.string().optional(),
    clearance: z.number().optional(),
    fillMethod: z.literal('solid').optional(),
    preserveSilos: z.boolean().optional(),
    pourName: z.string().optional(),
    pourPriority: z.number().optional(),
    lineWidth: z.number().optional(),
    locked: z.boolean().optional(),
    confirmWrite: z.literal(true).optional(),
    expectedPcbUuid: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional exact focused PCB UUID for guarded read-only live preview.'),
    expectedProjectUuid: z
      .string()
      .trim()
      .min(1)
      .optional()
      .describe('Optional owning project UUID; requires inspectLive=true and expectedPcbUuid.'),
    inspectLive: z
      .boolean()
      .optional()
      .describe(
        'Preview only: also read live PCB focus, net, layer and board-containment evidence via the read-only bridge; never authorizes apply.',
      ),
  })
  .strict();

const failClosedPcbZoneOutputSchema = z.object({
  success: z.boolean(),
  not_available: z.boolean().optional(),
  mode: z.enum(['preview', 'apply']).optional(),
  applied: z.boolean().optional(),
  preview: z
    .object({
      target: z.literal('PCB_PrimitivePour.create'),
      nativeArguments: z.object({
        net: z.string(),
        layer: z.number(),
        polygonSource: z.tuple([
          z.string(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
          z.number(),
        ]),
        fillMethod: z.literal('solid'),
        preserveSilos: z.boolean(),
        pourName: z.string(),
        pourPriority: z.number(),
        lineWidth: z.number(),
        locked: z.boolean(),
      }),
      planHash: z.string().length(64),
      requiredApplyChecks: z.array(z.string()),
      nativeProfile: z.object({
        observedInDisposableRuntime: z.boolean(),
        evidenceRuntime: z.literal('3.2.209'),
        blockers: z.array(z.string()),
      }),
    })
    .optional(),
  targetDocument: zonePreviewTargetDocumentSchema.optional(),
  liveReadiness: z
    .object({
      checked: z.boolean(),
      runtimeVersion: z.string().nullable(),
      focusedPcbVerified: z.boolean(),
      netVerified: z.boolean(),
      layerVerified: z.boolean(),
      boardContainmentVerified: z.boolean(),
      readyToApply: z.literal(false),
      blockers: z.array(z.string()),
    })
    .optional(),
  error: z.string().optional(),
  remediation: z.string().optional(),
});

const pcbPolygonTokenSchema = z.union([z.number().finite(), z.string().min(1)]);
const pcbPolygonSourceSchema = z
  .array(pcbPolygonTokenSchema)
  .min(3)
  .describe(
    'EasyEDA TPCB_PolygonSourceArray, for example ["R", x, y, width, height, 0, 0] or a coordinate/L source array.',
  );
const pcbRegionPolygonSchema = z
  .union([pcbPolygonSourceSchema, z.array(pcbPolygonSourceSchema).min(1)])
  .describe(
    'One EasyEDA polygon source array, or an array of source arrays for a complex polygon with multiple contours.',
  );
const pcbRegionRuleTypeSchema = z.enum([
  'NO_COMPONENTS',
  'NO_WIRES',
  'NO_FILLS',
  'NO_POURS',
  'NO_INNER_ELECTRICAL_LAYERS',
]);
function pcbRegionRuleTypeValue(rule: z.infer<typeof pcbRegionRuleTypeSchema>): number {
  switch (rule) {
    case 'NO_COMPONENTS':
      return 2;
    case 'NO_WIRES':
      return 5;
    case 'NO_FILLS':
      return 6;
    case 'NO_POURS':
      return 7;
    case 'NO_INNER_ELECTRICAL_LAYERS':
      return 8;
  }
}

const pcbRegionLayerSchema = z
  .union([z.literal(1), z.literal(2), z.literal(12), z.number().int().min(15).max(44)])
  .describe(
    'EasyEDA TPCB_LayersOfRegion layer: TOP=1, BOTTOM=2, MULTI=12, or INNER_1..INNER_30=15..44.',
  );

const pcbAddRegionInputSchema = z
  .object({
    layer: pcbRegionLayerSchema,
    polygon: pcbRegionPolygonSchema,
    ruleType: z
      .array(pcbRegionRuleTypeSchema)
      .min(1)
      .max(5)
      .describe('EPCB_PrimitiveRegionRuleType values to enforce in this region.'),
    name: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'Optional native Region name. EasyEDA Pro 3.2.149 may omit this field on persisted read-back; when requested but not confirmed, the tool fails closed and rolls the Region back.',
      ),
    lineWidth: z
      .number()
      .positive()
      .optional()
      .describe(
        'Optional native EasyEDA PCB line width. EasyEDA Pro 3.2.149 may normalize this field on persisted read-back; when requested but not confirmed, the tool fails closed and rolls the Region back.',
      ),
    locked: z.boolean().default(false),
    confirmWrite: z
      .literal(true)
      .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
  })
  .strict();

const pcbRegionReadBackSchema = z.object({
  primitiveId: z.string(),
  layer: z.number().optional(),
  ruleTypes: z.array(z.number().int()),
  regionName: z.string().optional(),
  lineWidth: z.number().optional(),
  locked: z.boolean(),
  polygonSource: z.unknown().optional(),
});

const pcbAddRegionOutputSchema = z.object({
  success: z.boolean(),
  primitiveId: z.string().optional(),
  ruleType: z.array(pcbRegionRuleTypeSchema).optional(),
  ruleTypeValues: z.array(z.number().int()).optional(),
  readBack: pcbRegionReadBackSchema.optional(),
  rolledBack: z.boolean().optional(),
  error: z.string().optional(),
});

type PcbRegionListItem = z.infer<typeof pcbRegionReadBackSchema>;

function normalizedRuleTypes(value: number[]): number[] {
  return [...value].sort((a, b) => a - b);
}

function regionReadBackMatches(
  item: PcbRegionListItem,
  expected: z.infer<typeof pcbAddRegionInputSchema>,
  ruleTypeValues: number[],
): boolean {
  if (item.layer !== expected.layer) return false;
  if (
    JSON.stringify(normalizedRuleTypes(item.ruleTypes)) !==
    JSON.stringify([...ruleTypeValues].sort((a, b) => a - b))
  ) {
    return false;
  }
  if (expected.name !== undefined && item.regionName !== expected.name) return false;
  if (expected.lineWidth !== undefined && item.lineWidth !== expected.lineWidth) return false;
  if (item.locked !== expected.locked) return false;
  return JSON.stringify(item.polygonSource) === JSON.stringify(expected.polygon);
}

const pcbRegionCreateResultSchema = z.object({
  result: z.object({
    state: z.object({ PrimitiveId: z.string().min(1) }),
  }),
});

function primitiveIdFromApiCall(value: unknown): string | undefined {
  const parsed = pcbRegionCreateResultSchema.safeParse(value);
  return parsed.success ? parsed.data.result.state.PrimitiveId : undefined;
}

async function listRegionsForWrite(ctx: ToolContext): Promise<PcbRegionListItem[]> {
  const result = await ctx.bridge.call<Record<string, unknown>, { items?: unknown[] }>(
    'pcb.listRegions',
    { limit: 200, offset: 0 },
  );
  const parsed = z.array(pcbRegionReadBackSchema).safeParse(result.items ?? []);
  if (!parsed.success) {
    throw new Error('PCB region read-back returned an unexpected shape.');
  }
  return parsed.data;
}

async function rollbackCreatedRegion(ctx: ToolContext, primitiveId: string): Promise<boolean> {
  const deletion = await ctx.bridge.call<
    Record<string, unknown>,
    { deleted?: string[]; notFound?: string[] }
  >('pcb.deleteComponent', { primitiveIds: [primitiveId] });
  if (!deletion.deleted?.includes(primitiveId)) return false;
  const remaining = await listRegionsForWrite(ctx);
  return !remaining.some((item) => item.primitiveId === primitiveId);
}

type PcbAddRegionInput = z.infer<typeof pcbAddRegionInputSchema>;

function taggedRegionPolygon(polygon: PcbAddRegionInput['polygon']) {
  return Array.isArray(polygon[0]) ? { $complexPolygon: polygon } : { $polygon: polygon };
}

function findCreatedRegion(
  after: PcbRegionListItem[],
  beforeIds: Set<string>,
  returnedPrimitiveId: string | undefined,
): PcbRegionListItem | undefined {
  if (returnedPrimitiveId) {
    const exact = after.find((item) => item.primitiveId === returnedPrimitiveId);
    if (exact) return exact;
  }
  const added = after.filter((item) => !beforeIds.has(item.primitiveId));
  return added.length === 1 ? added[0] : undefined;
}

async function failedRegionWrite(
  ctx: ToolContext,
  parsed: PcbAddRegionInput,
  ruleTypeValues: number[],
  message: string,
  primitiveId?: string,
  readBack?: PcbRegionListItem,
) {
  let rolledBack: boolean | undefined;
  if (primitiveId) {
    try {
      rolledBack = await rollbackCreatedRegion(ctx, primitiveId);
    } catch {
      rolledBack = false;
    }
  }
  return {
    success: false as const,
    ...(primitiveId ? { primitiveId } : {}),
    ruleType: parsed.ruleType,
    ruleTypeValues,
    ...(readBack ? { readBack } : {}),
    ...(rolledBack !== undefined ? { rolledBack } : {}),
    error:
      rolledBack === false
        ? `${message}; rollback could not be verified.`
        : rolledBack === true
          ? `${message}; the created region was rolled back.`
          : message,
  };
}

async function handlePcbAddRegion(ctx: ToolContext, params: unknown) {
  const result = pcbAddRegionInputSchema.safeParse(params);
  if (!result.success) return { success: false as const, error: result.error.message };
  const parsed = result.data;
  const ruleTypeValues = parsed.ruleType.map(pcbRegionRuleTypeValue);

  try {
    const before = await listRegionsForWrite(ctx);
    const beforeIds = new Set(before.map((item) => item.primitiveId));
    const created = await ctx.bridge.call<Record<string, unknown>, unknown>('api.call', {
      path: 'PCB_PrimitiveRegion.create',
      args: [
        parsed.layer,
        taggedRegionPolygon(parsed.polygon),
        ruleTypeValues,
        parsed.name,
        parsed.lineWidth,
        parsed.locked,
      ],
    });
    const returnedPrimitiveId = primitiveIdFromApiCall(created);
    let after: PcbRegionListItem[];
    try {
      after = await listRegionsForWrite(ctx);
    } catch (error) {
      return failedRegionWrite(
        ctx,
        parsed,
        ruleTypeValues,
        `PCB_PrimitiveRegion.create returned but persisted read-back failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        returnedPrimitiveId,
      );
    }
    const readBack = findCreatedRegion(after, beforeIds, returnedPrimitiveId);
    if (!readBack) {
      return failedRegionWrite(
        ctx,
        parsed,
        ruleTypeValues,
        'PCB_PrimitiveRegion.create returned without a unique matching PCB_PrimitiveRegion.getAll read-back',
        returnedPrimitiveId,
      );
    }
    if (!regionReadBackMatches(readBack, parsed, ruleTypeValues)) {
      return failedRegionWrite(
        ctx,
        parsed,
        ruleTypeValues,
        'PCB region read-back did not match the requested layer/rules/name/width/lock state',
        readBack.primitiveId,
        readBack,
      );
    }
    return {
      success: true as const,
      primitiveId: readBack.primitiveId,
      ruleType: parsed.ruleType,
      ruleTypeValues,
      readBack,
    };
  } catch (error) {
    return {
      success: false as const,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

const failClosedPcbZoneTool = {
  name: 'easyeda_pcb_add_zone',
  title: 'Preview PCB copper zone/pour (apply unavailable)',
  description:
    'Preview a strictly typed rectangular native copper-zone create plan without any bridge writes. ' +
    'Apply remains unavailable pending complete capability, approval, read-back and recovery gates. ' +
    'Existing zone write requests continue to fail closed.',
  ...failClosedPcbWriteMetadata,
  confirmationPolicy: 'apply-mode',
  version: '2.1.0',
  inputSchema: failClosedPcbZoneInputSchema,
  outputSchema: failClosedPcbZoneOutputSchema,
  handler: async (_ctx: ToolContext, raw: unknown) => {
    const validated = failClosedPcbZoneInputSchema.safeParse(raw);
    if (!validated.success) {
      return {
        success: false,
        error: `Invalid zone request: ${validated.error.issues.map((issue) => issue.message).join('; ')}`,
      };
    }
    const input = validated.data;
    if (input.mode === 'preview') {
      // The legacy points/clearance shape was never a validated create contract.
      // Never silently reinterpret it as a native nine-argument Pour request.
      if (input.points !== undefined || input.clearance !== undefined) {
        return {
          success: false,
          mode: 'preview' as const,
          applied: false,
          error: 'Legacy points/clearance parameters cannot be used for native zone preview.',
        };
      }
      const parsed = pcbZonePreviewSchema.safeParse({
        rectangle: input.rectangle,
        layer: input.layer,
        netName: input.netName,
        fillMethod: input.fillMethod,
        preserveSilos: input.preserveSilos,
        pourName: input.pourName,
        pourPriority: input.pourPriority,
        lineWidth: input.lineWidth,
        locked: input.locked,
      });
      if (!parsed.success) {
        return {
          success: false,
          mode: 'preview' as const,
          applied: false,
          error: `Invalid zone preview input: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`,
        };
      }
      const preview = previewPcbZone(parsed.data);
      if (
        input.expectedProjectUuid !== undefined &&
        (input.inspectLive !== true || input.expectedPcbUuid === undefined)
      ) {
        return {
          success: false,
          mode: 'preview' as const,
          applied: false,
          error: 'Project-bound zone preview requires inspectLive=true and expectedPcbUuid.',
        };
      }
      if (input.inspectLive !== true) {
        return {
          success: true,
          mode: 'preview' as const,
          applied: false,
          preview,
        };
      }
      let liveReadiness: ZoneLiveReadiness;
      let targetDocument: z.infer<typeof zonePreviewTargetDocumentSchema> | undefined;
      try {
        const probe = await _ctx.bridge.call('pcb.zonePreflight', {
          netName: parsed.data.netName,
          layer: parsed.data.layer,
          rectangle: parsed.data.rectangle,
          ...(input.expectedPcbUuid !== undefined
            ? { expectedPcbUuid: input.expectedPcbUuid }
            : {}),
          ...(input.expectedProjectUuid !== undefined
            ? { expectedProjectUuid: input.expectedProjectUuid }
            : {}),
        });
        ({ liveReadiness, targetDocument } = summarizeTargetBoundZoneLiveReadiness(
          probe,
          input.expectedPcbUuid,
          input.expectedProjectUuid,
        ));
      } catch {
        // Never expose raw native target errors or trust a failed target probe.
        liveReadiness = summarizeTargetBoundZoneLiveReadiness(
          undefined,
          input.expectedPcbUuid,
          input.expectedProjectUuid,
        ).liveReadiness;
      }
      // Never present a live net/layer/outline probe as supporting an unmeasured
      // native settings combination. These blockers are true even if the probe fails.
      liveReadiness = {
        ...liveReadiness,
        blockers: [...new Set([...liveReadiness.blockers, ...preview.nativeProfile.blockers])],
      };
      return {
        success: true,
        mode: 'preview' as const,
        applied: false,
        preview,
        liveReadiness,
        ...(targetDocument ? { targetDocument } : {}),
      };
    }
    return {
      success: false,
      not_available: true,
      error: 'PCB copper-zone creation is not supported by the verified EasyEDA Pro runtime.',
      remediation:
        'Create or edit the copper zone in EasyEDA Pro manually until a supported runtime has a live-verified deterministic create/rebuild/associated-Poured read-back contract.',
    };
  },
} satisfies ToolDefinition<
  typeof failClosedPcbZoneInputSchema,
  typeof failClosedPcbZoneOutputSchema
>;

export async function applyLayoutOperations(
  ctx: ToolContext,
  operations: Array<{ method: string; params: Record<string, unknown> }>,
) {
  const results: Array<{ method: string; success: boolean; primitiveId?: string; error?: string }> =
    [];
  for (const operation of operations) {
    try {
      const result = await ctx.bridge.call<
        Record<string, unknown>,
        { primitiveId?: string; result?: string }
      >(operation.method, operation.params);
      const data = result as { primitiveId?: string; result?: string } | string;
      results.push({
        method: operation.method,
        success: true,
        primitiveId:
          typeof data === 'string' ? data : (data?.primitiveId ?? data?.result ?? undefined),
      });
    } catch (error) {
      results.push({
        method: operation.method,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      });
      break;
    }
  }
  return results;
}

type PcbComponentTransformToolRequest = PcbComponentTransformRequest & {
  primitiveId: string;
  mode: 'preview' | 'apply';
  confirmWrite?: true;
};

type PcbComponentTransformBase = {
  primitive_id: string;
  mode: 'preview' | 'apply';
  mirror_supported: false;
  before: PcbComponentTransformState;
  planned: PcbComponentTransformState;
  changes: PcbComponentTransformPlan['changes'];
};

async function readPcbComponentState(
  ctx: ToolContext,
  primitiveId: string,
): Promise<PcbComponentTransformState> {
  const info = await ctx.bridge.call<
    { path: string; args: unknown[] },
    { result?: { uuid?: unknown } }
  >('api.call', { path: 'DMT_Project.getCurrentProjectInfo', args: [] });
  const projectId = info?.result?.uuid;
  if (typeof projectId !== 'string' || !projectId.trim()) {
    throw new Error('Focused PCB project UUID is unavailable; component read aborted');
  }
  const listed = await ctx.bridge.call<
    { projectId: string },
    { items?: unknown[]; total?: number }
  >('pcb.listComponents', { projectId });
  const raw = Array.isArray(listed?.items)
    ? listed.items.find(
        (item) =>
          !!item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          (item as Record<string, unknown>).primitiveId === primitiveId,
      )
    : undefined;
  if (!raw) throw new Error(`PCB component ${primitiveId} was not found on the active PCB`);
  const state = parsePcbComponentTransformState(raw);
  if (!state) {
    throw new Error(
      `PCB component ${primitiveId} does not expose a complete supported transform state`,
    );
  }
  return state;
}

async function rollbackPcbComponentTransform(
  manager: TransactionManager,
  transactionId: string,
  ctx: ToolContext,
  primitiveId: string,
): Promise<{
  rolledBack: boolean;
  transactionState: 'rolled-back' | 'failed';
  restored?: PcbComponentTransformState;
  rollbackError?: string;
}> {
  let rolledBack = false;
  let transactionState: 'rolled-back' | 'failed' = 'failed';
  let restored: PcbComponentTransformState | undefined;
  let rollbackError: string | undefined;
  try {
    const rollback = await manager.rollback(transactionId, {
      restore: async (operation) => {
        const snapshot = operation.beforeSnapshot as PcbComponentTransformState;
        await ctx.bridge.call('pcb.modifyComponent', {
          primitiveId,
          property: nativePcbComponentRestoreProperty(snapshot),
        });
      },
      verify: async (operation) => {
        const snapshot = operation.beforeSnapshot as PcbComponentTransformState;
        const current = await readPcbComponentState(ctx, primitiveId);
        return pcbComponentStateMatches(current, snapshot);
      },
    });
    rolledBack = rollback.transaction.rollbackComplete === true;
    transactionState = rollback.transaction.state === 'rolled-back' ? 'rolled-back' : 'failed';
    if (rolledBack) restored = await readPcbComponentState(ctx, primitiveId);
  } catch (error_) {
    rollbackError = error_ instanceof Error ? error_.message : String(error_);
  }
  return {
    rolledBack,
    transactionState,
    ...(restored ? { restored } : {}),
    ...(rollbackError ? { rollbackError } : {}),
  };
}

async function applyPcbComponentTransform(
  ctx: ToolContext,
  parsed: PcbComponentTransformToolRequest,
  plan: PcbComponentTransformPlan,
  base: PcbComponentTransformBase,
) {
  const manager = getGlobalTransactionManager();
  const transaction = manager.begin({
    documentId: `active-pcb:${parsed.primitiveId}`,
    label: `pcb-component-transform:${parsed.primitiveId}`,
    maxOperations: 1,
  });
  try {
    const executed = await manager.runModify(
      transaction.id,
      parsed.primitiveId,
      {
        getSnapshot: () => readPcbComponentState(ctx, parsed.primitiveId),
        apply: async () => {
          await ctx.bridge.call('pcb.modifyComponent', {
            primitiveId: parsed.primitiveId,
            property: plan.nativeProperty,
          });
          const readBack = await readPcbComponentState(ctx, parsed.primitiveId);
          if (!pcbComponentStateMatches(readBack, plan.planned)) {
            throw new Error(
              `PCB component read-back did not match the requested transform for ${parsed.primitiveId}`,
            );
          }
          return readBack;
        },
        restore: async (snapshot) => {
          const previous = snapshot as PcbComponentTransformState;
          await ctx.bridge.call('pcb.modifyComponent', {
            primitiveId: parsed.primitiveId,
            property: nativePcbComponentRestoreProperty(previous),
          });
        },
      },
      'pcb-primitive',
    );
    await manager.validate(transaction.id, [
      {
        name: 'pcb-component-read-back',
        run: () => {
          const after = executed.operation.afterSnapshot as PcbComponentTransformState | undefined;
          const passed = !!after && pcbComponentStateMatches(after, plan.planned);
          return {
            gate: 'pcb-component-read-back',
            passed,
            message: passed
              ? 'PCB component transform matched the requested state.'
              : 'PCB component transform read-back was incomplete or mismatched.',
          };
        },
      },
    ]);
    const committed = manager.commit(transaction.id);
    return {
      ...base,
      success: true,
      applied: true,
      no_op: false,
      after: executed.operation.afterSnapshot as PcbComponentTransformState,
      transaction_id: transaction.id,
      transaction_state: committed.state,
      rolled_back: false,
    };
  } catch (error) {
    const rollback = await rollbackPcbComponentTransform(
      manager,
      transaction.id,
      ctx,
      parsed.primitiveId,
    );
    const message = error instanceof Error ? error.message : String(error);
    return {
      ...base,
      success: false,
      applied: false,
      no_op: false,
      transaction_id: transaction.id,
      transaction_state: rollback.transactionState,
      rolled_back: rollback.rolledBack,
      ...(rollback.restored ? { restored: rollback.restored } : {}),
      error: rollback.rollbackError
        ? `${message}; rollback failed: ${rollback.rollbackError}`
        : message,
    };
  }
}

async function handlePcbComponentTransform(
  ctx: ToolContext,
  parsed: PcbComponentTransformToolRequest,
) {
  let before: PcbComponentTransformState | undefined;
  try {
    before = await readPcbComponentState(ctx, parsed.primitiveId);
    const plan = planPcbComponentTransform(before, parsed);
    const base: PcbComponentTransformBase = {
      primitive_id: parsed.primitiveId,
      mode: parsed.mode,
      mirror_supported: false,
      before,
      planned: plan.planned,
      changes: plan.changes,
    };
    if (parsed.mode === 'preview') {
      return { ...base, success: true, applied: false, no_op: plan.changes.length === 0 };
    }
    if (parsed.confirmWrite !== true) {
      return {
        ...base,
        success: false,
        applied: false,
        no_op: plan.changes.length === 0,
        error: 'Apply mode requires confirmWrite=true.',
      };
    }
    if (plan.changes.length === 0) {
      return { ...base, success: true, applied: false, no_op: true, after: before };
    }
    return await applyPcbComponentTransform(ctx, parsed, plan, base);
  } catch (error) {
    return {
      success: false,
      primitive_id: parsed.primitiveId,
      mode: parsed.mode,
      applied: false,
      no_op: false,
      mirror_supported: false,
      ...(before ? { before } : {}),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

type PcbBatchRequest = {
  mode: 'preview' | 'apply';
  placements: Array<{ primitiveId: string; x: number; y: number; rotation?: number }>;
  confirmWrite?: true;
};
type PcbBatchReceipt = {
  primitive_id: string;
  status: 'planned' | 'applied' | 'unchanged' | 'failed';
  transaction_state?: string;
  rolled_back?: boolean;
  error?: string;
};

function compactPcbBatchReceipt(
  primitiveId: string,
  mode: PcbBatchRequest['mode'],
  transform: Awaited<ReturnType<typeof handlePcbComponentTransform>>,
): PcbBatchReceipt {
  const status = !transform.success
    ? 'failed'
    : transform.no_op
      ? 'unchanged'
      : mode === 'preview'
        ? 'planned'
        : 'applied';
  const transactionState =
    'transaction_state' in transform ? transform.transaction_state : undefined;
  const rolledBack = 'rolled_back' in transform ? transform.rolled_back : undefined;
  const error = 'error' in transform ? transform.error : undefined;
  return {
    primitive_id: primitiveId,
    status,
    ...(transactionState ? { transaction_state: transactionState } : {}),
    ...(typeof rolledBack === 'boolean' ? { rolled_back: rolledBack } : {}),
    ...(error ? { error } : {}),
  };
}

function summarizePcbBatch(
  request: PcbBatchRequest,
  results: PcbBatchReceipt[],
  confirmationError?: string,
) {
  const moved = results.filter((result) => result.status === 'applied').length;
  const unchanged = results.filter((result) => result.status === 'unchanged').length;
  const error = confirmationError ?? results.find((result) => result.status === 'failed')?.error;
  return {
    success:
      !error &&
      results.length === request.placements.length &&
      results.every((result) => result.status !== 'failed'),
    mode: request.mode,
    total: request.placements.length,
    processed: results.length,
    moved,
    unchanged,
    remaining: request.placements.length - results.length,
    partial_apply:
      request.mode === 'apply' &&
      moved > 0 &&
      (results.length < request.placements.length ||
        results.some((result) => result.status === 'failed')),
    atomic: false as const,
    results,
    ...(error ? { error } : {}),
  };
}

async function handlePcbBatch(ctx: ToolContext, parsed: PcbBatchRequest) {
  const results: PcbBatchReceipt[] = [];
  if (parsed.mode === 'apply' && parsed.confirmWrite !== true) {
    return summarizePcbBatch(parsed, results, 'Apply mode requires confirmWrite=true.');
  }
  for (const item of parsed.placements) {
    const transform = await handlePcbComponentTransform(ctx, {
      primitiveId: item.primitiveId,
      mode: parsed.mode,
      xMil: item.x,
      yMil: item.y,
      ...(item.rotation !== undefined ? { rotationDeg: item.rotation } : {}),
      ...(parsed.mode === 'apply' ? { confirmWrite: true } : {}),
    });
    const receipt = compactPcbBatchReceipt(item.primitiveId, parsed.mode, transform);
    results.push(receipt);
    if (receipt.status === 'failed') break;
  }
  return summarizePcbBatch(parsed, results);
}

function registerPcbWriteTools(
  registry: { register: (def: ToolDefinition) => void },
  _config: EnvConfig,
) {
  registry.register({
    name: 'easyeda_pcb_place_component_group',
    title: 'Plan or apply grouped PCB component placement',
    description:
      'Create a high-level, constraint-checked placement plan for a group of components and optionally apply it after explicit confirmation.',
    profile: 'full',
    evidence: ['inferred'],
    risk: 'high',
    confirmWrite: true,
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().optional(),
      mode: z.enum(['preview', 'apply']).default('preview'),
      board: layoutBoardSchema,
      anchor: layoutPointSchema,
      columns: z.number().int().positive().optional(),
      spacingMm: z.number().nonnegative().optional(),
      layer: z.union([z.literal(1), z.literal(2)]).default(1),
      minSpacingMm: z.number().nonnegative().optional(),
      components: z.array(
        z.object({
          ref: z.string(),
          primitiveId: z.string().optional(),
          footprint: z.string().optional(),
          widthMm: z.number().positive(),
          heightMm: z.number().positive(),
          rotation: z.number().optional(),
          fixed: z.boolean().optional(),
        }),
      ),
      keepouts: z.array(layoutRectSchema).optional(),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      project_id: z.string(),
      transaction_id: z.string(),
      mode: z.string(),
      applied: z.boolean(),
      blocked: z.boolean(),
      placements: z.array(
        z.object({
          ref: z.string(),
          primitiveId: z.string().optional(),
          footprint: z.string().optional(),
          x: z.number(),
          y: z.number(),
          rotation: z.number(),
          layer: z.number(),
          widthMm: z.number(),
          heightMm: z.number(),
          bbox: layoutRectSchema,
        }),
      ),
      operations: z.array(layoutOperationSchema),
      apply_results: z.array(layoutApplyResultSchema).optional(),
      issues: z.array(layoutIssueSchema),
      summary: z.string(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as Parameters<typeof planComponentGroupPlacement>[0];
      const plan = planComponentGroupPlacement(p);
      if (p.mode !== 'apply') {
        return {
          success: !plan.blocked,
          project_id: plan.projectId,
          transaction_id: plan.transactionId,
          mode: plan.mode,
          applied: false,
          blocked: plan.blocked,
          placements: plan.placements,
          operations: plan.operations,
          issues: plan.issues,
          summary: plan.summary,
        };
      }
      if (plan.blocked) {
        return {
          success: false,
          project_id: plan.projectId,
          transaction_id: plan.transactionId,
          mode: plan.mode,
          applied: false,
          blocked: true,
          placements: plan.placements,
          operations: plan.operations,
          issues: plan.issues,
          summary: plan.summary,
          error: 'Placement plan contains blocking constraint errors.',
        };
      }
      if (p.confirmWrite !== true) {
        return {
          success: false,
          project_id: plan.projectId,
          transaction_id: plan.transactionId,
          mode: plan.mode,
          applied: false,
          blocked: true,
          placements: plan.placements,
          operations: plan.operations,
          issues: plan.issues,
          summary: 'Apply blocked because confirmWrite=true was not provided.',
          error: 'confirmWrite=true is required to apply grouped component placement.',
        };
      }
      const applyResults = await applyLayoutOperations(ctx, plan.operations);
      const failed = applyResults.some((result) => !result.success);
      return {
        success: !failed,
        project_id: plan.projectId,
        transaction_id: plan.transactionId,
        mode: plan.mode,
        applied: !failed,
        blocked: false,
        placements: plan.placements,
        operations: plan.operations,
        apply_results: applyResults,
        issues: plan.issues,
        summary: failed
          ? 'Placement apply failed before all operations completed.'
          : `Applied ${applyResults.length} placement operation(s).`,
        error: applyResults.find((result) => !result.success)?.error,
      };
    },
  });

  registry.register({
    name: 'easyeda_pcb_route_path_plan',
    title: 'Plan or apply constrained PCB route path',
    description:
      'Create a high-level, constraint-checked route path plan for one net and optionally apply it after explicit confirmation.',
    profile: 'full',
    evidence: ['inferred'],
    risk: 'high',
    confirmWrite: true,
    confirmationPolicy: 'apply-mode',
    group: 'pcb-write',
    version: '2.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().optional(),
      mode: z.enum(['preview', 'apply']).default('preview'),
      board: nativePcbBoardSchema.optional(),
      netName: z.string(),
      layer: z.number().int(),
      widthMm: z.number().positive(),
      waypoints: z.array(nativePcbPointSchema),
      keepouts: z.array(nativePcbRectSchema).optional(),
      maxLengthMm: z.number().positive().optional(),
      minWidthMm: z.number().positive().optional(),
      confirmWrite: z.boolean().optional(),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      project_id: z.string(),
      transaction_id: z.string(),
      mode: z.string(),
      applied: z.boolean(),
      blocked: z.boolean(),
      net_name: z.string(),
      layer: z.number(),
      width_mm: z.number(),
      path_length_mm: z.number(),
      operations: z.array(layoutOperationSchema),
      apply_results: z.array(layoutApplyResultSchema).optional(),
      issues: z.array(layoutIssueSchema),
      summary: z.string(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as Parameters<typeof planRoutePath>[0];
      const plan = planRoutePath(p);
      const base = {
        project_id: plan.projectId,
        transaction_id: plan.transactionId,
        mode: plan.mode,
        applied: false,
        blocked: plan.blocked,
        net_name: plan.netName,
        layer: plan.layer,
        width_mm: plan.widthMm,
        path_length_mm: plan.pathLengthMm,
        operations: plan.operations,
        issues: plan.issues,
      };
      if (p.mode !== 'apply') return { success: !plan.blocked, ...base, summary: plan.summary };
      if (plan.blocked) {
        return {
          success: false,
          ...base,
          blocked: true,
          summary: plan.summary,
          error: 'Route plan contains blocking constraint errors.',
        };
      }
      if (p.confirmWrite !== true) {
        return {
          success: false,
          ...base,
          blocked: true,
          summary: 'Apply blocked because confirmWrite=true was not provided.',
          error: 'confirmWrite=true is required to apply route path plan.',
        };
      }
      const applyResults = await applyLayoutOperations(ctx, plan.operations);
      const failed = applyResults.some((result) => !result.success);
      return {
        success: !failed,
        ...base,
        applied: !failed,
        blocked: false,
        apply_results: applyResults,
        summary: failed
          ? 'Route apply failed before all operations completed.'
          : `Applied ${applyResults.length} route operation(s).`,
        error: applyResults.find((result) => !result.success)?.error,
      };
    },
  });

  registry.register({
    name: 'easyeda_pcb_place_component',
    title: 'Place component on PCB (unavailable)',
    description:
      'Direct PCB component creation is unavailable because the verified EasyEDA runtime does ' +
      'not complete PCB_PrimitiveComponent.create(). This tool fails closed. Place the part in ' +
      'the schematic, sync to PCB, confirm the native dialog, then reposition it with ' +
      'easyeda_pcb_modify_component.',
    profile: 'full',
    evidence: ['runtime-probe'],
    risk: 'high',
    confirmWrite: true,
    group: 'pcb-write',
    version: '2.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      footprint: z.string(),
      x: z.number(),
      y: z.number(),
      rotation: z.number().default(0),
      layer: z.number().default(1),
      confirmWrite: z
        .literal(true)
        .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
      remediation: z.string().optional(),
    }),
    handler: async () => ({
      success: false,
      not_available: true,
      error: 'Direct PCB component creation is not supported by the verified EasyEDA Pro runtime.',
      remediation:
        'Place the component in the schematic with addIntoPcb enabled, run ' +
        'easyeda_schematic_sync_to_pcb, confirm the native import dialog, then reposition it with ' +
        'easyeda_pcb_modify_component.',
    }),
  });

  registry.register({
    name: 'easyeda_pcb_add_region',
    title: 'Add PCB constraint region',
    description:
      'Create a native EasyEDA PCB Region/keepout from a typed polygon and documented rule values. ' +
      'This is not a copper pour/zone. Success requires getAll-backed read-back; unconfirmed ' +
      'optional name/lineWidth values cause rollback.',
    profile: 'full',
    evidence: ['official-docs', 'runtime-probe'],
    risk: 'high',
    confirmWrite: true,
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: pcbAddRegionInputSchema,
    outputSchema: pcbAddRegionOutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => handlePcbAddRegion(ctx, params),
  });

  registry.register({
    name: 'easyeda_pcb_add_track',
    title: 'Add PCB track',
    description:
      'Draw a copper track/trace on the PCB board. A multi-point path is written as one line ' +
      'segment per consecutive point pair (all sharing netName, so they form one electrical ' +
      'track — same coordinate/name merge model as schematic wires).',
    profile: 'full',
    evidence: ['runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    group: 'pcb-write',
    version: '2.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      points: z.array(z.object({ x: z.number(), y: z.number() })).min(2),
      layer: z.number(),
      width: z.number(),
      netName: z.string().optional(),
      confirmWrite: z
        .literal(true)
        .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      primitiveId: z.string().optional(),
      primitiveIds: z.array(z.string()).optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        points: Array<{ x: number; y: number }>;
        layer: number;
        width: number;
        netName?: string;
      };
      try {
        const result = await ctx.bridge.call<
          Record<string, unknown>,
          { primitiveId?: string; primitiveIds?: string[] }
        >('pcb.addTrack', {
          points: p.points,
          layer: p.layer,
          width: p.width,
          netName: p.netName,
        });
        return {
          success: true,
          primitiveId: result?.primitiveId,
          primitiveIds: result?.primitiveIds,
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_pcb_add_via',
    title: 'Add PCB via',
    description:
      'Place a via to connect different copper layers on the PCB board. outerDiameter/holeSize ' +
      'are passed through to the native API unconverted (same native unit as x/y) — their ' +
      'real-world scale was not independently verified against a known physical dimension, so ' +
      'confirm the resulting via size visually before trusting it.',
    profile: 'full',
    evidence: ['runtime-probe'],
    risk: 'high',
    confirmWrite: true,
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      x: z.number(),
      y: z.number(),
      outerDiameter: z.number(),
      holeSize: z.number(),
      netName: z.string().optional(),
      confirmWrite: z
        .literal(true)
        .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      primitiveId: z.string().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        x: number;
        y: number;
        outerDiameter: number;
        holeSize: number;
        netName?: string;
      };
      try {
        const result = await ctx.bridge.call<
          Record<string, unknown>,
          { primitiveId?: string; result?: string }
        >('pcb.addVia', {
          x: p.x,
          y: p.y,
          outerDiameter: p.outerDiameter,
          holeSize: p.holeSize,
          netName: p.netName,
        });
        const data = result as { primitiveId?: string; result?: string } | string;
        return {
          success: true,
          primitiveId:
            typeof data === 'string' ? data : (data?.primitiveId ?? data?.result ?? undefined),
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_pcb_rebuild_copper',
    title: 'Rebuild existing PCB copper pours',
    description:
      'Rebuild existing copper with beta native API and Poured read-back. Requires confirmWrite; ' +
      'not transactional. Undefined after PCB edits? See per-pour recovery hint; save and reopen ' +
      'the PCB tab, verify IDs/geometry, never bypass reconciliation lock. PlaneZone unsupported.',
    profile: 'full',
    evidence: ['official-docs', 'pro-api-types', 'official-skill'],
    risk: 'high',
    confirmWrite: true,
    sideEffect: 'design-mutation',
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: pcbRebuildCopperInputSchema,
    outputSchema: pcbRebuildCopperOutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => {
      const parsed = pcbRebuildCopperInputSchema.safeParse(params);
      if (!parsed.success) {
        return {
          success: false,
          matchedCount: 0,
          attemptedCount: 0,
          rebuiltCount: 0,
          noCopperCount: 0,
          transactionCovered: false,
          planeZonesSupported: false,
          results: [],
          error: parsed.error.message,
        };
      }
      const { confirmWrite: _confirmWrite, ...bridgeParams } = parsed.data;
      try {
        return await ctx.bridge.call<
          Record<string, unknown>,
          z.infer<typeof pcbRebuildCopperOutputSchema>
        >('pcb.rebuildCopper', bridgeParams);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const timedOut = /timed?\s*out|timeout/i.test(message);
        return {
          success: false,
          matchedCount: 0,
          attemptedCount: 0,
          rebuiltCount: 0,
          noCopperCount: 0,
          transactionCovered: false,
          planeZonesSupported: false,
          results: [],
          error: timedOut
            ? `${message}. PCB copper rebuilds are not transaction-covered; the write outcome is unknown. Inspect the active PCB before retrying.`
            : message,
        };
      }
    },
  });

  registry.register(failClosedPcbZoneTool);

  registry.register({
    name: 'easyeda_pcb_add_text',
    title: 'Add PCB text/silkscreen label',
    description:
      'Place a text primitive on a PCB layer (typically Top/Bottom Silkscreen) — reference ' +
      'labels, section titles, assembly notes. Signature recovered from PCB_PrimitiveString: ' +
      "fontFamily must be a name the runtime's font list actually contains — " +
      '"default" (font 45, width 6, align 3) verified live in Web 3.2.209.',
    profile: 'full',
    evidence: ['runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      layer: z.number().int().describe('Layer id, e.g. 3 = Top Silkscreen, 4 = Bottom Silkscreen'),
      x: z.number(),
      y: z.number(),
      text: z.string().min(1),
      fontFamily: z.string().optional(),
      fontSize: z.number().positive().optional(),
      lineWidth: z.number().positive().optional(),
      alignMode: z.number().int().optional(),
      rotation: z.number().optional(),
      reverse: z.boolean().optional(),
      expansion: z.number().optional(),
      mirror: z.boolean().optional(),
      locked: z.boolean().optional(),
      confirmWrite: z
        .literal(true)
        .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      primitiveId: z.string().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        layer: number;
        x: number;
        y: number;
        text: string;
        fontFamily?: string;
        fontSize?: number;
        lineWidth?: number;
        alignMode?: number;
        rotation?: number;
        reverse?: boolean;
        expansion?: number;
        mirror?: boolean;
        locked?: boolean;
      };
      try {
        const result = await ctx.bridge.call<
          Record<string, unknown>,
          { primitiveId?: string; result?: string }
        >('pcb.addText', {
          layer: p.layer,
          x: p.x,
          y: p.y,
          text: p.text,
          fontFamily: p.fontFamily,
          fontSize: p.fontSize,
          lineWidth: p.lineWidth,
          alignMode: p.alignMode,
          rotation: p.rotation,
          reverse: p.reverse,
          expansion: p.expansion,
          mirror: p.mirror,
          locked: p.locked,
        });
        const data = result as { primitiveId?: string; result?: string } | string;
        return {
          success: true,
          primitiveId:
            typeof data === 'string' ? data : (data?.primitiveId ?? data?.result ?? undefined),
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_pcb_add_silkscreen_line',
    title: 'Add PCB decorative/silkscreen line',
    description:
      'Draw a non-electrical line on the PCB (e.g. Top/Bottom Silkscreen) for section dividers ' +
      'or board art — reuses the same PCB_PrimitiveLine primitive as add_track but with an empty ' +
      'net name, so it never appears in the netlist or ratsnest.',
    profile: 'full',
    evidence: ['runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      layer: z.number().int().describe('Layer id, e.g. 3 = Top Silkscreen, 4 = Bottom Silkscreen'),
      startX: z.number(),
      startY: z.number(),
      endX: z.number(),
      endY: z.number(),
      lineWidth: z.number().positive().optional(),
      confirmWrite: z
        .literal(true)
        .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      primitiveId: z.string().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as {
        layer: number;
        startX: number;
        startY: number;
        endX: number;
        endY: number;
        lineWidth?: number;
      };
      try {
        const result = await ctx.bridge.call<
          Record<string, unknown>,
          { primitiveId?: string; result?: string }
        >('pcb.addSilkscreenLine', {
          layer: p.layer,
          startX: p.startX,
          startY: p.startY,
          endX: p.endX,
          endY: p.endY,
          lineWidth: p.lineWidth,
        });
        const data = result as { primitiveId?: string; result?: string } | string;
        return {
          success: true,
          primitiveId:
            typeof data === 'string' ? data : (data?.primitiveId ?? data?.result ?? undefined),
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_pcb_delete_component',
    title: 'Delete PCB primitives',
    description:
      'Delete components, tracks, vias, or other PCB primitives by ID. Checks each id against ' +
      'every deletable PCB class instead of assuming component, since PCB_PrimitiveComponent.' +
      'delete() reports success for ids it does not own without deleting them.',
    profile: 'full',
    evidence: ['runtime-probe'],
    risk: 'high',
    confirmWrite: true,
    group: 'pcb-write',
    version: '2.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    },
    inputSchema: z.object({
      primitiveIds: z.array(z.string()),
      confirmWrite: z
        .literal(true)
        .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      deletedCount: z.number().optional(),
      deleted: z.array(z.string()).optional(),
      notFound: z.array(z.string()).optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const p = params as { primitiveIds: string[] };
      try {
        const result = await ctx.bridge.call<
          Record<string, unknown>,
          { success?: boolean; deletedCount?: number; deleted?: string[]; notFound?: string[] }
        >('pcb.deleteComponent', {
          primitiveIds: p.primitiveIds,
        });
        return {
          success: result?.success ?? false,
          deletedCount: result?.deletedCount,
          deleted: result?.deleted,
          notFound: result?.notFound,
        };
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  const pcbComponentStateSchema = z.object({
    primitiveId: z.string(),
    designator: z.string().optional(),
    side: z.enum(['top', 'bottom']),
    layer: z.union([z.literal(1), z.literal(2)]),
    xMil: z.number(),
    yMil: z.number(),
    rotationDeg: z.number(),
    locked: z.boolean(),
  });
  const pcbComponentChangeSchema = z.object({
    field: z.enum(['side', 'xMil', 'yMil', 'rotationDeg']),
    before: z.union([z.string(), z.number()]),
    after: z.union([z.string(), z.number()]),
  });
  const pcbComponentTransformInputSchema = z
    .object({
      primitiveId: z.string().min(1),
      mode: z.enum(['preview', 'apply']).default('preview'),
      side: z.enum(['top', 'bottom']).optional(),
      xMil: z.number().finite().optional().describe('Absolute native PCB X coordinate in mils.'),
      yMil: z.number().finite().optional().describe('Absolute native PCB Y coordinate in mils.'),
      rotationDeg: z
        .number()
        .finite()
        .optional()
        .describe('Component rotation in degrees; normalized modulo 360.'),
      confirmWrite: z.literal(true).optional(),
    })
    .strict()
    .refine(
      (value) =>
        value.side !== undefined ||
        value.xMil !== undefined ||
        value.yMil !== undefined ||
        value.rotationDeg !== undefined,
      { message: 'At least one of side, xMil, yMil, or rotationDeg is required.' },
    );
  const pcbComponentTransformOutputSchema = z.object({
    success: z.boolean(),
    primitive_id: z.string(),
    mode: z.enum(['preview', 'apply']),
    applied: z.boolean(),
    no_op: z.boolean(),
    mirror_supported: z.literal(false),
    before: pcbComponentStateSchema.optional(),
    planned: pcbComponentStateSchema.optional(),
    after: pcbComponentStateSchema.optional(),
    restored: pcbComponentStateSchema.optional(),
    changes: z.array(pcbComponentChangeSchema).optional(),
    transaction_id: z.string().optional(),
    transaction_state: z
      .enum(['active', 'validated', 'committed', 'rolled-back', 'failed'])
      .optional(),
    rolled_back: z.boolean().optional(),
    error: z.string().optional(),
  });

  const pcbBatchPlacementInputSchema = z
    .object({
      mode: z.enum(['preview', 'apply']).default('preview'),
      placements: z
        .array(
          z
            .object({
              primitiveId: z.string().trim().min(1),
              x: z.number().finite().describe('Native PCB X coordinate in mils.'),
              y: z.number().finite().describe('Native PCB Y coordinate in mils.'),
              rotation: z.number().finite().optional().describe('Optional rotation in degrees.'),
            })
            .strict(),
        )
        .min(1)
        .max(64)
        .refine((items) => new Set(items.map((item) => item.primitiveId)).size === items.length, {
          message: 'Batch placements must have distinct component IDs.',
        }),
      confirmWrite: z.literal(true).optional(),
    })
    .strict();

  const pcbBatchPlacementResultSchema = z.object({
    success: z.boolean(),
    mode: z.enum(['preview', 'apply']),
    total: z.number().int().nonnegative(),
    processed: z.number().int().nonnegative(),
    moved: z.number().int().nonnegative(),
    unchanged: z.number().int().nonnegative(),
    remaining: z.number().int().nonnegative(),
    partial_apply: z.boolean(),
    atomic: z.literal(false),
    results: z.array(
      z.object({
        primitive_id: z.string(),
        status: z.enum(['planned', 'applied', 'unchanged', 'failed']),
        transaction_state: z.string().optional(),
        rolled_back: z.boolean().optional(),
        error: z.string().optional(),
      }),
    ),
    error: z.string().optional(),
  });

  registry.register({
    name: 'easyeda_pcb_place_batch',
    title: 'Preview or apply verified PCB component placements in a batch',
    description:
      'Compact placement results for up to 64 existing PCB components. Each apply executes the existing ' +
      'transactional component transform and checks native read-back. Stops at the first failure; ' +
      'previous successful placements are NOT rolled back as a group. Use smaller batches as needed.',
    profile: 'full',
    evidence: ['official-docs', 'runtime-probe'],
    risk: 'high',
    confirmWrite: true,
    confirmationPolicy: 'apply-mode',
    sideEffect: 'design-mutation',
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: pcbBatchPlacementInputSchema,
    outputSchema: pcbBatchPlacementResultSchema,
    handler: async (ctx: ToolContext, params: unknown) =>
      handlePcbBatch(ctx, pcbBatchPlacementInputSchema.parse(params)),
  });

  registry.register({
    name: 'easyeda_pcb_modify_component',
    title: 'Preview or apply a typed PCB component transform',
    description:
      'Preview or apply a PCB component transform for top/bottom side, native X/Y coordinates in mils, ' +
      'and rotation in degrees. Apply requires confirmation, captures a transaction snapshot, verifies fresh ' +
      'native read-back, and restores on mismatch. EasyEDA Pro has no independent component mirror field.',
    profile: 'full',
    evidence: ['official-docs', 'runtime-probe'],
    risk: 'medium',
    confirmWrite: true,
    confirmationPolicy: 'apply-mode',
    group: 'pcb-write',
    version: '2.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: pcbComponentTransformInputSchema,
    outputSchema: pcbComponentTransformOutputSchema,
    handler: async (ctx: ToolContext, params: unknown) => {
      const parsed = pcbComponentTransformInputSchema.parse(params);
      return handlePcbComponentTransform(ctx, parsed);
    },
  });
}

export { registerPcbWriteTools };
