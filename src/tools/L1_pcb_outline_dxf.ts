import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TextDecoder } from 'node:util';
import { z } from 'zod';
import {
  boundsSize,
  contourArcCount,
  contourSource,
  isOutlineIssue,
  planOutline,
  resolveUnit,
  type Contour,
  type OutlineIssue,
  type OutlinePlan,
  type Placement,
  type ResolvedUnit,
} from './dxf-outline.js';
import { isDxfFailure, readDxf, type DxfDrawing } from './dxf-reader.js';
import {
  BOARD_OUTLINE_LAYER,
  confirmTarget,
  errorText,
  isTargetRefusal,
  outlinePresence,
  primitiveIdOf,
  readDimensions,
  rollback,
  type DimensionsReadback,
} from './L1_pcb_outline.js';
import { type ToolRegistry } from './registry.js';
import type { ToolContext } from './types.js';

const MM_PER_MIL = 0.0254;
/** An outline drawing is small; anything larger is not one. */
const MAX_DXF_BYTES = 5 * 1024 * 1024;
/** Read-back tolerance beyond the drawn line width, in mm. */
const READBACK_TOLERANCE_MM = 0.05;

const sourceFields = {
  dxfPath: z
    .string()
    .trim()
    .min(1)
    .max(260)
    .describe('ASCII DXF file inside ARTIFACT_DIR, as a path relative to it.'),
  layers: z
    .array(z.string().min(1).max(255))
    .min(1)
    .max(64)
    .optional()
    .describe('DXF layer names to read as board outline. Defaults to every layer.'),
  unit: z
    .enum(['auto', 'mm', 'inch', 'mil'])
    .default('auto')
    .describe('Drawing unit. auto uses the DXF header and falls back to mm.'),
  joinToleranceMm: z
    .number()
    .positive()
    .max(1)
    .default(0.01)
    .describe('Largest gap between two segment ends that still counts as joined, in mm.'),
};

const previewInput = z.object(sourceFields);

const importInput = z.object({
  projectId: z
    .string()
    .trim()
    .min(1)
    .describe('EasyEDA project UUID of the focused PCB (not its display name).'),
  expectedPcbUuid: z
    .string()
    .trim()
    .min(1)
    .describe('Focused PCB document UUID; the write is refused on any other focused document.'),
  ...sourceFields,
  expectedFileSha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional()
    .describe('file_sha256 from the preview; the import is refused if the file changed since.'),
  placement: z
    .enum(['dxf_origin', 'lower_left'])
    .default('dxf_origin')
    .describe('Which point lands on xMm and yMm: the DXF origin or the outline lower-left corner.'),
  xMm: z.number().default(0).describe('Canvas X of that point, in mm.'),
  yMm: z.number().default(0).describe('Canvas Y of that point, in mm, Y up as the canvas shows.'),
  lineWidthMm: z.number().positive().max(2).default(0.254),
  confirmWrite: z
    .literal(true)
    .describe('Must be the literal boolean true (not the string "true") to allow this write.'),
});

type SourceInput = z.infer<typeof previewInput>;
type ImportInput = z.infer<typeof importInput>;

const contourSummary = z.object({
  role: z.enum(['outline', 'cutout']),
  kind: z.enum(['path', 'circle']),
  layers: z.array(z.string()),
  vertex_count: z.number().int().nonnegative(),
  arc_count: z.number().int().nonnegative(),
  width_mm: z.number(),
  height_mm: z.number(),
});

const issueSummary = z.object({ code: z.string(), message: z.string() });

const previewOutput = z.object({
  status: z.enum(['ready', 'blocked', 'file_unavailable', 'hosted_unsupported']),
  file_name: z.string().optional(),
  file_sha256: z.string().optional(),
  unit: z.string().optional(),
  unit_source: z.enum(['requested', 'header', 'assumed']).optional(),
  layers: z
    .array(z.object({ name: z.string(), entity_count: z.number().int(), selected: z.boolean() }))
    .optional(),
  width_mm: z.number().optional(),
  height_mm: z.number().optional(),
  contours: z.array(contourSummary).optional(),
  skipped_entities: z.array(z.object({ type: z.string(), count: z.number().int() })).optional(),
  issues: z.array(issueSummary),
  design_changed: z.literal(false),
});

const importOutput = z.object({
  success: z.boolean(),
  status: z.string(),
  projectId: z.string(),
  pcbId: z.string(),
  file_sha256: z.string().optional(),
  primitiveIds: z.array(z.string()).optional(),
  contourCount: z.number().int().optional(),
  expectedWidthMm: z.number().optional(),
  expectedHeightMm: z.number().optional(),
  measuredWidthMm: z.number().optional(),
  measuredHeightMm: z.number().optional(),
  rolledBack: z.boolean().optional(),
  leftoverPrimitiveIds: z.array(z.string()).optional(),
  issues: z.array(issueSummary).optional(),
  error: z.string().optional(),
});

type PreviewOutput = z.infer<typeof previewOutput>;
type ImportOutput = z.infer<typeof importOutput>;

interface LoadedDxf {
  fileName: string;
  sha256: string;
  drawing: DxfDrawing;
}

interface PreparedOutline extends LoadedDxf {
  unit: ResolvedUnit;
  plan: OutlinePlan;
}

type Blocked = { status: 'file_unavailable' | 'hosted_unsupported' | 'blocked'; error: string };

function toMil(mm: number): number {
  return Math.round((mm / MM_PER_MIL) * 1000) / 1000;
}

function round(mm: number): number {
  return Math.round(mm * 1e4) / 1e4;
}

function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * Open the checked canonical path once, bound reads, and reject non-regular
 * or changed files. The artifact directory is still a trusted local workspace.
 */
function readBoundedDxf(target: string): Buffer {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Caller verifies the canonical path is inside ARTIFACT_DIR.
  const fd = fs.openSync(
    target,
    fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0) | (fs.constants.O_NOFOLLOW ?? 0),
  );
  try {
    const before = fs.fstatSync(fd);
    if (!before.isFile() || before.size > MAX_DXF_BYTES) {
      throw new Error('DXF must be a regular file of at most 5 MiB.');
    }
    const buffer = Buffer.alloc(before.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (count === 0) break;
      offset += count;
    }
    const after = fs.fstatSync(fd);
    if (
      offset !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs
    ) {
      throw new Error('DXF changed while being read.');
    }
    return buffer.subarray(0, offset);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Read the DXF from inside ARTIFACT_DIR only. The real path is checked as well, so a link placed
 * in that folder cannot point the read at another location.
 */
function loadDxf(ctx: ToolContext, input: SourceInput): LoadedDxf | Blocked {
  if (ctx.config.MCP_BRIDGE_BACKEND === 'remote_relay') {
    return {
      status: 'hosted_unsupported',
      error: 'DXF import reads a local file and is only available on a local server.',
    };
  }
  const artifactDir = path.resolve(ctx.config.artifactDir);
  const target = path.resolve(artifactDir, input.dxfPath);
  if (!isInside(artifactDir, target) || path.extname(target).toLowerCase() !== '.dxf') {
    return {
      status: 'file_unavailable',
      error: 'dxfPath must be a .dxf file inside ARTIFACT_DIR.',
    };
  }
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Configured local artifact directory.
    const root = fs.realpathSync(artifactDir);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Lexically confined above; canonical result checked below.
    const resolved = fs.realpathSync(target);
    if (!isInside(root, resolved)) {
      return { status: 'file_unavailable', error: 'dxfPath resolves outside ARTIFACT_DIR.' };
    }
    const buffer = readBoundedDxf(resolved);
    const drawing = readDxf(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
    if (isDxfFailure(drawing)) return { status: 'blocked', error: drawing.error };
    return {
      fileName: path.basename(target),
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
      drawing,
    };
  } catch {
    return { status: 'file_unavailable', error: 'The DXF file could not be read.' };
  }
}

function layerSummary(drawing: DxfDrawing, selected: string[] | undefined) {
  const counts = new Map<string, number>();
  const count = (layer: string) => counts.set(layer, (counts.get(layer) ?? 0) + 1);
  drawing.paths.forEach((entity) => count(entity.layer));
  drawing.circles.forEach((entity) => count(entity.layer));
  drawing.unsupported.forEach((entity) => count(entity.layer));
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, entityCount]) => ({
      name,
      entity_count: entityCount,
      selected: !selected || selected.includes(name),
    }));
}

function summarize(contour: Contour, role: 'outline' | 'cutout'): z.infer<typeof contourSummary> {
  const size = boundsSize(contour.bounds);
  return {
    role,
    kind: contour.kind,
    layers: contour.layers,
    vertex_count: contour.kind === 'circle' ? 0 : contour.points.length,
    arc_count: contourArcCount(contour),
    width_mm: round(size.widthMm),
    height_mm: round(size.heightMm),
  };
}

/** Everything known about the file before any contour is planned. */
function describeFile(loaded: LoadedDxf, input: SourceInput) {
  return {
    file_name: loaded.fileName,
    file_sha256: loaded.sha256,
    layers: layerSummary(loaded.drawing, input.layers),
    skipped_entities: [...loaded.drawing.skipped.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([type, count]) => ({ type, count })),
  };
}

function prepare(
  loaded: LoadedDxf,
  input: SourceInput,
): PreparedOutline | { issue: OutlineIssue; unit?: ResolvedUnit } {
  const unit = resolveUnit(loaded.drawing.insUnits, input.unit);
  if (isOutlineIssue(unit)) return { issue: unit };
  const plan = planOutline(loaded.drawing, {
    mmPerUnit: unit.mmPerUnit,
    layers: input.layers,
    joinToleranceMm: input.joinToleranceMm,
  });
  if (isOutlineIssue(plan)) return { issue: plan, unit };
  return { ...loaded, unit, plan };
}

function previewDxf(ctx: ToolContext, input: SourceInput): PreviewOutput {
  const loaded = loadDxf(ctx, input);
  if ('status' in loaded) {
    return {
      status: loaded.status,
      issues: [{ code: loaded.status, message: loaded.error }],
      design_changed: false,
    };
  }
  const file = describeFile(loaded, input);
  const prepared = prepare(loaded, input);
  if ('issue' in prepared) {
    return {
      status: 'blocked',
      ...file,
      unit: prepared.unit?.unit,
      unit_source: prepared.unit?.source,
      issues: [prepared.issue],
      design_changed: false,
    };
  }
  const size = boundsSize(prepared.plan.outline.bounds);
  return {
    status: 'ready',
    ...file,
    unit: prepared.unit.unit,
    unit_source: prepared.unit.source,
    width_mm: round(size.widthMm),
    height_mm: round(size.heightMm),
    contours: [
      summarize(prepared.plan.outline, 'outline'),
      ...prepared.plan.cutouts.map((cutout) => summarize(cutout, 'cutout')),
    ],
    issues: [],
    design_changed: false,
  };
}

type ImportBase = Pick<ImportOutput, 'projectId' | 'pcbId'>;

function placementOf(input: ImportInput, plan: OutlinePlan): Placement {
  if (input.placement === 'dxf_origin') return { offsetXMm: input.xMm, offsetYMm: input.yMm };
  return {
    offsetXMm: input.xMm - plan.outline.bounds.minX,
    offsetYMm: input.yMm - plan.outline.bounds.minY,
  };
}

/**
 * Draw the outline first, then each cutout, as separate board-outline polylines. Stops at the
 * first failure and reports the ids already created so the caller can remove them.
 */
async function drawContours(
  ctx: ToolContext,
  input: ImportInput,
  plan: OutlinePlan,
): Promise<{ created: string[]; error?: string; refused?: boolean }> {
  const placement = placementOf(input, plan);
  const created: string[] = [];
  for (const contour of [plan.outline, ...plan.cutouts]) {
    try {
      const result = await ctx.bridge.call('api.call', {
        expectedPcbUuid: input.expectedPcbUuid,
        expectedProjectUuid: input.projectId,
        path: 'PCB_PrimitivePolyline.create',
        args: [
          '',
          BOARD_OUTLINE_LAYER,
          { $polygon: contourSource(contour, placement) },
          toMil(input.lineWidthMm),
          false,
        ],
      });
      const id = primitiveIdOf(result);
      if (!id) return { created, error: 'Native polyline create returned no primitive ID.' };
      created.push(id);
    } catch (error) {
      return { created, error: errorText(error), refused: isTargetRefusal(error) };
    }
  }
  return { created };
}

/**
 * A failed create leaves its own outcome unknown. With earlier contours to delete, the verified
 * rollback also proves the board has no outline left; with none, nothing can be claimed.
 */
async function createFailure(
  ctx: ToolContext,
  input: ImportInput,
  base: ImportBase,
  drawn: { created: string[]; error?: string; refused?: boolean },
): Promise<ImportOutput> {
  if (drawn.created.length === 0) {
    return {
      ...base,
      success: false,
      status: drawn.refused ? 'target_mismatch' : 'create_unverified',
      error: drawn.error,
    };
  }
  const leftover = await rollback(ctx, drawn.created, input);
  const complete = leftover.length === 0;
  const failed: ImportOutput = {
    ...base,
    success: false,
    status: complete ? 'create_failed_rolled_back' : 'create_failed_rollback_incomplete',
    rolledBack: complete,
    error: drawn.error,
  };
  if (!complete) failed.leftoverPrimitiveIds = leftover;
  return failed;
}

function matchesPlan(after: DimensionsReadback, plan: OutlinePlan, lineWidthMm: number): boolean {
  const expected = boundsSize(plan.outline.bounds);
  const tolerance = lineWidthMm + READBACK_TOLERANCE_MM;
  return (
    outlinePresence(after) === 'present' &&
    after.widthMm !== undefined &&
    after.heightMm !== undefined &&
    Math.abs(after.widthMm - expected.widthMm) <= tolerance &&
    Math.abs(after.heightMm - expected.heightMm) <= tolerance
  );
}

/** Refuse unless the focused PCB is the expected one and verifiably has no outline yet. */
async function precheck(
  ctx: ToolContext,
  input: ImportInput,
  base: ImportBase,
): Promise<ImportOutput | undefined> {
  const target = await confirmTarget(ctx, input);
  if (target) return { ...base, success: false, ...target };
  let before: DimensionsReadback;
  try {
    before = await readDimensions(ctx, input);
  } catch (error) {
    return { ...base, success: false, status: 'precheck_unavailable', error: errorText(error) };
  }
  const presence = outlinePresence(before);
  if (presence === 'unknown') {
    return {
      ...base,
      success: false,
      status: 'outline_geometry_unknown',
      error: 'Cannot verify outline absence; no write attempted.',
    };
  }
  if (presence === 'present') {
    return {
      ...base,
      success: false,
      status: 'outline_exists',
      measuredWidthMm: before.widthMm,
      measuredHeightMm: before.heightMm,
    };
  }
  return undefined;
}

async function verify(
  ctx: ToolContext,
  input: ImportInput,
  result: ImportOutput,
  plan: OutlinePlan,
): Promise<ImportOutput> {
  const created = result.primitiveIds ?? [];
  let after: DimensionsReadback;
  try {
    after = await readDimensions(ctx, input);
  } catch (error) {
    // The polylines exist but cannot be verified; leave them and say so.
    return { ...result, success: false, status: 'readback_unavailable', error: errorText(error) };
  }
  const measured = { measuredWidthMm: after.widthMm, measuredHeightMm: after.heightMm };
  if (outlinePresence(after) === 'unknown') {
    return {
      ...result,
      success: false,
      status: 'readback_unavailable',
      error: 'Outline geometry is unverified; inspect the PCB before retrying.',
    };
  }
  if (!matchesPlan(after, plan, input.lineWidthMm)) {
    const leftover = await rollback(ctx, created, input);
    const complete = leftover.length === 0;
    // The created ids are reported only as leftovers from here on.
    const failed: ImportOutput = {
      ...result,
      ...measured,
      success: false,
      status: complete ? 'readback_mismatch_rolled_back' : 'readback_mismatch_rollback_incomplete',
      rolledBack: complete,
    };
    delete failed.primitiveIds;
    if (!complete) failed.leftoverPrimitiveIds = leftover;
    return failed;
  }
  return { ...result, ...measured, success: true, status: 'outline_created' };
}

function prepareImport(
  ctx: ToolContext,
  input: ImportInput,
  base: ImportBase,
): PreparedOutline | ImportOutput {
  const loaded = loadDxf(ctx, input);
  if ('status' in loaded) {
    return { ...base, success: false, status: loaded.status, error: loaded.error };
  }
  if (input.expectedFileSha256 && input.expectedFileSha256 !== loaded.sha256) {
    return {
      ...base,
      success: false,
      status: 'file_changed',
      file_sha256: loaded.sha256,
      error: 'The DXF file is not the one that was previewed; preview it again.',
    };
  }
  const prepared = prepare(loaded, input);
  if ('issue' in prepared) {
    return {
      ...base,
      success: false,
      status: 'blocked',
      file_sha256: loaded.sha256,
      issues: [prepared.issue],
    };
  }
  return prepared;
}

async function importDxfOutline(ctx: ToolContext, input: ImportInput): Promise<ImportOutput> {
  const base: ImportBase = { projectId: input.projectId, pcbId: input.expectedPcbUuid };
  // The file is read and planned before EasyEDA is touched: a bad drawing never reaches the PCB.
  const prepared = prepareImport(ctx, input, base);
  if ('success' in prepared) return prepared;

  const refused = await precheck(ctx, input, base);
  if (refused) return { ...refused, file_sha256: prepared.sha256 };

  const drawn = await drawContours(ctx, input, prepared.plan);
  const expected = boundsSize(prepared.plan.outline.bounds);
  const summary = {
    file_sha256: prepared.sha256,
    contourCount: 1 + prepared.plan.cutouts.length,
    expectedWidthMm: round(expected.widthMm),
    expectedHeightMm: round(expected.heightMm),
  };
  if (drawn.error !== undefined) {
    return { ...(await createFailure(ctx, input, base, drawn)), ...summary };
  }
  const result: ImportOutput = {
    ...base,
    ...summary,
    success: false,
    status: 'readback_pending',
    primitiveIds: drawn.created,
  };
  return verify(ctx, input, result, prepared.plan);
}

export function registerPcbOutlineDxfTools(registry: ToolRegistry): void {
  registry.register({
    name: 'easyeda_pcb_preview_dxf_outline',
    title: 'Preview a DXF file as a board outline',
    description:
      'Read an ASCII DXF inside ARTIFACT_DIR and report what it would become as a board outline: ' +
      'unit, layers, size, the outline and its cutouts, and anything that blocks the import. ' +
      'Reads the file only; EasyEDA is not contacted and no design is changed.',
    profile: 'pro',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'board',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: previewInput,
    outputSchema: previewOutput,
    handler: async (ctx: ToolContext, params: unknown) =>
      previewDxf(ctx, previewInput.parse(params)),
  });

  registry.register({
    name: 'easyeda_pcb_import_dxf_outline',
    title: 'Create the board outline from a DXF file with read-back',
    description:
      'Draw the closed contours of an ASCII DXF inside ARTIFACT_DIR as the board outline and its ' +
      'cutouts on the focused PCB when it has none, then verify the measured size. Requires ' +
      'confirmWrite and expectedPcbUuid; refuses open or unsupported geometry and rolls back on ' +
      'mismatch.',
    profile: 'pro',
    evidence: ['official-docs', 'runtime-probe'],
    risk: 'high',
    confirmWrite: true,
    sideEffect: 'design-mutation',
    group: 'pcb-write',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: importInput,
    outputSchema: importOutput,
    handler: async (ctx: ToolContext, params: unknown) =>
      importDxfOutline(ctx, importInput.parse(params)),
  });
}
