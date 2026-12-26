import * as path from 'node:path';
import * as fs from 'node:fs';
import { z } from 'zod';
import { type ToolDefinition, type ToolContext } from './types.js';
import { type EnvConfig } from '../config/env.js';

function bomEntryCount(result: unknown): number {
  if (Array.isArray(result)) return result.length;
  if (!result || typeof result !== 'object') return 0;

  const { entryCount } = result as { entryCount?: unknown };
  return typeof entryCount === 'number' && Number.isInteger(entryCount) && entryCount >= 0
    ? entryCount
    : 0;
}

// BOM rows may group multiple identical physical parts. Never confuse the
// grouped-row count with actual quantity, or accept a malformed quantity.
function physicalBomQuantity(entry: { quantity?: unknown }): number {
  const value = entry.quantity ?? 1;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error('BOM_QUANTITY_INVALID');
  }
  return value;
}

const INLINE_BOM_MAX_BYTES = 256 * 1024;
const BOM_COLUMNS = [
  'reference',
  'value',
  'footprint',
  'lcsc',
  'quantity',
  'manufacturer',
  'mpn',
] as const;
const bomExportEntrySchema = z.object({
  reference: z.string().trim().min(1),
  value: z.string().optional(),
  footprint: z.string().optional(),
  lcsc: z.string().optional(),
  quantity: z.number().int().nonnegative(),
  manufacturer: z.string().optional(),
  mpn: z.string().optional(),
});

type BomExportEntry = { [K in (typeof BOM_COLUMNS)[number]]: string | number };

function normalizeBomExportEntries(raw: unknown): BomExportEntry[] {
  const entries = z.array(bomExportEntrySchema).parse(raw);
  return entries.map((entry) => ({
    reference: entry.reference,
    value: entry.value ?? '',
    footprint: entry.footprint ?? '',
    lcsc: entry.lcsc ?? '',
    quantity: entry.quantity,
    manufacturer: entry.manufacturer ?? '',
    mpn: entry.mpn ?? '',
  }));
}

function csvBomCell(value: string | number): string {
  let text = String(value);
  // Quoting alone does not prevent spreadsheet formula execution.
  let index = 0;
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code > 32 && code !== 0xa0 && code !== 0xfeff) break;
    index++;
  }
  if (index < text.length && '=+@-'.includes(text.charAt(index))) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function renderInlineBom(
  entries: BomExportEntry[],
  format: 'csv' | 'json',
): { content: string; mimeType: string } {
  if (format === 'json') {
    return { content: JSON.stringify(entries, null, 2), mimeType: 'application/json' };
  }
  const rows = [
    BOM_COLUMNS.join(','),
    ...entries.map((entry) => BOM_COLUMNS.map((key) => csvBomCell(entry[key])).join(',')),
  ];
  return { content: rows.join('\r\n') + '\r\n', mimeType: 'text/csv' };
}

type BomExportFormat = 'csv' | 'json' | 'xlsx';

function unavailableBomExport(projectId: string, format: BomExportFormat, error: string) {
  return { project_id: projectId, format, exported: false, not_available: true, error };
}

/** Cloud return value stays inside the authorized MCP response, not on the host disk. */
async function deliverInlineBom(
  ctx: ToolContext,
  projectId: string,
  format: BomExportFormat,
  filePath: string | undefined,
) {
  const rejected = (error: string) => unavailableBomExport(projectId, format, error);
  if (filePath) {
    return rejected(
      'Inline BOM delivery does not accept filePath; save the returned content on the client device.',
    );
  }
  if (format === 'xlsx') {
    return rejected('Native XLSX file creation is unavailable in inline mode; choose CSV or JSON.');
  }
  try {
    const result = await ctx.bridge.call('bom.generate', { projectId, format: 'json' });
    const entries = normalizeBomExportEntries(result);
    const { content, mimeType } = renderInlineBom(entries, format);
    const byteLength = Buffer.byteLength(content, 'utf8');
    if (byteLength > INLINE_BOM_MAX_BYTES) {
      return rejected('BOM exceeds the 256 KiB inline delivery limit; use a local export.');
    }
    const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'project';
    return {
      project_id: projectId,
      format,
      delivery: 'inline' as const,
      file_name: safeId + '-bom.' + format,
      mime_type: mimeType,
      content,
      byte_length: byteLength,
      exported: true,
      entry_count: entries.length,
    };
  } catch (err) {
    return rejected(err instanceof Error ? err.message : String(err));
  }
}

function isNonEmptyFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function matchesLcscPart<T extends { lcsc: string }>(part: T | null, requested: string): part is T {
  return (
    typeof part?.lcsc === 'string' &&
    part.lcsc.trim().toUpperCase() === requested.trim().toUpperCase()
  );
}

const BOM_ERROR_CODES = [
  'BOM_IDENTITY_AMBIGUOUS',
  'BOM_SCHEMATIC_NOT_FOCUSED',
  'BOM_OTHER_SCHEMATIC_OPEN',
  'BOM_PAGES_NOT_OPEN',
];

function bomErrorCode(message: string): { error_code?: string } {
  const code = BOM_ERROR_CODES.find((candidate) => message.startsWith(`${candidate}:`));
  return code ? { error_code: code } : {};
}

function registerBomCoreTools(
  registry: { register: (def: ToolDefinition) => void },
  _config: EnvConfig,
) {
  registry.register({
    name: 'easyeda_bom_generate',
    title: 'Generate BOM',
    description:
      'Generate a bill of materials for the current schematic with grouping and formatting options. In a project with several schematics, focus a page of the one to list.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    group: 'bom',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
      format: z.enum(['csv', 'json', 'xlsx']).default('json'),
      groupBy: z.enum(['value', 'lcsc', 'footprint']).default('value'),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      format: z.string(),
      group_by: z.string(),
      entries: z.array(
        z.object({
          reference: z.string(),
          value: z.string(),
          footprint: z.string(),
          lcsc: z.string().optional(),
          quantity: z.number().int().nonnegative(),
          manufacturer: z.string().optional(),
          mpn: z.string().optional(),
        }),
      ),
      total_entries: z.number().int().nonnegative(),
      not_available: z.boolean().optional(),
      error_code: z.string().optional(),
      error: z.string().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, format, groupBy } = params as {
        projectId: string;
        format: string;
        groupBy: string;
      };
      try {
        const result = await ctx.bridge.call('bom.generate', { projectId, format, groupBy });
        const entries = result as Array<{
          reference?: string;
          value?: string;
          footprint?: string;
          lcsc?: string;
          quantity?: number;
          manufacturer?: string;
          mpn?: string;
        }>;
        const validEntries = (entries ?? []).filter((entry) => entry.reference?.trim());
        return {
          project_id: projectId,
          format,
          group_by: groupBy,
          entries: validEntries.map((e) => ({
            reference: e.reference ?? '',
            value: e.value ?? '',
            footprint: e.footprint ?? '',
            lcsc: e.lcsc,
            quantity: e.quantity ?? 0,
            manufacturer: e.manufacturer,
            mpn: e.mpn,
          })),
          total_entries: validEntries.length,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          project_id: projectId,
          format,
          group_by: groupBy,
          entries: [],
          total_entries: 0,
          not_available: true,
          ...bomErrorCode(message),
          error: message,
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_bom_validate',
    title: 'Validate BOM',
    description:
      'Validate the project BOM against LCSC inventory to identify missing, obsolete, or alternate parts.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'medium',
    confirmWrite: false,
    group: 'bom',
    version: '1.0.0',
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
    inputSchema: z.object({
      projectId: z.string(),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      total_parts: z.number().int().nonnegative(),
      missing_lcsc: z.array(z.string()),
      invalid_lcsc: z.array(z.string()),
      unverified_lcsc: z.array(z.string()).optional(),
      obsolete: z.array(z.string()),
      valid_count: z.number().int().nonnegative(),
      validated: z.boolean(),
      not_available: z.boolean().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId } = params as { projectId: string };
      try {
        const bomResult = await ctx.bridge.call('bom.generate', {
          projectId,
          format: 'json',
          groupBy: 'lcsc',
        });
        const entries = bomResult as Array<{
          lcsc?: string;
          reference: string;
          value: string;
          quantity?: number;
        }>;

        if (!Array.isArray(entries)) {
          throw new Error('BOM inventory payload is not an array');
        }
        const totalParts = entries.reduce((count, entry) => count + physicalBomQuantity(entry), 0);
        if (!Number.isSafeInteger(totalParts)) throw new Error('BOM_QUANTITY_INVALID');

        const missing: string[] = [];
        const invalid: string[] = [];
        const obsolete: string[] = [];
        const unverified: string[] = [];
        const lcscClient = ctx.vendors.lcsc;
        let validCount = 0;

        for (const entry of entries) {
          if (!entry.lcsc?.trim()) {
            missing.push(entry.reference);
            continue;
          }

          if (!lcscClient) {
            unverified.push(entry.reference);
            continue;
          }

          try {
            // Keyless lookup only scans limited in-stock snapshots. A missing
            // match or network error cannot prove a supplier part is invalid.
            const detail = await lcscClient.getPartDetail(entry.lcsc);
            if (!matchesLcscPart(detail, entry.lcsc)) {
              unverified.push(entry.reference);
            } else if (detail.discontinued) {
              obsolete.push(entry.reference);
            } else {
              validCount += physicalBomQuantity(entry);
            }
          } catch {
            unverified.push(entry.reference);
          }
        }

        return {
          project_id: projectId,
          total_parts: totalParts,
          missing_lcsc: missing,
          invalid_lcsc: invalid,
          unverified_lcsc: unverified,
          obsolete: obsolete,
          valid_count: validCount,
          validated: totalParts > 0 && validCount === totalParts,
        };
      } catch (err) {
        return {
          project_id: projectId,
          total_parts: 0,
          missing_lcsc: [],
          invalid_lcsc: [],
          unverified_lcsc: [],
          obsolete: [],
          valid_count: 0,
          validated: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });

  registry.register({
    name: 'easyeda_bom_export',
    title: 'Export BOM',
    description:
      'Export BOM to a local artifact file, or return downloadable CSV/JSON data directly to an MCP client in hosted Cloud mode. An inline payload is not automatically saved on the client device.',
    profile: 'core',
    evidence: ['official-docs'],
    risk: 'low',
    confirmWrite: false,
    sideEffect: 'artifact-write',
    group: 'bom',
    version: '1.0.0',
    annotations: {
      readOnlyHint: false,
      destructiveHint: _config.MCP_BRIDGE_BACKEND !== 'remote_relay',
      openWorldHint: false,
    },
    inputSchema: z.object({
      projectId: z.string(),
      format: z.enum(['csv', 'json', 'xlsx']).default('csv'),
      filePath: z
        .string()
        .optional()
        .describe(
          'Local mode only: destination inside ARTIFACT_DIR. Omit for Cloud inline delivery.',
        ),
      delivery: z
        .enum(['file', 'inline'])
        .optional()
        .describe(
          'Cloud defaults to inline CSV/JSON content for the MCP client to save; local mode defaults to file.',
        ),
    }),
    outputSchema: z.object({
      project_id: z.string(),
      format: z.string(),
      file_path: z.string().optional(),
      delivery: z.enum(['file', 'inline']).optional(),
      file_name: z.string().optional(),
      mime_type: z.string().optional(),
      content: z.string().optional(),
      byte_length: z.number().int().nonnegative().optional(),
      error: z.string().optional(),
      exported: z.boolean(),
      entry_count: z.number().int().nonnegative().optional(),
      not_available: z.boolean().optional(),
    }),
    handler: async (ctx: ToolContext, params: unknown) => {
      const { projectId, format, filePath, delivery } = params as {
        projectId: string;
        format: 'csv' | 'json' | 'xlsx';
        filePath?: string;
        delivery?: 'file' | 'inline';
      };
      const isHosted = ctx.config.MCP_BRIDGE_BACKEND === 'remote_relay';
      const targetDelivery = delivery ?? (isHosted ? 'inline' : 'file');
      const rejected = (error: string) => unavailableBomExport(projectId, format, error);
      if (targetDelivery === 'inline') {
        return deliverInlineBom(ctx, projectId, format, filePath);
      }

      if (isHosted) {
        return rejected(
          'Hosted Cloud cannot write files on the MCP server; omit filePath to receive an inline BOM for client download.',
        );
      }
      if (!filePath)
        return rejected(
          'Local file delivery requires filePath inside the configured artifact directory.',
        );
      const resolved = path.resolve(filePath);
      const artifactDir = path.resolve(ctx.config.artifactDir as string);
      const relative = path.relative(artifactDir, resolved);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return {
          project_id: projectId,
          format,
          file_path: filePath,
          exported: false,
          not_available: true,
        };
      }
      const parentDir = path.dirname(resolved);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }
      try {
        const result = await ctx.bridge.call('bom.generate', {
          projectId,
          format,
          exportPath: filePath,
        });
        const entryCount = bomEntryCount(result);
        if (!isNonEmptyFile(resolved)) {
          return {
            project_id: projectId,
            format,
            file_path: filePath,
            exported: false,
            entry_count: entryCount,
            not_available: true,
          };
        }
        return {
          project_id: projectId,
          format,
          file_path: filePath,
          exported: true,
          entry_count: entryCount,
        };
      } catch (err) {
        return {
          project_id: projectId,
          format,
          file_path: filePath,
          exported: false,
          not_available: true,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
  });
}

export { csvBomCell, normalizeBomExportEntries, registerBomCoreTools };
export type { BomExportEntry };
