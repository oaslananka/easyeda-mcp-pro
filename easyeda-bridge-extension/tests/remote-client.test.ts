import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RemoteRelayClient, OFFICIAL_HOSTED_RELAY_URL } from '../src/remote-client.js';
import { createHostedDeviceKey } from '../src/hosted-device-trust.js';
import { createRuntimeTimers } from '../src/runtime-timers.js';

const OPEN = 1;
const CLOSED = 3;

type Listener = (() => void) | ((event: { data: unknown }) => void);

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static OPEN = OPEN;
  static CLOSED = CLOSED;

  readonly sent: string[] = [];
  readyState = 0;
  onopen: Listener | null = null;
  onmessage: Listener | null = null;
  onerror: Listener | null = null;
  onclose: Listener | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  open(): void {
    this.readyState = OPEN;
    this.onopen?.();
  }

  receive(payload: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  fail(): void {
    this.onerror?.();
  }

  close(): void {
    this.readyState = CLOSED;
    this.onclose?.();
  }

  send(data: string): void {
    this.sent.push(data);
  }
}

type ExecuteToolRequest = (toolName: string, input: unknown) => Promise<unknown>;

function makeClient(
  requestApproval = vi.fn(async () => 'approved' as const),
  executeToolRequest: ExecuteToolRequest | null = vi.fn(async () => ({ ok: true })),
) {
  const log = vi.fn();
  const showToast = vi.fn();
  const onPayloadLimit = vi.fn();
  const client = new RemoteRelayClient({
    extensionVersion: '0.24.2',
    log,
    showToast,
    readActiveProject: () => ({ projectName: 'Fixture', documentType: 'schematic' }),
    executeToolRequest: executeToolRequest ?? undefined,
    requestApproval,
    onPayloadLimit,
    timers: createRuntimeTimers(() => undefined, globalThis as any, 'remote-test'),
    createWebSocket: (url) => new FakeWebSocket(url) as unknown as WebSocket,
  });
  return { client, log, showToast, executeToolRequest, requestApproval, onPayloadLimit };
}

function relayMessage(type: string, extra: Record<string, unknown> = {}) {
  return {
    protocolVersion: '2026-07-remote-relay-v1',
    messageId: `msg_${type}`,
    timestamp: new Date().toISOString(),
    type,
    ...extra,
  };
}

describe('RemoteRelayClient resilience', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each(['BAD_MESSAGE', 'DEVICE_RESUME_UNAVAILABLE'])(
    'stops key enrollment safely on %s without fallback to a bearer',
    async (code) => {
      const key = (await createHostedDeviceKey())!;
      const { client, showToast } = makeClient();
      client.connect({ mode: 'hosted', relayUrl: OFFICIAL_HOSTED_RELAY_URL, deviceKey: key });
      const socket = FakeWebSocket.instances[0];
      socket.open();
      socket.receive(relayMessage('error', { code }));
      expect(client.getStatus().state).toBe('disconnected');
      expect(showToast).toHaveBeenCalledWith(
        expect.stringContaining('Cloud device authentication unavailable'),
      );
      await vi.advanceTimersByTimeAsync(30_000);
      expect(FakeWebSocket.instances).toHaveLength(1);
      expect(socket.sent.some((raw) => JSON.parse(raw).type === 'register_session')).toBe(false);
    },
  );

  it('refuses a remembered key on an arbitrary relay or combined with a bearer', async () => {
    const key = (await createHostedDeviceKey())!;
    const { client, showToast } = makeClient();
    client.connect({
      mode: 'self_hosted',
      relayUrl: 'wss://relay.example/session',
      deviceKey: key,
    });
    client.connect({
      mode: 'hosted',
      relayUrl: OFFICIAL_HOSTED_RELAY_URL,
      deviceKey: key,
      resumeCredential: 'ers_' + 'a'.repeat(64),
    });
    expect(FakeWebSocket.instances).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith('Remembered device keys are only for official Cloud.');
  });

  it('rejects an invalid signing challenge and prevents stale async proof from opening another session', async () => {
    const key = (await createHostedDeviceKey())!;
    const { client, showToast } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: OFFICIAL_HOSTED_RELAY_URL, deviceKey: key });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('device_challenge', { challenge: 'bad' }));
    await Promise.resolve();
    await Promise.resolve();
    expect(client.getStatus().state).toBe('disconnected');
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('authentication is unavailable'),
    );
    client.connect({ mode: 'hosted', relayUrl: OFFICIAL_HOSTED_RELAY_URL, deviceKey: key });
    const next = FakeWebSocket.instances[1];
    next.open();
    next.receive(relayMessage('device_challenge', { challenge: 'a'.repeat(64) }));
    client.disconnect();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(next.sent.some((raw) => JSON.parse(raw).type === 'register_session')).toBe(false);
  });

  it('schedules and performs reconnect after a transient close', async () => {
    const { client } = makeClient();

    client.connect({ mode: 'self_hosted', relayUrl: 'wss://relay.example/session' });
    expect(FakeWebSocket.instances).toHaveLength(1);
    FakeWebSocket.instances[0].open();

    FakeWebSocket.instances[0].close();

    expect(client.getStatus()).toMatchObject({
      state: 'connecting',
      reconnectAttempts: 1,
      nextReconnectDelayMs: 1000,
      lastError: 'Remote Relay disconnected',
    });

    await vi.advanceTimersByTimeAsync(1000);

    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(FakeWebSocket.instances[1].url).toBe('wss://relay.example/session');
  });

  it('uses only a bounded payload cap from an authenticated paired relay registration', () => {
    const { client, onPayloadLimit } = makeClient();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', { paired: false, maxPayloadSize: 8_388_608 }),
    );
    expect(onPayloadLimit).not.toHaveBeenCalled();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const paired = FakeWebSocket.instances[1];
    paired.open();
    paired.receive(
      relayMessage('session_registered', { paired: true, maxPayloadSize: 99_999_999 }),
    );
    paired.receive(relayMessage('session_registered', { paired: true, maxPayloadSize: 8_388_608 }));
    expect(onPayloadLimit).toHaveBeenCalledTimes(2);
    expect(onPayloadLimit).toHaveBeenLastCalledWith(8_388_608);
    // A legitimate legacy relay that omits the optional limit must restore
    // the conservative local default instead of retaining a stale cap.
    paired.receive(relayMessage('session_registered', { paired: true }));
    expect(onPayloadLimit).toHaveBeenLastCalledWith(undefined);
  });

  it('immediately forgets an owner-revoked device and never retries its old credential', async () => {
    const { client, showToast } = makeClient();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_revoked',
        resumeCredential: 'ers_' + 'a'.repeat(64),
      }),
    );
    expect(client.getStatus().state).toBe('paired');

    socket.receive(
      relayMessage('error', {
        sessionId: 'another-session',
        code: 'SESSION_REVOKED',
        message: 'Unrelated owner revoked a different session.',
      }),
    );
    expect(client.getStatus().state).toBe('paired');

    socket.receive(
      relayMessage('error', {
        sessionId: 'sess_revoked',
        code: 'SESSION_REVOKED',
        message: 'Device access removed by Cloud owner.',
      }),
    );
    expect(client.getStatus()).toMatchObject({
      state: 'disconnected',
      sessionId: undefined,
      pairingCode: undefined,
      nextReconnectDelayMs: undefined,
    });
    expect(client.getStatus().lastError).toMatch(/new pairing code/i);
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/new pairing code/i));
    await vi.advanceTimersByTimeAsync(65_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(socket.readyState).toBe(CLOSED);
  });

  it('stops using an already consumed Cloud pairing code after reconnect and explains recovery', async () => {
    const { client, showToast } = makeClient();
    client.connect({
      mode: 'hosted',
      relayUrl: 'wss://easyeda-mcp-pro.oaslananka.dev/remote/relay',
      pairingCode: 'EDA-ABCDEF12',
    });
    const first = FakeWebSocket.instances[0];
    first.open();
    first.receive(relayMessage('session_registered', { paired: true, sessionId: 'sess_first' }));
    expect(client.getStatus().state).toBe('paired');
    first.close();
    // A successful legacy pairing without a rotating resume credential must
    // stop now rather than open an unpaired connection or reuse its code.
    expect(client.getStatus()).toMatchObject({
      state: 'disconnected',
      sessionId: undefined,
    });
    expect(client.getStatus().lastError).toMatch(/new pairing code/i);
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/new pairing code/i));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    client.connect({
      mode: 'hosted',
      relayUrl: 'wss://easyeda-mcp-pro.oaslananka.dev/remote/relay',
      pairingCode: 'EDA-99887766',
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('rotates an in-memory owner device credential without replaying its one-time pairing code', async () => {
    const { client } = makeClient();
    const firstToken = 'ers_' + 'a'.repeat(64);
    const secondToken = 'ers_' + 'b'.repeat(64);
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const first = FakeWebSocket.instances[0];
    first.open();
    first.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_original',
        resumeCredential: firstToken,
      }),
    );
    expect(JSON.stringify(client.getStatus())).not.toContain(firstToken);
    first.close();
    await vi.advanceTimersByTimeAsync(1_000);
    const second = FakeWebSocket.instances[1];
    second.open();
    const resume = second.sent.map((s) => JSON.parse(s)).find((m) => m.type === 'register_session');
    expect(resume.pairingCode).toBeUndefined();
    expect(resume.resumeCredential).toBe(firstToken);
    second.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_after_restart',
        resumeCredential: secondToken,
      }),
    );
    second.close();
    // The reconnect backoff advances from one to two seconds.
    await vi.advanceTimersByTimeAsync(2_000);
    const third = FakeWebSocket.instances[2];
    third.open();
    const next = third.sent.map((s) => JSON.parse(s)).find((m) => m.type === 'register_session');
    expect(next.pairingCode).toBeUndefined();
    expect(next.resumeCredential).toBe(secondToken);
    client.disconnect();
    expect(JSON.stringify(client.getStatus())).not.toContain(secondToken);
  });

  it('rotates owner-bound Cloud session before its hard TTL without replaying a pairing code', async () => {
    vi.setSystemTime(new Date('2026-11-19T09:00:00Z'));
    const { client, log } = makeClient();
    const token = 'ers_' + 'd'.repeat(64);
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const initial = FakeWebSocket.instances[0];
    initial.open();
    initial.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_before_expiry',
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
        resumeCredential: token,
      }),
    );
    expect(client.getStatus().state).toBe('paired');
    // Keep the server heartbeat alive so only the session-renewal timer can
    // close the socket; a liveness timeout must not make this test pass.
    for (const delay of [15_000, 15_000, 15_000, 14_000]) {
      await vi.advanceTimersByTimeAsync(delay);
      initial.receive(relayMessage('heartbeat', { source: 'server' }));
    }
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(initial.readyState).toBe(OPEN);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toHaveBeenCalledWith('Cloud relay session nearing expiry; renewing device session');
    expect(initial.readyState).toBe(CLOSED);
    expect(client.getStatus()).toMatchObject({ state: 'connecting', sessionId: undefined });
    await vi.advanceTimersByTimeAsync(1_000);
    const next = FakeWebSocket.instances[1];
    next.open();
    const registration = next.sent
      .map((payload) => JSON.parse(payload))
      .find((message) => message.type === 'register_session');
    expect(registration.resumeCredential).toBe(token);
    expect(registration.pairingCode).toBeUndefined();
    // The new connection gets a new session ID; owner must reselect its document.
    next.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_fresh',
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
        resumeCredential: 'ers_' + 'e'.repeat(64),
      }),
    );
    expect(client.getStatus()).toMatchObject({ state: 'paired', sessionId: 'sess_fresh' });
    client.disconnect();
    await vi.advanceTimersByTimeAsync(121_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it.each([true, false])(
    'bounds renewal around an in-flight native response (settles=%s)',
    async (settles) => {
      vi.setSystemTime(new Date('2026-11-19T09:00:00Z'));
      let finish!: (value: unknown) => void;
      const execute = vi.fn(
        () =>
          new Promise<unknown>((resolve) => {
            finish = resolve;
          }),
      );
      const { client } = makeClient(undefined, execute);
      client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
      const socket = FakeWebSocket.instances[0];
      socket.open();
      socket.receive(
        relayMessage('session_registered', {
          paired: true,
          sessionId: 'sess_busy',
          expiresAt: new Date(Date.now() + 120_000).toISOString(),
          resumeCredential: 'ers_' + 'a'.repeat(64),
        }),
      );
      for (const delay of [15_000, 15_000, 15_000, 14_000]) {
        await vi.advanceTimersByTimeAsync(delay);
        socket.receive(relayMessage('heartbeat', { source: 'server' }));
      }
      socket.receive(
        relayMessage('tool_request', {
          toolName: 'schematic.listComponents',
          activeProjectHint: { projectName: 'Fixture', documentType: 'schematic' },
        }),
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(execute).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(socket.readyState).toBe(OPEN);
      if (settles) {
        finish({ items: [] });
        await vi.advanceTimersByTimeAsync(0);
        expect(socket.sent.map((payload) => JSON.parse(payload))).toContainEqual(
          expect.objectContaining({ type: 'tool_response', ok: true, result: { items: [] } }),
        );
        await vi.advanceTimersByTimeAsync(1_000);
        expect(socket.readyState).toBe(CLOSED);
      } else {
        for (const delay of [15_000, 15_000, 15_000, 14_999]) {
          socket.receive(relayMessage('heartbeat', { source: 'server' }));
          await vi.advanceTimersByTimeAsync(delay);
        }
        expect(socket.readyState).toBe(OPEN);
        await vi.advanceTimersByTimeAsync(1);
        expect(socket.readyState).toBe(CLOSED);
        const sent = socket.sent.length;
        finish({ items: [] });
        await vi.advanceTimersByTimeAsync(0);
        expect(socket.sent).toHaveLength(sent);
      }
      expect(execute).toHaveBeenCalledTimes(1);
      client.disconnect();
    },
  );

  it('keeps a paired socket until every overlapping native request has settled', async () => {
    vi.setSystemTime(new Date('2026-11-19T09:00:00Z'));
    let finishFirst!: (value: unknown) => void;
    let failSecond!: (error: Error) => void;
    const execute = vi
      .fn<ExecuteToolRequest>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            failSecond = reject;
          }),
      );
    const { client, log } = makeClient(undefined, execute);
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_concurrent',
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
        resumeCredential: 'ers_' + 'b'.repeat(64),
      }),
    );
    for (const delay of [15_000, 15_000, 15_000, 14_000]) {
      await vi.advanceTimersByTimeAsync(delay);
      socket.receive(relayMessage('heartbeat', { source: 'server' }));
    }
    for (const messageId of ['first', 'second']) {
      socket.receive(
        relayMessage('tool_request', {
          messageId,
          toolName: 'schematic.listComponents',
          activeProjectHint: { projectName: 'Fixture', documentType: 'schematic' },
        }),
      );
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(socket.readyState).toBe(OPEN);
    finishFirst({ items: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sent.map((payload) => JSON.parse(payload))).toContainEqual(
      expect.objectContaining({ type: 'tool_response', requestMessageId: 'first', ok: true }),
    );
    await vi.advanceTimersByTimeAsync(1_000);
    expect(socket.readyState).toBe(OPEN);
    expect(FakeWebSocket.instances).toHaveLength(1);
    failSecond(new Error('native read failed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.sent.map((payload) => JSON.parse(payload))).toContainEqual(
      expect.objectContaining({ type: 'tool_response', requestMessageId: 'second', ok: false }),
    );
    await vi.advanceTimersByTimeAsync(1_000);
    expect(socket.readyState).toBe(CLOSED);
    expect(log).toHaveBeenCalledWith('Cloud relay session nearing expiry; renewing device session');
    expect(execute).toHaveBeenCalledTimes(2);
    client.disconnect();
  });

  it('does not schedule renewal past a short remaining session lifetime', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_short',
        expiresAt: new Date(Date.now() + 500).toISOString(),
        resumeCredential: 'ers_' + 'a'.repeat(64),
      }),
    );
    await vi.advanceTimersByTimeAsync(499);
    expect(socket.readyState).toBe(OPEN);
    await vi.advanceTimersByTimeAsync(1);
    expect(socket.readyState).toBe(CLOSED);
    client.disconnect();
  });

  it('fails closed at session expiry without a trusted resume credential', async () => {
    vi.setSystemTime(new Date('2026-11-19T09:00:00Z'));
    const { client, showToast, log } = makeClient();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const initial = FakeWebSocket.instances[0];
    initial.open();
    initial.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_legacy',
        expiresAt: new Date(Date.now() + 120_000).toISOString(),
      }),
    );
    for (const delay of [15_000, 15_000, 15_000, 14_000]) {
      await vi.advanceTimersByTimeAsync(delay);
      initial.receive(relayMessage('heartbeat', { source: 'server' }));
    }
    await vi.advanceTimersByTimeAsync(1_000);
    expect(log).toHaveBeenCalledWith('Cloud relay session nearing expiry; renewing device session');
    expect(client.getStatus().state).toBe('disconnected');
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/new pairing code/i));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('ignores malformed or already expired registration deadlines without creating renewal timers', () => {
    vi.setSystemTime(new Date('2026-11-19T09:00:00Z'));
    const { client } = makeClient();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_malformed_deadline',
        expiresAt: 'invalid',
        resumeCredential: 'ers_' + 'a'.repeat(64),
      }),
    );
    expect(vi.getTimerCount()).toBe(1); // only the normal heartbeat interval
    socket.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_past_deadline',
        expiresAt: new Date(Date.now() - 1).toISOString(),
      }),
    );
    expect(vi.getTimerCount()).toBe(1);
    expect(socket.readyState).toBe(OPEN);
    client.disconnect();
  });

  it('fails closed when the server rejects an expired or revoked resume credential', async () => {
    const { client, showToast } = makeClient();
    client.connect({ mode: 'hosted', pairingCode: 'EDA-ABCDEF12' });
    const initial = FakeWebSocket.instances[0];
    initial.open();
    initial.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_one',
        resumeCredential: 'ers_' + 'c'.repeat(64),
      }),
    );
    initial.close();
    await vi.advanceTimersByTimeAsync(1_000);
    const reconnect = FakeWebSocket.instances[1];
    reconnect.open();
    reconnect.receive(
      relayMessage('session_registered', { paired: false, sessionId: 'sess_other' }),
    );
    expect(client.getStatus().state).toBe('disconnected');
    expect(showToast).toHaveBeenCalledWith(expect.stringMatching(/new pairing code/i));
    await vi.advanceTimersByTimeAsync(35_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('refreshes async native UUIDs before each hosted dispatch and fails closed after document switch', async () => {
    let focused:
      | { projectId: string; documentId: string; projectName: string; documentType: 'pcb' }
      | undefined = {
      projectId: 'project-one',
      documentId: 'pcb-one',
      projectName: 'Disposable',
      documentType: 'pcb',
    };
    const execute = vi.fn(async () => ({ components: [] }));
    const approve = vi.fn(async () => 'approved' as const);
    const client = new RemoteRelayClient({
      extensionVersion: '1.15.4',
      log: vi.fn(),
      showToast: vi.fn(),
      readActiveProject: async () => focused,
      executeToolRequest: execute,
      requestApproval: approve,
      timers: createRuntimeTimers(() => undefined, globalThis as any, 'native-uuid-test'),
      createWebSocket: (url) => new FakeWebSocket(url) as unknown as WebSocket,
    });
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    await vi.advanceTimersByTimeAsync(0);
    const register = socket.sent
      .map((m) => JSON.parse(m))
      .find((message) => message.type === 'register_session');
    expect(register.activeProject).toMatchObject({
      projectId: 'project-one',
      documentId: 'pcb-one',
    });

    const hint = { projectId: 'project-one', documentId: 'pcb-one', documentType: 'pcb' };
    socket.receive(
      relayMessage('tool_request', {
        toolName: 'pcb.listComponents',
        activeProjectHint: hint,
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);

    focused = { ...focused!, documentId: 'pcb-two' };
    socket.receive(
      relayMessage('tool_request', {
        toolName: 'pcb.listComponents',
        activeProjectHint: hint,
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(socket.sent.map((data) => JSON.parse(data))).toContainEqual(
      expect.objectContaining({
        type: 'tool_response',
        ok: false,
        error: expect.objectContaining({ code: 'PROJECT_INACTIVE' }),
      }),
    );

    socket.receive(
      relayMessage('approval_request', {
        approvalId: 'same-project-other-document',
        toolName: 'pcb.addText',
        riskLevel: 'write',
        activeProject: hint,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(approve).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(15_000);
    const heartbeats = socket.sent
      .map((data) => JSON.parse(data))
      .filter((message) => message.type === 'heartbeat');
    expect(heartbeats.at(-1)?.activeProject).toMatchObject({
      projectId: 'project-one',
      documentId: 'pcb-two',
    });

    focused = undefined; // native beta focus became unavailable
    socket.receive(
      relayMessage('tool_request', {
        toolName: 'pcb.listComponents',
        activeProjectHint: { ...hint, documentId: 'pcb-two' },
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('does not reconnect after explicit user disconnect', async () => {
    const { client } = makeClient();

    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    FakeWebSocket.instances[0].open();
    client.disconnect('user_disabled');

    await vi.advanceTimersByTimeAsync(30_000);

    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(client.getStatus()).toMatchObject({ state: 'disconnected', sessionId: undefined });
  });

  it('uses Web Crypto bytes for message ids when randomUUID is unavailable', () => {
    const getRandomValues = vi.fn((values: Uint8Array) => {
      values.fill(0xab);
      return values;
    });
    vi.stubGlobal('crypto', { getRandomValues });
    const mathRandom = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random must not be used for relay message ids');
    });
    const { client } = makeClient();

    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    const registration = JSON.parse(socket.sent[0]) as { messageId: string; type: string };
    expect(registration.type).toBe('register_session');
    expect(registration.messageId).toBe(`msg_${'ab'.repeat(16)}`);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('keeps message ids unique without Web Crypto and never falls back to Math.random', async () => {
    vi.stubGlobal('crypto', undefined);
    const mathRandom = vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random must not be used for relay message ids');
    });
    vi.setSystemTime(new Date('2026-08-22T00:00:00.000Z'));
    const { client } = makeClient();

    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('heartbeat', { source: 'server' }));
    await vi.advanceTimersByTimeAsync(15_000);

    const [registration, heartbeat] = socket.sent.map(
      (payload) => JSON.parse(payload) as { messageId: string; type: string },
    );
    expect(registration.type).toBe('register_session');
    expect(heartbeat.type).toBe('heartbeat');
    expect(registration.messageId).toMatch(/^msg_[0-9a-f]+_[0-9a-f]+$/);
    expect(heartbeat.messageId).toMatch(/^msg_[0-9a-f]+_[0-9a-f]+$/);
    expect(heartbeat.messageId).not.toBe(registration.messageId);
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it('updates heartbeat liveness without echoing server acknowledgements', () => {
    const { client } = makeClient();

    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('heartbeat'));

    expect(client.getStatus().lastHeartbeatAt).toBeDefined();
    const sentTypes = socket.sent.map((data) => JSON.parse(data).type);
    expect(sentTypes).toEqual(['register_session']);
  });

  it('sends project-bearing heartbeats periodically without echoing server acknowledgements', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    const countBeforeAck = socket.sent.length;
    socket.receive(relayMessage('heartbeat', { source: 'server' }));
    expect(socket.sent).toHaveLength(countBeforeAck);

    await vi.advanceTimersByTimeAsync(15_000);
    const heartbeats = socket.sent
      .map((message) => JSON.parse(message) as Record<string, unknown>)
      .filter((message) => message.type === 'heartbeat');
    expect(heartbeats).toEqual([
      expect.objectContaining({
        source: 'extension',
        activeProject: { projectName: 'Fixture', documentType: 'schematic' },
      }),
    ]);
    socket.receive(relayMessage('heartbeat', { source: 'server' }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(socket.readyState).toBe(OPEN);
  });

  it('rejects a tool request for a different active project before any EasyEDA API call', async () => {
    const execute = vi.fn(async () => ({ unexpectedlyExecuted: true }));
    const { client } = makeClient(undefined, execute);
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('session_registered', { paired: true, sessionId: 'sess_one' }));
    socket.receive(
      relayMessage('tool_request', {
        sessionId: 'sess_one',
        toolName: 'schematic.listComponents',
        activeProjectHint: { projectName: 'Different PCB', documentType: 'pcb' },
        input: { component: 'none' },
      }),
    );
    await Promise.resolve();
    expect(execute).not.toHaveBeenCalled();
    expect(socket.sent.map((m) => JSON.parse(m))).toContainEqual(
      expect.objectContaining({
        type: 'tool_response',
        ok: false,
        error: expect.objectContaining({ code: 'PROJECT_INACTIVE' }),
      }),
    );
  });

  it('probes a suspended Web editor heartbeat before discarding its paired session', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('session_registered', { paired: true, sessionId: 'sess_web' }));

    // Browser suspends all extension timers; wall clock advances without
    // executing any callback. The first resumed tick must probe, not close.
    vi.setSystemTime(Date.now() + 90_000);
    await vi.advanceTimersByTimeAsync(15_000);

    expect(socket.readyState).toBe(OPEN);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(client.getStatus()).toMatchObject({ state: 'paired', sessionId: 'sess_web' });
    expect(socket.sent.map((message) => JSON.parse(message))).toContainEqual(
      expect.objectContaining({ type: 'heartbeat', source: 'extension' }),
    );

    socket.receive(relayMessage('heartbeat', { source: 'server' }));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(socket.readyState).toBe(OPEN);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('still replaces an unresponsive socket after a suspended timer probe', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    vi.setSystemTime(Date.now() + 90_000);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(socket.readyState).toBe(OPEN);

    // The socket did not acknowledge the probe during the next normal tick.
    await vi.advanceTimersByTimeAsync(15_000);
    expect(socket.readyState).toBe(CLOSED);
    expect(client.getStatus()).toMatchObject({ state: 'connecting', reconnectAttempts: 1 });
  });

  it('replaces a dead socket even when every timer callback is throttled', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', {
        paired: true,
        sessionId: 'sess_web',
        resumeCredential: 'ers_' + 'a'.repeat(64),
      }),
    );
    // A background Web editor tab runs the 15 second sweep about once a minute,
    // and a native socket reports no close when the server restarts.
    const throttledSweep = async () => {
      vi.setSystemTime(Date.now() + 60_000);
      await vi.advanceTimersByTimeAsync(15_000);
    };

    await throttledSweep();
    expect(socket.readyState).toBe(OPEN);

    await throttledSweep();
    expect(socket.readyState).toBe(CLOSED);
    expect(client.getStatus()).toMatchObject({ state: 'connecting', reconnectAttempts: 1 });
  });

  it('keeps an answering socket while every timer callback is throttled', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('session_registered', { paired: true, sessionId: 'sess_web' }));

    for (let sweep = 0; sweep < 5; sweep++) {
      vi.setSystemTime(Date.now() + 60_000);
      await vi.advanceTimersByTimeAsync(15_000);
      socket.receive(relayMessage('heartbeat', { source: 'server' }));
    }

    expect(socket.readyState).toBe(OPEN);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it.each(['hosted', 'self_hosted'] as const)(
    'does not treat reflected extension heartbeats as server liveness (%s)',
    async (mode) => {
      const { client, log } = makeClient();
      client.connect({ mode, relayUrl: 'wss://relay.example/session' });
      const socket = FakeWebSocket.instances[0];
      socket.open();
      socket.receive(relayMessage('heartbeat', { source: 'server' }));
      const confirmedAt = client.getStatus().lastHeartbeatAt;

      // EasyEDA may reflect the actual outbound frame even if the server is
      // unreachable. Only a server acknowledgement proves remote liveness.
      for (let tick = 0; tick < 3; tick++) {
        await vi.advanceTimersByTimeAsync(15_000);
        const sent = JSON.parse(socket.sent.at(-1)!) as Record<string, unknown>;
        expect(sent).toMatchObject({ type: 'heartbeat', source: 'extension' });
        socket.receive(sent);
      }

      expect(client.getStatus().lastHeartbeatAt).toBe(confirmedAt);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(socket.readyState).toBe(CLOSED);
      expect(client.getStatus()).toMatchObject({ state: 'connecting', reconnectAttempts: 1 });
      expect(log).toHaveBeenCalledWith('Remote Relay heartbeat stale; closing socket to reconnect');
      client.disconnect();
    },
  );

  it('closes stale heartbeat sockets so the normal close path reconnects', async () => {
    const { client, log } = makeClient();

    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    await vi.advanceTimersByTimeAsync(60_001);

    expect(socket.readyState).toBe(CLOSED);
    expect(client.getStatus()).toMatchObject({
      state: 'connecting',
      reconnectAttempts: 1,
      nextReconnectDelayMs: 1000,
    });
    expect(log).toHaveBeenCalledWith('Remote Relay heartbeat stale; closing socket to reconnect');
  });

  it('does not label a sent pairing code as accepted before server confirmation', () => {
    const { client } = makeClient();
    client.connect({
      mode: 'self_hosted',
      relayUrl: 'wss://relay.example/session',
      pairingCode: 'EDA-ABCDEF12',
    });
    FakeWebSocket.instances[0].open();
    expect(client.getStatus().state).toBe('connected');
  });

  it('refuses cleartext and credential-bearing Remote Relay URLs', () => {
    const { client } = makeClient();
    expect(() =>
      client.connect({ mode: 'self_hosted', relayUrl: 'ws://insecure.example/session' }),
    ).toThrow(/secure wss/i);
    expect(() =>
      client.connect({ mode: 'self_hosted', relayUrl: 'wss://user:pass@relay.example/session' }),
    ).toThrow(/secure wss/i);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it('records the paired session id from the relay registration response', () => {
    const { client } = makeClient();

    client.connect({
      mode: 'hosted',
      relayUrl: 'wss://relay.example/session',
      pairingCode: '123456',
    });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(relayMessage('session_registered', { paired: true, sessionId: 'sess_1' }));

    expect(client.getStatus()).toMatchObject({
      state: 'paired',
      sessionId: 'sess_1',
      pairingCode: undefined,
    });
  });

  it('returns the explicit user approval decision to the relay', async () => {
    const { client, requestApproval } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    socket.receive(
      relayMessage('approval_request', {
        approvalId: 'appr_1',
        toolName: 'schematic.addText',
        riskLevel: 'write',
        actionSummary: 'Add a schematic note',
        inputHash: '1234567890abcdef',
        activeProject: { projectName: 'Fixture', documentType: 'schematic' },
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(requestApproval).toHaveBeenCalledWith({
      approvalId: 'appr_1',
      toolName: 'schematic.addText',
      riskLevel: 'write',
      actionSummary: 'Add a schematic note',
      inputHash: '1234567890abcdef',
      activeProject: { projectName: 'Fixture', documentType: 'schematic' },
      expiresAt: expect.any(String),
    });
    const approvalResult = socket.sent
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .find((message) => message.type === 'approval_result');
    expect(approvalResult).toMatchObject({
      type: 'approval_result',
      approvalId: 'appr_1',
      result: 'approved',
    });
  });

  it('rejects an approval for a stale EasyEDA project without opening a confirmation dialog', async () => {
    const { client, requestApproval } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    socket.receive(
      relayMessage('session_registered', { paired: true, sessionId: 'sess_approved' }),
    );
    socket.receive(
      relayMessage('approval_request', {
        approvalId: 'appr_wrong_project',
        sessionId: 'sess_approved',
        toolName: 'schematic.addText',
        riskLevel: 'write',
        activeProject: { projectName: 'Another PCB', documentType: 'pcb' },
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    await Promise.resolve();
    expect(requestApproval).not.toHaveBeenCalled();
    expect(socket.sent.map((value) => JSON.parse(value))).toContainEqual(
      expect.objectContaining({
        type: 'approval_result',
        approvalId: 'appr_wrong_project',
        result: 'rejected',
      }),
    );
  });

  it('does not open duplicate approval prompts for the same approval id', async () => {
    let resolveDecision: ((decision: 'rejected') => void) | undefined;
    const requestApproval = vi.fn(
      async () =>
        await new Promise<'rejected'>((resolve) => {
          resolveDecision = resolve;
        }),
    );
    const { client } = makeClient(requestApproval);
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    const request = relayMessage('approval_request', {
      approvalId: 'appr_duplicate',
      activeProject: { projectName: 'Fixture', documentType: 'schematic' },
      toolName: 'schematic.addText',
      riskLevel: 'write',
      actionSummary: 'Add a schematic note',
      inputHash: 'hash',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });

    socket.receive(request);
    socket.receive(request);
    expect(requestApproval).toHaveBeenCalledTimes(1);

    resolveDecision?.('rejected');
    await Promise.resolve();
    await Promise.resolve();
    const decisions = socket.sent
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .filter((message) => message.type === 'approval_result');
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ approvalId: 'appr_duplicate', result: 'rejected' });
  });
});

describe('RemoteRelayClient approval session binding', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('ignores malformed approval requests without prompting or replying', async () => {
    const { client, requestApproval } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    socket.receive(
      relayMessage('approval_request', {
        approvalId: '',
        toolName: '',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    await Promise.resolve();

    expect(requestApproval).not.toHaveBeenCalled();
    expect(
      socket.sent
        .map((data) => JSON.parse(data))
        .filter((message) => message.type === 'approval_result'),
    ).toHaveLength(0);
  });

  it('does not deliver a pending approval result on a replacement socket', async () => {
    let resolveDecision: ((decision: 'approved') => void) | undefined;
    const requestApproval = vi.fn(
      async () =>
        await new Promise<'approved'>((resolve) => {
          resolveDecision = resolve;
        }),
    );
    const { client } = makeClient(requestApproval);
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const originalSocket = FakeWebSocket.instances[0];
    originalSocket.open();
    originalSocket.receive(
      relayMessage('approval_request', {
        approvalId: 'appr_stale',
        activeProject: { projectName: 'Fixture', documentType: 'schematic' },
        toolName: 'schematic.addText',
        riskLevel: 'write',
        actionSummary: 'Add a schematic note',
        inputHash: 'hash',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    expect(requestApproval).toHaveBeenCalledTimes(1);

    originalSocket.close();
    await vi.advanceTimersByTimeAsync(1_000);
    const replacementSocket = FakeWebSocket.instances[1];
    replacementSocket.open();

    resolveDecision?.('approved');
    await Promise.resolve();
    await Promise.resolve();

    const approvalResults = [...originalSocket.sent, ...replacementSocket.sent]
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .filter((message) => message.type === 'approval_result');
    expect(approvalResults).toHaveLength(0);
  });

  it('returns a structured error when a tool request omits its name', async () => {
    const { client } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    socket.receive(relayMessage('tool_request', { input: {} }));
    await Promise.resolve();
    await Promise.resolve();

    const response = socket.sent
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .find((message) => message.type === 'tool_response');
    expect(response).toMatchObject({
      type: 'tool_response',
      ok: false,
      error: { code: 'REMOTE_TOOL_NAME_MISSING' },
    });
  });

  it('returns a structured error when Remote Relay execution is disabled', async () => {
    const { client } = makeClient(undefined, null);
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    socket.receive(
      relayMessage('tool_request', {
        toolName: 'schematic.listComponents',
        activeProjectHint: { projectName: 'Fixture', documentType: 'schematic' },
        input: {},
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    const response = socket.sent
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .find((message) => message.type === 'tool_response');
    expect(response).toMatchObject({
      type: 'tool_response',
      ok: false,
      error: { code: 'REMOTE_EXECUTION_NOT_ENABLED' },
    });
  });

  it('serializes execution failures on the originating active socket', async () => {
    const executeToolRequest = vi.fn(async () => {
      throw Object.assign(new Error('fixture execution failed'), { code: 'FIXTURE_FAILURE' });
    });
    const { client } = makeClient(undefined, executeToolRequest);
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();

    socket.receive(
      relayMessage('tool_request', {
        toolName: 'schematic.listComponents',
        activeProjectHint: { projectName: 'Fixture', documentType: 'schematic' },
        input: {},
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    const response = socket.sent
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .find((message) => message.type === 'tool_response');
    expect(response).toMatchObject({
      type: 'tool_response',
      ok: false,
      error: { code: 'FIXTURE_FAILURE', message: 'fixture execution failed' },
    });
  });

  it('does not deliver a pending tool response on a replacement socket', async () => {
    let resolveResult: ((result: { ok: true }) => void) | undefined;
    const executeToolRequest = vi.fn(
      async () =>
        await new Promise<{ ok: true }>((resolve) => {
          resolveResult = resolve;
        }),
    );
    const { client } = makeClient(
      vi.fn(async () => 'approved' as const),
      executeToolRequest,
    );
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const originalSocket = FakeWebSocket.instances[0];
    originalSocket.open();
    originalSocket.receive(
      relayMessage('tool_request', {
        toolName: 'schematic.listComponents',
        activeProjectHint: { projectName: 'Fixture', documentType: 'schematic' },
        input: {},
      }),
    );
    await Promise.resolve();
    expect(executeToolRequest).toHaveBeenCalledTimes(1);

    originalSocket.close();
    await vi.advanceTimersByTimeAsync(1_000);
    const replacementSocket = FakeWebSocket.instances[1];
    replacementSocket.open();

    resolveResult?.({ ok: true });
    await Promise.resolve();
    await Promise.resolve();

    const responses = [...originalSocket.sent, ...replacementSocket.sent]
      .map((data) => JSON.parse(data) as Record<string, unknown>)
      .filter((message) => message.type === 'tool_response');
    expect(responses).toHaveLength(0);
  });

  it('ignores approval messages received from a disconnected socket', async () => {
    const { client, requestApproval } = makeClient();
    client.connect({ mode: 'hosted', relayUrl: 'wss://relay.example/session' });
    const socket = FakeWebSocket.instances[0];
    socket.open();
    client.disconnect('user_disabled');

    socket.receive(
      relayMessage('approval_request', {
        approvalId: 'appr_disconnected',
        toolName: 'schematic.addText',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    await Promise.resolve();

    expect(requestApproval).not.toHaveBeenCalled();
  });
});
