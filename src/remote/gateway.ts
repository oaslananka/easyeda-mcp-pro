import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Express, Request, Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { ipKeyGenerator } from 'express-rate-limit';
import { resolveTrustedIngress } from '../cloud/trusted-ingress.js';
import { type EnvConfig } from '../config/env.js';
import { getLogger } from '../utils/logger.js';
import { ApprovalStore, requiresApproval, type ApprovalDecision } from './approval-policy.js';
import { RemoteInvocationGrantStore } from './invocation-grants.js';
import { RemoteAuditLog } from './observability.js';
import {
  REMOTE_RELAY_PROTOCOL_VERSION,
  RemoteRiskLevelSchema,
  type ApprovalRequestMessage,
  type RemoteDeploymentMode,
  type RemoteRiskLevel,
  type ToolRequestMessage,
  type ToolResponseMessage,
  ToolResponseMessageSchema,
  RelayMessageSchema,
  type RegisterSessionMessage,
} from './protocol.js';
import { projectAllowanceMessage, type RemoteProjectAllowance } from './project-allowance.js';
import { SAMPLE_BOARD_SESSION_ID, type RemoteSampleBoard } from './sample-board.js';
import { type RemoteIdentity, checkRemoteScope } from './scope.js';
import {
  type ExtensionSession,
  type ManagedExtensionSession,
  RemoteSessionRouter,
} from './session-router.js';
import { SessionDispatchQueue } from './session-dispatch-queue.js';

const RouteToolRequestSchema = z.object({
  sessionId: z.string().min(1).optional(),
  toolName: z.string().min(1),
  riskLevel: RemoteRiskLevelSchema,
  input: z.unknown().optional(),
  approvalId: z.string().min(1).optional(),
  deadlineMs: z.number().int().positive().optional(),
});

const CreatePairingCodeSchema = z.object({
  sessionId: z.string().min(1).optional(),
  ttlMs: z.number().int().positive().optional(),
});

const CompletePairingSchema = z.object({
  code: z.string().min(1),
  sessionId: z.string().min(1),
});

export type RemoteGatewayErrorCode =
  | 'BAD_REQUEST'
  | 'IDENTITY_MISSING'
  | 'IDENTITY_EXPIRED'
  | 'SCOPE_MISSING'
  | 'SESSION_UNPAIRED'
  | 'SESSION_DISCONNECTED'
  | 'SESSION_EXPIRED'
  | 'SESSION_AMBIGUOUS'
  | 'PROJECT_INACTIVE'
  | 'APPROVAL_REQUIRED'
  | 'APPROVAL_NOT_APPROVED'
  | 'APPROVAL_UI_UNAVAILABLE'
  | 'REMOTE_EXTENSION_ERROR'
  | 'REMOTE_TOOL_UNSUPPORTED'
  | 'REMOTE_EXTENSION_TIMEOUT'
  | 'SAMPLE_BOARD_READ_ONLY'
  | 'PLAN_LIMIT_REACHED';

// Only these dispatcher refusals are proven to precede public RPC invocation.
const ExtensionRpcRefusalCodeSchema = z.enum([
  'UNSUPPORTED_RUNTIME',
  'INVALID_PARAMS',
  'CONFIRM_WRITE_REQUIRED',
  'REMOTE_EXECUTION_NOT_ENABLED',
]);

export type RemoteGatewayFailure = {
  ok: false;
  status: number;
  code: RemoteGatewayErrorCode;
  message: string;
  approvalId?: string;
  approvalExpiresAt?: string;
  extensionRpcRefusalCode?: z.infer<typeof ExtensionRpcRefusalCodeSchema>;
  outcomeUnknown?: true;
};

export type RemoteGatewayToolResult =
  | {
      ok: true;
      sessionId: string;
      toolName: string;
      result: unknown;
      durationMs: number;
    }
  | RemoteGatewayFailure;

export type RemoteGatewayAuthorizationResult =
  | {
      ok: true;
      sessionId: string;
      grantId: string;
      /** The tier the grant was issued at; every dispatch under it must assert it. */
      riskLevel: RemoteRiskLevel;
    }
  | RemoteGatewayFailure;

export type RemoteToolDispatcher = (request: ToolRequestMessage) => Promise<ToolResponseMessage>;
export type RemoteApprovalRequester = (request: ApprovalRequestMessage) => Promise<void> | void;

interface RegisteredConnection {
  sessionId: string;
  dispatch: RemoteToolDispatcher;
  requestApproval?: RemoteApprovalRequester;
  closeConnection?: () => void;
  notifyRevoked?: () => void;
}

// EasyEDA native SYS_WebSocket has no close callback and may discard a final
// message if its transport closes in the same turn. Keep only the already-
// revoked socket alive briefly so the notice can reach the extension.
const REVOKE_NOTICE_GRACE_MS = 750;

function notifyRevokedConnection(connection: RegisteredConnection | undefined): boolean {
  try {
    if (!connection?.notifyRevoked) return false;
    connection.notifyRevoked();
    return true;
  } catch {
    // Owner revocation remains final even when the transport notification fails.
    return false;
  }
}

function closeRevokedConnection(connection: RegisteredConnection | undefined): void {
  try {
    connection?.closeConnection?.();
  } catch {
    // Ownership and grants were revoked before attempting transport cleanup.
  }
}

type ResolvedRemoteConnection =
  | {
      ok: true;
      session: ExtensionSession;
      connection: RegisteredConnection;
    }
  | RemoteGatewayFailure;

export interface HostedSelectedDesign {
  projectId: string;
  documentId: string;
  followActive?: boolean;
}

export interface HostedRoutineConsent extends HostedSelectedDesign {
  clientId: string;
  consentEpoch: string;
  riskLevel: 'write' | 'export';
}

/** Authenticated owner/device association implemented only in Hosted Cloud. */
export interface RemoteDeviceResumeStore {
  issue(userId: string, sessionId: string, extensionVersion: string, publicKey?: string): string;
  redeemKey(
    publicKey: string,
    sessionId: string,
    extensionVersion: string,
  ): { userId: string; previousSessionId: string } | undefined;
  redeem(
    credential: string,
    nextSessionId: string,
    extensionVersion: string,
  ): { userId: string; previousSessionId: string; credential: string } | undefined;
  list(userId: string): ManagedExtensionSession[];
  revoke(userId: string, sessionId: string): boolean;
  revokeDevice(userId: string, deviceId: string): string | undefined;
  selectDesign(userId: string, sessionId: string, design: HostedSelectedDesign): boolean;
  getSelectedDesign(userId: string, sessionId: string): HostedSelectedDesign | undefined;
  advanceFollowedDesign(userId: string, sessionId: string, design: HostedSelectedDesign): boolean;
  clearSelectedDesign(userId: string, sessionId: string): void;
  hasRoutineConsent(userId: string, sessionId: string, consent: HostedRoutineConsent): boolean;
  allowRoutineConsent(userId: string, sessionId: string, consent: HostedRoutineConsent): boolean;
  markPendingMutation(userId: string, sessionId: string, requestId: string): boolean;
  completePendingMutation(userId: string, sessionId: string, requestId: string): void;
}

export interface RemoteGatewayOptions {
  /** Hosted only: a recorded design for accounts that choose to try it. */
  sampleBoard?: RemoteSampleBoard;
  /** Hosted only, and only with a billing service. */
  projectAllowance?: RemoteProjectAllowance;
  /** Hosted only: the page where an owner links an editor. Named in errors people read. */
  accountUrl?: string;
  router?: RemoteSessionRouter;
  resumeStore?: RemoteDeviceResumeStore;
  approvals?: ApprovalStore;
  audit?: RemoteAuditLog;
  now?: () => Date;
  makeId?: () => string;
  hashInput?: (value: unknown) => string;
  approvalTtlMs?: number;
  invocationGrantTtlMs?: number;
  projectSessionGrantTtlMs?: number;
  toolRiskResolver?: (toolName: string) => RemoteRiskLevel | undefined;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries.map(([key, child]) => `${JSON.stringify(key)}:${stableStringify(child)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function defaultHashInput(value: unknown): string {
  return createHash('sha256')
    .update(stableStringify(value ?? null))
    .digest('hex');
}

function gatewayError(
  status: number,
  code: RemoteGatewayErrorCode,
  message: string,
  details: { approvalId?: string; approvalExpiresAt?: string } = {},
): RemoteGatewayFailure {
  return { ok: false, status, code, message, ...details };
}

class RemoteDispatchTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Remote extension did not respond within ${timeoutMs}ms.`);
    this.name = 'RemoteDispatchTimeoutError';
  }
}

function changedFocusFailure(): RemoteGatewayFailure {
  return gatewayError(
    409,
    'PROJECT_INACTIVE',
    'The active design changed during this operation. Review the current design and start a new tool call.',
  );
}

class RemoteDispatchAuthorizationError extends Error {
  constructor(readonly failure: RemoteGatewayFailure) {
    super(failure.message);
  }
}

class RemoteSessionUnavailableError extends Error {
  constructor(
    readonly sessionId: string,
    readonly dispatched = false,
  ) {
    super(`Remote extension session ${sessionId} became unavailable during dispatch.`);
    this.name = 'RemoteSessionUnavailableError';
  }
}

function dispatchErrorDetails(error: unknown): { code: RemoteGatewayErrorCode; status: number } {
  if (error instanceof RemoteSessionUnavailableError)
    return { code: 'SESSION_DISCONNECTED', status: 424 };
  if (error instanceof RemoteDispatchTimeoutError)
    return { code: 'REMOTE_EXTENSION_TIMEOUT', status: 504 };
  return { code: 'REMOTE_EXTENSION_ERROR', status: 502 };
}

// Only pending socket requests may already have executed; a closed socket
// detected before sending or a queued request rejected before dispatch cannot.
function withDispatchUncertainty(
  failure: RemoteGatewayFailure,
  risk: RemoteRiskLevel,
  error: unknown,
): RemoteGatewayFailure {
  const mayHaveExecuted =
    error instanceof RemoteDispatchTimeoutError ||
    (error instanceof RemoteSessionUnavailableError && error.dispatched);
  if (risk === 'read' || !mayHaveExecuted) return failure;
  return {
    ...failure,
    outcomeUnknown: true,
    message:
      failure.message +
      ' The operation outcome is unknown; it may still be running or have completed side effects. Inspect the target state before retrying.',
  };
}

async function dispatchWithDeadline(
  dispatch: RemoteToolDispatcher,
  request: ToolRequestMessage,
): Promise<ToolResponseMessage> {
  // A client may request a shorter deadline, but it must never control the
  // allocation duration of a timer. Keep at most one bounded, fixed-delay
  // timer active, checking the monotonic elapsed time between chunks.
  const requestedTimeoutMs = request.deadlineMs;
  const timeoutMs =
    requestedTimeoutMs !== undefined &&
    Number.isSafeInteger(requestedTimeoutMs) &&
    requestedTimeoutMs > 0
      ? Math.min(requestedTimeoutMs, 120_000)
      : 30_000;
  const startedAt = performance.now();

  return await new Promise<ToolResponseMessage>((resolve, reject) => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let settled = false;

    const checkDeadline = (): void => {
      if (settled) return;
      const remainingMs = timeoutMs - (performance.now() - startedAt);
      if (remainingMs <= 0) {
        settled = true;
        reject(new RemoteDispatchTimeoutError(timeoutMs));
        return;
      }

      // These are policy-owned literal durations, not client-supplied values.
      // Larger chunks avoid one timer per millisecond during long EDA exports;
      // shorter chunks near expiry retain millisecond-level deadlines.
      if (remainingMs >= 120_000) timeout = setTimeout(checkDeadline, 120_000);
      else if (remainingMs >= 30_000) timeout = setTimeout(checkDeadline, 30_000);
      else if (remainingMs >= 10_000) timeout = setTimeout(checkDeadline, 10_000);
      else if (remainingMs >= 1_000) timeout = setTimeout(checkDeadline, 1_000);
      else if (remainingMs >= 100) timeout = setTimeout(checkDeadline, 100);
      else if (remainingMs >= 10) timeout = setTimeout(checkDeadline, 10);
      else timeout = setTimeout(checkDeadline, 1);
    };

    checkDeadline();
    void Promise.resolve()
      .then(() => dispatch(request))
      .then(
        (response) => {
          settled = true;
          if (timeout) clearTimeout(timeout);
          resolve(response);
        },
        (error: unknown) => {
          settled = true;
          if (timeout) clearTimeout(timeout);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
  });
}

function isUnsupportedRemoteMethod(code: string | undefined): boolean {
  return code === 'METHOD_NOT_ALLOWED' || code === 'METHOD_NOT_FOUND';
}

function relayExtensionFailure(
  method: string,
  error?: { code: string; message: string },
): RemoteGatewayFailure {
  if (error?.code === 'PROJECT_INACTIVE') {
    return gatewayError(
      409,
      'PROJECT_INACTIVE',
      error.message || 'EasyEDA switched projects. Select the project again.',
    );
  }
  if (isUnsupportedRemoteMethod(error?.code)) {
    return gatewayError(
      422,
      'REMOTE_TOOL_UNSUPPORTED',
      `${error?.code}: ${error?.message ?? 'Remote extension does not support this method.'}`,
    );
  }
  const failure = gatewayError(
    502,
    'REMOTE_EXTENSION_ERROR',
    error?.message ?? 'Remote extension returned an error.',
  );
  if (method === EXTENSION_RPC_METHOD) {
    const refusal = ExtensionRpcRefusalCodeSchema.safeParse(error?.code);
    if (refusal.success) return { ...failure, extensionRpcRefusalCode: refusal.data };
  }
  return failure;
}

function scopeStringToList(value: unknown): string[] {
  if (typeof value === 'string') return value.split(/[\s,]+/).filter(Boolean);
  if (Array.isArray(value)) return value.flatMap((item) => scopeStringToList(item));
  return [];
}

function normalizeScope(scope: string): string {
  return scope
    .trim()
    .replace(/^easyeda:/, 'easyeda.')
    .replace('project-admin', 'project_admin');
}

function verifiedClaimsIdentity(claims: Record<string, unknown>): RemoteIdentity | undefined {
  const userId =
    typeof claims.sub === 'string'
      ? claims.sub
      : typeof claims.userId === 'string'
        ? claims.userId
        : undefined;
  if (!userId) return undefined;
  const scopes = new Set<string>();
  const originalScopes = new Set<string>();
  for (const claim of [claims.scope, claims.scp, claims.permissions, claims.roles]) {
    for (const scope of scopeStringToList(claim)) {
      originalScopes.add(scope);
      scopes.add(normalizeScope(scope));
    }
  }
  const exp = typeof claims.exp === 'number' ? new Date(claims.exp * 1000) : undefined;
  return {
    userId,
    scopes: [...scopes] as RemoteIdentity['scopes'],
    expiresAt: exp,
    clientId: typeof claims.azp === 'string' ? claims.azp : undefined,
    hostedConsentEpoch:
      typeof claims.hostedConsentEpoch === 'string' ? claims.hostedConsentEpoch : undefined,
    hostedIssuedAt: typeof claims.iat === 'number' ? claims.iat : undefined,
    hostedTokenScopes: [...originalScopes],
  };
}

export function identityFromRequest(
  req: Request,
  res: Response,
  config: EnvConfig,
): RemoteIdentity | undefined {
  const claims = res.locals.claims as Record<string, unknown> | undefined;
  if (claims) return verifiedClaimsIdentity(claims);

  if (config.OAUTH_ENABLED || config.NODE_ENV === 'production') return undefined;

  const userId = req.header('x-remote-user-id');
  if (!userId) return undefined;
  const scopes = (req.header('x-remote-scopes') ?? 'easyeda.read')
    .split(/[\s,]+/)
    .map(normalizeScope)
    .filter(Boolean);
  const expiresAtHeader = req.header('x-remote-expires-at');
  const expiresAt = expiresAtHeader ? new Date(expiresAtHeader) : undefined;
  return { userId, scopes: scopes as RemoteIdentity['scopes'], expiresAt };
}

const MAX_RELAY_WEBSOCKETS = 64;
const RELAY_UPGRADE_WINDOW_MS = 60_000;

function validUpgradeHost(
  host: string | undefined,
  config: EnvConfig,
  canonicalHostedOrigin?: string,
): boolean {
  if (!host) return false;
  if (
    canonicalHostedOrigin &&
    host.toLowerCase() === new URL(canonicalHostedOrigin).host.toLowerCase()
  ) {
    return true;
  }
  const hostname = host.toLowerCase().replace(/:\d+$/, '');
  const expected = config.HTTP_HOST.toLowerCase();
  if (expected === '127.0.0.1' || expected === 'localhost' || expected === '::1') {
    return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
  }
  return hostname === expected || hostname === '127.0.0.1' || hostname === 'localhost';
}

function validUpgradeOrigin(origin: string | undefined, config: EnvConfig, path: string): boolean {
  if (!origin) return true; // Non-browser extension clients do not set Origin.
  // EasyEDA Pro 3.2.209's native SYS_WebSocket sends this Electron origin.
  // Admit it only to the paired relay; Origin never grants a user session.
  if (path === '/remote/relay' && origin === 'https://client') return true;
  if (
    config.ALLOWED_ORIGINS.split(',')
      .map((value) => value.trim())
      .includes(origin)
  )
    return true;
  if (config.CORS_ORIGIN === origin) return true;
  if (!['127.0.0.1', 'localhost', '::1'].includes(config.HTTP_HOST)) return false;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function resolveRelayUpgradeAdmission(
  request: IncomingMessage,
  path: string,
  config?: EnvConfig,
  canonicalHostedOrigin?: string,
  trustedProxyIp?: string,
): { ok: true; ip: string } | { ok: false; status: 400 | 403 } {
  if (config && !validUpgradeHost(request.headers.host, config, canonicalHostedOrigin)) {
    return { ok: false, status: 400 };
  }
  if (config && !validUpgradeOrigin(request.headers.origin, config, path)) {
    return { ok: false, status: 403 };
  }
  if (!trustedProxyIp) return { ok: true, ip: request.socket.remoteAddress ?? 'unknown' };
  const client = resolveTrustedIngress(request, trustedProxyIp);
  return client.ok ? { ok: true, ip: ipKeyGenerator(client.ip) } : client;
}

export function allowRelayUpgradeAttempt(
  attempts: Map<string, { count: number; expiresAt: number }>,
  ip: string,
  now: number,
  rateLimit: number,
): boolean {
  // A public relay cannot retain an unbounded entry for every unique source.
  if (!attempts.has(ip) && attempts.size >= 1024) {
    for (const [address, entry] of attempts) {
      if (entry.expiresAt <= now) attempts.delete(address);
    }
    if (attempts.size >= 1024) return false;
  }
  const previous = attempts.get(ip);
  const current =
    previous && previous.expiresAt > now
      ? previous
      : { count: 0, expiresAt: now + RELAY_UPGRADE_WINDOW_MS };
  current.count += 1;
  attempts.set(ip, current);
  return current.count <= rateLimit;
}

type NativeRouteInput = {
  identity?: RemoteIdentity;
  sessionId?: string;
  toolName: string;
  riskLevel: RemoteRiskLevel;
  input?: unknown;
  approvalId?: string;
  grantId?: string;
  deadlineMs?: number;
  selectionGuard?: () => boolean;
  /** Whether the tool call started on the sample board. */
  sampleBoard?: boolean;
};

interface ToolInvocationRequest {
  identity?: RemoteIdentity;
  sessionId?: string;
  toolName: string;
  riskLevel: Exclude<RemoteRiskLevel, 'read'>;
  input?: unknown;
  approvalId?: string;
  /** Trusted tool-registry metadata, never a client-supplied MCP argument. */
  sessionApprovalEligible?: boolean;
  /** Trusted tool-registry metadata: the OAuth grant alone covers this Hosted operation. */
  clientConsentSufficient?: boolean;
  /** Trusted tool-registry metadata: the tool changes nothing outside this server. */
  readOnly?: boolean;
}

interface SelectedProject {
  followActive?: boolean;
  sessionId: string;
  projectKey: string;
  projectId?: string;
  documentId?: string;
  projectName?: string;
  documentType: string;
}

function hasNativeDocumentIdentity(
  required: boolean,
  project?: ExtensionSession['activeProject'],
): boolean {
  return !required || Boolean(project?.projectId && project.documentId);
}

// Bind browser intent to the exact document displayed when the owner clicked.
function matchesExpectedDocument(
  project: ExtensionSession['activeProject'],
  expected?: { projectId: string; documentId: string },
): boolean {
  return (
    !expected ||
    (project?.projectId === expected.projectId && project.documentId === expected.documentId)
  );
}

function requestedNativeProjectId(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  return (input as { projectId?: unknown }).projectId;
}

function projectIdentity(project?: ExtensionSession['activeProject']): string | undefined {
  if (project?.projectId) return `id:${project.projectId}:document:${project.documentId ?? ''}`;
  if (project?.projectName) {
    return `name:${project.documentType}:${project.projectName}:${project.url ?? ''}`;
  }
  return project?.url ? `url:${project.url}` : undefined;
}

const EXTENSION_RPC_METHOD = 'extension.rpcCall';
const EXTENSION_RPC_TOOL = 'easyeda_extension_call';

// Only the bounded, validated service selector is displayed; never include
// arbitrary service message data in the native approval dialog.
function approvalActionLabel(toolName: string, input: unknown): string | undefined {
  if (toolName !== EXTENSION_RPC_TOOL) return 'MCP tool';
  const parsed = z
    .object({ topic: z.string().regex(/^mcp\.[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/) })
    .safeParse(input);
  return parsed.success ? `MCP tool (service topic: ${parsed.data.topic})` : undefined;
}

/** A verified Hosted OAuth grant covers this operation, so EasyEDA does not prompt. */
function consentedInClient(
  input: { clientConsentSufficient?: boolean; identity?: RemoteIdentity; riskLevel: string },
  effectiveRisk: RemoteRiskLevel,
  session: { mode: string },
): boolean {
  if (input.clientConsentSufficient !== true || session.mode !== 'hosted') return false;
  // A risk the server raised above the tool's own declaration still prompts.
  if (effectiveRisk !== input.riskLevel) return false;
  return Boolean(input.identity?.clientId && input.identity.hostedConsentEpoch);
}

function sessionConsentEligible(
  input: { sessionApprovalEligible?: boolean; riskLevel: RemoteRiskLevel },
  effectiveRisk: RemoteRiskLevel,
): boolean {
  return input.sessionApprovalEligible === true && effectiveRisk === input.riskLevel;
}

function extensionRpcGrantInput(input: unknown): unknown {
  // The MCP handler sends an explicit null for an omitted message.
  const parsed = z
    .object({
      topic: z.string(),
      message: z.unknown().optional(),
      timeoutMs: z.number(),
      confirmWrite: z.literal(true),
    })
    .safeParse(input);
  return parsed.success ? { ...parsed.data, message: parsed.data.message ?? null } : input;
}

const DESTRUCTIVE_TOOL_RE =
  /^(?:easyeda_execute|api\.execute)$|delete|hotswap|hot_swap|regression/i;
const WRITE_TOOL_RE = /place|add|create|set|update|write|route|apply|remove|clear/i;
const EXPORT_TOOL_RE = /export/i;

/** The verified focus in a successful `document.activate` result. */
const ActivatedFocusSchema = z.object({
  success: z.literal(true),
  projectId: z.string(),
  documentId: z.string().min(1),
  type: z.enum(['pcb', 'schematic']),
});

function defaultToolRiskHeuristic(toolName: string): RemoteRiskLevel | undefined {
  if (DESTRUCTIVE_TOOL_RE.test(toolName)) return 'destructive';
  if (WRITE_TOOL_RE.test(toolName)) return 'write';
  if (EXPORT_TOOL_RE.test(toolName)) return 'export';
  return undefined;
}

export class RemoteGateway {
  readonly router: RemoteSessionRouter;
  readonly approvals: ApprovalStore;
  readonly audit: RemoteAuditLog;
  private readonly connections = new Map<string, RegisteredConnection>();
  private readonly selectedProjects = new Map<string, SelectedProject>();
  private readonly blockedSelectionOwners = new Set<string>();
  private readonly resumeStore?: RemoteDeviceResumeStore;
  private readonly sampleBoard?: RemoteSampleBoard;
  private readonly projectAllowance?: RemoteProjectAllowance;
  private readonly accountPlace: string;
  private readonly now: () => Date;
  private readonly makeId: () => string;
  private readonly hashInput: (value: unknown) => string;
  private readonly approvalTtlMs: number;
  private readonly invocationGrants: RemoteInvocationGrantStore;
  private readonly projectSessionGrantTtlMs: number;
  private readonly projectSessionGrants = new Map<string, number>();
  private readonly dispatchQueue = new SessionDispatchQueue();
  private readonly toolRiskResolver?: (toolName: string) => RemoteRiskLevel | undefined;
  private wsAttached = false;
  private relayMaxPayloadSize = 1_048_576;
  private explicitSelectionRequired = false;
  private validateHostedConsent?: (identity: RemoteIdentity) => boolean;

  /** Called only for the first-party Hosted Cloud transport; preserves Custom Remote compatibility. */
  requireExplicitProjectSelection(validateConsent?: (identity: RemoteIdentity) => boolean): void {
    this.explicitSelectionRequired = true;
    this.validateHostedConsent = validateConsent;
  }

  constructor(options: RemoteGatewayOptions = {}) {
    this.resumeStore = options.resumeStore;
    this.sampleBoard = options.sampleBoard;
    this.projectAllowance = options.projectAllowance;
    this.accountPlace = options.accountUrl ?? 'your Cloud account';
    this.now = options.now ?? (() => new Date());
    this.makeId = options.makeId ?? (() => randomUUID());
    this.hashInput = options.hashInput ?? defaultHashInput;
    // Long enough to notice the EasyEDA prompt, decide and let the AI app retry.
    this.approvalTtlMs = options.approvalTtlMs ?? 300_000;
    this.projectSessionGrantTtlMs = options.projectSessionGrantTtlMs ?? 30 * 60_000;
    this.router = options.router ?? new RemoteSessionRouter(this.now, this.makeId);
    this.approvals = options.approvals ?? new ApprovalStore();
    this.audit = options.audit ?? new RemoteAuditLog();
    this.toolRiskResolver = options.toolRiskResolver;
    this.invocationGrants = new RemoteInvocationGrantStore(
      this.makeId,
      options.invocationGrantTtlMs ?? 300_000,
    );
  }

  /** A native owner approval can cover routine changes only for one paired,
   *  authenticated client and native project. It is never a bearer credential. */
  private projectGrantKey(
    identity: RemoteIdentity,
    session: ExtensionSession,
    riskLevel: RemoteRiskLevel,
  ): string | undefined {
    if (
      !identity.clientId ||
      !session.activeProject?.projectId ||
      (riskLevel !== 'write' && riskLevel !== 'export')
    )
      return undefined;
    return JSON.stringify([
      identity.userId,
      identity.clientId,
      session.sessionId,
      session.activeProject.projectId,
      riskLevel,
      identity.hostedConsentEpoch ?? null,
    ]);
  }

  private durableRoutineConsent(
    identity: RemoteIdentity,
    session: ExtensionSession,
    riskLevel: RemoteRiskLevel,
  ): HostedRoutineConsent | undefined {
    const { projectId, documentId } = session.activeProject ?? {};
    if (
      !this.continuousHostedConsent(identity, session) ||
      !identity.clientId ||
      !identity.hostedConsentEpoch ||
      !projectId ||
      !documentId ||
      (riskLevel !== 'write' && riskLevel !== 'export')
    )
      return undefined;
    return {
      projectId,
      documentId,
      clientId: identity.clientId,
      consentEpoch: identity.hostedConsentEpoch,
      riskLevel,
    };
  }

  private hasProjectSessionGrant(
    identity: RemoteIdentity,
    session: ExtensionSession,
    riskLevel: RemoteRiskLevel,
    now: Date,
  ): boolean {
    const key = this.projectGrantKey(identity, session, riskLevel);
    if (!key) return false;
    if (this.resumeStore && this.continuousHostedConsent(identity, session)) {
      const consent = this.durableRoutineConsent(identity, session, riskLevel);
      return Boolean(
        consent && this.resumeStore.hasRoutineConsent(identity.userId, session.sessionId, consent),
      );
    }
    const expiry = this.projectSessionGrants.get(key);
    if (expiry === undefined) return false;
    if (expiry <= now.getTime()) {
      this.projectSessionGrants.delete(key);
      return false;
    }
    return true;
  }

  private continuousHostedConsent(identity: RemoteIdentity, session: ExtensionSession): boolean {
    return (
      this.explicitSelectionRequired &&
      session.mode === 'hosted' &&
      Boolean(identity.hostedConsentEpoch) &&
      this.selectedProjects.get(identity.userId)?.sessionId === session.sessionId
    );
  }

  private routineConsentDuration(identity: RemoteIdentity, session: ExtensionSession): string {
    return this.continuousHostedConsent(identity, session)
      ? 'until access or project selection changes'
      : 'for 30 minutes';
  }

  private allowProjectSession(
    identity: RemoteIdentity,
    session: ExtensionSession,
    riskLevel: RemoteRiskLevel,
    now: Date,
  ): void {
    const key = this.projectGrantKey(identity, session, riskLevel);
    if (!key) return;
    if (this.resumeStore && this.continuousHostedConsent(identity, session)) {
      const consent = this.durableRoutineConsent(identity, session, riskLevel);
      if (consent)
        this.resumeStore.allowRoutineConsent(identity.userId, session.sessionId, consent);
      return;
    }
    // Hosted native consent is not a bearer credential: current OAuth
    // consent, scope, exact selection and a live transport are checked for
    // each action. Custom/legacy identities retain their existing time cap.
    const expiry = this.continuousHostedConsent(identity, session)
      ? Number.POSITIVE_INFINITY
      : Math.min(now.getTime() + this.projectSessionGrantTtlMs, session.expiresAt.getTime());
    if (expiry <= now.getTime()) return;
    if (this.projectSessionGrants.size >= 512) {
      for (const [entry, deadline] of this.projectSessionGrants) {
        if (deadline <= now.getTime()) this.projectSessionGrants.delete(entry);
      }
      if (this.projectSessionGrants.size >= 512) {
        const oldest = this.projectSessionGrants.keys().next().value;
        if (oldest !== undefined) this.projectSessionGrants.delete(oldest);
      }
    }
    this.projectSessionGrants.set(key, expiry);
  }

  private revokeProjectSessionGrants(sessionId: string): void {
    for (const key of this.projectSessionGrants.keys()) {
      const values = JSON.parse(key) as string[];
      if (values[2] === sessionId) {
        this.projectSessionGrants.delete(key);
      }
    }
  }

  private replacementSelectionFailure(
    identity: RemoteIdentity,
    previousSessionId: string,
  ): RemoteGatewayFailure | undefined {
    // The owner may have an online replacement even while the old disconnected
    // session is retained. Never carry authorization to it automatically.
    const replacementAvailable = this.listPairedExtensions(identity).some(
      (session) => session.connected && session.sessionId !== previousSessionId,
    );
    if (!replacementAvailable) return undefined;
    return gatewayError(
      409,
      'PROJECT_INACTIVE',
      'Your previous EasyEDA session is unavailable. Select the open schematic or PCB on your connected device in Cloud; no new pairing code is needed.',
    );
  }

  private durableSelectionMatches(owner: string, session: ExtensionSession): boolean {
    if (!this.resumeStore || !this.explicitSelectionRequired || session.mode !== 'hosted')
      return true;
    if (this.blockedSelectionOwners.has(owner)) return false;
    try {
      const selected = this.resumeStore.getSelectedDesign(owner, session.sessionId);
      return Boolean(selected && matchesExpectedDocument(session.activeProject, selected));
    } catch {
      return false;
    }
  }

  private missingOwnerSelection(identity: RemoteIdentity): RemoteGatewayFailure {
    const sessions = this.listPairedExtensions(identity);
    if (sessions.length === 0) {
      return gatewayError(
        404,
        'SESSION_UNPAIRED',
        `EasyEDA is not connected yet. Open ${this.accountPlace} and follow "Connect EasyEDA".${
          this.sampleBoard
            ? ' To try it without installing anything, choose the sample board there.'
            : ''
        }`,
      );
    }
    if (!sessions.some((session) => session.connected)) {
      return gatewayError(
        424,
        'SESSION_DISCONNECTED',
        sessions.some((session) => session.rememberedDevice)
          ? `EasyEDA is not open. Open your design in EasyEDA Pro; it reconnects by itself, without a new code. If it stays offline, check ${this.accountPlace}.`
          : `EasyEDA is not connected. If it is still open, wait a moment and try again. Otherwise open your design in EasyEDA Pro and connect it with a new code from ${this.accountPlace}.`,
      );
    }
    return gatewayError(
      409,
      'PROJECT_INACTIVE',
      `No design is selected. Open ${this.accountPlace} and choose the schematic or PCB to work on.`,
    );
  }

  private resolveOwnerSelection(
    identity: RemoteIdentity,
    requestedSessionId?: string,
  ): { ok: true; sessionId?: string } | RemoteGatewayFailure {
    const selected = this.selectedProjects.get(identity.userId);
    if (this.explicitSelectionRequired && !selected) {
      return this.missingOwnerSelection(identity);
    }
    if (!selected) return { ok: true, sessionId: requestedSessionId };
    if (requestedSessionId && requestedSessionId !== selected.sessionId) {
      return gatewayError(
        403,
        'SESSION_UNPAIRED',
        'This session differs from the owner-selected EasyEDA project.',
      );
    }
    const current = this.router.getSession(selected.sessionId);
    if (!current || current.userId !== identity.userId) {
      return (
        this.replacementSelectionFailure(identity, selected.sessionId) ??
        gatewayError(404, 'SESSION_UNPAIRED', 'Selected EasyEDA session is unavailable.')
      );
    }
    if (!current.connected || current.expiresAt.getTime() <= this.now().getTime()) {
      const recovery = this.replacementSelectionFailure(identity, selected.sessionId);
      if (recovery) return recovery;
    }
    if (
      projectIdentity(current.activeProject) !== selected.projectKey ||
      (current.connected && !this.durableSelectionMatches(identity.userId, current))
    ) {
      return gatewayError(
        409,
        'PROJECT_INACTIVE',
        'The EasyEDA active project changed. Select the project again in Cloud.',
      );
    }
    return { ok: true, sessionId: selected.sessionId };
  }

  /** Hosted MCP calls must not relabel selected-editor data as a different project.
   * The owner-selected native project is the authority, never a tool argument. */
  private selectedProjectArgumentFailure(
    session: ExtensionSession,
    input: unknown,
  ): RemoteGatewayFailure | undefined {
    const projectId = requestedNativeProjectId(input);
    if (
      !this.explicitSelectionRequired ||
      projectId === undefined ||
      projectId === session.activeProject?.projectId
    ) {
      return undefined;
    }
    return gatewayError(
      409,
      'PROJECT_INACTIVE',
      'The requested EasyEDA project differs from your Cloud-selected project. Select the intended design before retrying.',
    );
  }

  private resolveProjectBoundConnection(input: {
    identity: RemoteIdentity;
    sessionId?: string;
    riskLevel: RemoteRiskLevel;
    toolInput?: unknown;
  }): ResolvedRemoteConnection {
    const route = this.resolveConnection(input);
    if (!route.ok) return route;
    return this.selectedProjectArgumentFailure(route.session, input.toolInput) ?? route;
  }

  /**
   * The project a call uses when the client names none: exactly the one the
   * account selected. Dispatch still checks the ID against that selection.
   */
  openProject(input: {
    identity?: RemoteIdentity;
    sessionId?: string;
    toolName: string;
  }): { ok: true; projectId: string } | RemoteGatewayFailure {
    const scopeFailure = this.dispatchScopeFailure(input, 'read');
    if (scopeFailure) return scopeFailure;
    const { identity, sessionId } = input;
    if (!identity) return gatewayError(401, 'IDENTITY_MISSING', 'Remote identity is required.');
    if (this.sampleBoard && this.usesSampleBoard(identity)) {
      return { ok: true, projectId: this.sampleBoard.projectId };
    }
    const route = this.resolveConnection({ identity, sessionId, riskLevel: 'read' });
    if (!route.ok) return route;
    const projectId = route.session.activeProject?.projectId;
    return projectId
      ? { ok: true, projectId }
      : gatewayError(
          409,
          'PROJECT_INACTIVE',
          'No EasyEDA project is open. Open one and try again.',
        );
  }

  private resolveEffectiveRisk(toolName: string, assertedRisk?: RemoteRiskLevel): RemoteRiskLevel {
    if (toolName === EXTENSION_RPC_METHOD || toolName === EXTENSION_RPC_TOOL) return 'destructive';
    const intrinsic = this.toolRiskResolver?.(toolName) ?? defaultToolRiskHeuristic(toolName);
    if (!intrinsic) return assertedRisk ?? 'read';
    const rank: Record<RemoteRiskLevel, number> = { read: 0, export: 1, write: 2, destructive: 3 };
    if (!assertedRisk || rank[intrinsic] > rank[assertedRisk]) {
      return intrinsic;
    }
    return assertedRisk;
  }

  private resolveConnection(input: {
    identity: RemoteIdentity;
    sessionId?: string;
    riskLevel: RemoteRiskLevel;
  }): ResolvedRemoteConnection {
    const selection = this.resolveOwnerSelection(input.identity, input.sessionId);
    if (!selection.ok) return selection;
    const route = this.router.resolve({
      userId: input.identity.userId,
      riskLevel: input.riskLevel,
      sessionId: selection.sessionId,
    });
    if (!route.ok) {
      const status =
        route.code === 'SESSION_AMBIGUOUS' ? 409 : route.code === 'SESSION_EXPIRED' ? 410 : 404;
      return gatewayError(status, route.code, route.message);
    }

    const connection = this.connections.get(route.session.sessionId);
    if (!connection) {
      this.router.disconnect(route.session.sessionId);
      this.approvals.deleteForSession(route.session.sessionId);
      return gatewayError(424, 'SESSION_DISCONNECTED', 'Paired EasyEDA extension is disconnected.');
    }
    return { ok: true, session: route.session, connection };
  }

  private async requestRemoteApproval(input: {
    identity: RemoteIdentity;
    session: ExtensionSession;
    connection: RegisteredConnection;
    toolName: string;
    riskLevel: RemoteRiskLevel;
    inputHash: string;
    now: Date;
    actionLabel: string;
    retryMessage: string;
    sessionApprovalEligible?: boolean;
  }): Promise<RemoteGatewayFailure> {
    if (!input.connection.requestApproval) {
      return gatewayError(
        424,
        'APPROVAL_UI_UNAVAILABLE',
        'The paired EasyEDA extension does not expose an approval UI.',
      );
    }

    const allowsProjectSession = Boolean(
      input.sessionApprovalEligible &&
      this.projectGrantKey(input.identity, input.session, input.riskLevel),
    );
    const existing = this.approvals.findRetryable({
      userId: input.identity.userId,
      clientId: input.identity.clientId,
      hostedConsentEpoch: input.identity.hostedConsentEpoch,
      activeProject: input.session.activeProject,
      sessionId: input.session.sessionId,
      toolName: input.toolName,
      riskLevel: input.riskLevel,
      allowsProjectSession,
      inputHash: input.inputHash,
      now: input.now,
    });
    const approvalId = existing?.approvalId ?? `appr_${this.makeId()}`;
    const expiresAt = existing?.expiresAt ?? new Date(input.now.getTime() + this.approvalTtlMs);

    if (!existing) {
      const actionSummary = `${input.riskLevel} ${input.actionLabel} ${input.toolName}${
        input.session.activeProject?.projectName
          ? ` on ${input.session.activeProject.projectName}`
          : ''
      }${
        allowsProjectSession
          ? `. Approve routine ${input.riskLevel} actions from this MCP client on this project ${this.routineConsentDuration(
              input.identity,
              input.session,
            )}; destructive actions always need a separate approval.`
          : ''
      }`;
      this.approvals.request({
        approvalId,
        userId: input.identity.userId,
        clientId: input.identity.clientId,
        hostedConsentEpoch: input.identity.hostedConsentEpoch,
        allowsProjectSession,
        sessionId: input.session.sessionId,
        toolName: input.toolName,
        riskLevel: input.riskLevel,
        inputHash: input.inputHash,
        actionSummary,
        activeProject: input.session.activeProject,
        expiresAt,
      });
      const approvalRequest: ApprovalRequestMessage = {
        protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
        type: 'approval_request',
        messageId: `msg_${this.makeId()}`,
        sessionId: input.session.sessionId,
        timestamp: input.now.toISOString(),
        approvalId,
        toolName: input.toolName,
        riskLevel: input.riskLevel,
        actionSummary,
        inputHash: input.inputHash,
        activeProject: input.session.activeProject,
        expiresAt: expiresAt.toISOString(),
      };
      try {
        await input.connection.requestApproval(approvalRequest);
      } catch (error) {
        this.approvals.delete(approvalId);
        return gatewayError(
          502,
          'REMOTE_EXTENSION_ERROR',
          error instanceof Error ? error.message : String(error),
        );
      }
      this.audit.record({
        event: 'remote.approval.requested',
        mode: input.session.mode,
        userId: input.identity.userId,
        sessionId: input.session.sessionId,
        toolName: input.toolName,
        riskLevel: input.riskLevel,
        inputHash: input.inputHash,
      });
    }

    const retryMessage =
      existing?.decision === 'approved'
        ? 'Approval already received in EasyEDA. Retry the same tool call with remoteApprovalId; no new approval is needed.'
        : input.retryMessage;
    return gatewayError(403, 'APPROVAL_REQUIRED', retryMessage, {
      approvalId,
      approvalExpiresAt: expiresAt.toISOString(),
    });
  }

  private consumeRemoteApproval(input: {
    approvalId: string;
    identity: RemoteIdentity;
    session: ExtensionSession;
    toolName: string;
    inputHash: string;
    now: Date;
    mismatchTarget: string;
  }): RemoteGatewayFailure | undefined {
    const record = this.approvals.get(input.approvalId);
    const approved = this.approvals.consumeApproved({
      approvalId: input.approvalId,
      userId: input.identity.userId,
      clientId: input.identity.clientId,
      hostedConsentEpoch: input.identity.hostedConsentEpoch,
      activeProject: input.session.activeProject,
      sessionId: input.session.sessionId,
      toolName: input.toolName,
      inputHash: input.inputHash,
      now: input.now,
    });
    if (approved) return undefined;

    const message = !record
      ? 'Remote approval is missing or invalid.'
      : record.expiresAt.getTime() <= input.now.getTime() || record.decision === 'timeout'
        ? 'Remote approval expired.'
        : record.decision === 'rejected'
          ? 'Remote approval was rejected by the user.'
          : record.decision === undefined
            ? 'Remote approval is still pending user action.'
            : `Remote approval does not match this user, session, ${input.mismatchTarget}, or input.`;
    return gatewayError(403, 'APPROVAL_NOT_APPROVED', message, {
      approvalId: input.approvalId,
      approvalExpiresAt: record?.expiresAt.toISOString(),
    });
  }

  registerExtension(input: {
    connectionId: string;
    mode: Exclude<RemoteDeploymentMode, 'local'>;
    extensionVersion: string;
    activeProject?: ExtensionSession['activeProject'];
    ttlMs?: number;
    dispatch: RemoteToolDispatcher;
    requestApproval?: RemoteApprovalRequester;
    closeConnection?: () => void;
    notifyRevoked?: () => void;
    pairingCode?: string;
  }): ExtensionSession {
    const session = this.router.registerSession(input);
    this.connections.set(session.sessionId, {
      sessionId: session.sessionId,
      dispatch: input.dispatch,
      requestApproval: input.requestApproval,
      closeConnection: input.closeConnection,
      notifyRevoked: input.notifyRevoked,
    });
    if (input.pairingCode) this.router.completePairingByCode(input.pairingCode, session.sessionId);
    this.audit.record({
      event: 'remote.session.registered',
      mode: session.mode,
      sessionId: session.sessionId,
      connectionId: session.connectionId,
    });
    if (session.userId) {
      this.audit.record({
        event: 'remote.session.paired',
        mode: session.mode,
        userId: session.userId,
        sessionId: session.sessionId,
      });
    }
    return session;
  }

  createPairingCode(input: {
    identity: RemoteIdentity;
    sessionId?: string;
    ttlMs?: number;
  }): string {
    return this.router.createPairingCode({
      userId: input.identity.userId,
      sessionId: input.sessionId,
      ttlMs: input.ttlMs,
    });
  }

  createPairingRequest(
    identity: RemoteIdentity,
    followActive = false,
  ): { code: string; requestId: string } {
    return this.router.createPairingRequest(identity.userId, followActive);
  }

  getPairingRequestStatus(
    identity: RemoteIdentity,
    requestId: string,
  ): 'pending' | 'used' | 'unavailable' {
    return this.router.getPairingRequestStatus(identity.userId, requestId);
  }

  completePairing(input: { identity: RemoteIdentity; code: string; sessionId: string }): boolean {
    const paired = this.router.completePairing({
      code: input.code,
      userId: input.identity.userId,
      sessionId: input.sessionId,
    });
    const session = this.router.getSession(input.sessionId);
    if (paired && session) {
      this.audit.record({
        event: 'remote.session.paired',
        mode: session.mode,
        userId: input.identity.userId,
        sessionId: input.sessionId,
      });
    }
    return paired;
  }

  /** Bind every native sub-operation of a followed MCP invocation to the
   * same selection epoch. Returning to an earlier document is a new epoch. */
  captureFollowedSelection(identity?: RemoteIdentity): (() => boolean) | undefined {
    if (!identity) return undefined;
    const selected = this.selectedProjects.get(identity.userId);
    if (!selected?.followActive) return undefined;
    return () => this.selectedProjects.get(identity.userId) === selected;
  }

  /**
   * Owner-scoped, read-only readiness check for MCP diagnostics.
   * A working HTTP/OAuth connection is NOT proof that a usable EasyEDA editor
   * is paired, online and (in Hosted Cloud) selected for this owner.
   * Do not mutate the session router or dispatch a native call here.
   */
  hasRoutableSession(identity?: RemoteIdentity, sessionId?: string): boolean {
    if (!identity || !checkRemoteScope(identity, 'read', this.now()).ok) return false;
    if (this.usesSampleBoard(identity)) return true;
    const selected = this.resolveOwnerSelection(identity, sessionId);
    if (!selected.ok) return false;
    const route = this.router.resolve({
      userId: identity.userId,
      riskLevel: 'read',
      sessionId: selected.sessionId,
    });
    return route.ok && this.connections.has(route.session.sessionId);
  }

  /**
   * A resume authenticates the same device association. It may restore the
   * existing exact document selection and scoped continuous native consent
   * across gateway restarts, never OAuth grants or pending/one-use approvals.
   */
  private issueOrResumeHostedDevice(
    session: ExtensionSession,
    pairingCode?: string,
    resumeCredential?: string,
    publicKey?: string,
  ): string | undefined {
    const store = this.resumeStore;
    if (!store || session.mode !== 'hosted') return undefined;
    if (session.userId && pairingCode) {
      const credential = store.issue(
        session.userId,
        session.sessionId,
        session.extensionVersion,
        publicKey,
      );
      // Linking an own editor is the clearest sign that the trial is over.
      this.endSampleBoard(session.userId);
      this.restoreDurableSelection(session);
      return publicKey ? undefined : credential;
    }
    // A lost enrollment acknowledgement may leave the code consumed but
    // the key already enrolled. Only a fresh proof of that exact key may resume.
    if (session.userId || (pairingCode && !publicKey)) return undefined;
    const resumed = publicKey
      ? store.redeemKey(publicKey, session.sessionId, session.extensionVersion)
      : resumeCredential
        ? store.redeem(resumeCredential, session.sessionId, session.extensionVersion)
        : undefined;
    if (!resumed) return undefined;
    if (!this.router.bindResumedOwner(session.sessionId, resumed.userId)) {
      throw new Error('A verified device association could not be bound to the relay.');
    }
    this.invalidatePreviousResumedSession(resumed.previousSessionId, session.sessionId);
    this.restoreDurableSelection(session);
    this.audit.record({
      event: 'remote.session.paired',
      mode: session.mode,
      userId: resumed.userId,
      sessionId: session.sessionId,
    });
    return 'credential' in resumed ? String(resumed.credential) : undefined;
  }

  private initialFollowSelection(session: ExtensionSession, owner: string): void {
    const { projectId, documentId } = session.activeProject ?? {};
    if (!session.followOnPairing || !projectId || !documentId) return;
    session.followOnPairing = false;
    // Do not replace another selected or remembered editor.
    if (this.selectedProjects.has(owner) || this.resumeStore?.list(owner).length !== 1) return;
    this.selectPairedProject({ userId: owner, scopes: ['easyeda.read'] }, session.sessionId, {
      projectId,
      documentId,
      followActive: true,
    });
  }

  private restoreDurableSelection(session: ExtensionSession): void {
    if (!this.explicitSelectionRequired || !session.userId || !this.resumeStore) return;
    const owner = session.userId;
    if (this.blockedSelectionOwners.has(owner)) {
      this.resumeStore.clearSelectedDesign(owner, session.sessionId);
      this.blockedSelectionOwners.delete(owner);
      session.followOnPairing = false;
      return;
    }
    const selected = this.resumeStore.getSelectedDesign(owner, session.sessionId);
    if (!selected) {
      this.initialFollowSelection(session, owner);
      return;
    }
    // Incomplete native identity stays unroutable. Never guess a destination.
    if (!hasNativeDocumentIdentity(true, session.activeProject)) return;
    const projectKey = projectIdentity(session.activeProject);
    if (!projectKey) return;
    if (!matchesExpectedDocument(session.activeProject, selected)) {
      if (!this.advanceFollowedSelection(owner, session, selected, projectKey)) {
        this.clearSessionSelection(session.sessionId);
      }
      return;
    }
    if (this.selectionIsCurrent(owner, session.sessionId, projectKey)) return;
    this.selectedProjects.set(owner, {
      ...selected,
      sessionId: session.sessionId,
      projectKey,
      projectName: session.activeProject?.projectName,
      documentType: session.activeProject?.documentType ?? 'unknown',
    });
  }

  private selectionIsCurrent(owner: string, sessionId: string, projectKey: string): boolean {
    const existing = this.selectedProjects.get(owner);
    return existing?.sessionId === sessionId && existing.projectKey === projectKey;
  }

  private advanceFollowedSelection(
    owner: string,
    session: ExtensionSession,
    selected: HostedSelectedDesign,
    projectKey: string,
  ): boolean {
    const { projectId, documentId } = session.activeProject ?? {};
    if (!selected.followActive || !projectId || !documentId) return false;
    if (
      !this.resumeStore?.advanceFollowedDesign(owner, session.sessionId, { projectId, documentId })
    )
      return false;
    this.applySelectedProject(owner, session, projectKey, true);
    return true;
  }

  private invalidatePreviousResumedSession(previousSessionId: string, nextSessionId: string): void {
    if (previousSessionId === nextSessionId) return;
    this.clearSessionSelection(previousSessionId);
    const closeOld = this.connections.get(previousSessionId)?.closeConnection;
    this.disconnect(previousSessionId);
    this.router.forgetSession(previousSessionId);
    try {
      closeOld?.();
    } catch {
      // Revocation already invalidated any former approvals and grants.
    }
  }

  listPairedExtensions(identity: RemoteIdentity): ManagedExtensionSession[] {
    const live = this.router.listPairedSessions(identity.userId);
    if (!this.resumeStore) return live;
    // Show durable offline devices for revocation; no offline route is authorized.
    const durable = this.resumeStore.list(identity.userId);
    const authorized = new Map(durable.map((entry) => [entry.sessionId, entry]));
    const visible = live
      .filter((session) => session.mode !== 'hosted' || authorized.has(session.sessionId))
      .map((session) => {
        const device = authorized.get(session.sessionId);
        return session.mode === 'hosted' && device?.deviceId
          ? { ...session, deviceId: device.deviceId, rememberedDevice: device.rememberedDevice }
          : session;
      });
    const present = new Set(visible.map((session) => session.sessionId));
    return [...visible, ...durable.filter((session) => !present.has(session.sessionId))];
  }

  private persistSelectedDesign(
    owner: string,
    session: ExtensionSession,
    followActive = false,
  ): boolean {
    if (!this.resumeStore || !this.explicitSelectionRequired || session.mode !== 'hosted')
      return true;
    const { projectId, documentId } = session.activeProject ?? {};
    return Boolean(
      projectId &&
      documentId &&
      this.resumeStore.selectDesign(owner, session.sessionId, {
        projectId,
        documentId,
        followActive,
      }),
    );
  }

  /** An explicit selection pins both extension session and its active project identity. */
  selectPairedProject(
    identity: RemoteIdentity,
    sessionId: string,
    expected?: HostedSelectedDesign,
  ): boolean {
    const session = this.router.getSession(sessionId);
    const projectKey = projectIdentity(session?.activeProject);
    if (
      !session ||
      session.userId !== identity.userId ||
      // Hosted Cloud cannot authorize a title-only/URL-only project claim:
      // native document + parent project UUIDs are required at selection.
      !hasNativeDocumentIdentity(this.explicitSelectionRequired, session.activeProject) ||
      !session.connected ||
      session.expiresAt.getTime() <= this.now().getTime() ||
      !projectKey
    ) {
      return false;
    }
    if (!matchesExpectedDocument(session.activeProject, expected)) return false;
    const followActive = expected?.followActive === true;
    if (
      followActive &&
      (!this.resumeStore || session.mode !== 'hosted' || !this.explicitSelectionRequired)
    )
      return false;
    if (!this.persistSelectedDesign(identity.userId, session, followActive)) return false;
    session.followOnPairing = false;
    this.blockedSelectionOwners.delete(identity.userId);
    this.endSampleBoard(identity.userId);
    this.applySelectedProject(identity.userId, session, projectKey, followActive);
    return true;
  }

  private applySelectedProject(
    owner: string,
    session: ExtensionSession,
    projectKey: string,
    followActive = false,
  ): void {
    const previousSelection = this.selectedProjects.get(owner);
    // Explicitly selecting even the same project starts a fresh native consent epoch.
    if (previousSelection) {
      this.revokeProjectSessionGrants(previousSelection.sessionId);
      this.approvals.deleteForSession(previousSelection.sessionId);
      this.invocationGrants.deleteForSession(previousSelection.sessionId);
    }
    this.selectedProjects.set(owner, {
      ...(followActive ? { followActive: true } : {}),
      sessionId: session.sessionId,
      projectKey,
      projectId: session.activeProject?.projectId,
      documentId: session.activeProject?.documentId,
      projectName: session.activeProject?.projectName,
      documentType: session.activeProject?.documentType ?? 'unknown',
    });
  }

  getSelectedProject(identity: RemoteIdentity): Omit<SelectedProject, 'projectKey'> | undefined {
    const selection = this.selectedProjects.get(identity.userId);
    if (!selection) return undefined;
    const session = this.router.getSession(selection.sessionId);
    // Keep the durable device association revocable, but never advertise an
    // expired/disconnected session as an authorized selected document.
    if (
      !session ||
      session.userId !== identity.userId ||
      !session.connected ||
      session.expiresAt.getTime() <= this.now().getTime() ||
      projectIdentity(session.activeProject) !== selection.projectKey ||
      !this.durableSelectionMatches(identity.userId, session)
    )
      return undefined;
    const { projectKey: _key, ...publicSelection } = selection;
    return publicSelection;
  }

  revokePairedExtension(identity: RemoteIdentity, sessionId: string): boolean {
    const session = this.router.getSession(sessionId);
    // Missing and another owner's session must be indistinguishable to callers.
    if (!session || session.userId !== identity.userId) {
      // A restart leaves the owner-bound device association offline, but it
      // must remain revocable before the next auto-resume attempt.
      return this.resumeStore?.revoke(identity.userId, sessionId) ?? false;
    }
    if (
      session.mode === 'hosted' &&
      this.resumeStore &&
      !this.resumeStore.revoke(identity.userId, sessionId)
    )
      return false;
    this.finishExtensionRevocation(identity, session);
    return true;
  }

  /**
   * Cuts the owner's live transports and pending codes, keeping the device
   * associations. Never sends SESSION_REVOKED: a suspended editor keeps its key.
   */
  disconnectOwner(userId: string): void {
    this.router.forgetPairings(userId);
    for (const sessionId of this.router.ownerSessionIds(userId)) {
      const closeConnection = this.connections.get(sessionId)?.closeConnection;
      this.disconnect(sessionId);
      this.router.forgetSession(sessionId);
      try {
        closeConnection?.();
      } catch {
        // The route is already gone; a failed socket close cannot restore it.
      }
    }
    this.selectedProjects.delete(userId);
  }

  /** Revocation targets the owner's association, even if its transport just rotated. */
  revokeHostedDevice(identity: RemoteIdentity, deviceId: string): boolean {
    const sessionId = this.resumeStore?.revokeDevice(identity.userId, deviceId);
    if (!sessionId) return false;
    const session = this.router.getSession(sessionId);
    if (session?.userId === identity.userId && session.mode === 'hosted') {
      this.finishExtensionRevocation(identity, session);
    } else {
      // The durable association is already revoked, even without a live session.
      this.audit.record({
        event: 'remote.session.revoked',
        mode: 'hosted',
        userId: identity.userId,
        sessionId,
      });
    }
    return true;
  }

  private finishExtensionRevocation(identity: RemoteIdentity, session: ExtensionSession): void {
    const { sessionId } = session;
    const connection = this.connections.get(sessionId);
    this.disconnect(sessionId);
    this.router.forgetSession(sessionId);
    if (this.selectedProjects.get(identity.userId)?.sessionId === sessionId) {
      this.selectedProjects.delete(identity.userId);
    }
    this.audit.record({
      event: 'remote.session.revoked',
      mode: session.mode,
      userId: identity.userId,
      sessionId,
    });
    if (notifyRevokedConnection(connection)) {
      // The session is already unroutable: this delay grants no access.
      // Native clients get one event-loop interval to process SESSION_REVOKED.
      const timer = setTimeout(() => closeRevokedConnection(connection), REVOKE_NOTICE_GRACE_MS);
      timer.unref();
    } else {
      closeRevokedConnection(connection);
    }
  }

  disconnect(sessionId: string, preserveContinuous = false): void {
    const session = this.router.getSession(sessionId);
    this.router.disconnect(sessionId);
    this.connections.delete(sessionId);
    this.approvals.deleteForSession(sessionId);
    this.invocationGrants.deleteForSession(sessionId);
    this.revokeProjectSessionGrants(sessionId);
    if (!preserveContinuous && session?.mode === 'hosted' && this.resumeStore)
      this.clearSessionSelection(sessionId);
    if (session) {
      this.audit.record({
        event: 'remote.session.disconnected',
        mode: session.mode,
        userId: session.userId,
        sessionId,
      });
    }
  }

  /** The single path on which an editor's focus changes routing and consent. */
  private applyActiveProject(
    sessionId: string,
    activeProject: ExtensionSession['activeProject'],
  ): void {
    const previousProject = this.router.getSession(sessionId)?.activeProject?.projectId;
    this.invalidateChangedDurableDesign(sessionId, activeProject);
    if (previousProject !== activeProject?.projectId) this.revokeProjectSessionGrants(sessionId);
    this.router.updateActiveProject(sessionId, activeProject);
    const session = this.router.getSession(sessionId);
    if (session) this.restoreDurableSelection(session);
  }

  /**
   * `document.activate` reports the focus it read back. Apply it now: the next
   * heartbeat is seconds away, or a minute in a background tab, and until then
   * every call still names the previous document and is refused.
   */
  private followActivatedDocument(sessionId: string, result: unknown): void {
    const current = this.router.getSession(sessionId)?.activeProject;
    const focus = ActivatedFocusSchema.safeParse(result).data;
    if (!focus || focus.projectId !== current?.projectId) return;
    try {
      this.applyActiveProject(sessionId, {
        ...current,
        documentId: focus.documentId,
        documentType: focus.type,
      });
    } catch {
      this.clearSessionSelection(sessionId); // Fail closed; reselect in Cloud.
    }
  }

  private invalidateChangedDurableDesign(
    sessionId: string,
    activeProject: ExtensionSession['activeProject'],
  ): void {
    if (!this.resumeStore || !this.explicitSelectionRequired) return;
    // A missing/partially opened document is not evidence of a changed
    // design. Routing still fails closed until an exact native match exists.
    if (!hasNativeDocumentIdentity(true, activeProject)) return;
    const owner = this.router.getSession(sessionId)?.userId;
    if (!owner) return;
    const selected = this.resumeStore.getSelectedDesign(owner, sessionId);
    if (!selected || matchesExpectedDocument(activeProject, selected)) return;
    if (!selected.followActive) this.clearSessionSelection(sessionId);
    this.revokeProjectSessionGrants(sessionId);
    this.approvals.deleteForSession(sessionId);
    this.invocationGrants.deleteForSession(sessionId);
  }

  private clearSessionSelection(sessionId: string): void {
    const session = this.router.getSession(sessionId);
    if (session) session.followOnPairing = false;
    const owner = session?.userId;
    if (owner && this.selectedProjects.get(owner)?.sessionId === sessionId) {
      this.selectedProjects.delete(owner);
    }
    if (owner) {
      try {
        this.resumeStore?.clearSelectedDesign(owner, sessionId);
      } catch {
        // The live route is invalidated even when SQLite is unavailable.
        // Never restore a possibly stale selection in this gateway.
        this.blockedSelectionOwners.add(owner);
      }
    }
  }

  private quarantineSession(sessionId: string): void {
    // An ambiguous native dispatch is not an ordinary reconnect.
    this.clearSessionSelection(sessionId);
    const closeConnection = this.connections.get(sessionId)?.closeConnection;
    this.disconnect(sessionId);
    try {
      closeConnection?.();
    } catch {
      // The route is already removed. A socket-close failure must not make the
      // quarantined session routable again.
    }
  }

  resolveApprovalFromExtension(input: {
    sessionId: string;
    approvalId: string;
    result: ApprovalDecision;
  }): boolean {
    const record = this.approvals.get(input.approvalId);
    const session = this.router.getSession(input.sessionId);
    if (!record || !session || record.sessionId !== input.sessionId) return false;
    const resolved = this.approvals.resolve(input.approvalId, input.result, this.now());
    if (!resolved) return false;
    this.audit.record({
      event: 'remote.approval.resolved',
      mode: session.mode,
      userId: record.userId,
      sessionId: input.sessionId,
      toolName: record.toolName,
      riskLevel: record.riskLevel,
      inputHash: record.inputHash,
      status:
        resolved.decision === 'approved'
          ? 'ok'
          : resolved.decision === 'timeout'
            ? 'timeout'
            : 'rejected',
    });
    return true;
  }

  private invocationGrantHash(toolName: string, input: unknown, originalHash: string): string {
    return toolName === EXTENSION_RPC_TOOL
      ? this.hashInput(extensionRpcGrantInput(input))
      : originalHash;
  }

  async authorizeToolInvocation(
    input: ToolInvocationRequest,
  ): Promise<RemoteGatewayAuthorizationResult> {
    return this.usesSampleBoard(input.identity)
      ? this.authorizeSampleInvocation(input)
      : await this.authorizeNativeInvocation(input);
  }

  private async authorizeNativeInvocation(
    input: ToolInvocationRequest,
  ): Promise<RemoteGatewayAuthorizationResult> {
    const effectiveRisk = this.resolveEffectiveRisk(input.toolName, input.riskLevel);
    const scopeFailure = this.dispatchScopeFailure(input, effectiveRisk);
    if (scopeFailure) return scopeFailure;
    const identity = input.identity;
    if (!identity) return gatewayError(401, 'IDENTITY_MISSING', 'Remote identity is required.');

    const route = await this.resolveInvocationRoute(input, identity, effectiveRisk);
    if (!route.ok) return route;

    const actionLabel = approvalActionLabel(input.toolName, input.input);
    if (!actionLabel) return gatewayError(400, 'BAD_REQUEST', 'Invalid extension RPC topic.');
    const now = this.now();
    const inputHash = this.hashInput(input.input);
    // A caller may assert a lower risk than the server-resolved tool policy.
    // Reusable native consent can never lower the effective risk tier.
    const consentEligible = sessionConsentEligible(input, effectiveRisk);
    const reusable = Boolean(
      consentEligible && this.hasProjectSessionGrant(identity, route.session, effectiveRisk, now),
    );
    const authorized = reusable || consentedInClient(input, effectiveRisk, route.session);
    if (!input.approvalId && !authorized) {
      return await this.requestRemoteApproval({
        identity,
        session: route.session,
        connection: route.connection,
        toolName: input.toolName,
        riskLevel: effectiveRisk,
        inputHash,
        now,
        actionLabel,
        sessionApprovalEligible: consentEligible,
        retryMessage:
          'Approval was requested in EasyEDA. Retry the same MCP tool call with remoteApprovalId after the user decides.',
      });
    }

    if (input.approvalId) {
      const nativeApproval = this.approvals.get(input.approvalId);
      const approvalFailure = this.consumeRemoteApproval({
        approvalId: input.approvalId,
        identity,
        session: route.session,
        toolName: input.toolName,
        inputHash,
        now,
        mismatchTarget: 'MCP tool',
      });
      if (approvalFailure) return approvalFailure;
      if (
        consentEligible &&
        nativeApproval?.allowsProjectSession &&
        nativeApproval.clientId === identity.clientId
      ) {
        this.allowProjectSession(identity, route.session, effectiveRisk, now);
      }
    }

    const grantId = this.invocationGrants.issue(
      {
        userId: identity.userId,
        sessionId: route.session.sessionId,
        toolName: input.toolName,
        riskLevel: effectiveRisk,
        inputHash: this.invocationGrantHash(input.toolName, input.input, inputHash),
      },
      now,
    );
    return { ok: true, sessionId: route.session.sessionId, grantId, riskLevel: effectiveRisk };
  }

  /** Nobody is asked to approve a call that the plan has no room for. */
  private async resolveInvocationRoute(
    input: ToolInvocationRequest,
    identity: RemoteIdentity,
    riskLevel: RemoteRiskLevel,
  ): Promise<ResolvedRemoteConnection> {
    const route = this.resolveProjectBoundConnection({
      identity,
      riskLevel,
      sessionId: input.sessionId,
      toolInput: input.input,
    });
    if (!route.ok) return route;
    return (await this.projectAllowanceFailure('check', identity, route.session)) ?? route;
  }

  private async projectAllowanceFailure(
    step: 'check' | 'use',
    identity: RemoteIdentity,
    session: ExtensionSession,
  ): Promise<RemoteGatewayFailure | undefined> {
    const projectId = session.activeProject?.projectId;
    if (!this.projectAllowance || !projectId) return undefined;
    const refusal =
      step === 'use'
        ? await this.projectAllowance.use(identity.userId, projectId)
        : await this.projectAllowance.check(identity.userId, projectId);
    return refusal && gatewayError(403, 'PLAN_LIMIT_REACHED', projectAllowanceMessage(refusal));
  }

  sampleBoardAvailable(): boolean {
    return this.explicitSelectionRequired && this.sampleBoard !== undefined;
  }

  /** True only after the account chose the sample board, never because an editor is missing. */
  usesSampleBoard(identity?: RemoteIdentity): boolean {
    if (!identity || !this.sampleBoardAvailable()) return false;
    return this.sampleBoard?.isActive(identity.userId) === true;
  }

  chooseSampleBoard(identity: RemoteIdentity, active: boolean): boolean {
    if (!this.sampleBoard || !this.sampleBoardAvailable()) return false;
    if (active) this.sampleBoard.start(identity.userId);
    else this.sampleBoard.end(identity.userId);
    return true;
  }

  private endSampleBoard(userId: string): void {
    this.sampleBoard?.end(userId);
  }

  /** Checks need no write permission here: a recording cannot be changed. */
  private authorizeSampleInvocation(
    input: ToolInvocationRequest,
  ): RemoteGatewayAuthorizationResult {
    const scopeFailure = this.dispatchScopeFailure(input, 'read');
    if (scopeFailure) return scopeFailure;
    if (!input.readOnly && input.toolName !== 'easyeda_document_activate') {
      return gatewayError(
        403,
        'SAMPLE_BOARD_READ_ONLY',
        'The sample board is read-only, so nothing was changed or exported. To do this on your own design, link your EasyEDA editor in your Cloud account.',
      );
    }
    // No grant: sample reads are not dispatched to an editor session.
    return { ok: true, sessionId: SAMPLE_BOARD_SESSION_ID, grantId: '', riskLevel: 'read' };
  }

  private routeSampleRequest(input: NativeRouteInput): RemoteGatewayToolResult {
    const scopeFailure = this.dispatchScopeFailure(input, 'read');
    if (scopeFailure) return scopeFailure;
    const { identity } = input;
    const sampleBoard = this.sampleBoard;
    if (!identity || !sampleBoard) {
      return gatewayError(401, 'IDENTITY_MISSING', 'Remote identity is required.');
    }
    if (input.sessionId && input.sessionId !== SAMPLE_BOARD_SESSION_ID) {
      return gatewayError(
        403,
        'SESSION_UNPAIRED',
        'Your Cloud account currently uses the sample board, not this EasyEDA session.',
      );
    }
    const projectId = requestedNativeProjectId(input.input);
    if (projectId !== undefined && projectId !== sampleBoard.projectId) {
      return gatewayError(
        409,
        'PROJECT_INACTIVE',
        `Your Cloud account currently uses the sample board. Its project ID is ${sampleBoard.projectId}.`,
      );
    }
    const startedAt = Date.now();
    const response = sampleBoard.respond(identity.userId, input.toolName, input.input);
    const durationMs = Date.now() - startedAt;
    this.audit.record({
      event: response.ok ? 'remote.tool.completed' : 'remote.tool.failed',
      mode: 'hosted',
      sampleBoard: true,
      userId: identity.userId,
      sessionId: SAMPLE_BOARD_SESSION_ID,
      toolName: input.toolName,
      riskLevel: 'read',
      status: response.ok ? 'ok' : 'error',
      durationMs,
    });
    if (!response.ok) return gatewayError(422, 'REMOTE_TOOL_UNSUPPORTED', response.message);
    return {
      ok: true,
      sessionId: SAMPLE_BOARD_SESSION_ID,
      toolName: input.toolName,
      result: response.result,
      durationMs,
    };
  }

  revokeInvocationGrant(grantId: string): boolean {
    return this.invocationGrants.revoke(grantId);
  }

  private validateDispatchGrant(
    input: {
      grantId: string;
      userId: string;
      sessionId: string;
      riskLevel: RemoteRiskLevel;
      toolName: string;
      input?: unknown;
    },
    now: Date,
  ): boolean {
    if (input.toolName !== EXTENSION_RPC_METHOD) {
      return this.invocationGrants.validate(
        {
          grantId: input.grantId,
          userId: input.userId,
          sessionId: input.sessionId,
          riskLevel: input.riskLevel,
        },
        now,
      );
    }
    const valid = this.invocationGrants.validate(
      {
        grantId: input.grantId,
        userId: input.userId,
        sessionId: input.sessionId,
        riskLevel: input.riskLevel,
        toolName: EXTENSION_RPC_TOOL,
        inputHash: this.hashInput(extensionRpcGrantInput(input.input)),
      },
      now,
    );
    // RPC is one external action, never a reusable multi-method grant.
    return valid && this.invocationGrants.revoke(input.grantId);
  }

  private rejectRawExtensionRpc(
    toolName: string,
    grantId?: string,
  ): RemoteGatewayFailure | undefined {
    if (toolName === EXTENSION_RPC_METHOD && !grantId) {
      return gatewayError(
        403,
        'APPROVAL_NOT_APPROVED',
        'Extension RPC requires the allowlisted MCP tool invocation; direct relay dispatch is disabled.',
      );
    }
    return undefined;
  }

  private hostedConsentIsCurrent(identity: RemoteIdentity | undefined): boolean {
    if (!this.validateHostedConsent) return true;
    try {
      return Boolean(identity && this.validateHostedConsent(identity));
    } catch {
      return false;
    }
  }

  private dispatchScopeFailure(
    input: { identity?: RemoteIdentity; sessionId?: string; toolName: string },
    effectiveRisk: RemoteRiskLevel,
  ): RemoteGatewayFailure | undefined {
    if (!this.hostedConsentIsCurrent(input.identity)) {
      return gatewayError(
        401,
        'IDENTITY_EXPIRED',
        'Cloud client authorization changed or is unavailable.',
      );
    }
    const scope = checkRemoteScope(input.identity, effectiveRisk, this.now());
    if (!scope.ok) {
      this.audit.record({
        event: 'remote.identity.rejected',
        mode: 'hosted',
        userId: input.identity?.userId,
        sessionId: input.sessionId,
        toolName: input.toolName,
        riskLevel: effectiveRisk,
        status: 'rejected',
        errorCode: scope.code,
      });
      return gatewayError(scope.code === 'SCOPE_MISSING' ? 403 : 401, scope.code, scope.message);
    }
    return undefined;
  }

  /** A project is counted last, so a call that was not approved never uses up the plan. */
  private async admitNativeDispatch(
    ...args: Parameters<RemoteGateway['authorizeNativeDispatch']>
  ): Promise<RemoteGatewayFailure | undefined> {
    const [, identity, route] = args;
    return (
      (await this.authorizeNativeDispatch(...args)) ??
      (await this.projectAllowanceFailure('use', identity, route.session))
    );
  }

  private async authorizeNativeDispatch(
    input: NativeRouteInput,
    identity: RemoteIdentity,
    route: Extract<ResolvedRemoteConnection, { ok: true }>,
    effectiveRisk: RemoteRiskLevel,
    now: Date,
    inputHash: string,
  ): Promise<RemoteGatewayFailure | undefined> {
    const connection = route.connection;
    if (requiresApproval(effectiveRisk)) {
      if (input.grantId) {
        const validGrant = this.validateDispatchGrant(
          {
            grantId: input.grantId,
            userId: identity.userId,
            sessionId: route.session.sessionId,
            riskLevel: effectiveRisk,
            toolName: input.toolName,
            input: input.input,
          },
          now,
        );
        if (!validGrant) {
          return gatewayError(
            403,
            'APPROVAL_NOT_APPROVED',
            'Remote invocation grant is missing, expired, or does not match this session.',
          );
        }
      } else if (!input.approvalId) {
        return await this.requestRemoteApproval({
          identity,
          session: route.session,
          connection,
          toolName: input.toolName,
          riskLevel: effectiveRisk,
          inputHash,
          now,
          actionLabel: 'action',
          retryMessage:
            'Approval was requested in EasyEDA. Retry with remoteApprovalId after the user decides.',
        });
      }

      if (!input.grantId) {
        const approvalId = input.approvalId;
        if (!approvalId) {
          return gatewayError(403, 'APPROVAL_NOT_APPROVED', 'Remote approval id is required.');
        }
        const approvalFailure = this.consumeRemoteApproval({
          approvalId,
          identity,
          session: route.session,
          toolName: input.toolName,
          inputHash,
          now,
          mismatchTarget: 'method',
        });
        if (approvalFailure) return approvalFailure;
      }
    }

    return undefined;
  }

  async routeToolRequest(input: NativeRouteInput): Promise<RemoteGatewayToolResult> {
    const usesSampleBoard = this.usesSampleBoard(input.identity);
    // One tool call never mixes the sample board with the owner's design.
    if (input.sampleBoard !== undefined && input.sampleBoard !== usesSampleBoard) {
      return changedFocusFailure();
    }
    if (usesSampleBoard) return this.routeSampleRequest(input);
    const effectiveRisk = this.resolveEffectiveRisk(input.toolName, input.riskLevel);
    const scopeFailure = this.dispatchScopeFailure(input, effectiveRisk);
    if (scopeFailure) return scopeFailure;

    const identity = input.identity;
    if (!identity) {
      return gatewayError(401, 'IDENTITY_MISSING', 'Remote identity is required.');
    }

    const selectionGuard = input.selectionGuard ?? this.captureFollowedSelection(identity);
    if (selectionGuard && !selectionGuard()) return changedFocusFailure();

    const rawRpcFailure = this.rejectRawExtensionRpc(input.toolName, input.grantId);
    if (rawRpcFailure) return rawRpcFailure;
    const route = this.resolveProjectBoundConnection({
      identity,
      riskLevel: effectiveRisk,
      sessionId: input.sessionId,
      toolInput: input.input,
    });
    if (!route.ok) return route;
    const now = this.now();
    const inputHash = this.hashInput(input.input);
    const activeProjectHint = route.session.activeProject;
    const admissionFailure = await this.admitNativeDispatch(
      input,
      identity,
      route,
      effectiveRisk,
      now,
      inputHash,
    );
    if (admissionFailure) return admissionFailure;

    const request: ToolRequestMessage = {
      protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
      type: 'tool_request',
      messageId: `msg_${this.makeId()}`,
      sessionId: route.session.sessionId,
      timestamp: this.now().toISOString(),
      toolName: input.toolName,
      riskLevel: effectiveRisk,
      requiresApproval: requiresApproval(effectiveRisk),
      input: input.input,
      inputHash,
      activeProjectHint,
      deadlineMs: input.deadlineMs,
    };

    this.audit.record({
      event: 'remote.tool.requested',
      mode: route.session.mode,
      userId: identity.userId,
      sessionId: route.session.sessionId,
      toolName: input.toolName,
      riskLevel: effectiveRisk,
      inputHash,
    });

    return this.executeNativeDispatch(input, identity, route, request, selectionGuard);
  }

  private async executeNativeDispatch(
    input: NativeRouteInput,
    identity: RemoteIdentity,
    route: Extract<ResolvedRemoteConnection, { ok: true }>,
    request: ToolRequestMessage,
    selectionGuard?: () => boolean,
  ): Promise<RemoteGatewayToolResult> {
    const connection = route.connection;
    const effectiveRisk = request.riskLevel;
    const inputHash = request.inputHash;
    const startedAt = Date.now();
    try {
      const response = ToolResponseMessageSchema.parse(
        await this.dispatchQueue.run(route.session.sessionId, async () => {
          if (this.connections.get(route.session.sessionId) !== connection) {
            throw new RemoteSessionUnavailableError(route.session.sessionId);
          }
          this.audit.record({
            event: 'remote.tool.dispatched',
            mode: route.session.mode,
            userId: identity.userId,
            sessionId: route.session.sessionId,
            toolName: input.toolName,
            riskLevel: input.riskLevel,
            inputHash,
          });
          try {
            return await dispatchWithDeadline((nativeRequest) => {
              const failure = this.dispatchScopeFailure(input, effectiveRisk);
              if (failure) throw new RemoteDispatchAuthorizationError(failure);
              if (selectionGuard && !selectionGuard())
                throw new RemoteDispatchAuthorizationError(changedFocusFailure());
              return connection.dispatch(nativeRequest);
            }, request);
          } catch (error) {
            if (error instanceof RemoteDispatchTimeoutError) {
              // The extension may still be executing after the caller's deadline. Quarantine
              // this session before releasing the per-session queue so no later request can
              // overlap with an operation whose final state is unknown.
              this.quarantineSession(route.session.sessionId);
            }
            throw error;
          }
        }),
      );
      if (effectiveRisk === 'read' && selectionGuard && !selectionGuard())
        return changedFocusFailure();
      if (!response.ok) {
        this.audit.record({
          event: 'remote.tool.failed',
          mode: route.session.mode,
          userId: identity.userId,
          sessionId: route.session.sessionId,
          toolName: input.toolName,
          riskLevel: input.riskLevel,
          inputHash,
          status: 'error',
          errorCode: response.error?.code ?? 'REMOTE_EXTENSION_ERROR',
          durationMs: Date.now() - startedAt,
        });
        return response.error?.code === 'PROJECT_INACTIVE' && selectionGuard
          ? changedFocusFailure()
          : relayExtensionFailure(input.toolName, response.error);
      }
      if (input.toolName === 'document.activate') {
        this.followActivatedDocument(route.session.sessionId, response.result);
      }
      this.audit.record({
        event: 'remote.tool.completed',
        mode: route.session.mode,
        userId: identity.userId,
        sessionId: route.session.sessionId,
        toolName: input.toolName,
        riskLevel: input.riskLevel,
        inputHash,
        status: 'ok',
        durationMs: Date.now() - startedAt,
      });
      return {
        ok: true,
        sessionId: route.session.sessionId,
        toolName: input.toolName,
        result: response.result,
        durationMs: response.durationMs,
      };
    } catch (error) {
      if (error instanceof RemoteDispatchAuthorizationError) return error.failure;
      const { code: errorCode, status } = dispatchErrorDetails(error);
      this.audit.record({
        event: 'remote.tool.failed',
        mode: route.session.mode,
        userId: identity.userId,
        sessionId: route.session.sessionId,
        toolName: input.toolName,
        riskLevel: input.riskLevel,
        inputHash,
        status: 'error',
        errorCode,
        durationMs: Date.now() - startedAt,
      });
      const failure = gatewayError(
        status,
        errorCode,
        error instanceof Error ? error.message : String(error),
      );
      return withDispatchUncertainty(failure, effectiveRisk, error);
    }
  }

  registerHttpRoutes(app: Express, config: EnvConfig): void {
    const manageIdentity = (req: Request, res: Response): RemoteIdentity | undefined => {
      const identity = identityFromRequest(req, res, config);
      const result = checkRemoteScope(identity, 'read');
      if (!result.ok) {
        res.status(result.code === 'SCOPE_MISSING' ? 403 : 401).json({
          ok: false,
          code: result.code,
          message: result.message,
        });
        return undefined;
      }
      return identity;
    };

    app.get('/remote/sessions', (req: Request, res: Response) => {
      const identity = manageIdentity(req, res);
      if (!identity) return;
      res.json({ ok: true, sessions: this.listPairedExtensions(identity) });
    });

    app.delete('/remote/sessions/:sessionId', (req: Request, res: Response) => {
      const identity = manageIdentity(req, res);
      if (!identity) return;
      const target = z
        .string()
        .regex(/^sess_[a-zA-Z0-9_-]{1,100}$/)
        .safeParse(req.params.sessionId);
      if (!target.success || !this.revokePairedExtension(identity, target.data)) {
        res
          .status(404)
          .json({ ok: false, code: 'SESSION_UNPAIRED', message: 'Session not found.' });
        return;
      }
      res.status(204).end();
    });

    app.post('/remote/pairing-codes', (req: Request, res: Response) => {
      const identity = identityFromRequest(req, res, config);
      if (!identity) {
        res
          .status(401)
          .json({ ok: false, code: 'IDENTITY_MISSING', message: 'Remote identity is required.' });
        return;
      }
      const body = CreatePairingCodeSchema.safeParse(req.body ?? {});
      if (!body.success) {
        res.status(400).json({ ok: false, code: 'BAD_REQUEST', issues: body.error.issues });
        return;
      }
      const pairingCode = this.createPairingCode({ identity, ...body.data });
      res.json({ ok: true, pairingCode });
    });

    app.post('/remote/pairings', (req: Request, res: Response) => {
      const identity = identityFromRequest(req, res, config);
      if (!identity) {
        res
          .status(401)
          .json({ ok: false, code: 'IDENTITY_MISSING', message: 'Remote identity is required.' });
        return;
      }
      const body = CompletePairingSchema.safeParse(req.body ?? {});
      if (!body.success) {
        res.status(400).json({ ok: false, code: 'BAD_REQUEST', issues: body.error.issues });
        return;
      }
      const paired = this.completePairing({ identity, ...body.data });
      res.status(paired ? 200 : 409).json({ ok: paired, paired });
    });

    app.post('/remote/tool-requests', async (req: Request, res: Response) => {
      const body = RouteToolRequestSchema.safeParse(req.body ?? {});
      if (!body.success) {
        res.status(400).json({ ok: false, code: 'BAD_REQUEST', issues: body.error.issues });
        return;
      }
      const result = await this.routeToolRequest({
        identity: identityFromRequest(req, res, config),
        ...body.data,
      });
      res.status(result.ok ? 200 : result.status).json(result);
    });

    app.get('/remote/audit', (req: Request, res: Response) => {
      const identity = identityFromRequest(req, res, config);
      const scope = checkRemoteScope(identity, 'destructive');
      if (!scope.ok) {
        res.status(scope.code === 'SCOPE_MISSING' ? 403 : 401).json(scope);
        return;
      }
      // Hosted Cloud owners can grant project_admin to their own client, so the
      // scope alone never authorizes another owner's activity there. Self-hosted
      // gateways keep the gateway-wide operator view.
      const events = this.explicitSelectionRequired
        ? // checkRemoteScope rejects a missing identity, so one is present here.
          this.audit.recentForOwner((identity as RemoteIdentity).userId, 100)
        : this.audit.recent(100);
      res.json({ ok: true, events });
    });
  }

  attachWebSocketServer(
    server: HttpServer,
    config?: EnvConfig,
    canonicalHostedOrigin?: string,
    trustedProxyIp?: string,
  ): void {
    if (this.wsAttached) return;
    this.wsAttached = true;
    this.relayMaxPayloadSize = config?.BRIDGE_MAX_PAYLOAD_SIZE ?? 1_048_576;
    const wss = new WebSocketServer({
      noServer: true,
      maxPayload: this.relayMaxPayloadSize,
    });
    const attempts = new Map<string, { count: number; expiresAt: number }>();

    server.on('upgrade', (request, socket, head) => {
      const path = parseUpgradePath(request);
      if (path !== '/remote/relay' && path !== '/session') return;
      const reject = (status: number, reason: string) => {
        socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);
      };
      const admission = resolveRelayUpgradeAdmission(
        request,
        path,
        config,
        canonicalHostedOrigin,
        trustedProxyIp,
      );
      if (!admission.ok) {
        reject(admission.status, admission.status === 403 ? 'Forbidden' : 'Bad Request');
        return;
      }
      if (
        !allowRelayUpgradeAttempt(
          attempts,
          admission.ip,
          Date.now(),
          config?.HTTP_RATE_LIMIT_MAX ?? 100,
        ) ||
        wss.clients.size >= MAX_RELAY_WEBSOCKETS
      ) {
        reject(429, 'Too Many Requests');
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    });

    wss.on('connection', (ws) => {
      ws.on('error', (error: Error & { code?: string }) => {
        getLogger().warn({ code: error.code }, 'relay WebSocket rejected invalid frame');
      });
      this.handleRelaySocket(ws);
    });
  }

  private handleNativeSessionClose(
    sessionId: string,
    reason: string,
    send: (payload: Record<string, unknown>) => void,
  ): boolean {
    if (reason === 'expired' || reason === 'disconnected') return true;
    if (reason !== 'user_disabled' && reason !== 'replaced') return false;
    const closing = this.router.getSession(sessionId);
    this.clearSessionSelection(sessionId);
    if (closing?.mode !== 'hosted' || !closing.userId || !this.resumeStore) return false;
    // Explicit opt-out is not a transport interruption. Retire the association
    // even if the local extension settings cannot clear.
    try {
      this.resumeStore.revoke(closing.userId, sessionId);
    } catch {
      send({
        type: 'error',
        code: 'DEVICE_RESUME_UNAVAILABLE',
        message: 'Device removal could not be confirmed. Remove its access in Cloud.',
      });
    }
    return false;
  }

  private markDurableDispatch(request: ToolRequestMessage): boolean {
    if (!this.resumeStore || !this.explicitSelectionRequired) return true;
    const session = this.router.getSession(request.sessionId);
    if (session?.mode !== 'hosted') return true;
    if (!session.userId) return false;
    const selected = this.resumeStore.getSelectedDesign(session.userId, request.sessionId);
    if (
      !selected ||
      !matchesExpectedDocument(request.activeProjectHint, selected) ||
      !matchesExpectedDocument(session.activeProject, selected)
    )
      return false;
    if (request.riskLevel === 'read') return true;
    return this.resumeStore.markPendingMutation(
      session.userId,
      request.sessionId,
      request.messageId,
    );
  }

  private completeDurableDispatch(sessionId: string, requestId: string): void {
    const owner = this.router.getSession(sessionId)?.userId;
    if (owner) this.resumeStore?.completePendingMutation(owner, sessionId, requestId);
  }

  private acknowledgeDurableResponse(
    sessionId: string,
    response: ToolResponseMessage,
    handler: {
      resolve: (response: ToolResponseMessage) => void;
      reject: (error: Error) => void;
      mutation: boolean;
    },
  ): boolean {
    try {
      if (handler.mutation) this.completeDurableDispatch(sessionId, response.requestMessageId);
      handler.resolve(response);
      return true;
    } catch {
      // The native call was dispatched, but its durable acknowledgement
      // failed. Preserve the pending mutation marker and report uncertainty.
      handler.reject(new RemoteSessionUnavailableError(sessionId, true));
      return false;
    }
  }

  private validateDeviceRegistration(
    registration: RegisterSessionMessage,
    challenge: { nonce: string; expiresAt: number } | undefined,
    ws: WebSocket,
    send: (payload: Record<string, unknown>) => void,
  ): boolean {
    const proof = registration.deviceProof;
    if (proof && challenge && challenge.expiresAt <= this.now().getTime()) {
      ws.close(1008, 'device_challenge_retry');
      return false;
    }
    if (
      proof &&
      (!this.resumeStore ||
        registration.mode !== 'hosted' ||
        registration.resumeCredential ||
        !verifyHostedDeviceProof(proof, challenge, this.now().getTime()))
    ) {
      send({
        type: 'error',
        code: 'DEVICE_PROOF_INVALID',
        message: 'Device authentication failed.',
      });
      ws.close(1008, 'device_proof_invalid');
      return false;
    }
    return true;
  }

  private handleRelaySocket(ws: WebSocket): void {
    const connectionId = `conn_${this.makeId()}`;
    let sessionId: string | undefined;
    let deviceChallenge: { nonce: string; expiresAt: number } | undefined;
    const pending = new Map<
      string,
      {
        resolve: (response: ToolResponseMessage) => void;
        reject: (error: Error) => void;
        mutation: boolean;
      }
    >();

    const send = (payload: Record<string, unknown>) => {
      if (ws.readyState !== ws.OPEN) return;
      ws.send(
        JSON.stringify({
          protocolVersion: REMOTE_RELAY_PROTOCOL_VERSION,
          messageId: `msg_${this.makeId()}`,
          sessionId,
          timestamp: this.now().toISOString(),
          ...payload,
        }),
      );
    };

    const rejectPending = (error: Error): void => {
      for (const handler of pending.values()) handler.reject(error);
      pending.clear();
    };

    const disconnectCurrentSession = (preserveContinuous = false): void => {
      const currentSessionId = sessionId;
      if (!currentSessionId) return;
      const uncertainMutation = [...pending.values()].some((handler) => handler.mutation);
      this.disconnect(currentSessionId, preserveContinuous && !uncertainMutation);
      rejectPending(new RemoteSessionUnavailableError(currentSessionId, true));
      sessionId = undefined;
    };

    const messageMatchesCurrentSession = (messageSessionId: string | undefined): boolean => {
      if (messageSessionId === sessionId) return true;
      send({
        type: 'error',
        code: 'SESSION_MISMATCH',
        message: 'Relay message sessionId does not match the active socket session.',
      });
      return false;
    };

    const handleHeartbeat = (heartbeat: {
      sessionId?: string;
      source?: string;
      activeProject?: ExtensionSession['activeProject'] | null;
    }) => {
      if (!sessionId || !messageMatchesCurrentSession(heartbeat.sessionId)) return;
      // A live WebSocket can outlive its immutable session TTL. Close it so an
      // extension with an owner-bound resume credential can reconnect through
      // the normal authenticated handshake; never silently extend an expired grant.
      if (!this.router.heartbeat(sessionId)) {
        send({
          type: 'error',
          code: 'SESSION_EXPIRED',
          message: 'Cloud relay session expired. Reconnect with valid device access.',
        });
        disconnectCurrentSession(true);
        ws.close(1000, 'session_expired');
        return;
      }
      if (Object.hasOwn(heartbeat, 'activeProject')) {
        try {
          this.applyActiveProject(sessionId, heartbeat.activeProject ?? undefined);
        } catch {
          disconnectCurrentSession();
          ws.close(1011, 'device_resume_unavailable');
          return;
        }
      }
      // Only acknowledge extension-sourced heartbeats, never acknowledgements.
      if (heartbeat.source === 'extension') send({ type: 'heartbeat', source: 'server' });
    };

    const dispatch: RemoteToolDispatcher = async (request) => {
      if (ws.readyState !== ws.OPEN) {
        throw new RemoteSessionUnavailableError(request.sessionId);
      }
      if (!this.markDurableDispatch(request)) {
        throw new RemoteSessionUnavailableError(request.sessionId);
      }
      ws.send(JSON.stringify(request));
      return await new Promise<ToolResponseMessage>((resolve, reject) => {
        pending.set(request.messageId, { resolve, reject, mutation: request.riskLevel !== 'read' });
      });
    };

    const handleRegistration = (
      registration: RegisterSessionMessage,
      record: Record<string, unknown>,
    ): void => {
      const pairingCode = typeof record.pairingCode === 'string' ? record.pairingCode : undefined;
      const resumeCredential =
        typeof registration.resumeCredential === 'string'
          ? registration.resumeCredential
          : undefined;
      const proof = registration.deviceProof;
      const challenge = deviceChallenge;
      deviceChallenge = undefined;
      if (!this.validateDeviceRegistration(registration, challenge, ws, send)) return;
      // A client must choose precisely one association mechanism. A resume
      // credential never weakens one-time pairing or origin restrictions.
      if (pairingCode && resumeCredential) {
        send({ type: 'error', code: 'BAD_MESSAGE', message: 'Choose pairing or device resume.' });
        return;
      }
      disconnectCurrentSession();
      const session = this.registerExtension({
        connectionId,
        mode: registration.mode,
        extensionVersion: registration.extensionVersion,
        activeProject: registration.activeProject,
        dispatch,
        requestApproval: async (request) => {
          if (ws.readyState !== ws.OPEN) throw new Error('Remote relay socket is closed.');
          ws.send(JSON.stringify(request));
        },
        closeConnection: () => {
          if (ws.readyState === ws.OPEN) ws.close(1011, 'remote_dispatch_timeout');
        },
        notifyRevoked: () => {
          send({
            type: 'error',
            code: 'SESSION_REVOKED',
            message: 'Device access removed by its owner. Generate a new pairing code.',
          });
        },
        pairingCode,
      });
      sessionId = session.sessionId;
      let nextCredential: string | undefined;
      try {
        nextCredential = this.issueOrResumeHostedDevice(
          session,
          pairingCode,
          resumeCredential,
          proof?.publicKey,
        );
      } catch {
        // A storage fault must not silently authorize an unrevocable device.
        send({
          type: 'error',
          code: 'DEVICE_RESUME_UNAVAILABLE',
          message: 'Device pairing could not be safely completed. Reconnect with a new code.',
        });
        disconnectCurrentSession();
        ws.close(1011, 'device_resume_unavailable');
        return;
      }
      send({
        type: 'session_registered',
        paired: Boolean(session.userId),
        maxPayloadSize: this.relayMaxPayloadSize,
        expiresAt: session.expiresAt.toISOString(),
        ...(nextCredential ? { resumeCredential: nextCredential } : {}),
        ...(proof ? { deviceKeyAccepted: Boolean(session.userId) } : {}),
      });
      return;
    };

    const handleToolResponse = (response: ToolResponseMessage): void => {
      if (!sessionId || !messageMatchesCurrentSession(response.sessionId)) return;
      const handler = pending.get(response.requestMessageId);
      if (!handler) {
        send({
          type: 'error',
          code: 'REQUEST_NOT_FOUND',
          message: 'Tool response did not match an active relay request.',
        });
        return;
      }
      pending.delete(response.requestMessageId);
      if (!this.acknowledgeDurableResponse(sessionId, response, handler)) {
        disconnectCurrentSession();
        ws.close(1011, 'device_resume_unavailable');
      }
      return;
    };

    const handleDeviceChallengeRequest = (): void => {
      if (sessionId || !this.resumeStore) {
        ws.close(1008, 'device_challenge_unavailable');
        return;
      }
      deviceChallenge = {
        nonce: randomBytes(32).toString('hex'),
        expiresAt: this.now().getTime() + 60_000,
      };
      send({ type: 'device_challenge', challenge: deviceChallenge.nonce });
      return;
    };

    ws.on('message', (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        send({ type: 'error', code: 'BAD_JSON', message: 'Relay message must be JSON.' });
        return;
      }

      const record =
        parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const message = RelayMessageSchema.safeParse(parsed);
      if (!message.success) {
        send({
          type: 'error',
          code: 'BAD_MESSAGE',
          message: 'Relay message schema validation failed.',
        });
        return;
      }

      if (message.data.type === 'device_challenge_request') {
        handleDeviceChallengeRequest();
        return;
      }

      if (message.data.type === 'register_session') {
        handleRegistration(message.data, record);
        return;
      }

      if (!sessionId) {
        send({
          type: 'error',
          code: 'SESSION_NOT_REGISTERED',
          message: 'Register the session first.',
        });
        return;
      }

      if (message.data.type === 'heartbeat') {
        handleHeartbeat(message.data);
        return;
      }

      if (message.data.type === 'approval_result') {
        if (!messageMatchesCurrentSession(message.data.sessionId)) return;
        const resolved = this.resolveApprovalFromExtension({
          sessionId,
          approvalId: message.data.approvalId,
          result: message.data.result,
        });
        if (!resolved) {
          send({
            type: 'error',
            code: 'APPROVAL_NOT_FOUND',
            message: 'Approval result did not match this relay session.',
          });
        }
        return;
      }

      if (message.data.type === 'tool_response') {
        handleToolResponse(message.data);
        return;
      }

      if (message.data.type === 'session_closed') {
        if (!messageMatchesCurrentSession(message.data.sessionId)) return;
        const interrupted = this.handleNativeSessionClose(sessionId, message.data.reason, send);
        disconnectCurrentSession(interrupted);
      }
    });

    ws.on('close', () => {
      disconnectCurrentSession(true);
    });
  }
}

function verifyHostedDeviceProof(
  proof: { publicKey: string; signature: string },
  challenge: { nonce: string; expiresAt: number } | undefined,
  now: number,
): boolean {
  if (!challenge || challenge.expiresAt <= now) return false;
  try {
    const raw = Buffer.from(proof.publicKey, 'hex');
    const key = createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: raw.subarray(1, 33).toString('base64url'),
        y: raw.subarray(33).toString('base64url'),
      },
      format: 'jwk',
    });
    const payload = Buffer.from(
      'easyeda-hosted-device-v1:' + challenge.nonce + ':' + proof.publicKey,
    );
    return verify(
      'sha256',
      payload,
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(proof.signature, 'hex'),
    );
  } catch {
    return false;
  }
}

function parseUpgradePath(request: IncomingMessage): string {
  try {
    return new URL(request.url ?? '/', 'http://localhost').pathname;
  } catch {
    return '/';
  }
}
