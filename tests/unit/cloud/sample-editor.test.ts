import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';
import { HostedSampleBoardStore, SampleEditor } from '../../../src/cloud/sample-editor.js';
import { SAMPLE_FINDINGS, SAMPLE_REPORT_HTML } from '../../../src/cloud/sample-report.js';
import {
  createHostedToolObserver,
  createHostedUsageAuditLog,
  HostedUsageStore,
} from '../../../src/cloud/usage.js';
import { EnvSchema } from '../../../src/config/env.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import { SAMPLE_BOARD_NOTICE } from '../../../src/remote/sample-board.js';
import type { RemoteIdentity } from '../../../src/remote/scope.js';
import { registerBuiltinTools } from '../../../src/tools/register.js';
import { handleRegisteredToolCall, ToolRegistry } from '../../../src/tools/registry.js';
import type { ToolContext } from '../../../src/tools/types.js';

type Row = Record<string, unknown>;

const PROJECT = '5a3b1e0c4d2f4b6a8c7d9e0f1a2b3c4d';
const PCB = '75f1e98406a282a6';
const SCHEMATIC = '249a08d732cb4af0';
const ALL_SCOPES = ['easyeda.read', 'easyeda.write', 'easyeda.export', 'easyeda.project_admin'];
const reader = (userId: string): RemoteIdentity => ({ userId, scopes: ['easyeda.read'] });

const config = EnvSchema.parse({ NODE_ENV: 'test' });
const registry = new ToolRegistry();
registry.setProfile('core');
registerBuiltinTools(registry, config);

const databases: DatabaseSync[] = [];
afterEach(() => {
  for (const database of databases.splice(0)) database.close();
});

function cloud() {
  const database = new DatabaseSync(':memory:');
  databases.push(database);
  const usage = new HostedUsageStore(database);
  const devices = new HostedDeviceResumeStore(database);
  const sampleBoard = new SampleEditor(new HostedSampleBoardStore(database));
  const gateway = new RemoteGateway({
    sampleBoard,
    resumeStore: devices,
    audit: createHostedUsageAuditLog(usage),
  });
  gateway.requireExplicitProjectSelection();
  const context = {
    profile: 'core',
    registry,
    bridge: {
      connected: false,
      call: async () => {
        throw new Error('The local bridge must stay unused.');
      },
    },
    config: { ...config, MCP_BRIDGE_BACKEND: 'remote_relay' },
    vendors: { lcsc: null, jlcpcb: null, mouser: null, digikey: null },
    remote: { gateway },
  } as unknown as ToolContext;

  const run = async (name: string, args: Row = {}, scopes = ['easyeda.read'], userId = 'owner') => {
    const tool = registry.get(name);
    if (!tool) throw new Error(`Unknown tool ${name}`);
    const authInfo = { token: 'test', clientId: 'client', scopes, extra: { sub: userId } };
    const response = (await handleRegisteredToolCall(tool, context, args, { authInfo })) as {
      isError?: boolean;
      structuredContent?: Row;
      content: Array<{ type: string; text?: string }>;
    };
    return {
      failed: response.isError === true,
      data: response.structuredContent ?? {},
      text: response.content.map((item) => item.text ?? '').join('\n'),
      labelled: response.content.some((item) => item.text === SAMPLE_BOARD_NOTICE),
    };
  };
  return { database, usage, devices, gateway, sampleBoard, run };
}

function trial() {
  const setup = cloud();
  setup.gateway.chooseSampleBoard(reader('owner'), true);
  return setup;
}

/** An editor that answers every call with its own marker. */
function linkEditor(gateway: RemoteGateway, userId = 'owner') {
  const dispatch = vi.fn(async (request: Row) => ({
    protocolVersion: request.protocolVersion,
    type: 'tool_response',
    messageId: 'reply',
    requestMessageId: request.messageId,
    sessionId: request.sessionId,
    timestamp: new Date().toISOString(),
    ok: true,
    result: { total: 0, items: [], own: true },
    durationMs: 1,
  }));
  const session = gateway.registerExtension({
    connectionId: `editor-${userId}`,
    mode: 'self_hosted',
    extensionVersion: '1.0.0',
    activeProject: { projectId: 'own-project', documentId: 'own-pcb', documentType: 'pcb' },
    pairingCode: gateway.createPairingCode({ identity: reader(userId) }),
    dispatch: dispatch as never,
  });
  const own = { projectId: 'own-project', documentId: 'own-pcb' };
  return {
    dispatch,
    session,
    select: () => gateway.selectPairedProject(reader(userId), session.sessionId, own),
  };
}

describe('project used when a client names none', () => {
  it('is the selected design, or the sample board while that is chosen', () => {
    const { gateway } = cloud();
    const open = (identity = reader('owner')) =>
      gateway.openProject({ identity, toolName: 'easyeda_board_dimensions' });

    expect(open()).toMatchObject({ ok: false });
    const editor = linkEditor(gateway);
    expect(open()).toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });
    expect(editor.select()).toBe(true);
    expect(open()).toEqual({ ok: true, projectId: 'own-project' });
    expect(open(reader('stranger'))).toMatchObject({ ok: false });
    expect(open({ userId: 'owner', scopes: [] })).toMatchObject({ code: 'SCOPE_MISSING' });

    gateway.chooseSampleBoard(reader('owner'), true);
    expect(open()).toEqual({ ok: true, projectId: PROJECT });
  });
});

describe('sample board: what a new account sees with Read access only', () => {
  it('finds all six planted faults', async () => {
    const { run } = trial();
    const projectId = PROJECT;
    const erc = await run('easyeda_erc_run', { projectId });
    expect(erc.data.inferred_floating_pins).toEqual([
      expect.objectContaining({ designator: 'J1', pinNumber: 'B5' }),
    ]);
    const semantic = await run('easyeda_semantic_erc_auto', { projectId });
    expect(semantic.data.warnings).toEqual([
      expect.objectContaining({ code: 'NET_FLOATING_INPUT', net_name: 'EN' }),
      expect.objectContaining({ code: 'NET_MISSING_PULL_UP', net_name: 'I2C_SDA' }),
    ]);
    const bom = await run('easyeda_bom_validate', { projectId });
    expect(bom.data.missing_lcsc).toEqual(['R7']);
    const drc = await run('easyeda_drc_run', { projectId });
    expect(drc.data).toMatchObject({ error_count: 3, passed: false });
    const routes = await run('easyeda_pcb_route_geometry_review', { projectId, minWidthMm: 0.25 });
    expect(routes.data.findings).toContainEqual(
      expect.objectContaining({ rule_id: 'TRACE_WIDTH_BELOW_CONTEXT_MINIMUM', net: 'VBUS' }),
    );
    for (const result of [erc, semantic, bom, drc, routes]) {
      expect(result).toMatchObject({ failed: false, labelled: true });
    }
  });

  it('can be explored from the project list without knowing any ID', async () => {
    const { run } = trial();
    const list = await run('easyeda_project_list');
    expect(list.data).toMatchObject({
      activeProjectId: PROJECT,
      activeProjectDocuments: [
        { documentId: SCHEMATIC, type: 'schematic' },
        { documentId: PCB, type: 'pcb' },
      ],
    });
    expect((await run('easyeda_health_check')).data.bridge_connected).toBe(true);
  });

  it('cuts any page from the recorded lists', async () => {
    const { run } = trial();
    const names = async (args: Row) =>
      (
        (await run('easyeda_schematic_components', { projectId: PROJECT, ...args })).data
          .components as Row[]
      ).map((component) => component.reference);
    const all = await names({ limit: 200, offset: 0 });
    expect(all).toHaveLength(22);
    expect(await names({ limit: 5, offset: 2 })).toEqual(all.slice(2, 7));
    const wires = await run('easyeda_schematic_wires', {
      projectId: PROJECT,
      limit: 50,
      offset: 60,
    });
    expect(wires.data).toMatchObject({ total: 76 });
    expect(wires.data.wires).toHaveLength(16);
  });

  it('switches the captured document per account', async () => {
    const { gateway, sampleBoard, run } = trial();
    gateway.chooseSampleBoard(reader('other'), true);
    const bytes = (userId: string) => {
      const response = sampleBoard.respond(userId, 'canvas.capture', {});
      return response.ok ? (response.result as Row).byteLength : undefined;
    };
    const schematic = bytes('owner');
    await run('easyeda_document_activate', { projectId: PROJECT, documentId: PCB });
    expect(bytes('owner')).not.toBe(schematic);
    expect(bytes('other')).toBe(schematic);
    await run('easyeda_document_activate', { projectId: PROJECT, documentId: SCHEMATIC });
    expect(bytes('owner')).toBe(schematic);
    const unknown = await run('easyeda_document_activate', {
      projectId: PROJECT,
      documentId: 'another-document',
    });
    expect(unknown.data.success).toBe(false);
    expect(bytes('owner')).toBe(schematic);
  });

  it('refuses data it does not have instead of inventing it', async () => {
    const { run, sampleBoard } = trial();
    const net = await run('easyeda_schematic_net_detail', { projectId: PROJECT, netName: 'NOPE' });
    expect(net.text).toContain('has no data for schematic.getNetDetail');
    expect(sampleBoard.respond('owner', 'api.execute', { code: '1' }).ok).toBe(false);
    for (const pinned of [
      { expectedPcbUuid: 'another-pcb' },
      { expectedPcbUuid: PCB, expectedProjectUuid: 'another-project' },
      { expectedSchematicPageUuid: 'another-page' },
      // A PCB list has no answer for the schematic page.
      { expectedSchematicPageUuid: SCHEMATIC },
    ]) {
      expect(sampleBoard.respond('owner', 'pcb.listVias', pinned).ok).toBe(false);
    }
    expect(
      sampleBoard.respond('owner', 'schematic.getSheetInfo', {
        expectedSchematicPageUuid: SCHEMATIC,
      }),
    ).toMatchObject({
      ok: true,
      result: { targetDocument: { uuid: SCHEMATIC, documentType: 'schematic' } },
    });
    expect(
      sampleBoard.respond('owner', 'pcb.listVias', {
        expectedPcbUuid: PCB,
        expectedProjectUuid: PROJECT,
      }),
    ).toMatchObject({
      ok: true,
      result: { targetDocument: { uuid: PCB, documentType: 'pcb', projectUuid: PROJECT } },
    });
  });

  it('never hands out its own copy of the recording', () => {
    const { sampleBoard } = trial();
    const read = () => {
      const response = sampleBoard.respond('owner', 'pcb.listVias', { limit: 1 });
      return response.ok ? (response.result as { items: Row[] }).items : [];
    };
    const [first] = read();
    if (first) first.net = 'CHANGED';
    expect(read()[0]?.net).toBe('I2C_SDA');
  });
});

describe('sample board: public report', () => {
  it('lists exactly the planted faults with the tool that finds them', () => {
    const manifest = JSON.parse(readFileSync('src/cloud/sample-board/manifest.json', 'utf8')) as {
      plantedFaults: Array<{ id: string; tool: string }>;
    };
    const pairs = (items: ReadonlyArray<{ id: string; tool: string }>) =>
      items.map(({ id, tool }) => `${id} ${tool}`).sort();
    expect(pairs(SAMPLE_FINDINGS)).toEqual(pairs(manifest.plantedFaults));
    for (const { title } of SAMPLE_FINDINGS) expect(SAMPLE_REPORT_HTML).toContain(title);
  });
});

describe('sample board: rules that protect the user', () => {
  it('is never used without an explicit choice', async () => {
    const { run } = cloud();
    const result = await run('easyeda_pcb_vias', { projectId: PROJECT });
    expect(result).toMatchObject({ failed: true, labelled: false });
    expect(result.text).toContain('SESSION_UNPAIRED');
    expect(result.text).toContain('choose the sample board');
  });

  it('does not replace an editor that went offline', async () => {
    const { devices, run } = cloud();
    devices.issue('owner', 'sess_offline', '1.33.0');
    const result = await run('easyeda_pcb_vias', { projectId: PROJECT });
    expect(result).toMatchObject({ failed: true, labelled: false });
    expect(result.text).toContain('SESSION_DISCONNECTED');
  });

  it('belongs to one account', async () => {
    const { run } = trial();
    const other = await run('easyeda_pcb_vias', { projectId: PROJECT }, ['easyeda.read'], 'other');
    expect(other.text).toContain('SESSION_UNPAIRED');
  });

  it.each([
    ['easyeda_project_save', { projectId: PROJECT, confirmWrite: true }],
    ['easyeda_export_gerbers', { projectId: PROJECT, confirmWrite: true }],
    ['easyeda_project_close', { projectId: PROJECT, confirmWrite: true }],
  ])('refuses %s even with every permission', async (name, args) => {
    const { sampleBoard, run } = trial();
    const respond = vi.spyOn(sampleBoard, 'respond');
    const result = await run(name, args, ALL_SCOPES);
    expect(result).toMatchObject({ failed: true, labelled: true });
    expect(result.text).toContain('SAMPLE_BOARD_READ_ONLY');
    expect(respond).not.toHaveBeenCalled();
  });

  it('still needs a signed-in client with Read access', async () => {
    const { gateway, run } = trial();
    expect((await run('easyeda_pcb_vias', { projectId: PROJECT }, [])).text).toContain(
      'SCOPE_MISSING',
    );
    expect((await run('easyeda_drc_run', { projectId: PROJECT }, [])).text).toContain(
      'SCOPE_MISSING',
    );
    const expired = { ...reader('owner'), expiresAt: new Date(0) };
    await expect(
      gateway.routeToolRequest({ identity: expired, toolName: 'pcb.listVias', riskLevel: 'read' }),
    ).resolves.toMatchObject({ code: 'IDENTITY_EXPIRED' });
  });

  it('does not answer for another project or a named editor session', async () => {
    const { run } = trial();
    const project = await run('easyeda_pcb_vias', { projectId: 'my-own-project' });
    expect(project.failed || project.data.not_available).toBeTruthy();
    expect(project.text).toContain(PROJECT);
    const session = await run('easyeda_pcb_vias', {
      projectId: PROJECT,
      remoteSessionId: 'sess_own',
    });
    expect(session.text).toContain('not this EasyEDA session');
  });

  it('ends when the owner selects a design of their own', async () => {
    const { gateway, run } = trial();
    const editor = linkEditor(gateway);
    expect((await run('easyeda_pcb_vias', { projectId: PROJECT })).labelled).toBe(true);
    expect(editor.dispatch).not.toHaveBeenCalled();
    expect(editor.select()).toBe(true);
    expect(gateway.usesSampleBoard(reader('owner'))).toBe(false);
    const own = await run('easyeda_pcb_vias', { projectId: 'own-project' });
    expect(own).toMatchObject({ failed: false, labelled: false, data: { total: 0 } });
    expect(editor.dispatch).toHaveBeenCalled();
  });

  it.each([
    ['sample board to own design', true],
    ['own design to sample board', false],
  ])('stops a tool call when the account changes from %s', async (_label, startsOnSample) => {
    const { gateway } = cloud();
    const editor = linkEditor(gateway);
    editor.select();
    gateway.chooseSampleBoard(reader('owner'), !startsOnSample);
    await expect(
      gateway.routeToolRequest({
        identity: reader('owner'),
        sampleBoard: startsOnSample,
        toolName: 'pcb.listVias',
        riskLevel: 'read',
      }),
    ).resolves.toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });
    expect(editor.dispatch).not.toHaveBeenCalled();
  });

  it('is not counted as usage', async () => {
    const { gateway, usage, run } = trial();
    await run('easyeda_pcb_vias', { projectId: PROJECT });
    expect(usage.totals('owner').total).toBe(0);
    expect(gateway.audit.recentForOwner('owner')).toContainEqual(
      expect.objectContaining({ event: 'remote.tool.completed', sampleBoard: true }),
    );
    const observe = createHostedToolObserver(usage, (userId) => userId === 'owner');
    const extra = (sub: string) => ({ authInfo: { clientId: 'client', extra: { sub } } });
    observe(extra('owner'), true);
    observe(extra('other'), true);
    expect(usage.monthly('owner').total).toBe(0);
    expect(usage.monthly('other').total).toBe(1);
  });

  it('survives a restart and is absent outside Hosted Cloud', () => {
    const { database, gateway } = trial();
    expect(new SampleEditor(new HostedSampleBoardStore(database)).isActive('owner')).toBe(true);
    gateway.chooseSampleBoard(reader('owner'), false);
    expect(gateway.usesSampleBoard(reader('owner'))).toBe(false);

    const relay = new RemoteGateway({
      sampleBoard: new SampleEditor(new HostedSampleBoardStore(database)),
    });
    expect(relay.chooseSampleBoard(reader('owner'), true)).toBe(false);
    expect(relay.usesSampleBoard(reader('owner'))).toBe(false);
  });
});
