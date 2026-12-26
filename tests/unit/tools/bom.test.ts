import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ToolRegistry, remoteRiskForTool } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';
import { registerBomCoreTools } from '../../../src/tools/L1_bom_core.js';
import { registerBomSourcingTools } from '../../../src/tools/L1_bom_sourcing.js';
import { EnvSchema } from '../../../src/config/env.js';

describe('BOM Tools Sourcing & Validate', () => {
  let registry: ToolRegistry;
  let context: ToolContext;
  let bridgeCall: any;
  let getPartDetailMock: any;

  beforeEach(() => {
    registry = new ToolRegistry();
    const config = EnvSchema.parse({ NODE_ENV: 'test', JLCSEARCH_ENABLED: 'true' });
    registerBomCoreTools(registry, config);
    registerBomSourcingTools(registry, config);

    bridgeCall = vi.fn();
    getPartDetailMock = vi.fn();

    context = {
      profile: 'core',
      bridge: {
        connected: true,
        call: bridgeCall,
      },
      config: {
        bridgeTimeoutMs: 1000,
        artifactDir: '.easyeda-mcp-pro/artifacts',
      },
      vendors: {
        lcsc: {
          getPartDetail: getPartDetailMock,
        } as any,
        jlcpcb: null,
        mouser: null,
        digikey: null,
      },
    };
  });

  it('easyeda_bom_sourcing should query LCSC client and return correct sourcing data', async () => {
    const tool = registry.get('easyeda_bom_sourcing');
    expect(tool).toBeDefined();

    bridgeCall.mockResolvedValue([
      { reference: 'R1', value: '10k', lcsc: 'C12345', quantity: 1 },
      { reference: 'C1', value: '100nF', lcsc: 'C67890', quantity: 2 },
    ]);

    getPartDetailMock.mockImplementation(async (lcscCode: string) => {
      if (lcscCode === 'C12345') {
        return {
          lcsc: 'C12345',
          stockCount: 1500,
          price: '0.015',
          leadTime: 2,
        };
      }
      return null;
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
      suppliers: ['lcsc'],
    });

    expect(bridgeCall).toHaveBeenCalledWith('bom.generate', {
      projectId: 'proj-123',
      format: 'json',
      groupBy: 'lcsc',
    });

    expect(result).toBeDefined();
    expect(result.project_id).toBe('proj-123');
    expect(result.total_parts).toBe(2);
    expect(result.parts[0]).toMatchObject({
      reference: 'R1',
      value: '10k',
      lcsc: 'C12345',
      sourcing: [
        {
          supplier: 'lcsc',
          tier: 'keyless',
          in_stock: true,
          quantity_available: 1500,
          unit_price: 0.015,
          currency: 'USD',
          lead_time_days: 2,
        },
      ],
    });
    expect(result.parts[1]?.sourcing).toHaveLength(0);
    expect(result.keyless_sourcing_enabled).toBe(true);
  });

  it('easyeda_bom_sourcing surfaces classification metadata from the keyless tier', async () => {
    const tool = registry.get('easyeda_bom_sourcing');

    bridgeCall.mockResolvedValue([{ reference: 'R1', value: '10k', lcsc: 'C12345', quantity: 1 }]);
    getPartDetailMock.mockResolvedValue({
      lcsc: 'C12345',
      stockCount: 1500,
      price: '0.015',
      classification: 'basic',
    });

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(result.parts[0]?.sourcing[0]).toMatchObject({ classification: 'basic' });
  });

  it('easyeda_bom_sourcing skips the keyless tier when KEYLESS_SOURCING_ENABLED is false', async () => {
    const tool = registry.get('easyeda_bom_sourcing');

    bridgeCall.mockResolvedValue([{ reference: 'R1', value: '10k', lcsc: 'C12345', quantity: 1 }]);
    getPartDetailMock.mockResolvedValue({ lcsc: 'C12345', stockCount: 1500 });
    context.config.keylessSourcingEnabled = false;

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(getPartDetailMock).not.toHaveBeenCalled();
    expect(result.parts[0]?.sourcing).toEqual([]);
    expect(result.keyless_sourcing_enabled).toBe(false);
  });

  it('easyeda_bom_validate distinguishes missing, unverified, obsolete and verified parts', async () => {
    const tool = registry.get('easyeda_bom_validate');
    expect(tool).toBeDefined();

    bridgeCall.mockResolvedValue([
      { reference: 'R1', value: '10k' }, // Missing LCSC
      { reference: 'C1', value: '100nF', lcsc: 'C99999' }, // Keyless snapshot unknown
      { reference: 'U1', value: 'MCU', lcsc: 'C55555' }, // Obsolete
      { reference: 'Q1', value: 'MOSFET', lcsc: 'C11111' }, // Valid
    ]);

    getPartDetailMock.mockImplementation(async (lcscCode: string) => {
      if (lcscCode === 'C55555') {
        return { lcsc: 'C55555', discontinued: true };
      }
      if (lcscCode === 'C11111') {
        return { lcsc: 'C11111', discontinued: false, stock: 100 };
      }
      return null; // No match in the keyless in-stock snapshot
    });

    const result = await tool?.handler(context, {
      projectId: 'proj-123',
    });

    expect(result).toBeDefined();
    expect(result.project_id).toBe('proj-123');
    expect(result.total_parts).toBe(4);
    expect(result.missing_lcsc).toContain('R1');
    expect(result.invalid_lcsc).toEqual([]);
    expect(result.unverified_lcsc).toContain('C1');
    expect(result.obsolete).toContain('U1');
    expect(result.valid_count).toBe(1);
    expect(result.validated).toBe(false);
  });

  it('never claims supplier validation when no LCSC client is connected', async () => {
    const tool = registry.get('easyeda_bom_validate');
    context.vendors.lcsc = null;
    bridgeCall.mockResolvedValue([
      { reference: 'U1', value: 'AMP', lcsc: 'C12345' },
      { reference: 'R1', value: '10k' },
    ]);

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(result).toMatchObject({
      validated: false,
      valid_count: 0,
      total_parts: 2,
      unverified_lcsc: ['U1'],
      missing_lcsc: ['R1'],
    });
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('treats missing keyless snapshot matches as unverified, not nonexistent parts', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([{ reference: 'U1', value: 'AMP', lcsc: 'C99999' }]);
    getPartDetailMock.mockResolvedValue(null);
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      validated: false,
      valid_count: 0,
      invalid_lcsc: [],
      unverified_lcsc: ['U1'],
    });
  });

  it('distinguishes supplier timeouts from proof of invalid part numbers', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([{ reference: 'U1', value: 'AMP', lcsc: 'C12345' }]);
    getPartDetailMock.mockRejectedValue(new Error('supplier timeout'));
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      validated: false,
      valid_count: 0,
      invalid_lcsc: [],
      unverified_lcsc: ['U1'],
    });
  });

  it('refuses a supplier result identifying a different LCSC part', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([{ reference: 'U1', value: 'AMP', lcsc: 'C12345' }]);
    getPartDetailMock.mockResolvedValue({ lcsc: 'C99999', discontinued: false });
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      validated: false,
      valid_count: 0,
      unverified_lcsc: ['U1'],
    });
  });

  it('validates only when every supplied LCSC ID is confirmed by the same supplier', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([
      { reference: 'U1', value: 'AMP', lcsc: 'C12345' },
      { reference: 'R1', value: '10k', lcsc: 'C98765' },
    ]);
    getPartDetailMock.mockImplementation(async (code: string) => ({
      lcsc: code,
      discontinued: false,
    }));
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      validated: true,
      total_parts: 2,
      valid_count: 2,
      unverified_lcsc: [],
      invalid_lcsc: [],
      obsolete: [],
    });
    expect(getPartDetailMock).toHaveBeenCalledTimes(2);
    expect(tool?.outputSchema.safeParse(result).success).toBe(true);
  });

  it('counts grouped BOM quantities as physical parts, not group rows', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([
      { reference: 'R1, R2, R3', value: '10k', lcsc: 'C123', quantity: 3 },
      { reference: 'U1', value: 'AMP', lcsc: 'C987', quantity: 1 },
    ]);
    getPartDetailMock.mockImplementation(async (lcsc: string) => ({
      lcsc,
      discontinued: false,
    }));
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({ total_parts: 4, valid_count: 4, validated: true });
    expect(getPartDetailMock).toHaveBeenCalledTimes(2);
  });

  it('never claims a grouped BOM with a missing supplier code is fully validated', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([
      { reference: 'R1, R2', value: '10k', quantity: 2 },
      { reference: 'U1', value: 'AMP', lcsc: 'C987', quantity: 1 },
    ]);
    getPartDetailMock.mockResolvedValue({ lcsc: 'C987', discontinued: false });
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      total_parts: 3,
      valid_count: 1,
      validated: false,
      missing_lcsc: ['R1, R2'],
    });
  });

  it.each([0, -1, 1.5, Number.NaN])(
    'refuses malformed grouped physical quantity %s',
    async (quantity) => {
      const tool = registry.get('easyeda_bom_validate');
      bridgeCall.mockResolvedValue([{ reference: 'R1', value: '10k', lcsc: 'C123', quantity }]);
      const result = await tool?.handler(context, { projectId: 'proj-123' });
      expect(result).toMatchObject({ not_available: true, validated: false, total_parts: 0 });
      expect(getPartDetailMock).not.toHaveBeenCalled();
    },
  );

  it('does not claim supplier verification when every part lacks a supplier code', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([{ reference: 'R1', value: '10k' }]);
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      validated: false,
      missing_lcsc: ['R1'],
      valid_count: 0,
    });
    expect(getPartDetailMock).not.toHaveBeenCalled();
  });

  it('fails closed when the bridge returns a non-list BOM payload', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue({ quantity: 10, message: 'not a BOM list' });
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({
      not_available: true,
      validated: false,
      total_parts: 0,
      valid_count: 0,
    });
    expect(getPartDetailMock).not.toHaveBeenCalled();
  });

  it('does not claim an empty BOM was supplier validated', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockResolvedValue([]);
    const result = await tool?.handler(context, { projectId: 'proj-123' });
    expect(result).toMatchObject({ total_parts: 0, valid_count: 0, validated: false });
    expect(getPartDetailMock).not.toHaveBeenCalled();
  });

  it('easyeda_bom_validate should return not_available when the bridge call fails', async () => {
    const tool = registry.get('easyeda_bom_validate');
    bridgeCall.mockRejectedValue(new Error('bridge offline'));

    const result = await tool?.handler(context, { projectId: 'proj-123' });

    expect(result.validated).toBe(false);
    expect(result.not_available).toBe(true);
    expect(result.error).toBe('bridge offline');
  });

  describe('easyeda_bom_generate', () => {
    it('returns formatted entries on success', async () => {
      const tool = registry.get('easyeda_bom_generate');
      bridgeCall.mockResolvedValue([
        {
          reference: 'R1',
          value: '10k',
          footprint: '0603',
          lcsc: 'C1',
          quantity: 2,
          mpn: 'MPN-0603',
        },
      ]);

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'json',
        groupBy: 'value',
      });

      expect(bridgeCall).toHaveBeenCalledWith('bom.generate', {
        projectId: 'proj-1',
        format: 'json',
        groupBy: 'value',
      });
      expect(result.total_entries).toBe(1);
      expect(result.entries[0]).toMatchObject({
        reference: 'R1',
        value: '10k',
        quantity: 2,
        mpn: 'MPN-0603',
      });
      expect(tool?.outputSchema.safeParse(result).success).toBe(true);
    });

    it('reports conflicting native part identity as an actionable unavailable BOM', async () => {
      const tool = registry.get('easyeda_bom_generate');
      bridgeCall.mockRejectedValue(
        new Error('BOM_IDENTITY_AMBIGUOUS: duplicate designator or mismatched physical unique ID'),
      );
      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'json',
        groupBy: 'value',
      });
      expect(result).toMatchObject({
        not_available: true,
        total_entries: 0,
        error_code: 'BOM_IDENTITY_AMBIGUOUS',
      });
      expect(tool?.outputSchema.safeParse(result).success).toBe(true);
    });

    it.each(['BOM_SCHEMATIC_NOT_FOCUSED', 'BOM_OTHER_SCHEMATIC_OPEN', 'BOM_PAGES_NOT_OPEN'])(
      'passes on the page scope refusal %s with its instruction',
      async (code) => {
        const tool = registry.get('easyeda_bom_generate');
        bridgeCall.mockRejectedValue(new Error(`${code}: open these pages and retry: P2`));
        const result = await tool?.handler(context, {
          projectId: 'proj-1',
          format: 'json',
          groupBy: 'value',
        });
        expect(result).toMatchObject({
          not_available: true,
          total_entries: 0,
          error_code: code,
          error: `${code}: open these pages and retry: P2`,
        });
        expect(tool?.outputSchema.safeParse(result).success).toBe(true);
      },
    );

    it('returns not_available when the bridge call fails', async () => {
      const tool = registry.get('easyeda_bom_generate');
      bridgeCall.mockRejectedValue(new Error('no active project'));

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'json',
        groupBy: 'value',
      });

      expect(result.not_available).toBe(true);
      expect(result.total_entries).toBe(0);
      expect(result.error).toBe('no active project');
    });
  });

  describe('easyeda_bom_export', () => {
    let tmpArtifactDir: string;

    beforeEach(() => {
      tmpArtifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bom-export-'));
      context.config.artifactDir = tmpArtifactDir;
    });

    afterEach(() => {
      fs.rmSync(tmpArtifactDir, { recursive: true, force: true });
    });

    it('classifies BOM artifact delivery as remote export requiring approval', () => {
      const tool = registry.get('easyeda_bom_export');
      expect(tool).toBeDefined();
      expect(tool?.sideEffect).toBe('artifact-write');
      expect(tool && remoteRiskForTool(tool)).toBe('export');
    });

    it('delivers CSV directly to the remote MCP client without hosted disk writes', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      bridgeCall.mockResolvedValue([
        {
          reference: 'R1',
          value: '22kΩ',
          footprint: 'R0603',
          lcsc: 'C31850',
          quantity: 1,
          manufacturer: 'UNI-"ROYAL"',
          mpn: '=1+2',
          unexpected_private_field: 'not disclosed',
        },
      ]);
      const tool = registry.get('easyeda_bom_export');
      const result = await tool?.handler(context, { projectId: 'proj-1', format: 'csv' });

      expect(result).toMatchObject({
        exported: true,
        delivery: 'inline',
        file_name: 'proj-1-bom.csv',
        mime_type: 'text/csv',
        entry_count: 1,
      });
      expect(result.file_path).toBeUndefined();
      expect(result.content).toContain('"22kΩ"');
      expect(result.content).toContain('UNI-""ROYAL');
      expect(result.content).toContain("'=1+2");
      expect(result.content).not.toContain('unexpected_private_field');
      expect(result.byte_length).toBe(Buffer.byteLength(result.content, 'utf8'));
      expect(fs.readdirSync(tmpArtifactDir)).toEqual([]);
      expect(bridgeCall).toHaveBeenCalledWith('bom.generate', {
        projectId: 'proj-1',
        format: 'json',
      });
    });

    it('returns inline JSON with only whitelisted BOM part fields', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      bridgeCall.mockResolvedValue([
        { reference: 'R1', quantity: 1, value: '22k', hidden: 'never-include' },
      ]);
      const tool = registry.get('easyeda_bom_export');
      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'json',
        delivery: 'inline',
      });
      expect(result).toMatchObject({
        exported: true,
        delivery: 'inline',
        file_name: 'proj-1-bom.json',
        mime_type: 'application/json',
      });
      expect(JSON.parse(result.content)).toEqual([
        {
          reference: 'R1',
          quantity: 1,
          value: '22k',
          footprint: '',
          lcsc: '',
          manufacturer: '',
          mpn: '',
        },
      ]);
      expect(result.content).not.toContain('never-include');
    });

    it.each(['=1+2', '+cmd', '-2+5', '@IMPORT', '  =2+2'])(
      'neutralizes spreadsheet formulas in CSV cells: %s',
      async (input) => {
        context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
        bridgeCall.mockResolvedValue([{ reference: 'R1', quantity: 1, value: input }]);
        const result = await registry.get('easyeda_bom_export')?.handler(context, {
          projectId: 'proj-1',
          format: 'csv',
        });
        expect(result.content).toContain("'" + input);
      },
    );

    it('rejects client-machine paths in Cloud rather than writing on the server', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      const tool = registry.get('easyeda_bom_export');
      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath: 'C:/Users/Tester/Downloads/bom.csv',
      });
      expect(result).toMatchObject({ exported: false, not_available: true });
      expect(result.error).toContain('filePath');
      expect(bridgeCall).not.toHaveBeenCalled();
      expect(fs.readdirSync(tmpArtifactDir)).toEqual([]);
    });

    it('refuses hosted filesystem writes and unsupported inline XLSX', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      const tool = registry.get('easyeda_bom_export');
      const file = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        delivery: 'file',
        filePath: path.join(tmpArtifactDir, 'secret.csv'),
      });
      const xlsx = await tool?.handler(context, { projectId: 'proj-1', format: 'xlsx' });
      expect(file).toMatchObject({ exported: false, not_available: true });
      expect(xlsx).toMatchObject({ exported: false, not_available: true });
      expect(xlsx.error).toContain('XLSX');
      expect(bridgeCall).not.toHaveBeenCalled();
      expect(fs.readdirSync(tmpArtifactDir)).toEqual([]);
    });

    it('refuses invalid BOM rows and oversized inline payloads', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      const tool = registry.get('easyeda_bom_export');
      bridgeCall.mockResolvedValueOnce([{ reference: '', quantity: 1 }]);
      const invalid = await tool?.handler(context, { projectId: 'proj-1', format: 'csv' });
      bridgeCall.mockResolvedValueOnce([
        { reference: 'R1', quantity: 1, value: 'A'.repeat(256 * 1024) },
      ]);
      const oversized = await tool?.handler(context, { projectId: 'proj-1', format: 'csv' });
      expect(invalid).toMatchObject({ exported: false, not_available: true });
      expect(oversized).toMatchObject({ exported: false, not_available: true });
      expect(oversized.error).toContain('256 KiB');
    });

    it('supplies a safe empty value when a native BOM field is absent', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      bridgeCall.mockResolvedValue([{ reference: 'R1', quantity: 1 }]);
      const result = await registry.get('easyeda_bom_export')?.handler(context, {
        projectId: 'proj-1',
        format: 'json',
      });
      expect(result.exported).toBe(true);
      expect(JSON.parse(result.content)[0].value).toBe('');
    });

    it('uses a safe fallback filename when an empty project identifier reaches delivery', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      bridgeCall.mockResolvedValue([]);
      const result = await registry.get('easyeda_bom_export')?.handler(context, {
        projectId: '',
        format: 'csv',
      });
      expect(result).toMatchObject({
        exported: true,
        file_name: 'project-bom.csv',
        entry_count: 0,
      });
    });

    it('reports non-Error failures from the native BOM producer without claiming an export', async () => {
      context.config.MCP_BRIDGE_BACKEND = 'remote_relay';
      bridgeCall.mockRejectedValue('native unavailable');
      const result = await registry.get('easyeda_bom_export')?.handler(context, {
        projectId: 'proj-1',
        format: 'json',
      });
      expect(result).toMatchObject({
        exported: false,
        not_available: true,
        error: 'native unavailable',
      });
    });

    it('requires an explicit artifact path for local file delivery', async () => {
      const result = await registry.get('easyeda_bom_export')?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
      });
      expect(result).toMatchObject({
        exported: false,
        not_available: true,
      });
      expect(result.error).toContain('requires filePath');
      expect(bridgeCall).not.toHaveBeenCalled();
    });

    it('exports only when the bridge materializes a non-empty artifact and counts array entries', async () => {
      const tool = registry.get('easyeda_bom_export');
      const filePath = path.join(tmpArtifactDir, 'bom.csv');
      bridgeCall.mockImplementation(async () => {
        fs.writeFileSync(filePath, 'reference,value\nR1,10k\n');
        return [{ reference: 'R1' }, { reference: 'R2' }, { reference: 'R3' }];
      });

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath,
      });

      expect(result.exported).toBe(true);
      expect(result.entry_count).toBe(3);
      expect(fs.statSync(filePath).size).toBeGreaterThan(0);
    });

    it('preserves the legacy entryCount response when the artifact is materialized', async () => {
      const tool = registry.get('easyeda_bom_export');
      const filePath = path.join(tmpArtifactDir, 'legacy.csv');
      bridgeCall.mockImplementation(async () => {
        fs.writeFileSync(filePath, 'reference,value\nR1,10k\n');
        return { entryCount: 4 };
      });

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath,
      });

      expect(result).toMatchObject({
        exported: true,
        entry_count: 4,
      });
    });

    it('does not report success when the bridge resolves without writing the artifact', async () => {
      const tool = registry.get('easyeda_bom_export');
      const filePath = path.join(tmpArtifactDir, 'bom.csv');
      bridgeCall.mockResolvedValue([{ reference: 'R1' }, { reference: 'R2' }]);

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath,
      });

      expect(result).toMatchObject({
        exported: false,
        entry_count: 2,
        not_available: true,
      });
      expect(fs.existsSync(filePath)).toBe(false);
    });

    it('does not report success for an empty artifact', async () => {
      const tool = registry.get('easyeda_bom_export');
      const filePath = path.join(tmpArtifactDir, 'bom.csv');
      bridgeCall.mockImplementation(async () => {
        fs.writeFileSync(filePath, '');
        return [{ reference: 'R1' }];
      });

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath,
      });

      expect(result).toMatchObject({
        exported: false,
        entry_count: 1,
        not_available: true,
      });
    });

    it('creates missing parent directories before exporting', async () => {
      const tool = registry.get('easyeda_bom_export');
      const filePath = path.join(tmpArtifactDir, 'nested', 'dir', 'bom.csv');
      bridgeCall.mockImplementation(async () => {
        fs.writeFileSync(filePath, 'reference,value\nR1,10k\n');
        return [{ reference: 'R1' }];
      });

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath,
      });

      expect(result.exported).toBe(true);
      expect(result.entry_count).toBe(1);
      expect(fs.existsSync(path.dirname(filePath))).toBe(true);
    });

    it('rejects a file path that escapes the artifact directory', async () => {
      const tool = registry.get('easyeda_bom_export');
      const outsidePath = path.join(os.tmpdir(), 'outside-bom.csv');

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath: outsidePath,
      });

      expect(result.exported).toBe(false);
      expect(result.not_available).toBe(true);
      expect(bridgeCall).not.toHaveBeenCalled();
    });

    it('returns not_available when the bridge export call fails', async () => {
      const tool = registry.get('easyeda_bom_export');
      bridgeCall.mockRejectedValue(new Error('export failed'));
      const filePath = path.join(tmpArtifactDir, 'bom.csv');

      const result = await tool?.handler(context, {
        projectId: 'proj-1',
        format: 'csv',
        filePath,
      });

      expect(result.exported).toBe(false);
      expect(result.not_available).toBe(true);
      expect(result.error).toBe('export failed');
    });
  });

  describe('easyeda_bom_sourcing edge cases', () => {
    it('returns an empty parts list when the BOM has no entries', async () => {
      const tool = registry.get('easyeda_bom_sourcing');
      bridgeCall.mockResolvedValue([]);

      const result = await tool?.handler(context, { projectId: 'proj-1' });

      expect(result).toEqual({ project_id: 'proj-1', parts: [], total_parts: 0 });
    });

    it('returns not_available when the bridge call fails', async () => {
      const tool = registry.get('easyeda_bom_sourcing');
      bridgeCall.mockRejectedValue(new Error('bridge offline'));

      const result = await tool?.handler(context, { projectId: 'proj-1' });

      expect(result.not_available).toBe(true);
      expect(result.parts).toEqual([]);
    });
  });

  describe('easyeda_bom_quality_report', () => {
    it('returns an empty report when the BOM has no entries', async () => {
      const tool = registry.get('easyeda_bom_quality_report');
      bridgeCall.mockResolvedValue([]);

      const result = await tool?.handler(context, { projectId: 'proj-1' });

      expect(result.total_entries).toBe(0);
      expect(result.entries).toEqual([]);
      expect(result.has_supplier_errors).toBe(false);
    });

    it('generates a quality report for BOM entries with no vendor clients configured', async () => {
      const tool = registry.get('easyeda_bom_quality_report');
      bridgeCall.mockResolvedValue([
        { reference: 'R1', value: '10k', footprint: '0603', quantity: 1 },
      ]);
      context.vendors = { lcsc: null, jlcpcb: null, mouser: null, digikey: null };

      const result = await tool?.handler(context, { projectId: 'proj-1' });

      expect(result.bom_id).toBe('proj-1');
      expect(result.total_entries).toBe(1);
      expect(result.entries).toHaveLength(1);
      expect(result.entries[0].reference).toBe('R1');
    });

    it('preserves an explicitly observed manufacturer part number through quality review', async () => {
      const tool = registry.get('easyeda_bom_quality_report');
      bridgeCall.mockResolvedValue([
        {
          reference: 'U1',
          value: 'MCU',
          footprint: 'QFN32',
          quantity: 1,
          mpn: 'ACTUAL-QFN32',
          manufacturer: 'ExampleSemi',
        },
        {
          reference: 'U2',
          value: 'MCU',
          footprint: 'QFN32',
          quantity: 1,
          manufacturer: 'ExampleSemi',
        },
      ]);
      context.vendors = { lcsc: null, jlcpcb: null, mouser: null, digikey: null };
      const result = await tool?.handler(context, { projectId: 'proj-1' });
      expect(bridgeCall).toHaveBeenCalledWith('bom.generate', {
        projectId: 'proj-1',
        format: 'json',
        groupBy: 'value',
      });
      expect(result.total_entries).toBe(2);
      expect(result.entries[0]).toMatchObject({ reference: 'U1', mpn: 'ACTUAL-QFN32' });
      expect(result.entries[0].issues.map((i: { type: string }) => i.type)).not.toContain(
        'missing_mpn',
      );
      expect(result.entries[1].issues.map((i: { type: string }) => i.type)).toContain(
        'missing_mpn',
      );
      expect(tool?.outputSchema.safeParse(result).success).toBe(true);
    });

    it('returns not_available when the bridge call fails', async () => {
      const tool = registry.get('easyeda_bom_quality_report');
      bridgeCall.mockRejectedValue(new Error('bridge offline'));

      const result = await tool?.handler(context, { projectId: 'proj-1' });

      expect(result.not_available).toBe(true);
      expect(result.entries).toEqual([]);
      expect(result.error).toBe('bridge offline');
    });
  });
});
