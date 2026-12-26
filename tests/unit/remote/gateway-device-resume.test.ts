import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, type RawData } from 'ws';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';
import { revokeHostedOwner } from '../../../src/cloud/owner-revocation.js';
import { RemoteGateway } from '../../../src/remote/gateway.js';
import { REMOTE_RELAY_PROTOCOL_VERSION } from '../../../src/remote/protocol.js';
import type { RemoteSampleBoard } from '../../../src/remote/sample-board.js';

const opened: Array<{ server: Server; socket: WebSocket }> = [];
async function closeOpened() {
  const entries = opened.splice(0);
  for (const { socket } of entries) {
    if (socket.readyState !== WebSocket.CLOSED) {
      await new Promise<void>((resolve) => {
        socket.once('close', () => resolve());
        socket.terminate();
      });
    }
  }
  for (const server of new Set(entries.map((entry) => entry.server))) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
afterEach(closeOpened);

async function openSocket(server: Server) {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing relay port');
  const socket = new WebSocket('ws://127.0.0.1:' + address.port + '/remote/relay');
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  opened.push({ socket, server });
  return socket;
}

async function openGateway(
  store: HostedDeviceResumeStore,
  now?: () => Date,
  sampleBoard?: RemoteSampleBoard,
) {
  const gateway = new RemoteGateway({ resumeStore: store, now, sampleBoard });
  gateway.requireExplicitProjectSelection();
  const server = createServer();
  gateway.attachWebSocketServer(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const socket = await openSocket(server);
  return { gateway, socket, server };
}

let sequence = 0;
function register(socket: WebSocket, extra: Record<string, unknown>) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Registration timeout')), 1500);
    socket.once('message', (raw) => {
      clearTimeout(timeout);
      resolve(JSON.parse(raw.toString()) as Record<string, unknown>);
    });
    socket.send(
      JSON.stringify({
        protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
        messageId: 'msg_test_' + ++sequence,
        timestamp: new Date().toISOString(),
        type: 'register_session',
        mode: 'hosted',
        extensionVersion: '1.15.6',
        capabilities: [],
        activeProject: {
          projectId: 'fixture-project',
          documentId: 'fixture-pcb',
          documentType: 'pcb',
        },
        ...extra,
      }),
    );
  });
}

function signingFixture() {
  const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = keys.publicKey.export({ format: 'jwk' });
  const publicKey = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(jwk.x!, 'base64url'),
    Buffer.from(jwk.y!, 'base64url'),
  ]).toString('hex');
  return {
    publicKey,
    proof(challenge: string) {
      const signature = sign(
        'sha256',
        Buffer.from('easyeda-hosted-device-v1:' + challenge + ':' + publicKey),
        { key: keys.privateKey, dsaEncoding: 'ieee-p1363' },
      ).toString('hex');
      return { publicKey, signature };
    },
  };
}

async function challengeFor(socket: WebSocket): Promise<string> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Missing device challenge')), 1500);
    socket.once('message', (raw) => {
      clearTimeout(timeout);
      const message = JSON.parse(raw.toString());
      if (message.type !== 'device_challenge') reject(new Error('Unexpected challenge response'));
      else resolve(message.challenge);
    });
    socket.send(
      JSON.stringify({
        protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
        messageId: 'challenge-' + ++sequence,
        timestamp: new Date().toISOString(),
        type: 'device_challenge_request',
      }),
    );
  });
}

/** Pairs a followed PCB editor and relays one approved document.activate. */
async function relayActivation(store: HostedDeviceResumeStore, override: Record<string, unknown>) {
  const { gateway, socket } = await openGateway(store);
  const owner = {
    userId: 'owner-a',
    clientId: 'client',
    hostedConsentEpoch: 'epoch',
    scopes: ['easyeda.read', 'easyeda.write'] as const,
  };
  const first = await register(socket, {
    pairingCode: gateway.createPairingRequest(owner, true).code,
  });
  const invocation = {
    identity: owner,
    toolName: 'easyeda_document_activate',
    riskLevel: 'write' as const,
    sessionApprovalEligible: true,
    input: { projectId: 'fixture-project', documentId: 'fixture-schematic' },
  };
  const approval = await gateway.authorizeToolInvocation(invocation);
  if (approval.ok || !approval.approvalId) throw Error('Expected approval');
  gateway.resolveApprovalFromExtension({
    sessionId: String(first.sessionId),
    approvalId: approval.approvalId,
    result: 'approved',
  });
  const authorized = await gateway.authorizeToolInvocation({
    ...invocation,
    approvalId: approval.approvalId,
  });
  if (!authorized.ok) throw Error('Expected invocation authorization');

  // Answers the next relayed request and returns what the editor received.
  const answer = (result: Record<string, unknown>) =>
    new Promise<Record<string, unknown>>((resolve) => {
      const listener = (raw: RawData) => {
        const request = JSON.parse(raw.toString());
        if (request.type !== 'tool_request') return;
        socket.off('message', listener);
        socket.send(
          JSON.stringify({
            protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
            type: 'tool_response',
            messageId: 'response-' + ++sequence,
            sessionId: first.sessionId,
            requestMessageId: request.messageId,
            timestamp: new Date().toISOString(),
            ok: true,
            result,
            durationMs: 1,
          }),
        );
        resolve(request);
      };
      socket.on('message', listener);
    });

  void answer({
    success: true,
    status: 'activated',
    projectId: 'fixture-project',
    documentId: 'fixture-schematic',
    type: 'schematic',
    ...override,
  });
  expect(
    await gateway.routeToolRequest({
      ...invocation,
      toolName: 'document.activate',
      grantId: authorized.grantId,
    }),
  ).toMatchObject({ ok: true });
  const read = () =>
    gateway.routeToolRequest({
      identity: owner,
      toolName: 'schematic.listComponents',
      riskLevel: 'read',
    });
  return { gateway, owner, sessionId: String(first.sessionId), answer, read };
}

describe('Remembered device proof-of-possession', () => {
  it('recovers a consumed pairing code only with proof of the already enrolled key', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { gateway, socket, server } = await openGateway(new HostedDeviceResumeStore(db));
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const code = gateway.createPairingCode({ identity: owner });
      const key = signingFixture();
      const first = await register(socket, {
        pairingCode: code,
        deviceProof: key.proof(await challengeFor(socket)),
      });
      expect(first).toMatchObject({ paired: true, deviceKeyAccepted: true });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const wrong = await openSocket(server);
      const wrongKey = signingFixture();
      expect(
        await register(wrong, {
          pairingCode: code,
          deviceProof: wrongKey.proof(await challengeFor(wrong)),
        }),
      ).toMatchObject({ paired: false, deviceKeyAccepted: false });
      const next = await openSocket(server);
      const recovered = await register(next, {
        pairingCode: code,
        deviceProof: key.proof(await challengeFor(next)),
      });
      expect(recovered).toMatchObject({ paired: true, deviceKeyAccepted: true });
      expect(gateway.listPairedExtensions(owner)).toHaveLength(1);
      expect(gateway.getSelectedProject(owner)?.sessionId).toBe(recovered.sessionId);
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it.each([
    ['the focus it read back', {}, 'fixture-schematic'],
    ['nothing when activation failed', { success: false }, 'fixture-pcb'],
    ['nothing without a document type', { type: undefined }, 'fixture-pcb'],
    ['nothing for another project', { projectId: 'other-project' }, 'fixture-pcb'],
  ])(
    'follows %s from document.activate before any heartbeat',
    async (_name, override, expected) => {
      const db = new DatabaseSync(':memory:');
      try {
        const { gateway, owner, answer, read } = await relayActivation(
          new HostedDeviceResumeStore(db),
          override,
        );
        expect(gateway.getSelectedProject(owner)).toMatchObject({
          documentId: expected,
          followActive: true,
        });
        const received = answer({ components: [] });
        expect(await read()).toMatchObject({ ok: true });
        expect(await received).toMatchObject({ activeProjectHint: { documentId: expected } });
      } finally {
        await closeOpened();
        db.close();
      }
    },
  );

  it('drops the selection when the activated focus cannot be saved', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      vi.spyOn(store, 'advanceFollowedDesign').mockImplementation(() => {
        throw Error('fixture follow DB fault');
      });
      const { gateway, owner, sessionId, read } = await relayActivation(store, {});
      expect(gateway.getSelectedProject(owner)).toBeUndefined();
      expect(await read()).toMatchObject({ ok: false });
      // A later heartbeat must not resume following what could not be saved.
      expect(store.getSelectedDesign(owner.userId, sessionId)).toBeUndefined();
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('automatically follows a sole explicitly paired editor and resets consent on focus change', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      const { gateway, socket, server } = await openGateway(store);
      const owner = {
        userId: 'owner-a',
        clientId: 'client',
        hostedConsentEpoch: 'epoch',
        scopes: ['easyeda.read', 'easyeda.write'] as const,
      };
      const outsider = { userId: 'owner-b', scopes: ['easyeda.read'] as const };
      const first = await register(socket, {
        pairingCode: gateway.createPairingRequest(owner, true).code,
      });
      const sessionId = String(first.sessionId);
      const a = { projectId: 'fixture-project', documentId: 'fixture-pcb', documentType: 'pcb' };
      const b = {
        projectId: 'different-project',
        documentId: 'different-schematic',
        documentType: 'schematic',
      };
      const grant = {
        projectId: a.projectId,
        documentId: a.documentId,
        clientId: 'client',
        consentEpoch: 'epoch',
        riskLevel: 'write' as const,
      };
      expect(gateway.getSelectedProject(owner)).toMatchObject({
        sessionId,
        documentId: a.documentId,
        followActive: true,
      });
      expect(gateway.hasRoutableSession(owner)).toBe(true);
      expect(gateway.hasRoutableSession(outsider)).toBe(false);
      expect(store.allowRoutineConsent(owner.userId, sessionId, grant)).toBe(true);
      const guard = gateway.captureFollowedSelection(owner)!;
      const heartbeat = (activeProject: typeof a | null) =>
        new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Heartbeat timeout')), 1500);
          const listener = (raw: RawData) => {
            const message = JSON.parse(raw.toString());
            if (message.type !== 'heartbeat') return;
            socket.off('message', listener);
            clearTimeout(timeout);
            resolve();
          };
          socket.on('message', listener);
          socket.send(
            JSON.stringify({
              protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
              messageId: 'focus-' + ++sequence,
              timestamp: new Date().toISOString(),
              type: 'heartbeat',
              source: 'extension',
              sessionId,
              activeProject,
            }),
          );
        });
      await heartbeat(b);
      expect(gateway.getSelectedProject(owner)).toMatchObject({
        projectId: b.projectId,
        documentId: b.documentId,
        followActive: true,
      });
      expect(guard()).toBe(false);
      expect(
        store.hasRoutineConsent(owner.userId, sessionId, {
          ...grant,
          projectId: b.projectId,
          documentId: b.documentId,
        }),
      ).toBe(false);
      expect(
        await gateway.routeToolRequest({
          identity: owner,
          toolName: 'schematic.listComponents',
          riskLevel: 'read',
          selectionGuard: guard,
        }),
      ).toMatchObject({ ok: false, code: 'PROJECT_INACTIVE' });
      await heartbeat(a);
      expect(guard()).toBe(false);
      expect(store.hasRoutineConsent(owner.userId, sessionId, grant)).toBe(false);
      const second = await openSocket(server);
      const other = await register(second, {
        pairingCode: gateway.createPairingRequest(owner, true).code,
      });
      expect(other.paired).toBe(true);
      expect(gateway.getSelectedProject(owner)?.sessionId).toBe(sessionId);
      expect(gateway.hasRoutableSession(owner, String(other.sessionId))).toBe(false);
      await heartbeat(null);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      await heartbeat(a);
      expect(gateway.hasRoutableSession(owner)).toBe(true);
      // An unresolved write stops follow mode rather than silently authorizing another document.
      expect(store.markPendingMutation(owner.userId, sessionId, 'pending')).toBe(true);
      await heartbeat(b);
      expect(gateway.getSelectedProject(owner)).toBeUndefined();
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      await heartbeat(a);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('restores the exact design after a long offline period and database reopen, never reuses a signed challenge', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'easyeda-key-recovery-'));
    const path = join(dir, 'hosted.sqlite');
    let db = new DatabaseSync(path);
    let now = Date.parse('2026-12-15T00:00:00Z');
    const clock = () => new Date(now);
    const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
    const key = signingFixture();
    try {
      const first = await openGateway(new HostedDeviceResumeStore(db, () => now), clock);
      const initialProof = key.proof(await challengeFor(first.socket));
      const registered = await register(first.socket, {
        pairingCode: first.gateway.createPairingCode({ identity: owner }),
        deviceProof: initialProof,
      });
      expect(registered).toMatchObject({ paired: true, deviceKeyAccepted: true });
      expect(registered).not.toHaveProperty('resumeCredential');
      expect(first.gateway.selectPairedProject(owner, String(registered.sessionId))).toBe(true);
      const deviceId = first.gateway.listPairedExtensions(owner)[0]?.deviceId;
      expect(first.gateway.listPairedExtensions(owner)[0]).toMatchObject({
        rememberedDevice: true,
      });
      await closeOpened();
      db.close();
      now += 45 * 24 * 60 * 60_000;
      db = new DatabaseSync(path);
      const second = await openGateway(new HostedDeviceResumeStore(db, () => now), clock);
      expect(second.gateway.listPairedExtensions(owner)).toMatchObject([
        { deviceId, connected: false, rememberedDevice: true },
      ]);
      expect(second.gateway.hasRoutableSession(owner)).toBe(false);
      expect(
        await second.gateway.routeToolRequest({
          identity: owner,
          toolName: 'easyeda_project_list',
          riskLevel: 'read',
        }),
      ).toMatchObject({
        code: 'SESSION_DISCONNECTED',
        message: expect.stringContaining('reconnects by itself, without a new code'),
      });
      const replay = await openSocket(second.server);
      await challengeFor(replay);
      expect(await register(replay, { deviceProof: initialProof })).toMatchObject({
        type: 'error',
        code: 'DEVICE_PROOF_INVALID',
      });
      const wrongSigner = signingFixture();
      const wrong = await openSocket(second.server);
      const wrongProof = wrongSigner.proof(await challengeFor(wrong));
      expect(
        await register(wrong, { deviceProof: { ...wrongProof, publicKey: key.publicKey } }),
      ).toMatchObject({ type: 'error', code: 'DEVICE_PROOF_INVALID' });
      const recovered = await register(second.socket, {
        deviceProof: key.proof(await challengeFor(second.socket)),
      });
      expect(recovered).toMatchObject({ paired: true, deviceKeyAccepted: true });
      expect(recovered).not.toHaveProperty('resumeCredential');
      expect(second.gateway.getSelectedProject(owner)).toMatchObject({
        sessionId: recovered.sessionId,
        projectId: 'fixture-project',
        documentId: 'fixture-pcb',
      });
      expect(second.gateway.hasRoutableSession({ ...owner, userId: 'other-owner' })).toBe(false);
      expect(second.gateway.revokeHostedDevice(owner, deviceId!)).toBe(true);
      const revoked = await openSocket(second.server);
      expect(
        await register(revoked, { deviceProof: key.proof(await challengeFor(revoked)) }),
      ).toMatchObject({ paired: false, deviceKeyAccepted: false });
      expect(second.gateway.hasRoutableSession(owner)).toBe(false);
    } finally {
      await closeOpened();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects an unsolicited device signature and never upgrades legacy bearer trust implicitly', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { gateway, socket, server } = await openGateway(new HostedDeviceResumeStore(db));
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const key = signingFixture();
      expect(await register(socket, { deviceProof: key.proof('a'.repeat(64)) })).toMatchObject({
        type: 'error',
        code: 'DEVICE_PROOF_INVALID',
      });
      const legacy = await register(await openSocket(server), {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(legacy).toMatchObject({
        paired: true,
        resumeCredential: expect.stringMatching(/^ers_/),
      });
      const mixed = await openSocket(server);
      expect(
        await register(mixed, {
          resumeCredential: legacy.resumeCredential,
          deviceProof: key.proof(await challengeFor(mixed)),
        }),
      ).toMatchObject({ type: 'error', code: 'DEVICE_PROOF_INVALID' });
      const legacyResumed = await register(await openSocket(server), {
        resumeCredential: legacy.resumeCredential,
      });
      expect(legacyResumed).toMatchObject({
        paired: true,
        resumeCredential: expect.stringMatching(/^ers_/),
      });
      expect(gateway.listPairedExtensions(owner)[0]?.rememberedDevice).toBeUndefined();
    } finally {
      await closeOpened();
      db.close();
    }
  });
});

describe('Hosted Cloud same-device transport recovery', () => {
  it('restores a selected design only after an initially absent native document becomes the same exact document', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      const { gateway, socket, server } = await openGateway(store);
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const selectionRows = () =>
        (db.prepare('SELECT COUNT(*) AS n FROM "hostedSelectedDesign"').get() as { n: number }).n;
      expect(selectionRows()).toBe(1);

      // Actual EasyEDA cold-start sequence: the signed device resumes while
      // the document tab is still closed, then sends the native page later.
      const resumedSocket = await openSocket(server);
      const resumed = await register(resumedSocket, {
        resumeCredential: first.resumeCredential,
        activeProject: undefined,
      });
      expect(resumed.paired).toBe(true);
      expect(gateway.getSelectedProject(owner)).toBeUndefined();
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(selectionRows()).toBe(1);

      const sendHeartbeat = (activeProject: unknown) =>
        new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Missing heartbeat response')), 1500);
          resumedSocket.once('message', (raw) => {
            clearTimeout(timeout);
            const response = JSON.parse(raw.toString()) as { type: string; source?: string };
            if (response.type !== 'heartbeat' || response.source !== 'server')
              reject(new Error('Unexpected heartbeat acknowledgement'));
            else resolve();
          });
          resumedSocket.send(
            JSON.stringify({
              protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
              messageId: 'heartbeat-test-' + ++sequence,
              timestamp: new Date().toISOString(),
              type: 'heartbeat',
              sessionId: resumed.sessionId,
              source: 'extension',
              activeProject,
            }),
          );
        });

      await sendHeartbeat(null);
      expect(selectionRows()).toBe(1);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      await sendHeartbeat({ projectId: 'fixture-project', documentType: 'unknown' });
      expect(selectionRows()).toBe(1);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      await sendHeartbeat({
        projectId: 'fixture-project',
        documentId: 'fixture-pcb',
        documentType: 'pcb',
      });
      expect(selectionRows()).toBe(1);
      expect(gateway.getSelectedProject(owner)).toMatchObject({
        sessionId: resumed.sessionId,
        projectId: 'fixture-project',
        documentId: 'fixture-pcb',
      });
      expect(gateway.hasRoutableSession(owner)).toBe(true);

      // A known, different document is a real boundary change; never keep
      // or later revive the old selection or its scoped permission.
      await sendHeartbeat({
        projectId: 'fixture-project',
        documentId: 'other-pcb',
        documentType: 'pcb',
      });
      expect(gateway.getSelectedProject(owner)).toBeUndefined();
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(selectionRows()).toBe(0);
      await sendHeartbeat({
        projectId: 'fixture-project',
        documentId: 'fixture-pcb',
        documentType: 'pcb',
      });
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(selectionRows()).toBe(0);
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('fails closed on a lost durable mutation acknowledgement without replaying the native write', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      const { gateway, socket, server } = await openGateway(store);
      const owner = {
        userId: 'owner-a',
        clientId: 'client-a',
        hostedConsentEpoch: 'fixture-epoch',
        scopes: ['easyeda.read', 'easyeda.write'] as const,
      };
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const input = {
        identity: owner,
        toolName: 'easyeda_schematic_add_text',
        riskLevel: 'write' as const,
        sessionApprovalEligible: true,
        input: { content: 'fixture only' },
      };
      const approval = await gateway.authorizeToolInvocation(input);
      if (approval.ok || !approval.approvalId) throw Error('Expected approval');
      expect(
        gateway.resolveApprovalFromExtension({
          sessionId: String(first.sessionId),
          approvalId: approval.approvalId,
          result: 'approved',
        }),
      ).toBe(true);
      const authorized = await gateway.authorizeToolInvocation({
        ...input,
        approvalId: approval.approvalId,
      });
      if (!authorized.ok) throw Error('Expected invocation authorization');
      const nativeRequest = new Promise<Record<string, unknown>>((resolve) => {
        socket.on('message', (raw) => {
          const message = JSON.parse(raw.toString());
          if (message.type === 'tool_request') resolve(message);
        });
      });
      const call = gateway.routeToolRequest({
        ...input,
        toolName: 'schematic.addText',
        grantId: authorized.grantId,
      });
      const request = await nativeRequest;
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedPendingMutation"').get()?.count).toBe(
        1,
      );
      const ackFailure = vi.spyOn(store, 'completePendingMutation').mockImplementation(() => {
        throw Error('fixture ack DB fault');
      });
      const clearFailure = vi.spyOn(store, 'clearSelectedDesign').mockImplementation(() => {
        throw Error('fixture clear DB fault');
      });
      socket.send(
        JSON.stringify({
          protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
          type: 'tool_response',
          messageId: 'fixture-response',
          sessionId: first.sessionId,
          requestMessageId: request.messageId,
          timestamp: new Date().toISOString(),
          ok: true,
          result: { success: true },
          durationMs: 1,
        }),
      );
      expect(await call).toMatchObject({
        ok: false,
        code: 'SESSION_DISCONNECTED',
        outcomeUnknown: true,
      });
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedPendingMutation"').get()?.count).toBe(
        1,
      );
      ackFailure.mockRestore();
      clearFailure.mockRestore();
      const resumed = await register(await openSocket(server), {
        resumeCredential: first.resumeCredential,
      });
      expect(resumed.paired).toBe(true);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedPendingMutation"').get()?.count).toBe(
        0,
      );
      expect(gateway.selectPairedProject(owner, String(resumed.sessionId))).toBe(true);
      expect(await gateway.authorizeToolInvocation(input)).toMatchObject({
        ok: false,
        code: 'APPROVAL_REQUIRED',
      });
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('restores only an already selected exact document on a verified same-device rotation', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      const { gateway, socket, server } = await openGateway(store);
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const outsider = { userId: 'owner-b', scopes: ['easyeda.read'] as const };
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const deviceId = gateway.listPairedExtensions(owner)[0]?.deviceId;
      const nextSocket = await openSocket(server);
      const next = await register(nextSocket, { resumeCredential: first.resumeCredential });
      expect(next.paired).toBe(true);
      expect(gateway.getSelectedProject(owner)).toMatchObject({
        sessionId: next.sessionId,
        projectId: 'fixture-project',
        documentId: 'fixture-pcb',
      });
      expect(gateway.hasRoutableSession(owner)).toBe(true);
      expect(gateway.hasRoutableSession(owner, String(first.sessionId))).toBe(false);
      expect(gateway.hasRoutableSession(outsider)).toBe(false);
      expect(gateway.listPairedExtensions(owner)).toMatchObject([
        { deviceId, sessionId: next.sessionId },
      ]);
      const replaySocket = await openSocket(server);
      expect(
        (await register(replaySocket, { resumeCredential: first.resumeCredential })).paired,
      ).toBe(false);
      expect(gateway.hasRoutableSession(owner)).toBe(true);

      const changedSocket = await openSocket(server);
      const changed = await register(changedSocket, {
        resumeCredential: next.resumeCredential,
        activeProject: {
          projectId: 'fixture-project',
          documentId: 'different-pcb',
          documentType: 'pcb',
        },
      });
      expect(changed.paired).toBe(true);
      expect(gateway.getSelectedProject(owner)).toBeUndefined();
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(gateway.selectPairedProject(owner, String(changed.sessionId))).toBe(true);
      expect(gateway.revokeHostedDevice(owner, deviceId!)).toBe(true);
      const revokedSocket = await openSocket(server);
      expect(
        (await register(revokedSocket, { resumeCredential: changed.resumeCredential })).paired,
      ).toBe(false);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('keeps scoped routine consent through elapsed time and authenticated same-device rotation', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      let now = Date.parse('2026-12-15T00:00:00Z');
      const store = new HostedDeviceResumeStore(db, () => now);
      const { gateway, socket, server } = await openGateway(store, () => new Date(now));
      const owner = {
        userId: 'owner-a',
        clientId: 'client-a',
        hostedConsentEpoch: 'verified-generation-a',
        scopes: [
          'easyeda.read',
          'easyeda.write',
          'easyeda.export',
          'easyeda.project_admin',
        ] as const,
      };
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const input = {
        identity: owner,
        toolName: 'easyeda_schematic_add_text',
        riskLevel: 'write' as const,
        sessionApprovalEligible: true,
        input: { text: 'fixture' },
      };
      const pending = await gateway.authorizeToolInvocation(input);
      expect(pending).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
      if (pending.ok || !pending.approvalId) throw new Error('Missing initial approval');
      expect(gateway.approvals.get(pending.approvalId)?.actionSummary).toContain(
        'until access or project selection changes',
      );
      expect(
        gateway.resolveApprovalFromExtension({
          sessionId: String(first.sessionId),
          approvalId: pending.approvalId,
          result: 'approved',
        }),
      ).toBe(true);
      // A consent generation changed by revocation or replacement cannot
      // consume even an already accepted pending native approval.
      const changedOwner = { ...owner, hostedConsentEpoch: 'verified-generation-b' };
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          identity: changedOwner,
          approvalId: pending.approvalId,
        }),
      ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_NOT_APPROVED' });
      const approved = await gateway.authorizeToolInvocation({
        ...input,
        approvalId: pending.approvalId,
      });
      expect(approved.ok).toBe(true);
      now += 60 * 60_000;
      await expect(gateway.authorizeToolInvocation(input)).resolves.toMatchObject({ ok: true });
      const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
      socket.terminate();
      await closed;
      await expect.poll(() => gateway.hasRoutableSession(owner)).toBe(false);
      now += 2 * 60 * 60_000;
      const resumed = await register(await openSocket(server), {
        resumeCredential: first.resumeCredential,
      });
      expect(resumed.paired).toBe(true);
      expect(gateway.getSelectedProject(owner)?.sessionId).toBe(resumed.sessionId);
      await expect(gateway.authorizeToolInvocation(input)).resolves.toMatchObject({ ok: true });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          sessionId: String(first.sessionId),
        }),
      ).resolves.toMatchObject({ ok: false });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          identity: changedOwner,
        }),
      ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          identity: { ...owner, clientId: 'other-client' },
        }),
      ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          identity: { ...owner, scopes: ['easyeda.read'] },
        }),
      ).resolves.toMatchObject({ ok: false, code: 'SCOPE_MISSING' });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          toolName: 'easyeda_export_bom',
          riskLevel: 'export',
        }),
      ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          toolName: 'easyeda_schematic_delete_primitive',
        }),
      ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
      await expect(
        gateway.authorizeToolInvocation({
          ...input,
          approvalId: pending.approvalId,
        }),
      ).resolves.toMatchObject({ ok: false, code: 'APPROVAL_NOT_APPROVED' });
      const deviceId = gateway.listPairedExtensions(owner)[0]?.deviceId;
      expect(gateway.revokeHostedDevice(owner, deviceId!)).toBe(true);
      await expect(gateway.authorizeToolInvocation(input)).resolves.toMatchObject({ ok: false });
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('does not carry a selection to another independently paired device', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const { gateway, socket, server } = await openGateway(new HostedDeviceResumeStore(db));
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const second = await register(await openSocket(server), {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(second.paired).toBe(true);
      expect(gateway.getSelectedProject(owner)?.sessionId).toBe(first.sessionId);
      expect(gateway.hasRoutableSession(owner, String(second.sessionId))).toBe(false);
    } finally {
      await closeOpened();
      db.close();
    }
  });

  it('retires the association and selection on explicit native disconnect', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      const { gateway, socket, server } = await openGateway(store);
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
      });
      expect(gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      socket.send(
        JSON.stringify({
          protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
          messageId: 'explicit-close',
          timestamp: new Date().toISOString(),
          type: 'session_closed',
          sessionId: first.sessionId,
          reason: 'user_disabled',
        }),
      );
      await expect.poll(() => store.list(owner.userId)).toEqual([]);
      expect(gateway.getSelectedProject(owner)).toBeUndefined();
      const replay = await register(await openSocket(server), {
        resumeCredential: first.resumeCredential,
      });
      expect(replay.paired).toBe(false);
      expect(gateway.hasRoutableSession(owner)).toBe(false);
    } finally {
      await closeOpened();
      db.close();
    }
  });
});

describe('Hosted Cloud socket pairing after process restart', () => {
  it('reopens the SQLite file and restores only the exact selected design and valid routine consent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'easyeda-restart-consent-'));
    const path = join(dir, 'hosted.sqlite');
    let db = new DatabaseSync(path);
    const owner = {
      userId: 'owner-a',
      clientId: 'client-a',
      hostedConsentEpoch: 'consent-revision-1',
      scopes: ['easyeda.read', 'easyeda.write', 'easyeda.export'] as const,
    };
    const input = {
      identity: owner,
      toolName: 'easyeda_schematic_add_text',
      riskLevel: 'write' as const,
      sessionApprovalEligible: true,
      input: { text: 'fixture' },
    };
    try {
      const original = await openGateway(new HostedDeviceResumeStore(db));
      const first = await register(original.socket, {
        pairingCode: original.gateway.createPairingCode({ identity: owner }),
      });
      expect(original.gateway.selectPairedProject(owner, String(first.sessionId))).toBe(true);
      const pending = await original.gateway.authorizeToolInvocation(input);
      if (pending.ok || !pending.approvalId) throw new Error('Missing native approval');
      expect(
        original.gateway.resolveApprovalFromExtension({
          sessionId: String(first.sessionId),
          approvalId: pending.approvalId,
          result: 'approved',
        }),
      ).toBe(true);
      expect(
        await original.gateway.authorizeToolInvocation({
          ...input,
          approvalId: pending.approvalId,
        }),
      ).toMatchObject({ ok: true });
      const oldPending = await original.gateway.authorizeToolInvocation({
        ...input,
        riskLevel: 'export',
        toolName: 'easyeda_export_bom',
      });
      if (oldPending.ok || !oldPending.approvalId)
        throw new Error('Missing separate export approval');
      // Fully stop the prior socket/server and close the actual database file.
      await closeOpened();
      db.close();
      db = new DatabaseSync(path);
      const restarted = await openGateway(new HostedDeviceResumeStore(db));
      expect(restarted.gateway.hasRoutableSession(owner)).toBe(false);
      const second = await register(restarted.socket, { resumeCredential: first.resumeCredential });
      expect(second.paired).toBe(true);
      expect(restarted.gateway.getSelectedProject(owner)).toMatchObject({
        sessionId: second.sessionId,
        projectId: 'fixture-project',
        documentId: 'fixture-pcb',
      });
      expect(await restarted.gateway.authorizeToolInvocation(input)).toMatchObject({ ok: true });
      expect(
        await restarted.gateway.authorizeToolInvocation({
          ...input,
          riskLevel: 'export',
          toolName: 'easyeda_export_bom',
          approvalId: oldPending.approvalId,
        }),
      ).toMatchObject({ ok: false, code: 'APPROVAL_NOT_APPROVED' });
      expect(
        await restarted.gateway.authorizeToolInvocation({
          ...input,
          identity: { ...owner, hostedConsentEpoch: 'consent-revision-2' },
        }),
      ).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
      expect(restarted.gateway.hasRoutableSession({ ...owner, userId: 'other-owner' })).toBe(false);
      // Returning to the same design after a confirmed focus change cannot
      // revive the prior permission, even after another server restart.
      const heartbeat = (documentId: string) =>
        new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Heartbeat timeout')), 1500);
          const listener = (raw: RawData) => {
            const message = JSON.parse(raw.toString());
            if (message.type !== 'heartbeat') return;
            restarted.socket.off('message', listener);
            clearTimeout(timeout);
            resolve();
          };
          restarted.socket.on('message', listener);
          restarted.socket.send(
            JSON.stringify({
              protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
              messageId: 'fixture-focus-' + documentId,
              timestamp: new Date().toISOString(),
              type: 'heartbeat',
              source: 'extension',
              sessionId: second.sessionId,
              activeProject: { projectId: 'fixture-project', documentId, documentType: 'pcb' },
            }),
          );
        });
      await heartbeat('different-pcb');
      await heartbeat('fixture-pcb');
      expect(restarted.gateway.hasRoutableSession(owner)).toBe(false);
      await closeOpened();
      db.close();
      db = new DatabaseSync(path);
      const again = await openGateway(new HostedDeviceResumeStore(db));
      const third = await register(again.socket, { resumeCredential: second.resumeCredential });
      expect(third.paired).toBe(true);
      expect(again.gateway.hasRoutableSession(owner)).toBe(false);
      expect(again.gateway.selectPairedProject(owner, String(third.sessionId))).toBe(true);
      expect(await again.gateway.authorizeToolInvocation(input)).toMatchObject({
        ok: false,
        code: 'APPROVAL_REQUIRED',
      });
      const deviceId = again.gateway.listPairedExtensions(owner)[0]?.deviceId;
      expect(again.gateway.revokeHostedDevice(owner, deviceId!)).toBe(true);
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedSelectedDesign"').get()?.count).toBe(
        0,
      );
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedRoutineConsent"').get()?.count).toBe(
        0,
      );
    } finally {
      await closeOpened();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resumes only with the persisted owner credential and cannot bypass explicit project selection', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db);
      const original = await openGateway(store);
      const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      const outsider = { userId: 'owner-b', scopes: ['easyeda.read'] as const };
      const code = original.gateway.createPairingCode({ identity: owner });
      const first = await register(original.socket, { pairingCode: code });
      expect(first.type).toBe('session_registered');
      expect(first.paired).toBe(true);
      expect(first.resumeCredential).toMatch(/^ers_[a-f0-9]{64}$/);
      expect(store.list('owner-a')).toHaveLength(1);
      const deviceId = original.gateway.listPairedExtensions(owner)[0]?.deviceId;
      expect(deviceId).toMatch(/^[0-9a-f-]{36}$/);
      expect(store.list('owner-b')).toEqual([]);

      // Create a fresh gateway as if the previous Cloud process restarted.
      const restarted = await openGateway(new HostedDeviceResumeStore(db));
      expect(restarted.gateway.listPairedExtensions(owner)).toMatchObject([
        { sessionId: first.sessionId, connected: false },
      ]);
      expect(restarted.gateway.revokePairedExtension(outsider, String(first.sessionId))).toBe(
        false,
      );

      // A durable but temporarily offline device must not require a new
      // pairing code merely to recover transport connectivity.
      const offlineRead = await restarted.gateway.routeToolRequest({
        identity: owner,
        toolName: 'easyeda_project_list',
        riskLevel: 'read',
      });
      expect(offlineRead).toMatchObject({
        ok: false,
        code: 'SESSION_DISCONNECTED',
        message: expect.stringContaining('If it is still open, wait a moment'),
      });

      const recovered = await register(restarted.socket, {
        resumeCredential: first.resumeCredential,
      });
      expect(recovered.type).toBe('session_registered');
      expect(recovered.paired).toBe(true);
      expect(recovered.resumeCredential).toMatch(/^ers_[a-f0-9]{64}$/);
      expect(recovered.resumeCredential).not.toBe(first.resumeCredential);
      expect(restarted.gateway.hasRoutableSession(owner)).toBe(false);
      expect(restarted.gateway.selectPairedProject(outsider, String(recovered.sessionId))).toBe(
        false,
      );
      expect(restarted.gateway.selectPairedProject(owner, String(recovered.sessionId))).toBe(true);
      expect(restarted.gateway.hasRoutableSession(owner)).toBe(true);
      expect(restarted.gateway.listPairedExtensions(owner)).toMatchObject([
        { deviceId, sessionId: recovered.sessionId, connected: true },
      ]);
      expect(restarted.gateway.selectPairedProject(owner, deviceId!)).toBe(false);
      expect(restarted.gateway.revokeHostedDevice(outsider, deviceId!)).toBe(false);
      expect(restarted.gateway.hasRoutableSession(owner)).toBe(true);
      expect(restarted.gateway.revokeHostedDevice(owner, deviceId!)).toBe(true);
      expect(restarted.gateway.hasRoutableSession(owner)).toBe(false);
      expect(restarted.gateway.getSelectedProject(owner)).toBeUndefined();
      expect(restarted.gateway.revokeHostedDevice(owner, deviceId!)).toBe(false);

      const afterRevoke = await openGateway(new HostedDeviceResumeStore(db));
      const rejected = await register(afterRevoke.socket, {
        resumeCredential: recovered.resumeCredential,
      });
      expect(rejected.paired).toBe(false);
      expect(afterRevoke.gateway.listPairedExtensions(owner)).toEqual([]);
    } finally {
      // Test fixtures only; no external database or native EasyEDA mutation.
      await closeOpened();
      db.close();
    }
  });
});

describe('Suspended and removed owners', () => {
  const owner = { userId: 'owner-a', scopes: ['easyeda.read'] as const };

  function pairedEditor() {
    const db = new DatabaseSync(':memory:');
    const gateway = new RemoteGateway({ resumeStore: new HostedDeviceResumeStore(db) });
    const closeConnection = vi.fn();
    const notifyRevoked = vi.fn();
    const connect = (pairingCode: string) =>
      gateway.registerExtension({
        connectionId: 'conn_' + pairingCode,
        mode: 'hosted',
        extensionVersion: '1.30.3',
        dispatch: async () => {
          throw new Error('not used');
        },
        closeConnection,
        notifyRevoked,
        pairingCode,
      });
    const first = connect(gateway.createPairingCode({ identity: owner }));
    const store = new HostedDeviceResumeStore(db);
    store.issue(owner.userId, first.sessionId, '1.30.3', 'key-1');
    const pendingCode = gateway.createPairingCode({ identity: owner });
    const rows = () =>
      db
        .prepare('SELECT COUNT(*) AS total FROM "hostedDeviceResume" WHERE "revokedAt" IS NULL')
        .get() as { total: number };
    return { db, gateway, closeConnection, notifyRevoked, connect, pendingCode, rows };
  }

  it('cuts a live editor without revoking it, and voids its pending code', () => {
    const { db, gateway, closeConnection, notifyRevoked, connect, pendingCode, rows } =
      pairedEditor();
    try {
      expect(gateway.listPairedExtensions(owner)).toHaveLength(1);
      gateway.disconnectOwner(owner.userId);
      expect(closeConnection).toHaveBeenCalledTimes(1);
      expect(notifyRevoked).not.toHaveBeenCalled();
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      expect(gateway.listPairedExtensions(owner)).toMatchObject([{ connected: false }]);
      expect(connect(pendingCode).userId).toBeUndefined();
      expect(rows()).toEqual({ total: 1 });
    } finally {
      db.close();
    }
  });

  it('revokes every editor of a removed owner, so an old code links nothing', () => {
    const { db, gateway, connect, pendingCode, rows } = pairedEditor();
    try {
      revokeHostedOwner(gateway, owner.userId);
      expect(gateway.listPairedExtensions(owner)).toEqual([]);
      expect(connect(pendingCode).userId).toBeUndefined();
      expect(rows()).toEqual({ total: 0 });
    } finally {
      db.close();
    }
  });

  it('fails closed when an editor cannot be revoked', () => {
    const { db, gateway } = pairedEditor();
    try {
      vi.spyOn(gateway, 'revokePairedExtension').mockReturnValue(false);
      expect(() => revokeHostedOwner(gateway, owner.userId)).toThrow('could not be revoked');
    } finally {
      db.close();
    }
  });

  it('answers a blocked reconnect so that the extension keeps its device key', async () => {
    const db = new DatabaseSync(':memory:');
    try {
      let blocked = false;
      const store = new HostedDeviceResumeStore(db, Date.now, () => blocked);
      const { gateway, socket, server } = await openGateway(store);
      const key = signingFixture();
      const first = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity: owner }),
        deviceProof: key.proof(await challengeFor(socket)),
      });
      expect(first).toMatchObject({ paired: true, deviceKeyAccepted: true });
      blocked = true;
      gateway.disconnectOwner(owner.userId);
      const again = await openSocket(server);
      const answer = await register(again, {
        deviceProof: key.proof(await challengeFor(again)),
      });
      expect(answer).toMatchObject({ type: 'error', code: 'DEVICE_RESUME_UNAVAILABLE' });
      expect(gateway.hasRoutableSession(owner)).toBe(false);
      blocked = false;
      const restored = await openSocket(server);
      expect(
        await register(restored, { deviceProof: key.proof(await challengeFor(restored)) }),
      ).toMatchObject({ paired: true, deviceKeyAccepted: true });
    } finally {
      await closeOpened();
      db.close();
    }
  });
});

describe('sample board and paired editors', () => {
  it('ends when a new editor is linked, not when a known editor reconnects', async () => {
    const database = new DatabaseSync(':memory:');
    try {
      const active = new Set<string>();
      const sampleBoard: RemoteSampleBoard = {
        projectId: 'sample',
        isActive: (userId) => active.has(userId),
        start: (userId) => void active.add(userId),
        end: (userId) => void active.delete(userId),
        respond: () => ({ ok: true, result: {} }),
      };
      const store = new HostedDeviceResumeStore(database);
      const { gateway, socket, server } = await openGateway(store, undefined, sampleBoard);
      const identity = { userId: 'owner-a', scopes: ['easyeda.read'] as const };
      gateway.chooseSampleBoard(identity, true);
      const paired = await register(socket, {
        pairingCode: gateway.createPairingCode({ identity }),
      });
      expect(paired.paired).toBe(true);
      expect(gateway.usesSampleBoard(identity)).toBe(false);

      gateway.chooseSampleBoard(identity, true);
      const resumed = await register(await openSocket(server), {
        resumeCredential: paired.resumeCredential,
      });
      expect(resumed.paired).toBe(true);
      expect(gateway.usesSampleBoard(identity)).toBe(true);
    } finally {
      await closeOpened();
      database.close();
    }
  });
});
