import { createHash } from 'node:crypto';
import {
  ArtifactType,
  ExportArtifactRole,
  validateExportManifest,
  type ExportManifestEntry,
  type ExportManifestInput,
  type ExportManifestReport,
} from '../export-manifest/index.js';
import { decodeText, zipEntryNames } from './design-file-validation.js';
import { csvBomCell, type BomExportEntry } from './L1_bom_core.js';

/**
 * Pure helpers for `easyeda_export_fabrication_package`: they inspect and reshape export payloads
 * and build the package manifest. Nothing here talks to the bridge or the filesystem.
 */

export const FABRICATION_PACKAGE_TOOL = 'easyeda_export_fabrication_package';
export const GERBER_ARCHIVE_FILE = 'gerbers.zip';
export const BOM_FILE = 'bom.csv';
export const PLACEMENT_FILE = 'cpl.csv';
export const MANIFEST_FILE = 'manifest.json';
/** Every file name this tool may write into a package folder. */
export const PACKAGE_FILES = [GERBER_ARCHIVE_FILE, BOM_FILE, PLACEMENT_FILE, MANIFEST_FILE];

/** Column headers of the JLCPCB assembly BOM template. */
export const JLCPCB_BOM_COLUMNS = ['Comment', 'Designator', 'Footprint', 'JLCPCB Part #'] as const;

/** Columns JLCPCB reads from a placement (CPL) file, keyed by their normalized header. */
const PLACEMENT_COLUMNS: ReadonlyArray<{ label: string; key: string }> = [
  { label: 'Designator', key: 'designator' },
  { label: 'Mid X', key: 'midx' },
  { label: 'Mid Y', key: 'midy' },
  { label: 'Layer', key: 'layer' },
  { label: 'Rotation', key: 'rotation' },
];

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const OUTLINE_ENTRY = /outline|\.gko$|\.gm1$/i;
const DRILL_ENTRY = /drill|\.drl$|\.xln$/i;

export interface Failure {
  error: string;
}

export function isFailure(value: unknown): value is Failure {
  return typeof (value as Failure | null)?.error === 'string';
}

/** Bytes of a bridge `{ base64 }` reply, or undefined when it is missing, empty or malformed. */
export function decodeBinaryReply(reply: unknown): Buffer | undefined {
  const base64 = (reply as { base64?: unknown } | null)?.base64;
  if (typeof base64 !== 'string' || base64.length % 4 !== 0 || !BASE64_PATTERN.test(base64)) {
    return undefined;
  }
  return Buffer.from(base64, 'base64');
}

export interface GerberArchive {
  buffer: Buffer;
  fileCount: number;
  hasBoardOutline: boolean;
  hasDrill: boolean;
}

/**
 * Structural check of the native Gerber archive. Entry names are evidence of what the archive
 * holds, not a review of the layers themselves.
 */
export function inspectGerberArchive(reply: unknown): GerberArchive | Failure {
  const buffer = decodeBinaryReply(reply);
  if (!buffer) return { error: 'Bridge returned an empty or invalid Gerber payload.' };
  const files = zipEntryNames(buffer)?.filter((name) => !name.endsWith('/'));
  if (!files || files.length === 0) {
    return { error: 'Gerber payload is not a readable ZIP archive with at least one file.' };
  }
  return {
    buffer,
    fileCount: files.length,
    hasBoardOutline: files.some((name) => OUTLINE_ENTRY.test(name)),
    hasDrill: files.some((name) => DRILL_ENTRY.test(name)),
  };
}

/** Parse comma-separated text with quoted fields, doubled quotes and embedded newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source.charAt(i);
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source.charAt(i + 1) === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      rows.push([...row, field]);
      row = [];
      field = '';
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error('Placement file contains an unterminated quoted field.');
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

function headerKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const DESIGNATOR_ORDER = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Designators of one BOM row in reading order (R2 before R10), whatever order the editor gave. */
function splitDesignators(cell: string): string[] {
  return cell
    .split(',')
    .map((designator) => designator.trim())
    .filter(Boolean)
    .sort((left, right) => DESIGNATOR_ORDER.compare(left, right));
}

function duplicates(values: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    const key = value.toUpperCase();
    if (seen.has(key)) repeated.add(value);
    seen.add(key);
  }
  return [...repeated];
}

export interface PlacementFile {
  buffer: Buffer;
  componentCount: number;
  designators: string[];
}

/**
 * Check that a normalized placement export is a table JLCPCB can read. The bytes are kept as
 * EasyEDA produced them; a file without the required columns or designators is refused.
 */
export function inspectPlacementFile(reply: unknown): PlacementFile | Failure {
  const buffer = decodeBinaryReply(reply);
  const text = buffer ? decodeText(buffer) : undefined;
  if (!buffer || text === undefined) {
    return { error: 'Bridge returned an empty or invalid pick-and-place payload.' };
  }
  let rows: string[][];
  try {
    rows = parseCsv(text);
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const header = rows.at(0);
  const records = rows.slice(1);
  if (header === undefined || records.length === 0) {
    return { error: 'Pick-and-place file has no component rows.' };
  }
  const keys = header.map(headerKey);
  const columnIndex = (column: string): number => keys.findIndex((key) => key.startsWith(column));
  const missing = PLACEMENT_COLUMNS.filter((column) => columnIndex(column.key) < 0).map(
    (column) => column.label,
  );
  if (missing.length > 0) {
    return { error: `Pick-and-place file lacks required columns: ${missing.join(', ')}.` };
  }
  const designatorIndex = columnIndex('designator');
  const designators = records.map((cells) => (cells.at(designatorIndex) ?? '').trim());
  if (designators.some((designator) => designator === '')) {
    return { error: 'Pick-and-place file has a row without a designator.' };
  }
  const repeated = duplicates(designators);
  if (repeated.length > 0) {
    return { error: `Pick-and-place file repeats designators: ${repeated.join(', ')}.` };
  }
  return { buffer, componentCount: records.length, designators };
}

export interface JlcpcbBom {
  buffer: Buffer;
  rowCount: number;
  designators: string[];
  designatorsWithoutPartNumber: string[];
}

/** Render grouped BOM rows as a JLCPCB assembly BOM. A missing part number is reported, not guessed. */
export function renderJlcpcbBom(entries: BomExportEntry[]): JlcpcbBom | Failure {
  if (entries.length === 0) return { error: 'BOM has no rows.' };
  const designators: string[] = [];
  const designatorsWithoutPartNumber: string[] = [];
  const lines = [JLCPCB_BOM_COLUMNS.map(csvBomCell).join(',')];
  for (const entry of entries) {
    const rowDesignators = splitDesignators(String(entry.reference));
    if (rowDesignators.length === 0) return { error: 'BOM has a row without a designator.' };
    const partNumber = String(entry.lcsc).trim();
    designators.push(...rowDesignators);
    if (!partNumber) designatorsWithoutPartNumber.push(...rowDesignators);
    lines.push(
      [entry.value, rowDesignators.join(','), entry.footprint, partNumber]
        .map(csvBomCell)
        .join(','),
    );
  }
  const repeated = duplicates(designators);
  if (repeated.length > 0) {
    return { error: `BOM repeats designators: ${repeated.join(', ')}.` };
  }
  return {
    buffer: Buffer.from(lines.join('\r\n') + '\r\n', 'utf8'),
    rowCount: entries.length,
    designators,
    designatorsWithoutPartNumber,
  };
}

export function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export interface PackageFile {
  fileName: string;
  buffer: Buffer;
  fileType: ArtifactType;
  purpose: string;
  role?: ExportArtifactRole;
}

export function gerberPackageFile(archive: GerberArchive): PackageFile {
  return {
    fileName: GERBER_ARCHIVE_FILE,
    buffer: archive.buffer,
    fileType: ArtifactType.Gerber,
    purpose: 'Gerber and drill archive as exported by EasyEDA Pro',
  };
}

export function bomPackageFile(bom: JlcpcbBom): PackageFile {
  return {
    fileName: BOM_FILE,
    buffer: bom.buffer,
    fileType: ArtifactType.Bom,
    purpose: 'Assembly BOM in the JLCPCB column layout',
    role: ExportArtifactRole.Bom,
  };
}

export function placementPackageFile(placement: PlacementFile): PackageFile {
  return {
    fileName: PLACEMENT_FILE,
    buffer: placement.buffer,
    fileType: ArtifactType.Pnp,
    purpose: 'Component placement (CPL) file as exported by EasyEDA Pro',
    role: ExportArtifactRole.PickPlace,
  };
}

export interface FabricationManifestInput {
  projectId: string;
  generatedAt: string;
  serverVersion: string;
  easyedaVersion?: string;
  bridgeVersion?: string;
  documentId?: string;
  files: PackageFile[];
  assembly?: { bomDesignators: string[]; placementDesignators: string[] };
}

/** Describe the package with the repository manifest schema and run its handoff checks. */
export function buildFabricationManifest(input: FabricationManifestInput): ExportManifestReport {
  const artifacts: ExportManifestEntry[] = input.files.map((file) => ({
    filename: file.fileName,
    relativePath: file.fileName,
    fileType: file.fileType,
    purpose: file.purpose,
    role: file.role,
    sourceProject: input.projectId,
    generatedByTool: FABRICATION_PACKAGE_TOOL,
    timestamp: input.generatedAt,
    checksum: sha256(file.buffer),
    checksumAlgorithm: 'sha256',
    fileSize: file.buffer.byteLength,
    required: true,
    stale: false,
  }));
  const manifest: ExportManifestInput = {
    version: '1.0.0',
    sourceProjectId: input.projectId,
    generatedAt: input.generatedAt,
    serverVersion: input.serverVersion,
    projectMetadata: {
      projectId: input.projectId,
      easyedaVersion: input.easyedaVersion,
      bridgeVersion: input.bridgeVersion,
      documentId: input.documentId,
    },
    manufacturingPolicy: {
      requiredRoles: input.assembly ? [ExportArtifactRole.Bom, ExportArtifactRole.PickPlace] : [],
      requireChecksums: true,
      requireFileSizes: true,
      requireGenerationMetadata: true,
      requireBomPnpConsistency: Boolean(input.assembly),
    },
    assemblyConsistency: input.assembly
      ? {
          bomDesignators: input.assembly.bomDesignators,
          pnpDesignators: input.assembly.placementDesignators,
        }
      : undefined,
    artifacts,
  };
  return validateExportManifest(manifest);
}
