import { describe, expect, it } from 'vitest';
import {
  REMOTE_RELAY_PROTOCOL_VERSION,
  type ToolRequestMessage,
} from '../../../src/remote/protocol.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import type { RemoteIdentity } from '../../../src/remote/scope.js';

const owner: RemoteIdentity = { userId: 'owner-a', scopes: ['easyeda.read'] };
const outsider: RemoteIdentity = { userId: 'owner-b', scopes: ['easyeda.read'] };

describe('explicit hosted extension/project selection', () => {
  it('never reports owner bridge readiness before native project selection or after an identity change', () => {
    const gateway = new RemoteGateway();
    gateway.requireExplicitProjectSelection();
    const session = gateway.registerExtension({
      connectionId: 'owner-native-disposable',
      mode: 'hosted',
      extensionVersion: '1.15.5',
      activeProject: {
        projectId: 'disposable-project',
        documentId: 'focused-pcb',
        documentType: 'pcb',
        projectName: 'Disposable',
      },
      dispatch: async () => {
        throw new Error('Diagnostics should never dispatch a native command.');
      },
    });
    expect(gateway.hasRoutableSession(owner)).toBe(false);
    expect(gateway.hasRoutableSession(outsider)).toBe(false);
    const code = gateway.createPairingCode({ identity: owner, sessionId: session.sessionId });
    expect(gateway.completePairing({ identity: owner, code, sessionId: session.sessionId })).toBe(
      true,
    );
    expect(gateway.hasRoutableSession(owner)).toBe(false); // paired, but not selected
    expect(gateway.selectPairedProject(owner, session.sessionId)).toBe(true);
    expect(gateway.hasRoutableSession(owner)).toBe(true);
    expect(gateway.hasRoutableSession(outsider)).toBe(false);
    expect(gateway.hasRoutableSession(owner, 'sess_not_selected')).toBe(false);
    expect(gateway.hasRoutableSession({ userId: owner.userId, scopes: [] })).toBe(false);

    gateway.router.updateActiveProject(session.sessionId, {
      projectId: 'disposable-project',
      documentId: 'other-pcb',
      documentType: 'pcb',
    });
    expect(gateway.hasRoutableSession(owner)).toBe(false);
    expect(gateway.selectPairedProject(owner, session.sessionId)).toBe(true);
    expect(gateway.hasRoutableSession(owner)).toBe(true);
    expect(gateway.revokePairedExtension(owner, session.sessionId)).toBe(true);
    expect(gateway.hasRoutableSession(owner)).toBe(false);
  });

  it('clears the public selected-document view after a live socket passes its hard TTL', async () => {
    let now = new Date('2026-11-19T09:00:00Z');
    const gateway = new RemoteGateway({ now: () => now });
    gateway.requireExplicitProjectSelection();
    const session = gateway.registerExtension({
      connectionId: 'private-socket',
      mode: 'hosted',
      extensionVersion: '1.16.0',
      ttlMs: 50,
      activeProject: {
        projectId: 'private-project',
        documentId: 'native-page',
        documentType: 'schematic',
        projectName: 'Private',
      },
      dispatch: async () => {
        throw Error('An expired session must never dispatch.');
      },
    });
    const code = gateway.createPairingCode({ identity: owner, sessionId: session.sessionId });
    expect(gateway.completePairing({ identity: owner, code, sessionId: session.sessionId })).toBe(
      true,
    );
    expect(gateway.selectPairedProject(owner, session.sessionId)).toBe(true);
    expect(gateway.getSelectedProject(owner)).toMatchObject({
      sessionId: session.sessionId,
      projectId: 'private-project',
    });
    expect(gateway.listPairedExtensions(owner)[0]?.connected).toBe(true);
    now = new Date(now.getTime() + 51);
    expect(gateway.listPairedExtensions(owner)).toEqual([
      expect.objectContaining({ sessionId: session.sessionId, connected: false }),
    ]);
    expect(gateway.getSelectedProject(owner)).toBeUndefined();
    expect(gateway.getSelectedProject(outsider)).toBeUndefined();
    expect(gateway.selectPairedProject(owner, session.sessionId)).toBe(false);
    await expect(
      gateway.routeToolRequest({
        identity: owner,
        toolName: 'easyeda_project_list',
        riskLevel: 'read',
      }),
    ).resolves.toMatchObject({ ok: false, code: 'SESSION_EXPIRED' });
  });

  it.each(['forgotten', 'disconnected', 'expired'] as const)(
    'guides a paired owner to reselect a replacement editor when the old session is %s',
    async (oldState) => {
      let now = new Date('2026-11-30T12:00:00Z');
      const gateway = new RemoteGateway({ now: () => now });
      gateway.requireExplicitProjectSelection();
      const dispatches: string[] = [];
      const register = (connectionId: string, ttlMs?: number) =>
        gateway.registerExtension({
          connectionId,
          ttlMs,
          mode: 'hosted',
          extensionVersion: '1.16.1',
          activeProject: {
            projectId: 'disposable-project',
            documentId: 'native-schematic',
            documentType: 'schematic',
            projectName: 'Disposable',
          },
          dispatch: async (request: ToolRequestMessage) => {
            dispatches.push(request.sessionId);
            return {
              protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
              type: 'tool_response' as const,
              messageId: 'reply',
              sessionId: request.sessionId,
              requestMessageId: request.messageId,
              timestamp: new Date().toISOString(),
              ok: true as const,
              result: { ok: true },
              durationMs: 1,
            };
          },
        });
      const pair = (sessionId: string) => {
        const code = gateway.createPairingCode({ identity: owner, sessionId });
        expect(gateway.completePairing({ identity: owner, code, sessionId })).toBe(true);
      };
      const read = () =>
        gateway.routeToolRequest({
          identity: owner,
          riskLevel: 'read',
          toolName: 'easyeda_project_list',
          input: { projectId: 'disposable-project' },
        });

      const original = register('old-device-connection', 50);
      pair(original.sessionId);
      expect(gateway.selectPairedProject(owner, original.sessionId)).toBe(true);
      expect(gateway.hasRoutableSession(owner)).toBe(true);

      // An interrupted transport can leave an old owner selection while a new
      // paired socket uses a new session ID. A live device is not consent to
      // redirect MCP calls without another explicit project selection.
      if (oldState === 'forgotten') gateway.router.forgetSession(original.sessionId);
      else if (oldState === 'disconnected') gateway.disconnect(original.sessionId);
      else now = new Date(now.getTime() + 51);
      const unavailableCode = {
        forgotten: 'SESSION_UNPAIRED',
        disconnected: 'SESSION_DISCONNECTED',
        expired: 'SESSION_EXPIRED',
      }[oldState];
      await expect(read()).resolves.toMatchObject({ ok: false, code: unavailableCode });

      // An unrelated owner's online editor is NOT a replacement for this user's
      // lost selection and must not even change the error classification.
      const foreign = register('foreign-owner-device');
      const foreignCode = gateway.createPairingCode({
        identity: outsider,
        sessionId: foreign.sessionId,
      });
      expect(
        gateway.completePairing({
          identity: outsider,
          code: foreignCode,
          sessionId: foreign.sessionId,
        }),
      ).toBe(true);
      await expect(read()).resolves.toMatchObject({ ok: false, code: unavailableCode });

      const replacement = register('replacement-device-connection');
      pair(replacement.sessionId);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      await expect(read()).resolves.toMatchObject({
        ok: false,
        code: 'PROJECT_INACTIVE',
        message: expect.stringContaining('no new pairing code is needed'),
      });
      expect(dispatches).toEqual([]);
      expect(gateway.selectPairedProject(owner, replacement.sessionId)).toBe(true);
      await expect(read()).resolves.toMatchObject({ ok: true, sessionId: replacement.sessionId });
      expect(dispatches).toEqual([replacement.sessionId]);
    },
  );

  it('requires an owner-selected project when multiple extensions are paired and fails closed after a project swap', async () => {
    const gateway = new RemoteGateway();
    const dispatched: string[] = [];
    const register = (connectionId: string, projectId: string) =>
      gateway.registerExtension({
        connectionId,
        mode: 'hosted',
        extensionVersion: '1.15.4',
        activeProject: { projectId, projectName: projectId, documentType: 'pcb' },
        dispatch: async (request: ToolRequestMessage) => {
          dispatched.push(request.sessionId);
          return {
            protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
            type: 'tool_response',
            messageId: 'response-' + dispatched.length,
            sessionId: request.sessionId,
            requestMessageId: request.messageId,
            timestamp: new Date().toISOString(),
            ok: true,
            result: {},
            durationMs: 1,
          };
        },
      });
    const first = register('device-1', 'pcb-a');
    const second = register('device-2', 'pcb-b');
    for (const session of [first, second]) {
      const code = gateway.createPairingCode({ identity: owner, sessionId: session.sessionId });
      expect(gateway.completePairing({ identity: owner, code, sessionId: session.sessionId })).toBe(
        true,
      );
    }

    const call = (sessionId?: string) =>
      gateway.routeToolRequest({
        identity: owner,
        sessionId,
        riskLevel: 'read',
        toolName: 'easyeda_board_read',
      });

    await expect(call()).resolves.toMatchObject({ ok: false, code: 'SESSION_AMBIGUOUS' });
    expect(gateway.selectPairedProject(outsider, first.sessionId)).toBe(false);
    expect(gateway.selectPairedProject(owner, first.sessionId)).toBe(true);
    expect(gateway.getSelectedProject(owner)).toMatchObject({
      sessionId: first.sessionId,
      projectId: 'pcb-a',
    });
    await expect(call()).resolves.toMatchObject({ ok: true, sessionId: first.sessionId });
    await expect(call(second.sessionId)).resolves.toMatchObject({
      ok: false,
      code: 'SESSION_UNPAIRED',
    });
    expect(dispatched).toHaveLength(1);

    gateway.router.updateActiveProject(first.sessionId, {
      projectId: 'pcb-changed',
      projectName: 'Different board',
      documentType: 'pcb',
    });
    await expect(call()).resolves.toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });
    expect(dispatched).toHaveLength(1);

    expect(gateway.selectPairedProject(owner, second.sessionId)).toBe(true);
    await expect(call()).resolves.toMatchObject({ ok: true, sessionId: second.sessionId });
    expect(gateway.revokePairedExtension(owner, second.sessionId)).toBe(true);
    expect(gateway.getSelectedProject(owner)).toBeUndefined();
  });
});

describe('hosted MCP request project identity', () => {
  it('rejects a foreign project ID before either read dispatch or native write approval', async () => {
    const gateway = new RemoteGateway();
    gateway.requireExplicitProjectSelection();
    const dispatched: string[] = [];
    const session = gateway.registerExtension({
      connectionId: 'real-editor-disposable',
      mode: 'hosted',
      extensionVersion: '1.16.1',
      activeProject: {
        projectId: 'selected-native-project',
        documentId: 'selected-schematic-page',
        documentType: 'schematic',
        projectName: 'Selected disposable project',
      },
      dispatch: async (request: ToolRequestMessage) => {
        dispatched.push(request.toolName);
        return {
          protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
          type: 'tool_response' as const,
          messageId: 'response-' + dispatched.length,
          sessionId: request.sessionId,
          requestMessageId: request.messageId,
          timestamp: new Date().toISOString(),
          ok: true as const,
          result: { currentPage: { uuid: 'selected-schematic-page' } },
          durationMs: 1,
        };
      },
    });
    const code = gateway.createPairingCode({ identity: owner, sessionId: session.sessionId });
    expect(gateway.completePairing({ identity: owner, code, sessionId: session.sessionId })).toBe(
      true,
    );
    expect(gateway.selectPairedProject(owner, session.sessionId)).toBe(true);

    const foreignProject = { projectId: 'different-native-project', scope: 'focused' };
    await expect(
      gateway.routeToolRequest({
        identity: owner,
        riskLevel: 'read',
        toolName: 'schematic.getSheetInfo',
        input: foreignProject,
      }),
    ).resolves.toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });
    await expect(
      gateway.routeToolRequest({
        identity: owner,
        riskLevel: 'read',
        toolName: 'schematic.getSheetInfo',
        input: { projectId: null },
      }),
    ).resolves.toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });

    await expect(
      gateway.authorizeToolInvocation({
        identity: { userId: owner.userId, scopes: ['easyeda.read', 'easyeda.write'] },
        riskLevel: 'write',
        toolName: 'schematic.addText',
        input: { projectId: 'different-native-project', content: 'must never reach editor' },
      }),
    ).resolves.toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });
    expect(dispatched).toEqual([]);

    await expect(
      gateway.routeToolRequest({
        identity: owner,
        riskLevel: 'read',
        toolName: 'schematic.getSheetInfo',
        input: { projectId: 'selected-native-project', scope: 'focused' },
      }),
    ).resolves.toMatchObject({ ok: true, sessionId: session.sessionId });
    await expect(
      gateway.routeToolRequest({
        identity: owner,
        riskLevel: 'read',
        toolName: 'schematic.getSheetInfo',
        input: { scope: 'focused' },
      }),
    ).resolves.toMatchObject({ ok: true, sessionId: session.sessionId });
    expect(dispatched).toEqual(['schematic.getSheetInfo', 'schematic.getSheetInfo']);
  });
});
