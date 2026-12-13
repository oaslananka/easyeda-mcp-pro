import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvSchema } from '../../../src/config/env.js';
import { registerPcbOutlineDxfTools } from '../../../src/tools/L1_pcb_outline_dxf.js';
import { ToolRegistry } from '../../../src/tools/registry.js';
import type { ToolContext } from '../../../src/tools/types.js';

type Pairs = Array<[number, string | number]>;

function dxf(entities: Pairs[]): string {
  const pairs: Pairs = [[0, 'SECTION'], [2, 'ENTITIES'], ...entities.flat(), [0, 'ENDSEC']];
  return [...pairs, [0, 'EOF']].map(([code, value]) => `${code}\n${value}`).join('\n');
}

function line(x1: number, y1: number, x2: number, y2: number): Pairs {
  return [
    [0, 'LINE'],
    [8, 'OUTLINE'],
    [10, x1],
    [20, y1],
    [11, x2],
    [21, y2],
  ];
}

function circle(x: number, y: number, radius: number): Pairs {
  return [
    [0, 'CIRCLE'],
    [8, 'HOLES'],
    [10, x],
    [20, y],
    [40, radius],
  ];
}

/** A 50 x 30 mm board whose lower-left corner is at (10, 10), with one 4 mm hole. */
const BOARD = dxf([
  line(10, 10, 60, 10),
  line(60, 10, 60, 40),
  line(60, 40, 10, 40),
  line(10, 40, 10, 10),
  circle(20, 20, 2),
]);
const OPEN_BOARD = dxf([line(0, 0, 50, 0), line(50, 0, 50, 30)]);

describe('DXF board outline tools', () => {
  const artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxf-outline-'));
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dxf-outside-'));
  const registry = new ToolRegistry();
  const call = vi.fn<(method: string, params?: unknown) => Promise<unknown>>();
  const context = {
    profile: 'pro',
    bridge: { connected: true, call },
    config: { ...EnvSchema.parse({ NODE_ENV: 'test' }), artifactDir },
    vendors: { lcsc: null, jlcpcb: null, mouser: null, digikey: null },
  } as unknown as ToolContext;
  registerPcbOutlineDxfTools(registry);
  const preview = registry.get('easyeda_pcb_preview_dxf_outline')!;
  const importer = registry.get('easyeda_pcb_import_dxf_outline')!;
  const input = {
    projectId: 'proj1',
    expectedPcbUuid: 'pcb1',
    dxfPath: 'board.dxf',
    confirmWrite: true,
  };

  fs.writeFileSync(path.join(artifactDir, 'board.dxf'), BOARD);
  fs.writeFileSync(path.join(artifactDir, 'open.dxf'), OPEN_BOARD);
  fs.writeFileSync(path.join(artifactDir, 'notes.txt'), BOARD);
  fs.writeFileSync(path.join(outsideDir, 'board.dxf'), BOARD);
  const boardSha = crypto.createHash('sha256').update(BOARD).digest('hex');

  afterAll(() => {
    fs.rmSync(artifactDir, { recursive: true, force: true });
    fs.rmSync(outsideDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    call.mockReset();
  });

  function scripted(responses: Record<string, Array<unknown | Error>>) {
    responses['system.getStatus'] ??= [{ documentTargetGuard: true, documentProjectGuard: true }];
    responses['pcb.listTracks'] ??= [{ items: [] }];
    call.mockImplementation(async (method: string) => {
      const queue = responses[method];
      if (!queue || queue.length === 0) throw new Error(`unexpected ${method}`);
      const next = queue.shift();
      if (next instanceof Error) throw next;
      if (method === 'board.getDimensions' && next && typeof next === 'object') {
        return {
          targetDocument: { uuid: 'pcb1', name: 'PCB', projectUuid: 'proj1', documentType: 'pcb' },
          ...next,
        };
      }
      return next;
    });
  }

  const created = (id: string) => ({ ok: true, result: { state: { PrimitiveId: id } } });
  const absent = { hasOutline: false };
  const drawn = { hasOutline: true, widthMm: 50.2, heightMm: 30.2 };
  const createCalls = () => call.mock.calls.filter(([method]) => method === 'api.call');

  describe('easyeda_pcb_preview_dxf_outline', () => {
    it('is a read-only pro tool', () => {
      expect(preview.profile).toBe('pro');
      expect(preview.confirmWrite).toBe(false);
      expect(preview.sideEffect).toBe('read-only');
    });

    it('describes the outline, its cutouts and the layers without contacting EasyEDA', async () => {
      const result = await preview.handler(context, { dxfPath: 'board.dxf' });
      expect(preview.outputSchema.safeParse(result).success).toBe(true);
      expect(result).toEqual({
        status: 'ready',
        file_name: 'board.dxf',
        file_sha256: boardSha,
        unit: 'mm',
        unit_source: 'assumed',
        layers: [
          { name: 'HOLES', entity_count: 1, selected: true },
          { name: 'OUTLINE', entity_count: 4, selected: true },
        ],
        skipped_entities: [],
        width_mm: 50,
        height_mm: 30,
        contours: [
          {
            role: 'outline',
            kind: 'path',
            layers: ['OUTLINE'],
            vertex_count: 4,
            arc_count: 0,
            width_mm: 50,
            height_mm: 30,
          },
          {
            role: 'cutout',
            kind: 'circle',
            layers: ['HOLES'],
            vertex_count: 0,
            arc_count: 0,
            width_mm: 4,
            height_mm: 4,
          },
        ],
        issues: [],
        design_changed: false,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it('marks the layers that were left out and converts the requested unit', async () => {
      const result = await preview.handler(context, {
        dxfPath: 'board.dxf',
        layers: ['OUTLINE'],
        unit: 'inch',
      });
      expect(result).toMatchObject({
        status: 'ready',
        unit: 'inch',
        unit_source: 'requested',
        width_mm: 1270,
        layers: [
          { name: 'HOLES', selected: false },
          { name: 'OUTLINE', selected: true },
        ],
      });
      expect((result as { contours: unknown[] }).contours).toHaveLength(1);
    });

    it('reports why a drawing cannot become an outline', async () => {
      const result = await preview.handler(context, { dxfPath: 'open.dxf' });
      expect(result).toMatchObject({
        status: 'blocked',
        file_name: 'open.dxf',
        issues: [{ code: 'open_contour' }],
        design_changed: false,
      });
    });

    it.each([
      ['a path that climbs out of the folder', '../board.dxf'],
      ['an absolute path elsewhere', path.join(outsideDir, 'board.dxf')],
      ['a file that is not a DXF', 'notes.txt'],
      ['a missing file', 'missing.dxf'],
      ['the folder itself', '.'],
    ])('refuses %s', async (_, dxfPath) => {
      expect(await preview.handler(context, { dxfPath })).toMatchObject({
        status: 'file_unavailable',
        design_changed: false,
      });
    });

    it('refuses a link inside the folder that points outside it', async (test) => {
      const link = path.join(artifactDir, 'linked.dxf');
      try {
        fs.symlinkSync(path.join(outsideDir, 'board.dxf'), link);
      } catch {
        test.skip();
        return;
      }
      expect(await preview.handler(context, { dxfPath: 'linked.dxf' })).toMatchObject({
        status: 'file_unavailable',
      });
    });

    it('refuses files above the byte limit before parsing', async () => {
      fs.writeFileSync(path.join(artifactDir, 'large.dxf'), Buffer.alloc(5 * 1024 * 1024 + 1));
      expect(await preview.handler(context, { dxfPath: 'large.dxf' })).toMatchObject({
        status: 'file_unavailable',
      });
    });

    it('refuses a directory with a DXF extension', async () => {
      fs.mkdirSync(path.join(artifactDir, 'folder.dxf'));
      expect(await preview.handler(context, { dxfPath: 'folder.dxf' })).toMatchObject({
        status: 'file_unavailable',
      });
    });

    it('refuses text that is not DXF', async () => {
      fs.writeFileSync(path.join(artifactDir, 'broken.dxf'), 'not a drawing');
      expect(await preview.handler(context, { dxfPath: 'broken.dxf' })).toMatchObject({
        status: 'blocked',
      });
    });

    it('is not available on the hosted relay', async () => {
      const hosted = {
        ...context,
        config: { ...context.config, MCP_BRIDGE_BACKEND: 'remote_relay' },
      } as unknown as ToolContext;
      expect(await preview.handler(hosted, { dxfPath: 'board.dxf' })).toMatchObject({
        status: 'hosted_unsupported',
      });
    });
  });

  describe('easyeda_pcb_import_dxf_outline', () => {
    it('is a confirmed pro write tool that requires the expected PCB', async () => {
      expect(importer.profile).toBe('pro');
      expect(importer.confirmWrite).toBe(true);
      expect(importer.sideEffect).toBe('design-mutation');
      expect(() => importer.inputSchema.parse({ ...input, confirmWrite: false })).toThrow();
      expect(importer.inputSchema.safeParse({ ...input, expectedPcbUuid: undefined }).success).toBe(
        false,
      );
      await expect(
        importer.handler(context, { ...input, expectedPcbUuid: undefined }),
      ).rejects.toThrow();
      expect(call).not.toHaveBeenCalled();
    });

    it('draws the outline first, then each cutout, and verifies the measured size', async () => {
      scripted({
        'board.getDimensions': [absent, drawn],
        'api.call': [created('o1'), created('c1')],
      });
      const result = await importer.handler(context, input);
      expect(importer.outputSchema.safeParse(result).success).toBe(true);
      expect(result).toEqual({
        projectId: 'proj1',
        pcbId: 'pcb1',
        success: true,
        status: 'outline_created',
        file_sha256: boardSha,
        contourCount: 2,
        expectedWidthMm: 50,
        expectedHeightMm: 30,
        measuredWidthMm: 50.2,
        measuredHeightMm: 30.2,
        primitiveIds: ['o1', 'c1'],
      });
      expect(createCalls().map(([, params]) => params)).toEqual([
        {
          expectedPcbUuid: 'pcb1',
          expectedProjectUuid: 'proj1',
          path: 'PCB_PrimitivePolyline.create',
          args: [
            '',
            11,
            {
              $polygon: [
                393.701,
                393.701,
                'L',
                2362.205,
                393.701,
                2362.205,
                1574.803,
                393.701,
                1574.803,
                393.701,
                393.701,
              ],
            },
            10,
            false,
          ],
        },
        {
          expectedPcbUuid: 'pcb1',
          expectedProjectUuid: 'proj1',
          path: 'PCB_PrimitivePolyline.create',
          args: ['', 11, { $polygon: ['CIRCLE', 787.402, 787.402, 78.74] }, 10, false],
        },
      ]);
      expect(call).not.toHaveBeenCalledWith('pcb.deleteComponent', expect.anything());
    });

    it('can put the lower-left corner of the outline at the requested point', async () => {
      scripted({
        'board.getDimensions': [absent, drawn],
        'api.call': [created('o1'), created('c1')],
      });
      await importer.handler(context, { ...input, placement: 'lower_left', xMm: 0, yMm: 0 });
      const [outline, hole] = createCalls().map(
        ([, params]) => (params as { args: [string, number, { $polygon: unknown[] }] }).args[2],
      );
      expect(outline?.$polygon.slice(0, 5)).toEqual([0, 0, 'L', 1968.504, 0]);
      expect(hole?.$polygon).toEqual(['CIRCLE', 393.701, 393.701, 78.74]);
    });

    it('reads the file before EasyEDA and refuses one that changed since the preview', async () => {
      const result = await importer.handler(context, {
        ...input,
        expectedFileSha256: 'a'.repeat(64),
      });
      expect(result).toMatchObject({
        success: false,
        status: 'file_changed',
        file_sha256: boardSha,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it('accepts the previewed file by its checksum', async () => {
      scripted({
        'board.getDimensions': [absent, drawn],
        'api.call': [created('o1'), created('c1')],
      });
      expect(
        await importer.handler(context, { ...input, expectedFileSha256: boardSha }),
      ).toMatchObject({ success: true });
    });

    it.each([
      ['a drawing that cannot become an outline', 'open.dxf', 'blocked'],
      ['a file outside the folder', '../board.dxf', 'file_unavailable'],
    ])('never contacts EasyEDA for %s', async (_, dxfPath, status) => {
      expect(await importer.handler(context, { ...input, dxfPath })).toMatchObject({
        success: false,
        status,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it('refuses when another PCB is focused', async () => {
      scripted({
        'pcb.listTracks': [
          Object.assign(new Error('Refusing pcb.listTracks: expected pcb1'), {
            code: 'TARGET_DOCUMENT_MISMATCH',
          }),
        ],
      });
      expect(await importer.handler(context, input)).toMatchObject({
        success: false,
        status: 'target_mismatch',
      });
      expect(createCalls()).toHaveLength(0);
    });

    it('refuses to add a second outline', async () => {
      scripted({ 'board.getDimensions': [{ hasOutline: true, widthMm: 80, heightMm: 60 }] });
      expect(await importer.handler(context, input)).toMatchObject({
        success: false,
        status: 'outline_exists',
        measuredWidthMm: 80,
      });
      expect(createCalls()).toHaveLength(0);
    });

    it('fails closed when outline absence is not proven', async () => {
      scripted({ 'board.getDimensions': [{ outlineGeometryAvailable: false }] });
      expect(await importer.handler(context, input)).toMatchObject({
        success: false,
        status: 'outline_geometry_unknown',
      });
      expect(createCalls()).toHaveLength(0);
    });

    it('does not claim a rollback when the first create has an unknown outcome', async () => {
      scripted({ 'board.getDimensions': [absent], 'api.call': [{ ok: true, result: {} }] });
      const result = await importer.handler(context, input);
      expect(result).toMatchObject({ success: false, status: 'create_unverified' });
      expect(result).not.toHaveProperty('rolledBack');
      expect(call).not.toHaveBeenCalledWith('pcb.deleteComponent', expect.anything());
    });

    it('reports a focus change at the first create as a refusal', async () => {
      scripted({
        'board.getDimensions': [absent],
        'api.call': [Object.assign(new Error('refused'), { code: 'TARGET_PROJECT_MISMATCH' })],
      });
      expect(await importer.handler(context, input)).toMatchObject({
        success: false,
        status: 'target_mismatch',
      });
    });

    it('removes the outline again when a cutout cannot be created', async () => {
      scripted({
        'board.getDimensions': [absent, absent],
        'api.call': [created('o1'), new Error('native create failed')],
        'pcb.deleteComponent': [{ ok: true }],
      });
      const result = await importer.handler(context, input);
      expect(result).toMatchObject({
        success: false,
        status: 'create_failed_rolled_back',
        rolledBack: true,
        error: 'native create failed',
      });
      expect(result).not.toHaveProperty('primitiveIds');
      expect(call).toHaveBeenCalledWith('pcb.deleteComponent', {
        primitiveIds: ['o1'],
        expectedPcbUuid: 'pcb1',
        expectedProjectUuid: 'proj1',
      });
    });

    it('names what may remain when that rollback cannot be verified', async () => {
      scripted({
        'board.getDimensions': [absent, drawn],
        'api.call': [created('o1'), new Error('native create failed')],
        'pcb.deleteComponent': [{ ok: true }],
      });
      expect(await importer.handler(context, input)).toMatchObject({
        success: false,
        status: 'create_failed_rollback_incomplete',
        rolledBack: false,
        leftoverPrimitiveIds: ['o1'],
      });
    });

    it('rolls back when the measured size is not the size of the drawing', async () => {
      scripted({
        'board.getDimensions': [absent, { hasOutline: true, widthMm: 50, heightMm: 12 }, absent],
        'api.call': [created('o1'), created('c1')],
        'pcb.deleteComponent': [{ ok: true }],
      });
      const result = await importer.handler(context, input);
      expect(result).toMatchObject({
        success: false,
        status: 'readback_mismatch_rolled_back',
        rolledBack: true,
        measuredHeightMm: 12,
        expectedHeightMm: 30,
      });
      expect(result).not.toHaveProperty('primitiveIds');
      expect(call).toHaveBeenCalledWith(
        'pcb.deleteComponent',
        expect.objectContaining({ primitiveIds: ['o1', 'c1'] }),
      );
    });

    it('keeps the created ids when the board cannot be read back', async () => {
      scripted({
        'board.getDimensions': [absent, new Error('bridge timeout')],
        'api.call': [created('o1'), created('c1')],
      });
      expect(await importer.handler(context, input)).toMatchObject({
        success: false,
        status: 'readback_unavailable',
        primitiveIds: ['o1', 'c1'],
        error: 'bridge timeout',
      });
      expect(call).not.toHaveBeenCalledWith('pcb.deleteComponent', expect.anything());
    });
  });
});
