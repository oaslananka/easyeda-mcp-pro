import { signHostedDeviceChallenge, type HostedDeviceKey } from './hosted-device-trust.js';
import { validateCustomRemoteRelayUrl } from './connection-policy.js';
import type { RuntimeTimerHandle, RuntimeTimers } from './runtime-timers.js';

export type RemoteRelayMode = 'disabled' | 'hosted' | 'self_hosted';
export type RemoteRelayState = 'disconnected' | 'connecting' | 'connected' | 'paired';

export interface RemoteActiveProject {
  projectId?: string;
  documentId?: string;
  projectName?: string;
  documentType: 'schematic' | 'pcb' | 'unknown';
  url?: string;
}

export interface RemoteRelayStatus {
  mode: RemoteRelayMode;
  state: RemoteRelayState;
  relayUrl?: string;
  sessionId?: string;
  pairingCode?: string;
  activeProject?: RemoteActiveProject;
  lastError?: string;
  lastConnectedAt?: string;
  lastHeartbeatAt?: string;
  reconnectAttempts?: number;
  nextReconnectDelayMs?: number;
}

export type RemoteApprovalDecision = 'approved' | 'rejected' | 'timeout';

export interface RemoteApprovalPrompt {
  approvalId: string;
  toolName: string;
  riskLevel: string;
  actionSummary: string;
  inputHash: string;
  activeProject?: RemoteActiveProject;
  expiresAt: string;
}

interface RemoteRelayClientOptions {
  extensionVersion: string;
  log: (message: string, data?: unknown) => void;
  showToast: (message: string) => void;
  readActiveProject: (
    mode: RemoteRelayMode,
  ) => RemoteActiveProject | undefined | Promise<RemoteActiveProject | undefined>;
  executeToolRequest?: (toolName: string, input: unknown) => Promise<unknown>;
  requestApproval?: (request: RemoteApprovalPrompt) => Promise<RemoteApprovalDecision>;
  onPayloadLimit?: (maxBytes: number | undefined) => void;
  /** Called only after the server confirms a trusted Hosted Cloud device. */
  onTrustedCredential?: (credential: string, freshOwnerConsent: boolean) => void;
  onTrustedDeviceKey?: (key: HostedDeviceKey) => void;
  /** Clear persisted trust on owner disconnect, revocation or failed resume. */
  onTrustedCredentialInvalidated?: () => void;
  timers: RuntimeTimers;
  createWebSocket: (url: string) => WebSocket;
}

interface RemoteRelayConnectInput {
  mode: Exclude<RemoteRelayMode, 'disabled'>;
  relayUrl?: string;
  pairingCode?: string;
  resumeCredential?: string;
  rememberHostedDevice?: boolean;
  deviceKey?: HostedDeviceKey;
}

interface RemoteEnvelope {
  protocolVersion: '2026-07-remote-relay-v1';
  messageId: string;
  type: string;
  sessionId?: string;
  timestamp: string;
  [key: string]: unknown;
}

function pairedRelayPayloadLimit(message: RemoteEnvelope): number | undefined {
  const n = message.maxPayloadSize;
  // Only trust the bounded cap from a confirmed relay pairing; never derive
  // permission or transport limits from a requested tool payload.
  if (message.paired !== true || typeof n !== 'number' || !Number.isInteger(n)) return undefined;
  return n >= 1024 && n <= 10 * Math.pow(2, 20) ? n : undefined;
}

const PROTOCOL_VERSION = '2026-07-remote-relay-v1';
export const OFFICIAL_HOSTED_RELAY_URL = 'wss://easyeda-mcp-pro.oaslananka.dev/remote/relay';
const DEFAULT_HOSTED_RELAY_URL = OFFICIAL_HOSTED_RELAY_URL;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const HEARTBEAT_LIVENESS_MS = 45_000;
const HEARTBEAT_SWEEP_MS = 15_000;
// Renew through an authenticated device-resume handshake before the hard
// gateway session TTL; never extend the TTL by sending a heartbeat.
const SESSION_RECONNECT_MARGIN_MS = 60_000;

let fallbackMessageSequence = 0;

function makeMessageId(): string {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto?.randomUUID === 'function') return webCrypto.randomUUID();
  if (typeof webCrypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    webCrypto.getRandomValues(bytes);
    return `msg_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  }

  // Last-resort uniqueness only: when Web Crypto is unavailable, do not pretend
  // Math.random() provides a security property. The sequence prevents same-tick
  // collisions within this extension process.
  fallbackMessageSequence = (fallbackMessageSequence + 1) % Number.MAX_SAFE_INTEGER;
  return `msg_${Date.now().toString(16)}_${fallbackMessageSequence.toString(16)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Refuse remote actions if the current EasyEDA editor differs from the gateway's project. */
function matchesActiveProject(
  hint: Record<string, unknown>,
  current: RemoteActiveProject | undefined,
): boolean {
  if (!current) return false;
  const fields = ['projectId', 'documentId', 'projectName', 'documentType', 'url'] as const;
  const identityFields = ['projectId', 'projectName', 'url'];
  if (!identityFields.some((field) => typeof hint[field] === 'string')) return false;
  return fields.every((field) => {
    const expected = hint[field];
    return typeof expected !== 'string' || current[field] === expected;
  });
}

function errorToRelayError(error: unknown): { code: string; message: string; suggestion?: string } {
  const record = isRecord(error) ? error : {};
  return {
    code: typeof record.code === 'string' ? record.code : 'EASYEDA_API_ERROR',
    message:
      error instanceof Error
        ? error.message
        : typeof record.message === 'string'
          ? record.message
          : String(error),
    suggestion:
      typeof record.suggestion === 'string'
        ? record.suggestion
        : 'Check EasyEDA Pro and extension logs.',
  };
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return value !== null && typeof value === 'object' && 'then' in value;
}

function nowIso(): string {
  return new Date().toISOString();
}

function approvalMetadata(message: RemoteEnvelope): {
  toolName: string;
  actionSummary: string;
  expiresAt: string;
} {
  const toolName = typeof message.toolName === 'string' ? message.toolName : '';
  const actionSummary =
    typeof message.actionSummary === 'string' ? message.actionSummary : toolName || 'Remote action';
  const expiresAt = typeof message.expiresAt === 'string' ? message.expiresAt : nowIso();
  return { toolName, actionSummary, expiresAt };
}

export class RemoteRelayClient {
  private socket: WebSocket | null = null;
  private status: RemoteRelayStatus = { mode: 'disabled', state: 'disconnected' };
  private desiredConnection: RemoteRelayConnectInput | null = null;
  private reconnectTimer: RuntimeTimerHandle | null = null;
  private heartbeatTimer: RuntimeTimerHandle | null = null;
  private sessionRenewalTimer: RuntimeTimerHandle | null = null;
  private lastHeartbeatSweepAtMs: number | null = null;
  private readonly pendingApprovalIds = new Set<string>();
  private readonly inFlightToolRequests = new WeakMap<WebSocket, number>();

  constructor(private readonly options: RemoteRelayClientOptions) {}

  connect(input: RemoteRelayConnectInput): void {
    this.disconnect('replaced');
    const relayUrl = validateCustomRemoteRelayUrl(input.relayUrl ?? DEFAULT_HOSTED_RELAY_URL);
    if (
      input.deviceKey &&
      (input.mode !== 'hosted' || relayUrl !== OFFICIAL_HOSTED_RELAY_URL || input.resumeCredential)
    ) {
      this.options.showToast('Remembered device keys are only for official Cloud.');
      return;
    }
    this.desiredConnection = { ...input, relayUrl };
    this.status = {
      mode: input.mode,
      state: 'connecting',
      relayUrl,
      pairingCode: input.pairingCode,
      activeProject: undefined,
      reconnectAttempts: 0,
    };
    this.options.showToast(
      input.mode === 'hosted'
        ? 'Connecting to EasyEDA MCP Pro Cloud…'
        : 'Connecting to Custom Cloud…',
    );
    this.openSocket(this.desiredConnection);
  }

  disconnect(reason: 'user_disabled' | 'replaced' | 'disconnected' = 'user_disabled'): void {
    if (reason === 'user_disabled' && this.status.mode === 'hosted') {
      this.options.onTrustedCredentialInvalidated?.();
    }
    this.desiredConnection = null;
    this.clearReconnectTimer();
    this.clearHeartbeatTimer();
    this.clearSessionRenewalTimer();

    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        this.sendOnSocket(socket, { type: 'session_closed', reason });
        socket.close();
      } catch (error) {
        this.options.log('Remote Relay close failed', error);
      }
    }
    this.status = {
      ...this.status,
      state: 'disconnected',
      sessionId: undefined,
      pairingCode: undefined,
      nextReconnectDelayMs: undefined,
    };
  }

  getStatus(): RemoteRelayStatus {
    // A native focus read is async; report only the last confirmed snapshot.
    return { ...this.status };
  }

  private readCurrentProject():
    RemoteActiveProject | undefined | Promise<RemoteActiveProject | undefined> {
    try {
      const focus = this.options.readActiveProject(this.status.mode);
      return isPromiseLike(focus) ? Promise.resolve(focus).catch(() => undefined) : focus;
    } catch {
      return undefined; // Beta native focus API failures are not authorization.
    }
  }

  private openSocket(input: RemoteRelayConnectInput): void {
    if (!input.relayUrl) return;
    this.clearReconnectTimer();

    try {
      const socket = this.options.createWebSocket(input.relayUrl);
      this.socket = socket;
      socket.onopen = () => {
        void this.handleOpen(socket, input.pairingCode);
      };
      socket.onmessage = (event) => this.handleMessage(socket, event.data);
      socket.onerror = () => this.handleSocketError(socket, 'Remote Relay socket error');
      socket.onclose = () => this.handleClose(socket);
    } catch (error) {
      this.socket = null;
      const details = isRecord(error) ? error : {};
      if (details.code === 'REMOTE_SOCKET_UNAVAILABLE') {
        const message =
          error instanceof Error ? error.message : 'EasyEDA native WebSocket unavailable.';
        this.desiredConnection = null;
        this.status = {
          ...this.status,
          state: 'disconnected',
          pairingCode: undefined,
          lastError: message,
          nextReconnectDelayMs: undefined,
        };
        this.options.showToast(message);
        return;
      }
      this.scheduleReconnect(`Remote Relay failed to start: ${String(error)}`);
    }
  }

  private handleOpen(socket: WebSocket, pairingCode?: string): void {
    if (socket !== this.socket) return;
    const focus = this.readCurrentProject();
    if (isPromiseLike(focus)) {
      void focus.then((project) => this.registerOpenSocket(socket, pairingCode, project));
    } else {
      this.registerOpenSocket(socket, pairingCode, focus);
    }
  }

  private registerOpenSocket(
    socket: WebSocket,
    pairingCode: string | undefined,
    activeProject: RemoteActiveProject | undefined,
  ): void {
    if (socket !== this.socket || socket.readyState !== 1) return;
    const timestamp = nowIso();
    this.status = {
      ...this.status,
      // A code sent by this client is not confirmation that the gateway paired it.
      state: 'connected',
      lastConnectedAt: timestamp,
      lastHeartbeatAt: timestamp,
      activeProject,
      nextReconnectDelayMs: undefined,
      lastError: undefined,
    };
    this.startHeartbeatTimer();
    if (this.desiredConnection?.deviceKey) {
      this.send({ type: 'device_challenge_request' });
      return;
    }
    this.sendRegistration(socket, pairingCode, activeProject);
  }

  private sendRegistration(
    socket: WebSocket,
    pairingCode: string | undefined,
    activeProject: RemoteActiveProject | undefined,
    deviceProof?: { publicKey: string; signature: string },
  ): void {
    this.sendForSocket(socket, {
      type: 'register_session',
      ...(deviceProof ? { deviceProof } : {}),
      extensionVersion: this.options.extensionVersion,
      mode: this.status.mode,
      ...(pairingCode ? { pairingCode } : {}),
      ...(!pairingCode && this.desiredConnection?.resumeCredential
        ? { resumeCredential: this.desiredConnection.resumeCredential }
        : {}),
      activeProject,
      capabilities: ['local_bridge_proxy'],
    });
    this.options.showToast(
      pairingCode
        ? 'Remote Relay connected; waiting for pairing confirmation'
        : 'Remote Relay connected',
    );
  }

  private async handleDeviceChallenge(socket: WebSocket, message: RemoteEnvelope): Promise<void> {
    const connection = this.desiredConnection;
    const key = connection?.deviceKey;
    if (!key || typeof message.challenge !== 'string' || this.status.state !== 'connected') return;
    const signature = await signHostedDeviceChallenge(key, message.challenge);
    if (socket !== this.socket || connection !== this.desiredConnection) return;
    if (!signature) {
      this.disconnect('user_disabled');
      this.options.showToast('Cloud device authentication is unavailable. Reconnect explicitly.');
      return;
    }
    const activeProject = await this.readCurrentProject();
    if (socket !== this.socket || connection !== this.desiredConnection) return;
    this.status = { ...this.status, activeProject };
    this.sendRegistration(socket, connection.pairingCode, activeProject, {
      publicKey: key.publicKey,
      signature,
    });
  }

  private pairingFailed(message: RemoteEnvelope): boolean {
    const connection = this.desiredConnection;
    if (!connection) return false;
    if (connection.deviceKey) return message.paired !== true || message.deviceKeyAccepted !== true;
    return (
      message.paired === false && Boolean(connection.pairingCode || connection.resumeCredential)
    );
  }

  private handleSessionRegistered(message: RemoteEnvelope): void {
    if (this.pairingFailed(message)) {
      // Pairing codes are single-use: a reconnect cannot reuse one from
      // the previous session, nor stay silently connected without an owner.
      const hint =
        this.status.mode === 'hosted'
          ? 'Cloud pairing failed or expired. Generate a new pairing code in Cloud, then choose Connect Cloud again.'
          : 'Remote pairing failed or expired. Generate a new pairing code, then reconnect explicitly.';
      this.disconnect('user_disabled');
      this.status = { ...this.status, lastError: hint };
      this.options.showToast(hint);
      return;
    }
    if (message.paired === true) this.rememberPairedCredential(message);
    this.options.onPayloadLimit?.(pairedRelayPayloadLimit(message));
    this.status = {
      ...this.status,
      state: message.paired ? 'paired' : 'connected',
      pairingCode: undefined,
      sessionId: typeof message.sessionId === 'string' ? message.sessionId : this.status.sessionId,
    };
    this.scheduleSessionRenewal(message);
    return;
  }

  private scheduleSessionRenewal(message: RemoteEnvelope): void {
    this.clearSessionRenewalTimer();
    if (message.paired !== true || typeof message.expiresAt !== 'string') return;
    const expiresAt = Date.parse(message.expiresAt);
    const remainingMs = expiresAt - Date.now();
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) return;
    // This timer only closes the old socket. The existing reconnect path
    // must present a current owner-bound credential; the server may preserve the exact selected document.
    const delay = Math.min(remainingMs, Math.max(1_000, remainingMs - SESSION_RECONNECT_MARGIN_MS));
    const socket = this.socket;
    if (!socket) return;
    this.scheduleRenewalAttempt(socket, expiresAt, delay);
  }

  private scheduleRenewalAttempt(socket: WebSocket, expiresAt: number, delay: number): void {
    this.sessionRenewalTimer = this.options.timers.setTimeout(() => {
      this.sessionRenewalTimer = null;
      if (socket !== this.socket || this.status.state !== 'paired') return;
      // A proactive rotation should not discard a native response that can still
      // arrive within the original session lifetime. Never extend that lifetime.
      const remaining = expiresAt - Date.now();
      if ((this.inFlightToolRequests.get(socket) ?? 0) > 0 && remaining > 0) {
        this.scheduleRenewalAttempt(socket, expiresAt, Math.min(1_000, remaining));
        return;
      }
      this.options.log('Cloud relay session nearing expiry; renewing device session');
      try {
        socket.close();
      } catch (error) {
        this.options.log('Cloud relay renewal socket close failed', error);
        this.scheduleReconnect('Cloud relay session expired');
      }
    }, delay);
  }

  private clearSessionRenewalTimer(): void {
    if (!this.sessionRenewalTimer) return;
    this.options.timers.clearTimeout(this.sessionRenewalTimer);
    this.sessionRenewalTimer = null;
  }

  private rememberPairedCredential(message: RemoteEnvelope): void {
    const connection = this.desiredConnection;
    if (!connection) return;
    const credential =
      connection.mode === 'hosted' &&
      typeof message.resumeCredential === 'string' &&
      /^ers_[a-f0-9]{64}$/.test(message.resumeCredential)
        ? message.resumeCredential
        : undefined;
    // A consumed one-time code must never be replayed during reconnect.
    this.desiredConnection = {
      ...connection,
      pairingCode: undefined,
      ...(credential ? { resumeCredential: credential } : {}),
    };
    if (connection.deviceKey && connection.pairingCode && message.deviceKeyAccepted === true) {
      this.options.onTrustedDeviceKey?.(connection.deviceKey);
    }
    if (credential && connection.rememberHostedDevice && !connection.deviceKey) {
      this.options.onTrustedCredential?.(credential, Boolean(connection.pairingCode));
    }
  }

  private handleRevokedSession(message: RemoteEnvelope): void {
    if (!this.status.sessionId || message.sessionId !== this.status.sessionId) return;
    // Server-side owner revocation is final: erase the in-memory device bearer
    // and stop retries immediately, including native sockets without onclose.
    this.disconnect('user_disabled');
    const hint = 'Cloud device access removed. Generate a new pairing code to reconnect.';
    this.status = { ...this.status, lastError: hint };
    this.options.showToast(hint);
  }

  private handleMessage(socket: WebSocket, data: unknown): void {
    if (socket !== this.socket) return;
    const text = typeof data === 'string' ? data : '';
    let message: RemoteEnvelope | undefined;
    try {
      message = JSON.parse(text) as RemoteEnvelope;
    } catch {
      this.options.log('Remote Relay ignored non-JSON message');
      return;
    }
    if (message.protocolVersion !== PROTOCOL_VERSION) {
      this.send({
        type: 'error',
        code: 'RELAY_VERSION_UNSUPPORTED',
        message: 'Unsupported relay protocol version',
      });
      return;
    }
    if (message.type === 'device_challenge') {
      void this.handleDeviceChallenge(socket, message);
      return;
    }
    if (message.type === 'session_registered') {
      this.handleSessionRegistered(message);
      return;
    }
    if (message.type === 'error') {
      this.handleRelayError(message);
      return;
    }
    if (message.type === 'heartbeat') {
      // Native SYS_WebSocket may reflect our own heartbeat. Only a server
      // acknowledgement (including the legacy source-less form) proves liveness.
      // Never echo the acknowledgement back to the gateway.
      if (message.source !== 'extension') {
        this.status = { ...this.status, lastHeartbeatAt: nowIso() };
      }
      return;
    }
    if (message.type === 'approval_request') {
      void this.handleApprovalRequest(socket, message);
      return;
    }
    if (message.type === 'tool_request') {
      void this.trackToolRequest(socket, message);
    }
  }

  private handleRelayError(message: RemoteEnvelope): void {
    if (
      this.desiredConnection?.deviceKey &&
      (message.code === 'BAD_MESSAGE' || message.code === 'DEVICE_RESUME_UNAVAILABLE') &&
      this.status.state === 'connected'
    ) {
      // Old server or temporary store failure: retain existing trusted key,
      // never silently fall back to a legacy bearer or loop on registration.
      this.disconnect('disconnected');
      this.options.showToast(
        'Cloud device authentication unavailable. Reconnect when Cloud is ready.',
      );
      return;
    }
    if (message.code === 'DEVICE_PROOF_INVALID') {
      this.disconnect('user_disabled');
      this.options.showToast('Cloud device authentication failed. Reconnect explicitly.');
      return;
    }
    if (message.code === 'SESSION_REVOKED') {
      this.handleRevokedSession(message);
      return;
    }
  }

  private async trackToolRequest(socket: WebSocket, message: RemoteEnvelope): Promise<void> {
    this.inFlightToolRequests.set(socket, (this.inFlightToolRequests.get(socket) ?? 0) + 1);
    try {
      await this.handleToolRequest(socket, message);
    } finally {
      const remaining = (this.inFlightToolRequests.get(socket) ?? 1) - 1;
      if (remaining === 0) this.inFlightToolRequests.delete(socket);
      else this.inFlightToolRequests.set(socket, remaining);
    }
  }

  private rejectChangedApprovalProject(
    socket: WebSocket,
    message: RemoteEnvelope,
    approvalId: string,
  ): boolean | Promise<boolean> {
    if (!isRecord(message.activeProject) && this.status.mode !== 'hosted') return false;
    const check = (current: RemoteActiveProject | undefined): boolean => {
      if (socket !== this.socket) return true;
      this.status = { ...this.status, activeProject: current };
      if (isRecord(message.activeProject) && matchesActiveProject(message.activeProject, current)) {
        return false;
      }
      this.sendForSocket(socket, { type: 'approval_result', approvalId, result: 'rejected' });
      this.options.showToast('EasyEDA project changed; select it again in Cloud before approving.');
      return true;
    };
    const focus = this.readCurrentProject();
    return isPromiseLike(focus) ? focus.then(check) : check(focus);
  }

  private async handleApprovalRequest(socket: WebSocket, message: RemoteEnvelope): Promise<void> {
    const approvalId = typeof message.approvalId === 'string' ? message.approvalId : '';
    const { toolName, actionSummary, expiresAt } = approvalMetadata(message);
    if (!approvalId || !toolName || this.pendingApprovalIds.has(approvalId)) return;
    const rejected = this.rejectChangedApprovalProject(socket, message, approvalId);
    if (isPromiseLike(rejected) ? await rejected : rejected) return;
    if (socket !== this.socket) return;

    this.pendingApprovalIds.add(approvalId);
    let result: RemoteApprovalDecision = 'rejected';
    try {
      const requestApproval = this.options.requestApproval;
      if (requestApproval) {
        result = await requestApproval({
          approvalId,
          toolName,
          riskLevel: typeof message.riskLevel === 'string' ? message.riskLevel : 'write',
          actionSummary,
          inputHash: typeof message.inputHash === 'string' ? message.inputHash : '',
          activeProject: isRecord(message.activeProject)
            ? (message.activeProject as unknown as RemoteActiveProject)
            : undefined,
          expiresAt,
        });
      } else {
        this.options.showToast('Remote approval UI is unavailable; request rejected.');
      }
    } catch (error) {
      this.options.log('Remote approval prompt failed', error);
      result = 'rejected';
    } finally {
      this.pendingApprovalIds.delete(approvalId);
    }

    this.sendForSocket(socket, {
      type: 'approval_result',
      approvalId,
      result,
    });
  }

  private rejectChangedProject(
    socket: WebSocket,
    message: RemoteEnvelope,
    startedAt: number,
  ): boolean | Promise<boolean> {
    if (!isRecord(message.activeProjectHint) && this.status.mode !== 'hosted') return false;
    const check = (current: RemoteActiveProject | undefined): boolean => {
      if (socket !== this.socket) return true;
      this.status = { ...this.status, activeProject: current };
      if (
        isRecord(message.activeProjectHint) &&
        matchesActiveProject(message.activeProjectHint, current)
      ) {
        return false;
      }
      this.sendForSocket(socket, {
        type: 'tool_response',
        requestMessageId: message.messageId,
        ok: false,
        error: {
          code: 'PROJECT_INACTIVE',
          message: 'The active EasyEDA project changed. Select this project again in Cloud.',
        },
        durationMs: Date.now() - startedAt,
      });
      return true;
    };
    const focus = this.readCurrentProject();
    return isPromiseLike(focus) ? focus.then(check) : check(focus);
  }

  private async handleToolRequest(socket: WebSocket, message: RemoteEnvelope): Promise<void> {
    const startedAt = Date.now();
    const toolName = typeof message.toolName === 'string' ? message.toolName : '';
    if (!toolName) {
      this.sendForSocket(socket, {
        type: 'tool_response',
        requestMessageId: message.messageId,
        ok: false,
        error: {
          code: 'REMOTE_TOOL_NAME_MISSING',
          message: 'Remote tool request did not include a tool name.',
          suggestion: 'Retry with a valid EasyEDA bridge method name.',
        },
        durationMs: Date.now() - startedAt,
      });
      return;
    }
    const rejected = this.rejectChangedProject(socket, message, startedAt);
    if (isPromiseLike(rejected) ? await rejected : rejected) return;
    if (socket !== this.socket) return;
    if (!this.options.executeToolRequest) {
      this.sendForSocket(socket, {
        type: 'tool_response',
        requestMessageId: message.messageId,
        ok: false,
        error: {
          code: 'REMOTE_EXECUTION_NOT_ENABLED',
          message: 'Remote command dispatch is not enabled in this extension build yet.',
          suggestion: 'Use local bridge mode or enable the Remote Relay dispatch integration.',
        },
        durationMs: Date.now() - startedAt,
      });
      return;
    }

    try {
      const result = await this.options.executeToolRequest(toolName, message.input);
      this.sendForSocket(socket, {
        type: 'tool_response',
        requestMessageId: message.messageId,
        ok: true,
        result,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      this.sendForSocket(socket, {
        type: 'tool_response',
        requestMessageId: message.messageId,
        ok: false,
        error: errorToRelayError(error),
        durationMs: Date.now() - startedAt,
      });
    }
  }

  private handleSocketError(socket: WebSocket, message: string): void {
    if (socket !== this.socket) return;
    this.status = { ...this.status, lastError: message };
    this.options.log(message);
  }

  private handleClose(socket: WebSocket): void {
    if (socket !== this.socket) return;
    this.socket = null;
    this.clearHeartbeatTimer();
    this.clearSessionRenewalTimer();
    if (
      this.desiredConnection &&
      this.status.state === 'paired' &&
      !this.desiredConnection.pairingCode &&
      !this.desiredConnection.resumeCredential &&
      !this.desiredConnection.deviceKey
    ) {
      // The one-time pairing was consumed but the server did not issue a
      // resumable credential. Never reconnect as an unpaired device silently.
      this.disconnect('user_disabled');
      const hint = 'Cloud session expired. Generate a new pairing code to reconnect.';
      this.status = { ...this.status, lastError: hint };
      this.options.showToast(hint);
      return;
    }
    if (!this.desiredConnection) {
      if (this.status.state !== 'disconnected') {
        this.status = { ...this.status, state: 'disconnected', sessionId: undefined };
        this.options.showToast('Remote Relay disconnected');
      }
      return;
    }
    this.scheduleReconnect('Remote Relay disconnected');
  }

  private scheduleReconnect(message: string): void {
    const desired = this.desiredConnection;
    if (!desired) return;
    this.clearHeartbeatTimer();
    this.clearReconnectTimer();
    const nextAttempt = (this.status.reconnectAttempts ?? 0) + 1;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** (nextAttempt - 1), RECONNECT_MAX_MS);
    this.status = {
      ...this.status,
      state: 'connecting',
      sessionId: undefined,
      lastError: message,
      reconnectAttempts: nextAttempt,
      nextReconnectDelayMs: delay,
    };
    this.options.log('Remote Relay reconnect scheduled', { attempt: nextAttempt, delayMs: delay });
    this.reconnectTimer = this.options.timers.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.desiredConnection) this.openSocket(desired);
    }, delay);
  }

  private startHeartbeatTimer(): void {
    this.clearHeartbeatTimer();
    this.lastHeartbeatSweepAtMs = Date.now();
    this.heartbeatTimer = this.options.timers.setInterval(() => {
      const now = Date.now();
      const previousSweepAtMs = this.lastHeartbeatSweepAtMs ?? now;
      const wasSuspended = now - previousSweepAtMs > HEARTBEAT_LIVENESS_MS;
      this.lastHeartbeatSweepAtMs = now;
      // Web EasyEDA can pause extension timers while backgrounded. The first
      // late callback is not proof of a dead server: probe it once before
      // replacing the owner-bound relay session and invalidating selection.
      // An unanswered probe fails the next check even when that one is late
      // too: a throttled tab is always late and native sockets report no close.
      const answered = Date.parse(this.status.lastHeartbeatAt ?? '') >= previousSweepAtMs;
      if (!wasSuspended || !answered) this.checkHeartbeatLiveness();
      this.sendCurrentProjectHeartbeat();
    }, HEARTBEAT_SWEEP_MS);
  }

  private sendCurrentProjectHeartbeat(): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== 1) return;
    const send = (activeProject: RemoteActiveProject | undefined): void => {
      if (socket !== this.socket || socket.readyState !== 1) return;
      this.status = { ...this.status, activeProject };
      this.sendForSocket(socket, {
        type: 'heartbeat',
        source: 'extension',
        activeProject: activeProject ?? null,
      });
    };
    const focus = this.readCurrentProject();
    if (isPromiseLike(focus)) void focus.then(send);
    else send(focus);
  }

  private checkHeartbeatLiveness(): void {
    if (!this.socket || this.socket.readyState !== 1) return;
    const lastHeartbeat = this.status.lastHeartbeatAt
      ? Date.parse(this.status.lastHeartbeatAt)
      : undefined;
    if (lastHeartbeat === undefined || Number.isNaN(lastHeartbeat)) return;
    if (Date.now() - lastHeartbeat <= HEARTBEAT_LIVENESS_MS) return;
    this.options.log('Remote Relay heartbeat stale; closing socket to reconnect');
    try {
      this.socket.close();
    } catch (error) {
      this.options.log('Remote Relay stale socket close failed', error);
      this.scheduleReconnect('Remote Relay heartbeat stale');
    }
  }

  private clearReconnectTimer(): void {
    if (!this.reconnectTimer) return;
    this.options.timers.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private clearHeartbeatTimer(): void {
    this.lastHeartbeatSweepAtMs = null;
    if (!this.heartbeatTimer) return;
    this.options.timers.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.socket) return;
    this.sendOnSocket(this.socket, payload);
  }

  private sendForSocket(socket: WebSocket, payload: Record<string, unknown>): void {
    if (socket !== this.socket) return;
    this.sendOnSocket(socket, payload);
  }

  private sendOnSocket(socket: WebSocket, payload: Record<string, unknown>): void {
    if (socket.readyState !== 1) return;
    const envelope = {
      protocolVersion: PROTOCOL_VERSION,
      messageId: makeMessageId(),
      sessionId: this.status.sessionId,
      timestamp: new Date().toISOString(),
      ...payload,
    } as RemoteEnvelope;
    socket.send(JSON.stringify(envelope));
  }
}
