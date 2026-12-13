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

/** Read a single quoted field, allowing doubled quotes and embedded newlines. */
function readQuotedField(source: string, start: number): { field: string; next: number } {
  let field = '';
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source.charAt(i);
    if (ch !== '"') {
      field += ch;
    } else if (source.charAt(i + 1) === '"') {
      field += '"';
      i += 1;
    } else {
      return { field, next: i + 1 };
    }
  }
  throw new Error('Table contains an unterminated quoted field.');
}

function readTableField(source: string, start: number, separator: string) {
  if (source.charAt(start) === '"') {
    const result = readQuotedField(source, start);
    const end = source.charAt(result.next);
    if (end && end !== separator && end !== '\r' && end !== '\n') {
      throw new Error('Unexpected text after a quoted table field.');
    }
    return result;
  }
  let next = start;
  while (next < source.length && ![separator, '\r', '\n'].includes(source.charAt(next))) {
    if (source.charAt(next) === '"') throw new Error('Unexpected quote in a table field.');
    next += 1;
  }
  return { field: source.slice(start, next), next };
}

/** Parse comma- or tab-separated text with quoted fields and embedded newlines. */
export function parseCsv(text: string, separator: ',' | '\t' = ','): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let start = 0;
  while (start <= source.length) {
    const { field, next } = readTableField(source, start, separator);
    row.push(field);
    const end = source.charAt(next);
    if (end === separator) {
      start = next + 1;
      continue;
    }
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    row = [];
    start = next + (end === '\r' && source.charAt(next + 1) === '\n' ? 2 : 1);
  }
  return rows;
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

const REQUIRED_PCB_BOM_COLUMNS = [
  'quantity',
  'comment',
  'designator',
  'footprint',
  'supplierpart',
  'supplier',
];

function nativeBomHeaderValid(header: string[]): boolean {
  return REQUIRED_PCB_BOM_COLUMNS.every((key) => header.filter((h) => h === key).length === 1);
}

function nativeBomRow(header: string[], row: string[]): BomExportEntry | Failure {
  if (row.length !== header.length) return { error: 'PCB BOM row does not match its header.' };
  const cell = (key: string) => (row[header.indexOf(key)] ?? '').trim();
  const designators = splitDesignators(cell('designator'));
  const quantity = Number(cell('quantity'));
  if (
    !/^[1-9][0-9]*$/.test(cell('quantity')) ||
    !Number.isSafeInteger(quantity) ||
    designators.length !== quantity
  ) {
    return { error: 'PCB BOM quantity does not match designators.' };
  }
  const part = cell('supplierpart');
  const lcsc =
    /^LCSC$/i.test(cell('supplier')) && /^C[0-9]+$/i.test(part) ? part.toUpperCase() : '';
  return {
    reference: designators.join(','),
    value: cell('comment') || cell('value'),
    footprint: cell('footprint'),
    lcsc,
    quantity,
    manufacturer: cell('manufacturer'),
    mpn: cell('manufacturerpart'),
  };
}

function readNativeBomRows(rows: string[][]): BomExportEntry[] | Failure {
  const header = rows[0]?.map(headerKey) ?? [];
  if (!nativeBomHeaderValid(header)) {
    return { error: 'PCB BOM lacks the expected unique native columns.' };
  }
  if (rows.length <= 1) return { error: 'BOM has no rows.' };
  if (rows.length > 10001) return { error: 'PCB BOM exceeds the row limit.' };
  const entries: BomExportEntry[] = [];
  for (const row of rows.slice(1)) {
    const entry = nativeBomRow(header, row);
    if (isFailure(entry)) return entry;
    entries.push(entry);
  }
  return entries;
}

/**
 * EasyEDA PCB_ManufactureData.getBomFile(..., 'csv') returns a UTF-16LE TSV
 * (observed in native 4.1.128). Require the known columns; do not guess
 * supplier identity or accept inconsistent quantities.
 */
export function readNativePcbBom(reply: unknown): BomExportEntry[] | Failure {
  const base64 = (reply as { base64?: unknown } | null)?.base64;
  if (typeof base64 !== 'string' || base64.length > Math.ceil((1024 * 1024) / 3) * 4) {
    return { error: 'Bridge returned an empty or invalid PCB BOM file.' };
  }
  const buffer = decodeBinaryReply(reply);
  const text = buffer && buffer.length <= 1024 * 1024 ? decodeText(buffer) : undefined;
  if (!text) return { error: 'Bridge returned an empty or invalid PCB BOM file.' };
  try {
    return readNativeBomRows(parseCsv(text, '\t'));
  } catch {
    return { error: 'PCB BOM contains an invalid quoted field.' };
  }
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
