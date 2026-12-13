import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { createHash } from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ToolRegistry } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';
import { registerFabricationPackageTools } from '../../../src/tools/L1_fabrication_package.js';
import {
  inspectPlacementFile,
  isFailure,
  parseCsv,
  renderJlcpcbBom,
  readNativePcbBom,
} from '../../../src/tools/fabrication-package.js';

const TOOL = 'easyeda_export_fabrication_package';
const PROJECT = 'proj-123';
const PCB = 'pcb-456';
const TARGET = {
  widthMm: 50,
  heightMm: 30,
  hasOutline: true,
  targetDocument: { uuid: PCB, name: 'PCB1', documentType: 'pcb', projectUuid: PROJECT },
};

/** Minimal stored ZIP with the given entry names (structure only). */
function zipWithEntries(names: string[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const name of names) {
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(1, 18);
    local.writeUInt32LE(1, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const localEntry = Buffer.concat([local, nameBuf, Buffer.from('x')]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(1, 20);
    central.writeUInt32LE(1, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, nameBuf]));
    locals.push(localEntry);
    offset += localEntry.length;
  }
  const directory = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(directory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, eocd]);
}

const GERBERS = zipWithEntries([
  'Gerber_TopLayer.GTL',
  'Gerber_BoardOutlineLayer.GKO',
  'Drill_PTH_Through.DRL',
]);

const PLACEMENT_HEADER = 'Designator\tDevice\tFootprint\tMid X\tMid Y\tLayer\tRotation';

/** EasyEDA Pro returns UTF-16LE tab-separated text for a "csv" placement request. */
function nativePlacement(rows: string[], header = PLACEMENT_HEADER): { base64: string } {
  const text = '﻿' + [header, ...rows].join('\r\n') + '\r\n';
  return { base64: Buffer.from(text, 'utf16le').toString('base64') };
}

const PLACEMENT = nativePlacement([
  '"R1"\t"10k"\t"R0603"\t"10mm"\t"5mm"\t"T"\t"0"',
  '"R2"\t"10k"\t"R0603"\t"12mm"\t"5mm"\t"T"\t"90"',
  '"C1"\t"100nF"\t"C0402"\t"3mm"\t"8mm"\t"B"\t"180"',
]);

const BOM = [
  { reference: 'R1, R2', value: '10k', footprint: 'R0603', lcsc: 'C25804', quantity: 2 },
  { reference: 'C1', value: '100nF', footprint: 'C0402', lcsc: 'C1525', quantity: 1 },
];

const PCB_BOM_HEADER =
  'No.\tQuantity\tComment\tDesignator\tFootprint\tValue\tManufacturer Part\tManufacturer\tSupplier Part\tSupplier';

function nativeBomText(rows: string[]): { base64: string } {
  return {
    base64: Buffer.from('\uFEFF' + [PCB_BOM_HEADER, ...rows].join('\n') + '\n', 'utf16le').toString(
      'base64',
    ),
  };
}
function nativeBom(entries: typeof BOM): { base64: string; bomDesignators: string[] } {
  const payload = nativeBomText(
    entries.map((e, i) =>
      [
        String(i + 1),
        String(e.quantity),
        e.value,
        e.reference,
        e.footprint,
        e.value,
        '',
        '',
        e.lcsc,
        'LCSC',
      ]
        .map((c) => '"' + c.replaceAll('"', '""') + '"')
        .join('\t'),
    ),
  );
  return {
    ...payload,
    bomDesignators: entries.flatMap((e) => e.reference.split(',').map((ref) => ref.trim())),
  };
}

function sha256(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

describe('easyeda_export_fabrication_package', () => {
  let registry: ToolRegistry;
  let context: ToolContext;
  let bridgeCall: ReturnType<typeof vi.fn>;
  let artifactDir: string;
  let replies: Record<string, unknown>;

  const run = (input: Record<string, unknown> = {}) =>
    registry.get(TOOL)!.handler(context, {
      projectId: PROJECT,
      expectedPcbUuid: PCB,
      ...input,
    }) as Promise<Record<string, any>>;
  const packageDir = (name = `${PROJECT}-fabrication`) => path.join(artifactDir, name);
  const calledMethods = () => bridgeCall.mock.calls.map(([method]) => method);

  beforeEach(() => {
    registry = new ToolRegistry();
    registerFabricationPackageTools(registry);
    replies = {
      'board.getDimensions': TARGET,
      'board.exportGerbers': { base64: GERBERS.toString('base64'), fileName: 'gerbers.zip' },
      'export.pickPlace': PLACEMENT,
      'pcb.exportBom': nativeBom(BOM),
    };
    bridgeCall = vi.fn(async (method: string) => {
      const reply = replies[method];
      if (reply instanceof Error) throw reply;
      return reply;
    });
    artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fabrication-package-'));
    context = {
      profile: 'pro',
      bridge: {
        connected: true,
        call: bridgeCall,
        easyedaVersion: '4.1.126',
        extensionVersion: '1.25.0',
      },
      config: { bridgeTimeoutMs: 1000, artifactDir },
      vendors: { lcsc: null, jlcpcb: null, mouser: null, digikey: null },
    } as unknown as ToolContext;
  });

  afterEach(() => {
    fs.rmSync(artifactDir, { recursive: true, force: true });
  });

  it('is an artifact export in the pro profile without design-mutation confirmation', () => {
    const tool = registry.get(TOOL)!;
    expect(tool.profile).toBe('pro');
    expect(tool.sideEffect).toBe('artifact-write');
    expect(tool.confirmWrite).toBe(false);
    expect(tool.risk).toBe('medium');
  });

  it('rejects blank project ids and folder names that could leave the artifact directory', () => {
    const schema = registry.get(TOOL)!.inputSchema;
    const base = { projectId: PROJECT, expectedPcbUuid: PCB };
    expect(schema.safeParse({ ...base, projectId: '   ' }).success).toBe(false);
    expect(schema.safeParse({ projectId: PROJECT }).success).toBe(false);
    expect(schema.safeParse({ ...base, expectedPcbUuid: ' ' }).success).toBe(false);
    for (const packageName of ['..', '../out', 'a/b', 'a\\b', 'C:out', '.hidden', 'name.', '']) {
      expect(schema.safeParse({ ...base, packageName }).success, packageName).toBe(false);
    }
    expect(schema.safeParse({ ...base, packageName: 'a'.repeat(65) }).success).toBe(false);
    for (const packageName of ['rev-A_1.0', 'a', 'a'.repeat(64)]) {
      expect(schema.safeParse({ ...base, packageName }).success, packageName).toBe(true);
    }
  });

  it('writes the Gerber archive, JLCPCB BOM, placement file and manifest into one folder', async () => {
    const result = await run();

    expect(result).toMatchObject({
      project_id: PROJECT,
      pcb_uuid: PCB,
      exported: true,
      status: 'exported',
      board: { width_mm: 50, height_mm: 30, has_outline: true },
      package_dir: packageDir(),
      manifest_path: path.join(packageDir(), 'manifest.json'),
      gerbers: { file_count: 3, has_board_outline: true, has_drill: true },
      bom: { row_count: 2, designator_count: 3, designators_without_part_number: [] },
      placement: { component_count: 3 },
      manifest_valid: true,
      issues: [],
      warnings: [],
      manual_review_required: true,
      fabrication_approval: false,
    });
    expect(fs.readdirSync(packageDir()).sort()).toEqual([
      'bom.csv',
      'cpl.csv',
      'gerbers.zip',
      'manifest.json',
    ]);
    expect(fs.readFileSync(path.join(packageDir(), 'gerbers.zip')).equals(GERBERS)).toBe(true);
    expect(fs.readFileSync(path.join(packageDir(), 'bom.csv'), 'utf8')).toBe(
      '"Comment","Designator","Footprint","JLCPCB Part #"\r\n' +
        '"10k","R1,R2","R0603","C25804"\r\n' +
        '"100nF","C1","C0402","C1525"\r\n',
    );
    expect(fs.readFileSync(path.join(packageDir(), 'cpl.csv'), 'utf8')).toBe(
      'Designator,Device,Footprint,Mid X,Mid Y,Layer,Rotation\n' +
        'R1,10k,R0603,10mm,5mm,T,0\n' +
        'R2,10k,R0603,12mm,5mm,T,90\n' +
        'C1,100nF,C0402,3mm,8mm,B,180\n',
    );
    expect(packageOutputParses(result)).toBe(true);
  });

  it('records each written file in the manifest with its size and SHA-256', async () => {
    const result = await run();
    const manifest = JSON.parse(fs.readFileSync(result.manifest_path, 'utf8'));

    expect(manifest).toMatchObject({
      version: '1.0.0',
      sourceProjectId: PROJECT,
      projectMetadata: {
        projectId: PROJECT,
        easyedaVersion: '4.1.126',
        bridgeVersion: '1.25.0',
        documentId: PCB,
      },
      assemblyConsistency: {
        bomDesignators: ['R1', 'R2', 'C1'],
        pnpDesignators: ['R1', 'R2', 'C1'],
      },
    });
    expect(manifest.artifacts).toHaveLength(3);
    for (const artifact of manifest.artifacts) {
      const onDisk = fs.readFileSync(path.join(packageDir(), artifact.filename));
      expect(artifact.checksum, artifact.filename).toBe(sha256(onDisk));
      expect(artifact.fileSize, artifact.filename).toBe(onDisk.byteLength);
      expect(artifact.generatedByTool).toBe(TOOL);
    }
    expect(result.files).toEqual(
      manifest.artifacts.map((artifact: any) => ({
        file_name: artifact.filename,
        byte_length: artifact.fileSize,
        sha256: artifact.checksum,
      })),
    );
  });

  it('verifies the focused PCB and project through the guarded board read before exporting', async () => {
    await run();

    expect(bridgeCall.mock.calls[0]).toEqual([
      'board.getDimensions',
      { projectId: PROJECT, expectedPcbUuid: PCB, expectedProjectUuid: PROJECT },
    ]);
    expect(calledMethods()).toEqual([
      'board.getDimensions',
      'board.exportGerbers',
      'export.pickPlace',
      'pcb.exportBom',
      'board.getDimensions',
    ]);
  });

  it.each([
    {
      label: 'the extension refuses the target',
      reply: Object.assign(new Error('Focused PCB is not the expected document.'), {
        code: 'TARGET_DOCUMENT_MISMATCH',
      }),
    },
    { label: 'the read carries no target evidence', reply: { widthMm: 50, heightMm: 30 } },
    {
      label: 'the evidence names another PCB',
      reply: { ...TARGET, targetDocument: { ...TARGET.targetDocument, uuid: 'pcb-other' } },
    },
    {
      label: 'the evidence names another project',
      reply: { ...TARGET, targetDocument: { ...TARGET.targetDocument, projectUuid: 'proj-other' } },
    },
    {
      label: 'a schematic page is focused',
      reply: { ...TARGET, targetDocument: { ...TARGET.targetDocument, documentType: 'schematic' } },
    },
  ])('exports nothing when $label', async ({ reply }) => {
    replies['board.getDimensions'] = reply;
    const result = await run();

    expect(result).toMatchObject({
      exported: false,
      status: 'target_unverified',
      failed_step: 'target',
    });
    expect(result.error).toBeTruthy();
    expect(calledMethods()).toEqual(['board.getDimensions']);
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('writes nothing when the focused PCB can no longer be verified after the exports', async () => {
    let targetReads = 0;
    bridgeCall.mockImplementation(async (method: string) => {
      if (method !== 'board.getDimensions') return replies[method];
      targetReads += 1;
      if (targetReads > 1) throw new Error('TARGET_CONTEXT_CHANGED');
      return TARGET;
    });
    const result = await run();

    expect(result).toMatchObject({
      exported: false,
      status: 'target_unverified',
      failed_step: 'target',
    });
    expect(result.error).toMatch(/after the exports: TARGET_CONTEXT_CHANGED/);
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('warns when the focused PCB reports no board outline', async () => {
    replies['board.getDimensions'] = { ...TARGET, widthMm: 0, heightMm: 0, hasOutline: false };
    const result = await run({ includeAssembly: false });

    expect(result).toMatchObject({ exported: true, board: { has_outline: false } });
    expect(result.warnings).toEqual(['The focused PCB reports no board outline.']);
  });

  it('exports only the Gerber archive for a bare-board package', async () => {
    const result = await run({ includeAssembly: false, packageName: 'bare' });

    expect(result).toMatchObject({ exported: true, status: 'exported', manifest_valid: true });
    expect(result.bom).toBeUndefined();
    expect(result.placement).toBeUndefined();
    expect(calledMethods()).toEqual([
      'board.getDimensions',
      'board.exportGerbers',
      'board.getDimensions',
    ]);
    expect(fs.readdirSync(packageDir('bare')).sort()).toEqual(['gerbers.zip', 'manifest.json']);
  });

  it.each([
    { label: 'no payload', reply: {} },
    { label: 'malformed base64', reply: { base64: 'not base64!' } },
    { label: 'base64 of a broken length', reply: { base64: 'UEsDB' } },
    { label: 'base64 with padding in the middle', reply: { base64: 'UE=DBBQA' } },
    { label: 'base64 with too much padding', reply: { base64: 'U===' } },
    { label: 'a non-archive', reply: { base64: Buffer.from('G04 plain*').toString('base64') } },
  ])('refuses $label as the Gerber archive and stops before later exports', async ({ reply }) => {
    replies['board.exportGerbers'] = reply;
    const result = await run();

    expect(result).toMatchObject({
      exported: false,
      status: 'export_failed',
      failed_step: 'gerbers',
    });
    expect(result.error).toMatch(/Gerber/);
    expect(calledMethods()).toEqual(['board.getDimensions', 'board.exportGerbers']);
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('refuses a placement file without the columns an assembly order needs', async () => {
    replies['export.pickPlace'] = nativePlacement(['"R1"\t"10k"'], 'Designator\tDevice');
    const result = await run();

    expect(result).toMatchObject({
      exported: false,
      status: 'export_failed',
      failed_step: 'pick_place',
      error: 'Pick-and-place file lacks required columns: Mid X, Mid Y, Layer, Rotation.',
    });
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('refuses a placement file with only a header row', async () => {
    replies['export.pickPlace'] = nativePlacement([]);
    const result = await run();

    expect(result).toMatchObject({ exported: false, failed_step: 'pick_place' });
    expect(result.error).toMatch(/no component rows/);
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('names the BOM step when the bridge cannot read the BOM and writes nothing', async () => {
    replies['pcb.exportBom'] = new Error('CONTEXT_UNAVAILABLE: no PCB document');
    const result = await run();

    expect(result).toMatchObject({
      exported: false,
      status: 'export_failed',
      failed_step: 'bom',
      error: 'CONTEXT_UNAVAILABLE: no PCB document',
    });
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it.each([
    { label: 'an empty BOM', reply: nativeBom([]), error: /no rows/ },
    {
      label: 'rows of the wrong shape',
      reply: nativeBomText(['1\t2\t10k']),
      error: /row does not match/,
    },
    { label: 'a non-file reply', reply: { entryCount: 2 }, error: /invalid PCB BOM/ },
  ])('refuses $label', async ({ reply, error }) => {
    replies['pcb.exportBom'] = reply;
    const result = await run();

    expect(result).toMatchObject({ exported: false, failed_step: 'bom' });
    expect(result.error).toMatch(error);
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('rejects a BOM file inconsistent with verified native membership', async () => {
    replies['pcb.exportBom'] = { ...nativeBom(BOM), bomDesignators: ['R1'] };
    expect(await run()).toMatchObject({
      exported: false,
      failed_step: 'bom',
      error: expect.stringMatching(/membership/),
    });
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('blocks a package whose placed designators are missing from the BOM', async () => {
    replies['pcb.exportBom'] = nativeBom([BOM[0]]);
    const result = await run();

    expect(result).toMatchObject({
      exported: false,
      status: 'blocked_by_manifest',
      manifest_valid: false,
    });
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BOM_PNP_MISMATCH',
          severity: 'error',
          message: expect.stringContaining('C1'),
        }),
      ]),
    );
    expect(result.package_dir).toBeUndefined();
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  it('writes the same mismatch in warn mode and reports it as an unresolved issue', async () => {
    replies['pcb.exportBom'] = nativeBom([BOM[0]]);
    const result = await run({ consistencyMode: 'warn' });

    expect(result).toMatchObject({
      exported: true,
      status: 'exported_with_issues',
      manifest_valid: false,
    });
    expect(result.issues.some((issue: any) => issue.code === 'BOM_PNP_MISMATCH')).toBe(true);
    expect(fs.existsSync(path.join(packageDir(), 'manifest.json'))).toBe(true);
  });

  it('reports BOM rows without a part number instead of inventing one', async () => {
    replies['pcb.exportBom'] = nativeBom([{ ...BOM[0], lcsc: '  ' }, BOM[1]]);
    const result = await run();

    expect(result).toMatchObject({ exported: true, status: 'exported' });
    expect(result.bom.designators_without_part_number).toEqual(['R1', 'R2']);
    expect(result.warnings).toEqual(['2 designators in bom.csv have no JLCPCB part number.']);
    expect(fs.readFileSync(path.join(packageDir(), 'bom.csv'), 'utf8')).toContain(
      '"10k","R1,R2","R0603",""',
    );
  });

  it('warns when no archive entry is named like an outline or drill file', async () => {
    replies['board.exportGerbers'] = {
      base64: zipWithEntries(['Gerber_TopLayer.GTL']).toString('base64'),
    };
    const result = await run({ includeAssembly: false });

    expect(result).toMatchObject({
      exported: true,
      gerbers: { file_count: 1, has_board_outline: false, has_drill: false },
    });
    expect(result.warnings).toHaveLength(2);
  });

  it('neutralizes spreadsheet formulas in BOM cells', async () => {
    replies['pcb.exportBom'] = nativeBom([{ ...BOM[0], value: '=HYPERLINK("x")' }, BOM[1]]);
    await run();

    expect(fs.readFileSync(path.join(packageDir(), 'bom.csv'), 'utf8')).toContain(
      '"\'=HYPERLINK(""x"")","R1,R2"',
    );
  });

  it('replaces its own stale files on re-export and leaves other files alone', async () => {
    await run();
    fs.writeFileSync(path.join(packageDir(), 'notes.txt'), 'keep me');

    const result = await run({ includeAssembly: false });

    expect(result).toMatchObject({ exported: true });
    expect(fs.readdirSync(packageDir()).sort()).toEqual([
      'gerbers.zip',
      'manifest.json',
      'notes.txt',
    ]);
    const manifest = JSON.parse(fs.readFileSync(result.manifest_path, 'utf8'));
    expect(manifest.artifacts).toHaveLength(1);
  });

  it('leaves an earlier complete package untouched when a later export fails', async () => {
    const first = await run();
    const before = fs.readFileSync(first.manifest_path, 'utf8');
    replies['export.pickPlace'] = new Error('bridge timeout');

    const second = await run();

    expect(second).toMatchObject({ exported: false, failed_step: 'pick_place' });
    expect(fs.readFileSync(first.manifest_path, 'utf8')).toBe(before);
    expect(fs.readdirSync(packageDir())).toHaveLength(4);
  });

  it('reports a write failure when the folder cannot be created', async () => {
    fs.writeFileSync(packageDir('taken'), 'a file, not a folder');
    const result = await run({ packageName: 'taken' });

    expect(result).toMatchObject({ exported: false, status: 'write_failed' });
    expect(result.error).toBeTruthy();
    expect(result.package_dir).toBeUndefined();
  });

  it('refuses hosted Cloud mode before calling the bridge', async () => {
    (context.config as Record<string, unknown>).MCP_BRIDGE_BACKEND = 'remote_relay';
    const result = await run();

    expect(result).toMatchObject({ exported: false, status: 'hosted_unsupported' });
    expect(bridgeCall).not.toHaveBeenCalled();
    expect(fs.readdirSync(artifactDir)).toEqual([]);
  });

  function packageOutputParses(result: unknown): boolean {
    return registry.get(TOOL)!.outputSchema.safeParse(result).success;
  }
});

describe('fabrication package helpers', () => {
  const placementReply = (csv: string) => ({ base64: Buffer.from(csv, 'utf8').toString('base64') });

  it('parses quoted commas, doubled quotes and embedded newlines', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n"line1\nline2",z\n\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['line1\nline2', 'z'],
    ]);
  });

  it('rejects an unterminated quoted field', () => {
    expect(() => parseCsv('a,b\n"open,c')).toThrow(/unterminated quoted field/);
  });

  it('rejects malformed quote transitions rather than silently merging cells', () => {
    expect(() => parseCsv('a,b\n"x"extra,y')).toThrow(/Unexpected text/);
    expect(() => parseCsv('a,b\nx"y,z')).toThrow(/Unexpected quote/);
  });

  it('accepts placement headers that carry a unit suffix', () => {
    const result = inspectPlacementFile(
      placementReply('Designator,Mid X(mm),Mid Y(mm),Layer,Rotation\nU1,1,2,T,0\n'),
    );
    expect(result).toMatchObject({ componentCount: 1, designators: ['U1'] });
  });

  it.each([
    {
      label: 'a row without a designator',
      csv: 'Designator,Mid X,Mid Y,Layer,Rotation\n,1,2,T,0\n',
      error: /without a designator/,
    },
    {
      label: 'a repeated designator',
      csv: 'Designator,Mid X,Mid Y,Layer,Rotation\nR1,1,2,T,0\nr1,3,4,T,0\n',
      error: /repeats designators: r1/,
    },
  ])('refuses a placement file with $label', ({ csv, error }) => {
    expect(inspectPlacementFile(placementReply(csv))).toEqual({
      error: expect.stringMatching(error),
    });
  });

  it('refuses binary data as a placement file', () => {
    expect(
      inspectPlacementFile({ base64: Buffer.from([0x00, 0x01, 0x02, 0x03]).toString('base64') }),
    ).toEqual({ error: 'Bridge returned an empty or invalid pick-and-place payload.' });
  });

  it('refuses a BOM that lists the same designator in two rows', () => {
    const row = {
      value: '10k',
      footprint: 'R0603',
      lcsc: 'C1',
      quantity: 1,
      manufacturer: '',
      mpn: '',
    };
    expect(
      renderJlcpcbBom([
        { ...row, reference: 'R1, R2' },
        { ...row, reference: 'R2' },
      ]),
    ).toEqual({ error: 'BOM repeats designators: R2.' });
  });

  it('writes the designators of a row in reading order', () => {
    const bom = renderJlcpcbBom([
      {
        reference: 'R10, R2,D3,R1',
        value: '10k',
        footprint: 'R0603',
        lcsc: 'C1',
        quantity: 4,
        manufacturer: '',
        mpn: '',
      },
    ]);
    if (isFailure(bom)) throw new Error(bom.error);
    expect(bom.designators).toEqual(['D3', 'R1', 'R2', 'R10']);
    expect(bom.buffer.toString('utf8')).toContain('"10k","D3,R1,R2,R10","R0603","C1"');
  });
});

describe('native PCB BOM', () => {
  it('reads the live 4.1.128 UTF-16LE TSV shape and never invents missing part numbers', () => {
    const result = readNativePcbBom(nativeBomText(['1\t2\tR0603\tR1,R2\tR0603\t\t\t\t\t']));
    expect(result).toEqual([
      {
        reference: 'R1,R2',
        value: 'R0603',
        footprint: 'R0603',
        lcsc: '',
        quantity: 2,
        manufacturer: '',
        mpn: '',
      },
    ]);
  });
  it('rejects mismatched native quantities', () => {
    expect(readNativePcbBom(nativeBomText(['1\t3\tR0603\tR1,R2\tR0603\t\t\t\t\t']))).toMatchObject({
      error: expect.stringMatching(/quantity/),
    });
  });
  it('does not mislabel another supplier part as LCSC', () => {
    const result = readNativePcbBom(nativeBomText(['1\t1\t10k\tR1\tR0603\t10k\t\t\tC123\tOther']));
    expect(result).toEqual([expect.objectContaining({ lcsc: '' })]);
  });
});
