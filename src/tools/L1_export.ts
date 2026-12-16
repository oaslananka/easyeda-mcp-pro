import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { type ToolDefinition, type ToolContext } from './types.js';
import { type EnvConfig } from '../config/env.js';
import {
  deliverArtifact,
  artifactDeliveryShape,
  artifactDeliveryFields,
  hostedArtifactPathError,
} from './artifact-delivery.js';
import { validatePcbConstraints } from '../pcb-constraints/index.js';
import type { PcbConstraintInput } from '../pcb-constraints/types.js';
import { generateProductionQaArtifacts } from '../production-qa/index.js';
import { evaluateQuoteWorkflow } from '../quote-gating/index.js';
import {
  DESIGN_FILE_KIND_IDS,
  type DesignFileFormat,
  type DesignFileKind,
  validateDesignFile,
} from './design-file-validation.js';

interface BinaryBridgeResult {
  base64?: string;
  fileName?: string;
}

/** Building a STEP/OBJ model of the board takes longer than an ordinary bridge call. */
const EXPORT_3D_TIMEOUT_MS = 5 * 60 * 1000;

/** IPC-2581 generation of a dense board can also exceed an ordinary bridge call. */
const DESIGN_FILE_TIMEOUT_MS = 5 * 60 * 1000;

/** Inline (hosted) delivery returns bytes in the MCP response, so keep it bounded. */
const DESIGN_FILE_INLINE_MAX_BYTES = 1024 * 1024;

function validatePdfPayload(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return 'Bridge did not return a valid PDF payload.';
  const binary = data as BinaryBridgeResult;
  if (typeof binary.base64 !== 'string') return 'Bridge did not return a valid PDF payload.';

  const buffer = Buffer.from(binary.base64, 'base64');
  if (buffer.byteLength === 0) return 'Bridge returned an empty PDF payload.';
  const headerWindow = buffer.subarray(0, Math.min(buffer.byteLength, 1024)).toString('latin1');
  if (!headerWindow.includes('%PDF-')) return 'Bridge did not return a valid PDF payload.';
  return undefined;
}

/** A readable gzip-compressed tar, not just a plausible gzip header. */
function isTgzArchive(archive: Buffer): boolean {
  if (archive.length < 18 || archive[0] !== 0x1f || archive[1] !== 0x8b) return false;
  try {
    // Bound inflation to avoid a small malicious payload exhausting memory.
    const tar = gunzipSync(archive, { maxOutputLength: 128 * 1024 * 1024 });
    return (
      tar.length >= 1024 &&
      tar.subarray(257, 262).toString('ascii') === 'ustar' &&
      tar.subarray(0, 100).some((byte) => byte !== 0)
    );
  } catch {
    return false;
  }
}

/** Check for a nonempty ZIP with a consistent central directory. */
function isZipArchive(archive: Buffer): boolean {
  if (archive.length < 30 || archive.readUInt32LE(0) !== 0x04034b50) return false;
  for (let i = archive.length - 22; i >= Math.max(0, archive.length - 65557); i--) {
    if (archive.readUInt32LE(i) !== 0x06054b50) continue;
    const count = archive.readUInt16LE(i + 10);
    const offset = archive.readUInt32LE(i + 16);
    const size = archive.readUInt32LE(i + 12);
    if (
      count > 0 &&
      i + 22 + archive.readUInt16LE(i + 20) === archive.length &&
      offset + size === i &&
      archive.readUInt32LE(offset) === 0x02014b50
    ) {
      return true;
    }
  }
  return false;
}

/** Structural archive check only; no fabrication or ODB++ content approval. */
function odbArchiveFormat(data: unknown): 'tgz' | 'zip' | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const binary = data as BinaryBridgeResult;
  if (typeof binary.base64 !== 'string') return undefined;
  const archive = Buffer.from(binary.base64, 'base64');
  return isTgzArchive(archive) ? 'tgz' : isZipArchive(archive) ? 'zip' : undefined;
}

/**
 * Write a bridge export result to disk under `ctx.config.artifactDir`.
 *
 * The EasyEDA manufacturing-data APIs (Gerbers/PDF/netlist/pick-place) return
 * in-memory Blob/File objects. The bridge extension converts these to a
 * `{base64, fileName, ...}` JSON payload (see
 * `easyeda-bridge-extension/src/binary-result.ts`) since Blob/File cannot
 * cross the JSON-only WS transport directly. Some paths (e.g. a netlist
 * method that returns plain structured data instead of a file) may return
 * non-binary JSON instead — that is written as formatted JSON so the tool's
 * `exported`/`file_path` contract stays meaningful either way.
 */
function writeExportPayload(
  ctx: ToolContext,
  data: unknown,
  requestedPath: string | undefined,
  defaultFileName: string,
): ReturnType<typeof deliverArtifact> {
  if (
    data === undefined ||
    data === null ||
    (typeof data === 'object' && Object.keys(data).length === 0)
  ) {
    // An empty object is what a stale/un-upgraded bridge extension produces when it
    // tries to JSON-serialize a Blob/File directly (JSON.stringify(blob) === '{}'),
    // so treat it the same as "no data" rather than writing a useless `{}` file.
    return { ok: false, error: 'Bridge did not return export data.' };
  }

  const binary = data as BinaryBridgeResult;
  let buffer: Buffer;
  let fileName = defaultFileName;
  if (typeof binary.base64 === 'string') {
    buffer = Buffer.from(binary.base64, 'base64');
    // Native EasyEDA sometimes returns only the project UUID as a file name.
    // An extensionless name collides across different export formats.
    fileName =
      typeof binary.fileName === 'string' && path.extname(binary.fileName)
        ? binary.fileName
        : defaultFileName;
  } else {
    buffer = Buffer.from(JSON.stringify(data, null, 2), 'utf-8');
  }

  return deliverArtifact(ctx, buffer, requestedPath, fileName);
}

type DesignFileDelivery = 'file' | 'inline';
type Failure = { error: string };
interface DesignFilePayload {
  base64: string;
  buffer: Buffer;
  format: DesignFileFormat;
}

interface DesignFileDelivered {
  delivery: DesignFileDelivery;
  file_name: string;
  mime_type: string;
  sha256: string;
  byte_length?: number;
  file_path?: string;
  content_base64?: string;
}

const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Hosted Cloud can only deliver inline; inline never takes a server-side path. */
function resolveDesignFileDelivery(
  ctx: ToolContext,
  requested: DesignFileDelivery | undefined,
  filePath: string | undefined,
): { delivery: DesignFileDelivery } | Failure {
  const isHosted = ctx.config.MCP_BRIDGE_BACKEND === 'remote_relay';
  const delivery = requested ?? (isHosted ? 'inline' : 'file');
  if (delivery === 'file' && isHosted) {
    return {
      error:
        'Hosted Cloud cannot write files for the client on the MCP server; use inline delivery.',
    };
  }
  if (delivery === 'inline' && filePath) {
    return {
      error: 'Inline delivery does not accept filePath; save the returned content on the client.',
    };
  }
  return { delivery };
}

/** Decode the bridge result and apply the bounded per-kind format check. */
function decodeDesignFilePayload(
  kind: DesignFileKind,
  result: unknown,
): DesignFilePayload | Failure {
  const base64 = (result as BinaryBridgeResult | null)?.base64;
  if (typeof base64 !== 'string' || base64.length === 0 || !BASE64_PATTERN.test(base64)) {
    return { error: `Bridge returned an empty or invalid ${kind} payload.` };
  }
  const buffer = Buffer.from(base64, 'base64');
  const validation = validateDesignFile(kind, buffer);
  return validation.ok ? { base64, buffer, format: validation.format } : validation;
}

/** Return the validated bytes inline, or write them inside ARTIFACT_DIR. */
function deliverDesignFile(
  ctx: ToolContext,
  delivery: DesignFileDelivery,
  payload: DesignFilePayload,
  projectId: string,
  kind: DesignFileKind,
  filePath: string | undefined,
): DesignFileDelivered | Failure {
  const sha256 = createHash('sha256').update(payload.buffer).digest('hex');
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'project';
  // Name by project and kind; native names collide (e.g. schematic.zip for SVG and PNG).
  const fileName = `${safeId}-${kind}.${payload.format.extension}`;
  const common = { mime_type: payload.format.mimeType, sha256 };
  if (delivery === 'inline') {
    if (payload.buffer.byteLength > DESIGN_FILE_INLINE_MAX_BYTES) {
      return {
        error: `${kind} file exceeds the 1 MiB inline delivery limit; use a local file export.`,
      };
    }
    return {
      delivery,
      file_name: fileName,
      content_base64: payload.base64,
      byte_length: payload.buffer.byteLength,
      ...common,
    };
  }
  const written = writeExportPayload(ctx, { base64: payload.base64 }, filePath, fileName);
  if (!written.ok) return { error: written.error };
  if (!written.filePath) return { error: 'Export could not be written.' };
  return {
    delivery,
    file_path: written.filePath,
    file_name: path.basename(written.filePath),
    byte_length: written.byteLength,
    ...common,
  };
}

/** Parse native TSV fields, including quoted tabs/newlines and doubled quotes. */
function parseNativePickPlaceTsv(text: string): string[][] {
  const records: string[][] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === '\t' && !quoted) {
      fields.push(field);
      field = '';
    } else if ((ch === '\r' || ch === '\n') && !quoted) {
      records.push([...fields, field]);
      fields = [];
      field = '';
      if (ch === '\r') i += Number(text[i + 1] === '\n');
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error('Native pick-and-place file contains an unterminated quoted field.');
  if (field || fields.length) records.push([...fields, field]);
  if (records.length === 0) throw new Error('Native pick-and-place file has no rows.');
  return records;
}

function formatPickPlaceRows(records: string[][], format: string): string {
  if (format === 'txt') return records.map((row) => row.join('\t')).join('\n') + '\n';
  const csvCell = (value: string): string =>
    /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  return records.map((row) => row.map(csvCell).join(',')).join('\n') + '\n';
}

/**
 * EasyEDA Pro 3.2.209 can return UTF-16LE, TAB-separated pick-and-place bytes
 * despite a native "csv" request. Convert that payload to a real UTF-8 CSV,
 * preserving quoted fields and embedded delimiter/newlines. Leave already
 * conforming UTF-8 CSV and unrelated binary responses unchanged.
 */
function normalizePickPlacePayload(
  data: unknown,
  format: string,
  fallbackFileName: string,
): unknown {
  if (
    !data ||
    typeof data !== 'object' ||
    typeof (data as BinaryBridgeResult).base64 !== 'string'
  ) {
    return data;
  }
  const payload = data as BinaryBridgeResult & { base64: string };
  const bytes = Buffer.from(payload.base64, 'base64');
  if (bytes.length < 2) return data;
  const utf16Le = bytes[0] === 0xff && bytes[1] === 0xfe;
  if (!utf16Le) return data;

  const text = bytes.subarray(2).toString('utf16le');
  if (!text.includes('\t')) {
    return {
      ...payload,
      base64: Buffer.from(text, 'utf8').toString('base64'),
      fileName: fallbackFileName,
    };
  }

  // The vendor's "CSV" is quoted TSV; convert only when the payload is tabular.
  const records = parseNativePickPlaceTsv(text);
  const content = formatPickPlaceRows(records, format);

  return {
    ...payload,
    base64: Buffer.from(content, 'utf8').toString('base64'),
    fileName: fallbackFileName,
  };
}

const quoteBoardSchema = z.object({
  boardCount: z.number().int().positive(),
  layers: z.number().int().positive(),
  widthMm: z.number().positive(),
  heightMm: z.number().positive(),
  thicknessMm: z.number().positive().optional(),
  surfaceFinish: z.string().optional(),
  solderMask: z.string().optional(),
  copperWeight: z.string().optional(),
  assembly: z.boolean().optional(),
  stencil: z.boolean().optional(),
});

const quoteSnapshotSchema = z.object({
  total: z.number().nonnegative().optional(),
  currency: z.string().optional(),
  breakdown: z.array(z.object({ item: z.string(), cost: z.number().nonnegative() })).optional(),
  estimated: z.boolean().optional(),
  nonBinding: z.boolean().optional(),
  verifiedAt: z.string().optional(),
  source: z.enum(['local-estimate', 'vendor-api', 'user-provided']).optional(),
});

const quoteConfirmationSchema = z.object({
  confirmed: z.boolean().optional(),
  confirmationText: z.string().optional(),
  userId: z.string().optional(),
  reason: z.string().optional(),
});

const quoteGateIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  remediationHint: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

const productionReviewBoardDataSchema = z.object({}).passthrough();

const productionReviewIssueSchema = z.object({
  code: z.string(),
  message: z.string(),
  severity: z.string(),
  remediationHint: z.string(),
});

function runProductionReview(
  boardData: Partial<PcbConstraintInput> | undefined,
  mode: 'off' | 'warn' | 'block' | undefined,
) {
  if (!mode || mode === 'off') return undefined;
  const result = validatePcbConstraints((boardData ?? {}) as PcbConstraintInput);
  const errors = result.errors.map((issue) => ({
    code: issue.code,
    message: issue.message,
    severity: issue.severity,
    remediationHint: issue.remediationHint,
  }));
  const warnings = result.warnings.map((issue) => ({
    code: issue.code,
    message: issue.message,
    severity: issue.severity,
    remediationHint: issue.remediationHint,
  }));
  return {
    mode,
    passed: result.valid,
    blocked: mode === 'block' && errors.length > 0,
    error_count: errors.length,
    warning_count: warnings.length,
    errors,
    warnings,
  };
}

const qaCriticalNetSchema = z.object({
  name: z.string(),
  category: z
    .enum(['power', 'ground', 'reset', 'programming', 'clock', 'interface', 'analog', 'custom'])
    .optional(),
  required: z.boolean().optional(),
  hasTestPoint: z.boolean().optional(),
  testPointRef: z.string().optional(),
});

const qaComponentSchema = z.object({
  ref: z.string(),
  value: z.string().optional(),
  footprint: z.string().optional(),
  polarized: z.boolean().optional(),
  orientationMark: z.boolean().optional(),
  specialHandling: z.string().optional(),
  doNotPopulate: z.boolean().optional(),
  side: z.enum(['top', 'bottom']).optional(),
});

const qaIssueSchema = z.object({
  code: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  remediationHint: z.string(),
  details: z.record(z.string(), z.unknown()).optional(),
});

const qaChecklistItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.enum(['testpoint', 'assembly', 'bringup', 'qa', 'programming']),
  required: z.boolean(),
  status: z.enum(['pass', 'fail', 'review']),
  details: z.string().optional(),
  refs: z.array(z.string()).optional(),
});

const qaArtifactSchema = z.object({
  filename: z.string(),
  fileType: z.enum(['markdown', 'json']),
  role: z.enum([
    'testpoint-checklist',
    'assembly-notes',
    'bringup-plan',
    'production-qa-checklist',
    'qa-manifest',
  ]),
  content: z.string(),
  required: z.boolean(),
});

function registerExportTools(
  registry: { register: (def: ToolDefinition) => void },
  _config: EnvConfig,
) {
  registry.register({
    name: 'easyeda_jlcpcb_quote_workflow',
    title: 'JLCPCB quote workflow gate',
    description:
      'Prepare a non-binding JLCPCB quote workflow snapshot with explicit human-review gates and audit evidence. This tool never places orders or performs paid operations.',
    profile: 'pro',
    evidence: ['official-docs', 'inferred'],
    risk: 'medium',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: z.object({
      provider: z.enum(['jlcpcb', 'custom']).default('jlcpcb'),
      action: z.enum(['estimate', 'verify_quote', 'place_order']).default('estimate'),
      projectId: z.string().optional(),
      board: quoteBoardSchema,
      quote: quoteSnapshotSchema.optional(),
      confirmation: quoteConfirmationSchema.optional(),
      vendorTermsReviewed: z.boolean().optional(),
      productionFilesReady: z.boolean().optional(),
      exportManifestVerified: z.boolean().optional(),
      productionReviewPassed: z.boolean().optional(),
      allowedPaidOperations: z.boolean().optional(),
    }),
    outputSchema: z.object({
      provider: z.string(),
      action: z.string(),
      project_id: z.string(),
      status: z.string(),
      allowed: z.boolean(),
      quote: z.object({
        total: z.number().optional(),
        currency: z.string().optional(),
        breakdown: z.array(z.object({ item: z.string(), cost: z.number() })).optional(),
        estimated: z.boolean(),
        non_binding: z.boolean(),
        verified_at: z.string().optional(),
        source: z.string(),
      }),
      risk: z.object({
        level: z.string(),
        paid_operation: z.boolean(),
        human_confirmation_required: z.boolean(),
        non_binding_estimate: z.boolean(),
        vendor_terms_reviewed: z.boolean(),
      }),
      issues: z.array(quoteGateIssueSchema),
      audit: z.object({
        id: z.string(),
        created_at: z.string(),
        provider: z.string(),
        action: z.string(),
        project_id: z.string().optional(),
        confirmed: z.boolean(),
        user_id: z.string().optional(),
        confirmation_text: z.string().optional(),
        reason: z.string().optional(),
        paid_operation_attempted: z.boolean(),
        paid_operation_allowed: z.boolean(),
      }),
      summary: z.string(),
      unsupported_operations: z.array(z.string()),
    }),
    handler: async (_ctx: ToolContext, params: unknown) => {
      const report = evaluateQuoteWorkflow(params as Parameters<typeof evaluateQuoteWorkflow>[0]);
      return {
        provider: report.provider,
        action: report.action,
        project_id: report.projectId,
        status: report.status,
        allowed: report.allowed,
        quote: {
          total: report.quote.total,
          currency: report.quote.currency,
          breakdown: report.quote.breakdown,
          estimated: report.quote.estimated,
          non_binding: report.quote.nonBinding,
          verified_at: report.quote.verifiedAt,
          source: report.quote.source,
        },
        risk: {
          level: report.risk.level,
          paid_operation: report.risk.paidOperation,
          human_confirmation_required: report.risk.humanConfirmationRequired,
          non_binding_estimate: report.risk.nonBindingEstimate,
          vendor_terms_reviewed: report.risk.vendorTermsReviewed,
        },
        issues: report.issues,
        audit: {
          id: report.audit.id,
          created_at: report.audit.createdAt,
          provider: report.audit.provider,
          action: report.audit.action,
          project_id: report.audit.projectId,
          confirmed: report.audit.confirmed,
          user_id: report.audit.userId,
          confirmation_text: report.audit.confirmationText,
          reason: report.audit.reason,
          paid_operation_attempted: report.audit.paidOperationAttempted,
          paid_operation_allowed: report.audit.paidOperationAllowed,
        },
        summary: report.summary,
        unsupported_operations: [
          'place_order',
          'checkout',
          'payment',
          'coupon_apply',
          'shipping_purchase',
        ],
      };
    },
  });

  registry.register({
    name: 'easyeda_production_qa_artifacts',
    title: 'Generate production QA artifacts',
    description:
      'Generate testpoint, assembly and bring-up QA handoff artifacts; explicit human review is required and generated files never certify fabrication approval.',
    profile: 'pro',
    evidence: ['inferred'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'read-only',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().optional(),
      projectName: z.string().optional(),
      revision: z.string().optional(),
      criticalNets: z.array(qaCriticalNetSchema).optional(),
      components: z.array(qaComponentSchema).optional(),
      requiresProgramming: z.boolean().optional(),
      programmingInterfaces: z.array(z.string()).optional(),
      hasProgrammingAccess: z.boolean().optional(),
      hasBattery: z.boolean().optional(),
      requiresFunctionalTest: z.boolean().optional(),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      project_name: z.string().optional(),
      revision: z.string().optional(),
      passed: z.boolean(),
      manual_review_required: z.literal(true),
      fabrication_approval: z.literal(false),
      issues: z.array(qaIssueSchema),
      checklist: z.array(qaChecklistItemSchema),
      artifacts: z.array(qaArtifactSchema),
      summary: z.object({
        criticalNetCount: z.number().int().nonnegative(),
        missingTestpointCount: z.number().int().nonnegative(),
        assemblyNoteCount: z.number().int().nonnegative(),
        checklistItemCount: z.number().int().nonnegative(),
        errorCount: z.number().int().nonnegative(),
        warningCount: z.number().int().nonnegative(),
        humanSummary: z.string(),
      }),
    }),
    handler: async (_ctx: ToolContext, params: unknown) => {
      const report = generateProductionQaArtifacts(
        params as Parameters<typeof generateProductionQaArtifacts>[0],
      );
      return {
        project_id: report.projectId,
        project_name: report.projectName,
        revision: report.revision,
        passed: report.passed,
        manual_review_required: report.manualReviewRequired,
        fabrication_approval: report.fabricationApproval,
        issues: report.issues,
        checklist: report.checklist,
        artifacts: report.artifacts,
        summary: report.summary,
      };
    },
  });

  registry.register({
    name: 'easyeda_export_gerbers',
    title: 'Export Gerber files',
    description: 'Export PCB design to Gerber files for PCB fabrication.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'medium',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().trim().min(1),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum).',
        ),
      drillFormat: z.enum(['excellon', 'millimeter', 'inch']).optional(),
      excludeLayer: z.array(z.string()).optional(),
      ledPanel: z.boolean().optional(),
      productionReview: z
        .object({
          mode: z.enum(['off', 'warn', 'block']).default('warn'),
          boardData: productionReviewBoardDataSchema.optional(),
        })
        .optional(),
    }),
    outputSchema: z.object({
      ...artifactDeliveryShape,
      project_id: z.string(),
      artifact_path: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      file_count: z.number().int().nonnegative().optional(),
      exported: z.boolean(),
      blocked_by_production_review: z.boolean().optional(),
      production_review: z
        .object({
          mode: z.string(),
          passed: z.boolean(),
          blocked: z.boolean(),
          error_count: z.number().int().nonnegative(),
          warning_count: z.number().int().nonnegative(),
          errors: z.array(productionReviewIssueSchema),
          warnings: z.array(productionReviewIssueSchema),
        })
        .optional(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, filePath, drillFormat, excludeLayer, ledPanel, productionReview } =
        params as {
          projectId: string;
          filePath?: string;
          drillFormat?: string;
          excludeLayer?: string[];
          ledPanel?: boolean;
          productionReview?: {
            mode?: 'off' | 'warn' | 'block';
            boardData?: Partial<PcbConstraintInput>;
          };
        };
      const pathError = hostedArtifactPathError(ctx, filePath);
      if (pathError)
        return { project_id: projectId, exported: false, not_available: true, error: pathError };
      try {
        const productionReviewResult = runProductionReview(
          productionReview?.boardData,
          productionReview?.mode,
        );

        if (productionReviewResult?.blocked) {
          return {
            project_id: projectId,
            exported: false,
            blocked_by_production_review: true,
            production_review: productionReviewResult,
          };
        }

        const result = await ctx.bridge.call('board.exportGerbers', {
          projectId,
          drillFormat,
          excludeLayer,
          ledPanel,
        });
        const written = writeExportPayload(ctx, result, filePath, `${projectId}-gerbers.zip`);
        if (!written.ok) {
          return {
            project_id: projectId,
            exported: false,
            not_available: true,
            error: written.error,
            production_review: productionReviewResult,
          };
        }
        return {
          project_id: projectId,
          artifact_path: written.filePath,
          ...artifactDeliveryFields(written),
          exported: true,
          production_review: productionReviewResult,
        };
      } catch (err) {
        return {
          project_id: projectId,
          exported: false,
          production_review: runProductionReview(
            productionReview?.boardData,
            productionReview?.mode,
          ),
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_export_pick_place',
    title: 'Export pick-and-place file',
    description:
      'Export pick-and-place (centroid) file for PCB assembly. Contains component reference, position, rotation, and layer.',
    profile: 'pro',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().trim().min(1),
      format: z.enum(['csv', 'txt']).default('csv'),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum).',
        ),
    }),
    outputSchema: z.object({
      ...artifactDeliveryShape,
      project_id: z.string(),
      format: z.string(),
      file_path: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      component_count: z.number().int().nonnegative().optional(),
      exported: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, format, filePath } = params as {
        projectId: string;
        format: string;
        filePath?: string;
      };
      const pathError = hostedArtifactPathError(ctx, filePath);
      if (pathError)
        return {
          project_id: projectId,
          format,
          exported: false,
          not_available: true,
          error: pathError,
        };
      try {
        const result = await ctx.bridge.call('export.pickPlace', {
          projectId,
          format,
        });
        const written = writeExportPayload(
          ctx,
          normalizePickPlacePayload(result, format, `${projectId}-pick-place.${format}`),
          filePath,
          `${projectId}-pick-place.${format}`,
        );
        if (!written.ok) {
          return {
            project_id: projectId,
            format,
            exported: false,
            not_available: true,
            error: written.error,
          };
        }
        return {
          project_id: projectId,
          format,
          file_path: written.filePath,
          ...artifactDeliveryFields(written),
          exported: true,
        };
      } catch (err) {
        return {
          project_id: projectId,
          format,
          exported: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_export_pdf',
    title: 'Export to PDF',
    description: 'Export the schematic and/or board layout to PDF.',
    profile: 'pro',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
      scope: z.enum(['schematic', 'board', 'both']).default('both'),
      orientation: z.enum(['portrait', 'landscape']).default('landscape'),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum).',
        ),
    }),
    outputSchema: z.object({
      ...artifactDeliveryShape,
      project_id: z.string(),
      scope: z.string(),
      orientation: z.string(),
      file_path: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      pages: z.number().int().nonnegative().optional(),
      exported: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, scope, orientation, filePath } = params as {
        projectId: string;
        scope: string;
        orientation: string;
        filePath?: string;
      };
      const pathError = hostedArtifactPathError(ctx, filePath);
      if (pathError)
        return {
          project_id: projectId,
          scope,
          orientation,
          exported: false,
          not_available: true,
          error: pathError,
        };
      try {
        const result = await ctx.bridge.call('export.pdf', {
          projectId,
          scope,
          orientation,
          what: scope,
        });
        const pdfError = validatePdfPayload(result);
        if (pdfError) {
          return {
            project_id: projectId,
            scope,
            orientation,
            exported: false,
            not_available: true,
            error: pdfError,
          };
        }
        const written = writeExportPayload(ctx, result, filePath, `${projectId}-${scope}.pdf`);
        if (!written.ok) {
          return {
            project_id: projectId,
            scope,
            orientation,
            exported: false,
            not_available: true,
            error: written.error,
          };
        }
        return {
          project_id: projectId,
          scope,
          orientation,
          file_path: written.filePath,
          ...artifactDeliveryFields(written),
          exported: true,
        };
      } catch (err) {
        return {
          project_id: projectId,
          scope,
          orientation,
          exported: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_export_netlist',
    title: 'Export netlist',
    description:
      'Export the schematic netlist in a specified EDA tool format (PADS, Allegro, or Altium).',
    profile: 'pro',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
      format: z.enum(['pads', 'allegro', 'altium']).default('pads'),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum).',
        ),
    }),
    outputSchema: z.object({
      ...artifactDeliveryShape,
      project_id: z.string(),
      format: z.string(),
      file_path: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      net_count: z.number().int().nonnegative().optional(),
      exported: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, format, filePath } = params as {
        projectId: string;
        format: string;
        filePath?: string;
      };
      const pathError = hostedArtifactPathError(ctx, filePath);
      if (pathError)
        return {
          project_id: projectId,
          format,
          exported: false,
          not_available: true,
          error: pathError,
        };
      try {
        const result = await ctx.bridge.call('export.netlist', {
          projectId,
          format,
        });
        const written = writeExportPayload(ctx, result, filePath, `${projectId}-netlist.${format}`);
        if (!written.ok) {
          return {
            project_id: projectId,
            format,
            exported: false,
            not_available: true,
            error: written.error,
          };
        }
        const netCount =
          result &&
          typeof result === 'object' &&
          typeof (result as { netCount?: unknown }).netCount === 'number'
            ? (result as { netCount: number }).netCount
            : undefined;
        return {
          project_id: projectId,
          format,
          file_path: written.filePath,
          ...artifactDeliveryFields(written),
          net_count: netCount,
          exported: true,
        };
      } catch (err) {
        return {
          project_id: projectId,
          format,
          exported: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_export_3d',
    title: 'Export the board 3D model (STEP or OBJ)',
    description:
      'Export the focused PCB as STEP or OBJ (PCB_ManufactureData.get3DFile, beta) for mechanical integration. Only component models imported as STEP appear; others can be boxed by height.',
    profile: 'pro',
    evidence: ['official-docs', 'runtime-probe'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().trim().min(1),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum).',
        ),
      fileType: z.enum(['step', 'obj']).default('step'),
      elements: z
        .array(z.enum(['Component Model', 'Via', 'Silkscreen', 'Wire In Signal Layer']))
        .default(['Component Model']),
      modelMode: z.enum(['Outfit', 'Parts']).default('Outfit'),
      autoGenerateModels: z.boolean().default(true),
    }),
    outputSchema: z.object({
      ...artifactDeliveryShape,
      project_id: z.string(),
      file_type: z.enum(['step', 'obj']).optional(),
      file_path: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      exported: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, filePath, fileType, elements, modelMode, autoGenerateModels } = params as {
        projectId: string;
        filePath?: string;
        fileType: 'step' | 'obj';
        elements: string[];
        modelMode: 'Outfit' | 'Parts';
        autoGenerateModels: boolean;
      };
      const pathError = hostedArtifactPathError(ctx, filePath);
      if (pathError)
        return { project_id: projectId, exported: false, not_available: true, error: pathError };
      try {
        // Generating the 3D model takes longer than an ordinary bridge call.
        const result = await ctx.bridge.call(
          'board.export3d',
          {
            projectId,
            fileName: `${projectId}-3d`,
            fileType,
            elements,
            modelMode,
            autoGenerateModels,
          },
          { timeoutMs: EXPORT_3D_TIMEOUT_MS },
        );
        // This native API is expected to return a binary STEP/OBJ Blob, not
        // structured JSON. Never publish empty/malformed data as a model file.
        const binary = result as BinaryBridgeResult | null;
        const base64 = binary?.base64;
        if (
          typeof base64 !== 'string' ||
          base64.length === 0 ||
          !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64) ||
          Buffer.from(base64, 'base64').byteLength === 0
        ) {
          return {
            project_id: projectId,
            exported: false,
            not_available: true,
            error: 'Bridge returned an empty or invalid 3D model payload.',
          };
        }
        const written = writeExportPayload(ctx, result, filePath, `${projectId}-3d.${fileType}`);
        if (!written.ok) {
          return {
            project_id: projectId,
            exported: false,
            not_available: true,
            error: written.error,
          };
        }
        return {
          project_id: projectId,
          file_type: fileType,
          file_path: written.filePath,
          ...artifactDeliveryFields(written),
          exported: true,
        };
      } catch (err) {
        return {
          project_id: projectId,
          exported: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_export_odb',
    title: 'Export ODB++',
    description:
      'Experimental ODB++ archive export using EasyEDA Pro BETA API. Returns an archive for inspection, not verified fabrication data. Do not use in production.',
    profile: 'experimental',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().trim().min(1),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local only: a new path inside ARTIFACT_DIR. Omit in Cloud for inline content (1 MiB maximum).',
        ),
      platedHoles: z.boolean().default(true),
      nonPlatedHoles: z.boolean().default(true),
    }),
    outputSchema: z.object({
      ...artifactDeliveryShape,
      project_id: z.string(),
      format: z.enum(['tgz', 'zip']).optional(),
      file_path: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      exported: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, filePath, platedHoles, nonPlatedHoles } = params as {
        projectId: string;
        filePath?: string;
        platedHoles: boolean;
        nonPlatedHoles: boolean;
      };
      const pathError = hostedArtifactPathError(ctx, filePath);
      if (pathError)
        return { project_id: projectId, exported: false, not_available: true, error: pathError };
      try {
        const result = await ctx.bridge.call('export.odb', {
          projectId,
          fileName: `${projectId}-odb`,
          platedHoles,
          nonPlatedHoles,
        });
        const format = odbArchiveFormat(result);
        if (!format) {
          return {
            project_id: projectId,
            exported: false,
            not_available: true,
            error: 'Bridge did not return an ODB++ archive (tgz or zip).',
          };
        }
        // The default name carries the archive's extension; EasyEDA's own file name may lack it.
        const written = writeExportPayload(
          ctx,
          { base64: (result as BinaryBridgeResult).base64 },
          filePath,
          `${projectId}-odb.${format}`,
        );
        if (!written.ok) {
          return {
            project_id: projectId,
            format,
            exported: false,
            not_available: true,
            error: written.error,
          };
        }
        return {
          project_id: projectId,
          format,
          file_path: written.filePath,
          ...artifactDeliveryFields(written),
          exported: true,
        };
      } catch (err) {
        return {
          project_id: projectId,
          exported: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_export_design_file',
    title: 'Export an additional design data file',
    description:
      'Experimental: export IPC-2581C, IPC-D-356A, PCB info, test points or PADS (PCB focused) ' +
      'or schematic SVG (schematic focused) via beta EasyEDA APIs. Payloads are format-checked; ' +
      'file delivery writes to the server ARTIFACT_DIR, inline (Cloud) returns up to 1 MiB.',
    profile: 'experimental',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'export',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string().trim().min(1),
      kind: z.enum(DESIGN_FILE_KIND_IDS),
      filePath: z
        .string()
        .optional()
        .describe('File delivery only: destination inside the MCP server ARTIFACT_DIR.'),
      delivery: z
        .enum(['file', 'inline'])
        .optional()
        .describe(
          'file writes on the MCP server host (local default); inline returns base64 content ' +
            'in the response (hosted Cloud default and only option there). Inline content is ' +
            'not saved automatically on the client device.',
        ),
      unit: z.enum(['mm', 'inch']).default('mm').describe('IPC-2581 only: output unit.'),
      oemNumber: z
        .enum(['Device', 'Manufacturer Part', 'Supplier Part', 'Comment'])
        .default('Manufacturer Part')
        .describe('IPC-2581 only: component attribute used as the OEM part number.'),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      kind: z.string(),
      delivery: z.enum(['file', 'inline']).optional(),
      file_path: z.string().optional(),
      file_name: z.string().optional(),
      mime_type: z.string().optional(),
      content_base64: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      sha256: z.string().optional(),
      exported: z.boolean(),
      not_available: z.boolean().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, kind, filePath, delivery, unit, oemNumber } = params as {
        projectId: string;
        kind: DesignFileKind;
        filePath?: string;
        delivery?: DesignFileDelivery;
        unit: 'mm' | 'inch';
        oemNumber: string;
      };
      const failure = (error: string) => ({
        project_id: projectId,
        kind,
        exported: false,
        not_available: true,
        error,
      });
      // Decide the delivery contract before asking EasyEDA to generate anything.
      const target = resolveDesignFileDelivery(ctx, delivery, filePath);
      if ('error' in target) return failure(target.error);
      try {
        const result = await ctx.bridge.call(
          'export.designFile',
          { projectId, kind, fileName: `${projectId}-${kind}`, unit, oemNumber },
          { timeoutMs: DESIGN_FILE_TIMEOUT_MS },
        );
        const payload = decodeDesignFilePayload(kind, result);
        if ('error' in payload) return failure(payload.error);
        const delivered = deliverDesignFile(
          ctx,
          target.delivery,
          payload,
          projectId,
          kind,
          filePath,
        );
        if ('error' in delivered) return failure(delivered.error);
        return { project_id: projectId, kind, ...delivered, exported: true };
      } catch (err) {
        return failure(err instanceof Error ? err.message : String(err));
      }
    },
  });
}

export { normalizePickPlacePayload, registerExportTools };
