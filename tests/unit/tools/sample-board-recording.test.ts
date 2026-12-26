import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EnvSchema } from '../../../src/config/env.js';
import { registerBomCoreTools } from '../../../src/tools/L1_bom_core.js';
import { registerDrcErcTools } from '../../../src/tools/L1_drc_erc.js';
import { registerPcbRouteReviewTools } from '../../../src/tools/L1_pcb_route_review.js';
import { ToolRegistry } from '../../../src/tools/registry.js';
import { type ToolContext } from '../../../src/tools/types.js';

type Recorded = {
  method: string;
  params: unknown;
  ok: boolean;
  result?: unknown;
  error?: { code?: string; message: string };
};
type Focus = 'schematic' | 'pcb';
type Row = Record<string, unknown>;

const root = new URL('../../../src/cloud/sample-board/', import.meta.url);
const load = (name: string): string => readFileSync(new URL(name, root), 'utf8');
const manifest = JSON.parse(load('manifest.json')) as {
  projectId: string;
  board: { components: number; nets: number };
  plantedFaults: Array<{ id: string }>;
  knownFalseFindings: Array<{ code: string; net: string }>;
};
const projectId = manifest.projectId;

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value).filter(([, item]) => item !== undefined);
  entries.sort(([a], [b]) => a.localeCompare(b));
  return Object.fromEntries(entries.map(([key, item]) => [key, canonical(item)]));
}
const keyOf = (method: string, params: unknown): string =>
  `${method} ${JSON.stringify(canonical(params ?? {}))}`;

function recordings(focus: Focus): Recorded[] {
  return (JSON.parse(load(`${focus}.json`)) as { responses: Recorded[] }).responses;
}

/** Answers only what was recorded; an unknown call fails instead of being guessed. */
function replay(focus: Focus): ToolContext {
  const answers = new Map(
    recordings(focus).map((entry) => [keyOf(entry.method, entry.params), entry]),
  );
  const call = async (method: string, params?: unknown): Promise<unknown> => {
    const entry = answers.get(keyOf(method, params));
    if (!entry) throw new Error(`Not recorded: ${keyOf(method, params)}`);
    if (entry.ok) return structuredClone(entry.result);
    throw Object.assign(new Error(entry.error?.message), { code: entry.error?.code });
  };
  return {
    profile: 'full',
    bridge: { connected: true, call },
    config: { bridgeTimeoutMs: 1000, artifactDir: '.easyeda-mcp-pro/artifacts' },
    vendors: { lcsc: null, jlcpcb: null, mouser: null, digikey: null },
  } as unknown as ToolContext;
}

const registry = new ToolRegistry();
const config = EnvSchema.parse({ NODE_ENV: 'test' });
registerDrcErcTools(registry, config);
registerBomCoreTools(registry, config);
registerPcbRouteReviewTools(registry, config);

async function run(focus: Focus, name: string, args: Row = {}): Promise<Row> {
  const tool = registry.get(name);
  if (!tool) throw new Error(`Unknown tool ${name}`);
  const input = tool.inputSchema.parse({ projectId, ...args });
  return (await tool.handler(replay(focus), input)) as Row;
}
const codes = (issues: unknown): string[] =>
  (issues as Array<{ code: string; message: string }>).map((i) => `${i.code}: ${i.message}`);

describe('sample board recording', () => {
  it('has the six planted faults and no account data', () => {
    expect(manifest.plantedFaults.map((fault) => fault.id)).toEqual([
      'usb-cc2-open',
      'esp32-en-floating',
      'i2c-sda-no-pullup',
      'r7-no-part-number',
      'vbus-narrow-trace',
      'uart-clearance',
    ]);
    const text = load('schematic.json') + load('pcb.json');
    expect(text).not.toMatch(/oaslananka/i);
    const teamIds = [...text.matchAll(/"teamUuid":"([^"]*)"/g)].map((match) => match[1]);
    expect(new Set(teamIds)).toEqual(new Set(['0'.repeat(32)]));
  });

  it('usb-cc2-open: native ERC points at J1 B5', async () => {
    const erc = await run('schematic', 'easyeda_erc_run');
    expect(erc['inferred_floating_pins']).toEqual([
      expect.objectContaining({ designator: 'J1', pinNumber: 'B5' }),
    ]);
  });

  it('esp32-en-floating: semantic ERC warns about EN', async () => {
    const erc = await run('schematic', 'easyeda_semantic_erc_auto');
    expect(erc).toMatchObject({
      inferred_net_count: manifest.board.nets,
      inferred_device_count: manifest.board.components,
    });
    expect(codes(erc['warnings'])).toContainEqual(
      expect.stringMatching(/^NET_FLOATING_INPUT: .*"EN"/),
    );
  });

  it('i2c-sda-no-pullup: semantic ERC names SDA and not SCL, and a declared rule agrees', async () => {
    const erc = await run('schematic', 'easyeda_semantic_erc_auto');
    const pullUps = codes(erc['warnings']).filter((text) => text.startsWith('NET_MISSING_PULL_UP'));
    expect(pullUps).toEqual([expect.stringContaining('"I2C_SDA" connects U2, U3')]);

    const review = async (pin: string): Promise<unknown> =>
      (
        await run('schematic', 'easyeda_semantic_erc_auto', {
          datasheetConstraints: [
            {
              kind: 'required_support',
              function: 'pull',
              componentRef: 'U3',
              pin,
              supportRef: 'R5',
              supportPin: '1',
              reference: {
                partNumber: 'AHT20',
                package: 'SMD-6',
                revision: 'test',
                source: 'placeholder for this test',
                section: 'test',
              },
            },
          ],
        })
      )['datasheet_review'];
    expect(await review('4')).toMatchObject({
      findings: [{ status: 'WARNING', nets: ['I2C_SDA', 'I2C_SCL'] }],
    });
    expect(await review('3')).toMatchObject({ findings: [{ status: 'UNKNOWN' }] });
  });

  it('r7-no-part-number: BOM validation lists only R7', async () => {
    const bom = await run('schematic', 'easyeda_bom_validate');
    expect(bom['missing_lcsc']).toEqual(['R7']);
  });

  it('vbus-narrow-trace: route review reports two thin VBUS segments', async () => {
    const review = await run('pcb', 'easyeda_pcb_route_geometry_review', {
      intent: 'general',
      minWidthMm: 0.25,
      minClearanceMm: 0.1,
    });
    const findings = review['findings'] as Row[];
    const thin = findings.filter((f) => f['rule_id'] === 'TRACE_WIDTH_BELOW_CONTEXT_MINIMUM');
    expect(thin.map((f) => f['net'])).toEqual(['VBUS', 'VBUS']);
  });

  it('uart-clearance: native DRC reports only the planted clearance error', async () => {
    const drc = await run('pcb', 'easyeda_drc_run');
    expect(drc).toMatchObject({ passed: false, error_count: 3 });
    const review = await run('pcb', 'easyeda_pcb_route_geometry_review', {
      intent: 'general',
      minClearanceMm: 0.1,
    });
    const close = (review['findings'] as Row[]).filter(
      (f) => f['rule_id'] === 'TRACE_CLEARANCE_BELOW_CONTEXT_MINIMUM',
    );
    expect(close).toHaveLength(3);
    for (const f of close) expect([f['net'], f['other_net']]).toEqual(['UART_TX', 'UART_RX']);
  });

  it('reports no error for the USB supply, the 3V3 rail and the I2C bus', async () => {
    const erc = await run('schematic', 'easyeda_semantic_erc_auto');
    expect(erc).toMatchObject({ passed: true, errors: [] });
  });

  it('warns only about the planted faults and the known false findings of the manifest', async () => {
    const erc = await run('schematic', 'easyeda_semantic_erc_auto');
    const found = (erc['warnings'] as Row[]).map((w) => `${w['code']} ${w['net_name']}`);
    const known = manifest.knownFalseFindings.map((f) => `${f.code} ${f.net}`);
    const planted = ['NET_FLOATING_INPUT EN', 'NET_MISSING_PULL_UP I2C_SDA'];
    expect(found.sort()).toEqual([...planted, ...known].sort());
  });

  it('matches a declared 3V3 net although normalization reports it as +3V3', async () => {
    const review = async (expectedNet: string): Promise<unknown> =>
      (
        await run('schematic', 'easyeda_semantic_erc_auto', {
          datasheetConstraints: [
            {
              kind: 'pin_voltage',
              componentRef: 'U3',
              pin: '2',
              expectedNet,
              maxVoltageV: 5.5,
              reference: {
                partNumber: 'AHT20',
                package: 'SMD-6',
                revision: 'test',
                source: 'placeholder for this test',
                section: 'test',
              },
            },
          ],
        })
      )['datasheet_review'];
    expect(await review('3V3')).toMatchObject({ findings: [{ status: 'UNKNOWN' }] });
    expect(await review('VBUS')).toMatchObject({ findings: [{ status: 'WARNING' }] });
  });

  it('refuses reads for a document that is not in focus', async () => {
    expect(await run('schematic', 'easyeda_drc_run')).toMatchObject({
      not_available: true,
      passed: null,
    });
    expect(await run('pcb', 'easyeda_semantic_erc_auto')).toMatchObject({ not_available: true });
  });
});
