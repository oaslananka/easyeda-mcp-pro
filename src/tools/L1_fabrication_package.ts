import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { SERVER_VERSION } from '../config/version.js';
import type { ExportManifestReport } from '../export-manifest/index.js';
import {
  BOM_FILE,
  FABRICATION_PACKAGE_TOOL,
  GERBER_ARCHIVE_FILE,
  MANIFEST_FILE,
  PACKAGE_FILES,
  PLACEMENT_FILE,
  bomPackageFile,
  buildFabricationManifest,
  gerberPackageFile,
  inspectGerberArchive,
  inspectPlacementFile,
  isFailure,
  placementPackageFile,
  renderJlcpcbBom,
  readNativePcbBom,
  sha256,
  type Failure,
  type GerberArchive,
  type JlcpcbBom,
  type PackageFile,
  type PlacementFile,
} from './fabrication-package.js';
import { normalizePickPlacePayload } from './L1_export.js';
import { type ToolRegistry } from './registry.js';
import type { ToolContext } from './types.js';

const packageInput = z.object({
  projectId: z.string().trim().min(1).describe('EasyEDA project UUID of the focused PCB.'),
  expectedPcbUuid: z
    .string()
    .trim()
    .min(1)
    .describe('Focused PCB document UUID; the export is refused on any other focused document.'),
  target: z
    .enum(['jlcpcb'])
    .default('jlcpcb')
    .describe('Manufacturer whose BOM and placement column layout the package follows.'),
  packageName: z
    .string()
    .max(64)
    .regex(/^[A-Za-z0-9._-]+$/)
    .regex(/^[A-Za-z0-9]/)
    .regex(/[A-Za-z0-9]$/)
    .optional()
    .describe('Folder name directly inside ARTIFACT_DIR. Defaults to the project id.'),
  includeAssembly: z
    .boolean()
    .default(true)
    .describe('Also export the BOM and placement file needed for an assembly order.'),
  consistencyMode: z
    .enum(['block', 'warn'])
    .default('block')
    .describe('block writes nothing when the manifest checks fail; warn writes and reports them.'),
});

type PackageInput = z.infer<typeof packageInput>;

const packageOutput = z.object({
  project_id: z.string(),
  exported: z.boolean(),
  status: z.enum([
    'exported',
    'exported_with_issues',
    'blocked_by_manifest',
    'export_failed',
    'target_unverified',
    'hosted_unsupported',
    'write_failed',
  ]),
  failed_step: z.enum(['target', 'gerbers', 'pick_place', 'bom']).optional(),
  pcb_uuid: z.string().optional(),
  board: z
    .object({
      width_mm: z.number().nonnegative().optional(),
      height_mm: z.number().nonnegative().optional(),
      has_outline: z.boolean().optional(),
    })
    .optional(),
  package_dir: z.string().optional(),
  manifest_path: z.string().optional(),
  files: z
    .array(
      z.object({
        file_name: z.string(),
        byte_length: z.number().int().nonnegative(),
        sha256: z.string(),
      }),
    )
    .optional(),
  gerbers: z
    .object({
      file_count: z.number().int().nonnegative(),
      has_board_outline: z.boolean(),
      has_drill: z.boolean(),
    })
    .optional(),
  bom: z
    .object({
      row_count: z.number().int().nonnegative(),
      designator_count: z.number().int().nonnegative(),
      designators_without_part_number: z.array(z.string()),
    })
    .optional(),
  placement: z.object({ component_count: z.number().int().nonnegative() }).optional(),
  manifest_valid: z.boolean().optional(),
  issues: z
    .array(z.object({ code: z.string(), severity: z.string(), message: z.string() }))
    .optional(),
  warnings: z.array(z.string()).optional(),
  manual_review_required: z.literal(true),
  fabrication_approval: z.literal(false),
  error: z.string().optional(),
});

type PackageOutput = z.infer<typeof packageOutput>;
type Step = NonNullable<PackageOutput['failed_step']>;

interface StepFailure {
  failedStep: Step;
  error: string;
}

/** Shape of the guarded board read this tool relies on to identify the focused PCB. */
const targetReadSchema = z.object({
  widthMm: z.number().nonnegative().optional(),
  heightMm: z.number().nonnegative().optional(),
  hasOutline: z.boolean().optional(),
  targetDocument: z.object({
    uuid: z.string(),
    documentType: z.literal('pcb'),
    projectUuid: z.string(),
  }),
});

interface Target {
  widthMm?: number;
  heightMm?: number;
  hasOutline?: boolean;
}

interface Exports {
  files: PackageFile[];
  gerbers: GerberArchive;
  bom?: JlcpcbBom;
  placement?: PlacementFile;
}

interface Collected extends Exports {
  target: Target;
}

function isStepFailure(value: unknown): value is StepFailure {
  return typeof (value as StepFailure | null)?.failedStep === 'string';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** One export step: a thrown bridge error and an invalid payload both name the step that failed. */
async function runStep<T>(step: Step, work: () => Promise<T | Failure>): Promise<T | StepFailure> {
  try {
    const result = await work();
    return isFailure(result) ? { failedStep: step, error: result.error } : result;
  } catch (error) {
    return { failedStep: step, error: errorText(error) };
  }
}

function readBom(raw: unknown): JlcpcbBom | Failure {
  const entries = readNativePcbBom(raw);
  if (isFailure(entries)) return entries;
  const bom = renderJlcpcbBom(entries);
  if (isFailure(bom)) return bom;
  const members = z
    .array(z.string().trim().min(1))
    .max(10000)
    .safeParse((raw as { bomDesignators?: unknown } | null)?.bomDesignators);
  if (
    !members.success ||
    JSON.stringify([...members.data].sort()) !== JSON.stringify([...bom.designators].sort())
  ) {
    return { error: 'PCB BOM rows do not match verified native BOM membership.' };
  }
  return bom;
}

/**
 * The native exports take whatever PCB is focused, so prove first that it is the requested PCB of
 * the requested project. The extension guards this read against a focus change while it runs.
 */
async function readTarget(ctx: ToolContext, input: PackageInput): Promise<Target | Failure> {
  const parsed = targetReadSchema.safeParse(
    await ctx.bridge.call('board.getDimensions', {
      projectId: input.projectId,
      expectedPcbUuid: input.expectedPcbUuid,
      expectedProjectUuid: input.projectId,
    }),
  );
  if (
    !parsed.success ||
    parsed.data.targetDocument.uuid !== input.expectedPcbUuid ||
    parsed.data.targetDocument.projectUuid !== input.projectId
  ) {
    return { error: 'The focused document is not verified as the requested PCB and project.' };
  }
  const { widthMm, heightMm, hasOutline } = parsed.data;
  return { widthMm, heightMm, hasOutline };
}

/** Fetch and validate every part in memory; nothing is written until all of them are valid. */
async function collectExports(
  ctx: ToolContext,
  input: PackageInput,
): Promise<Exports | StepFailure> {
  const { projectId, expectedPcbUuid } = input;
  const guard = { projectId, expectedPcbUuid, expectedProjectUuid: projectId };
  const gerbers = await runStep('gerbers', async () =>
    inspectGerberArchive(await ctx.bridge.call('board.exportGerbers', guard)),
  );
  if (isStepFailure(gerbers)) return gerbers;
  const files = [gerberPackageFile(gerbers)];
  if (!input.includeAssembly) return { files, gerbers };

  const placement = await runStep('pick_place', async () =>
    inspectPlacementFile(
      normalizePickPlacePayload(
        await ctx.bridge.call('export.pickPlace', { ...guard, format: 'csv' }),
        'csv',
        PLACEMENT_FILE,
      ),
    ),
  );
  if (isStepFailure(placement)) return placement;
  const bom = await runStep('bom', async () =>
    readBom(await ctx.bridge.call('pcb.exportBom', guard)),
  );
  if (isStepFailure(bom)) return bom;
  return {
    files: [...files, bomPackageFile(bom), placementPackageFile(placement)],
    gerbers,
    bom,
    placement,
  };
}

/** Verify the focused PCB before the exports and again after them, so one PCB backs every file. */
async function collect(ctx: ToolContext, input: PackageInput): Promise<Collected | StepFailure> {
  const target = await runStep('target', () => readTarget(ctx, input));
  if (isStepFailure(target)) return target;
  const exports = await collectExports(ctx, input);
  if (isStepFailure(exports)) return exports;
  const after = await runStep('target', () => readTarget(ctx, input));
  if (isStepFailure(after)) {
    return {
      failedStep: 'target',
      error: `The focused PCB could not be verified after the exports: ${after.error}`,
    };
  }
  return { ...exports, target };
}

/** The package folder, or undefined when the name would leave ARTIFACT_DIR. */
function resolvePackageDir(ctx: ToolContext, input: PackageInput): string | undefined {
  const artifactDir = path.resolve(ctx.config.artifactDir);
  const safeId = input.projectId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'project';
  const target = path.resolve(artifactDir, input.packageName ?? `${safeId}-fabrication`);
  const relative = path.relative(artifactDir, target);
  return !relative || relative.startsWith('..') || path.isAbsolute(relative) ? undefined : target;
}

/**
 * Replace this tool's files in the folder. An older manifest is removed first and the new one is
 * written last, so a folder without a manifest is an incomplete package.
 */
function writePackage(dir: string, collected: Collected, report: ExportManifestReport): void {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- resolvePackageDir proved this folder is inside ARTIFACT_DIR.
  fs.mkdirSync(dir, { recursive: true });
  for (const name of PACKAGE_FILES) fs.rmSync(path.join(dir, name), { force: true });
  for (const file of collected.files) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed package file name inside the verified folder, never a client-supplied path.
    fs.writeFileSync(path.join(dir, file.fileName), file.buffer);
  }
  const manifestText = JSON.stringify(report.manifest, null, 2) + '\n';
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed manifest file name inside the verified folder.
  fs.writeFileSync(path.join(dir, MANIFEST_FILE), manifestText, 'utf8');
}

function packageWarnings(collected: Collected): string[] {
  const warnings: string[] = [];
  if (collected.target.hasOutline === false) {
    warnings.push('The focused PCB reports no board outline.');
  }
  if (!collected.gerbers.hasBoardOutline) {
    warnings.push(`No entry of ${GERBER_ARCHIVE_FILE} is named like a board outline layer.`);
  }
  if (!collected.gerbers.hasDrill) {
    warnings.push(`No entry of ${GERBER_ARCHIVE_FILE} is named like a drill file.`);
  }
  const unsourced = collected.bom?.designatorsWithoutPartNumber.length ?? 0;
  if (unsourced > 0) {
    warnings.push(`${unsourced} designators in ${BOM_FILE} have no JLCPCB part number.`);
  }
  return warnings;
}

function evidence(collected: Collected, report: ExportManifestReport) {
  const { target, gerbers, bom, placement } = collected;
  return {
    board: {
      width_mm: target.widthMm,
      height_mm: target.heightMm,
      has_outline: target.hasOutline,
    },
    gerbers: {
      file_count: gerbers.fileCount,
      has_board_outline: gerbers.hasBoardOutline,
      has_drill: gerbers.hasDrill,
    },
    bom: bom && {
      row_count: bom.rowCount,
      designator_count: bom.designators.length,
      designators_without_part_number: bom.designatorsWithoutPartNumber,
    },
    placement: placement && { component_count: placement.componentCount },
    manifest_valid: report.valid,
    issues: report.issues.map(({ code, severity, message }) => ({ code, severity, message })),
    warnings: packageWarnings(collected),
  };
}

async function exportFabricationPackage(
  ctx: ToolContext,
  input: PackageInput,
): Promise<PackageOutput> {
  const base = {
    project_id: input.projectId,
    pcb_uuid: input.expectedPcbUuid,
    manual_review_required: true as const,
    fabrication_approval: false as const,
  };
  if (ctx.config.MCP_BRIDGE_BACKEND === 'remote_relay') {
    return {
      ...base,
      exported: false,
      status: 'hosted_unsupported',
      error: 'Hosted Cloud cannot write a package folder on the MCP server; use a local server.',
    };
  }
  const dir = resolvePackageDir(ctx, input);
  if (!dir) {
    return {
      ...base,
      exported: false,
      status: 'write_failed',
      error: 'Package folder must be inside the artifact directory.',
    };
  }

  const collected = await collect(ctx, input);
  if (isStepFailure(collected)) {
    return {
      ...base,
      exported: false,
      status: collected.failedStep === 'target' ? 'target_unverified' : 'export_failed',
      failed_step: collected.failedStep,
      error: collected.error,
    };
  }
  const report = buildFabricationManifest({
    projectId: input.projectId,
    generatedAt: new Date().toISOString(),
    serverVersion: SERVER_VERSION,
    easyedaVersion: ctx.bridge.easyedaVersion,
    bridgeVersion: ctx.bridge.extensionVersion,
    documentId: input.expectedPcbUuid,
    files: collected.files,
    assembly: collected.bom &&
      collected.placement && {
        bomDesignators: collected.bom.designators,
        placementDesignators: collected.placement.designators,
      },
  });
  const details = evidence(collected, report);
  if (!report.valid && input.consistencyMode === 'block') {
    return { ...base, ...details, exported: false, status: 'blocked_by_manifest' };
  }

  try {
    writePackage(dir, collected, report);
  } catch (error) {
    return {
      ...base,
      ...details,
      exported: false,
      status: 'write_failed',
      error: errorText(error),
    };
  }
  return {
    ...base,
    ...details,
    exported: true,
    status: report.valid ? 'exported' : 'exported_with_issues',
    package_dir: dir,
    manifest_path: path.join(dir, MANIFEST_FILE),
    files: collected.files.map((file) => ({
      file_name: file.fileName,
      byte_length: file.buffer.byteLength,
      sha256: sha256(file.buffer),
    })),
  };
}

export function registerFabricationPackageTools(registry: ToolRegistry): void {
  registry.register({
    name: FABRICATION_PACKAGE_TOOL,
    title: 'Export a fabrication package folder',
    description:
      'Export the focused PCB as one folder inside ARTIFACT_DIR: the Gerber archive plus, for ' +
      'assembly, a JLCPCB-layout BOM and the placement file, with a checksummed manifest. Requires ' +
      'expectedPcbUuid and writes nothing unless every part is valid. No order is placed.',
    profile: 'pro',
    evidence: ['official-docs', 'vendor-api-docs'],
    risk: 'medium',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: packageInput,
    outputSchema: packageOutput,
    handler: async (ctx: ToolContext, params: unknown) =>
      exportFabricationPackage(ctx, packageInput.parse(params)),
  });
}
