import type { McpServer } from '@modelcontextprotocol/server';
import { type ToolDefinition, type ToolContext, type ToolSideEffect } from './types.js';
import {
  registeredOutputSchema,
  getRawInput,
  parseWriteMode,
  omitWriteControls,
  writePlanResponse,
  type WriteMode,
} from './transaction.js';
import { type ToolProfile, getEnabledProfiles } from '../config/profiles.js';
import { z, ZodError } from 'zod';
import { withoutSchemaDialect } from './wire-schema.js';
import { SERVER_VERSION } from '../config/version.js';
import { getGlobalMetricsCollector, type ObservabilityCategory } from '../observability/index.js';
import { runAsOwner } from '../tenancy/owner-state.js';
import { requiredScopeForRisk, type RemoteIdentity } from '../remote/scope.js';
import { type RemoteRiskLevel } from '../remote/protocol.js';
import { type RemoteGatewayToolResult } from '../remote/gateway.js';
import { SAMPLE_BOARD_NOTICE } from '../remote/sample-board.js';

// ── Structured error codes ────────────────────────────────────────────────

export const ErrorCodes = {
  CONFIRM_WRITE_REQUIRED: 'ERR_CONFIRM_WRITE_REQUIRED',
  BRIDGE_DISCONNECTED: 'ERR_BRIDGE_DISCONNECTED',
  TOOL_EXECUTION: 'ERR_TOOL_EXECUTION',
  TOOL_NOT_FOUND: 'ERR_TOOL_NOT_FOUND',
  INVALID_INPUT: 'ERR_INVALID_INPUT',
  TOOL_OUTPUT_INVALID: 'ERR_TOOL_OUTPUT_INVALID',
  FORBIDDEN_SCOPE: 'ERR_FORBIDDEN_SCOPE',
  REMOTE_RELAY: 'ERR_REMOTE_RELAY',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export interface StructuredError {
  errorCode: ErrorCode;
  message: string;
  /** Optional structured details for the client */
  details?: Record<string, unknown>;
}

const DOCUMENT_TARGET_CONTROLS = {
  expectedPcbUuid: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Expected focused PCB document UUID; reject a different focused PCB before a write.'),
  expectedSchematicPageUuid: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe(
      'Expected focused schematic page UUID; reject a different focused page before a write.',
    ),
};

/**
 * Target keys the registry added to a tool's schema. The registry enforces them
 * itself, and a tool with a strict schema would refuse its own input if it saw them.
 */
const injectedTargetKeys = new WeakMap<ToolDefinition, string[]>();

function handlerInput(tool: ToolDefinition, parsed: unknown): unknown {
  const injected = injectedTargetKeys.get(tool);
  if (!injected?.length) return parsed;
  return Object.fromEntries(
    Object.entries(rawRecord(parsed)).filter(([key]) => !injected.includes(key)),
  );
}

const DOCUMENT_TARGET_RESULT = z.object({
  uuid: z.string(),
  name: z.string(),
  documentType: z.enum(['pcb', 'schematic']),
  projectUuid: z.string().trim().min(1).optional(),
});

/** Guarded native evidence must never identify a different document than the caller selected. */
function verifiedTargetDocumentEvidence(
  value: unknown,
  expectedPcbUuid: unknown,
  expectedSchematicPageUuid: unknown,
  expectedProjectUuid: unknown,
) {
  const parsed = DOCUMENT_TARGET_RESULT.safeParse(value);
  const expectedType = expectedPcbUuid !== undefined ? 'pcb' : 'schematic';
  const expectedUuid = expectedPcbUuid ?? expectedSchematicPageUuid;
  if (
    !parsed.success ||
    parsed.data.uuid !== expectedUuid ||
    parsed.data.documentType !== expectedType ||
    (expectedProjectUuid !== undefined && parsed.data.projectUuid !== expectedProjectUuid) ||
    !parsed.data.name.trim()
  ) {
    throw new Error('TARGET_DOCUMENT_EVIDENCE_MISMATCH: selected document could not be verified.');
  }
  return parsed.data;
}

function isDocumentWriteTool(tool: ToolDefinition): boolean {
  return (
    tool.confirmWrite &&
    (tool.name.startsWith('easyeda_pcb_') ||
      tool.name.startsWith('easyeda_schematic_') ||
      tool.name === 'easyeda_api_call')
  );
}

const READ_ALL_SCOPE = 'easyeda:read';
const WRITE_ALL_SCOPE = 'easyeda:write';

const REMOTE_RELAY_CONTROL_SHAPE = {
  remoteSessionId: z
    .string()
    .min(1)
    .optional()
    .describe('Paired Remote Relay session id. Optional when MCP_REMOTE_SESSION_ID is configured.'),
  remoteApprovalId: z
    .string()
    .min(1)
    .optional()
    .describe('Action id to repeat after the owner approves it in EasyEDA (APPROVAL_REQUIRED).'),
};

function registeredInputSchema(tool: ToolDefinition, context: ToolContext): z.ZodType {
  if (context.config.MCP_BRIDGE_BACKEND !== 'remote_relay') return tool.inputSchema;
  if (tool.inputSchema instanceof z.ZodObject) {
    return tool.inputSchema.safeExtend(REMOTE_RELAY_CONTROL_SHAPE);
  }
  return z.intersection(tool.inputSchema, z.object(REMOTE_RELAY_CONTROL_SHAPE));
}

/** True when the tool cannot run without a project ID. */
function requiresProjectId(tool: ToolDefinition): boolean {
  if (!(tool.inputSchema instanceof z.ZodObject)) return false;
  const projectId = tool.inputSchema.shape.projectId as z.ZodType | undefined;
  return projectId !== undefined && !projectId.safeParse(undefined).success;
}

/** The registered input schema, with the project ID no longer required. */
function openProjectInputSchema(tool: ToolDefinition, context: ToolContext): z.ZodType {
  const schema = registeredInputSchema(tool, context);
  if (!requiresProjectId(tool) || !(schema instanceof z.ZodObject)) return schema;
  return schema.safeExtend({
    projectId: (schema.shape.projectId as z.ZodType)
      .optional()
      .describe('EasyEDA project ID. Leave it out to use the open project.'),
  });
}

/** Fills in the project the account has open when the client named none. */
function withOpenProject(
  tool: ToolDefinition,
  context: ToolContext,
  input: unknown,
  extra: unknown,
): unknown {
  const raw = rawRecord(input);
  const gateway = context.remote?.gateway;
  if (!gateway || raw.projectId !== undefined || !requiresProjectId(tool)) return input;
  const open = gateway.openProject({
    identity: remoteIdentityFromExtra(extra),
    sessionId: typeof raw.remoteSessionId === 'string' ? raw.remoteSessionId : undefined,
    toolName: tool.name,
  });
  if (!open.ok) throw new RemoteRelayRouteError(open);
  return { ...raw, projectId: open.projectId };
}

type RemoteGatewayFailure = Extract<RemoteGatewayToolResult, { ok: false }>;

export class RemoteRelayRouteError extends Error {
  constructor(readonly failure: RemoteGatewayFailure) {
    // Some MCP clients display only text content and drop structuredContent.
    // The short-lived approval ID is still bound to the exact user, session,
    // tool and input hash; exposing it enables a normal approved retry.
    const retryId =
      failure.code === 'APPROVAL_REQUIRED' &&
      typeof failure.approvalId === 'string' &&
      /^appr_[A-Za-z0-9_-]+$/.test(failure.approvalId)
        ? ` Use remoteApprovalId="${failure.approvalId}" when retrying the same tool call.`
        : '';
    super(`Remote relay ${failure.code}: ${failure.message}${retryId}`);
    this.name = 'RemoteRelayRouteError';
  }
}

function categoryForTool(tool: ToolDefinition): ObservabilityCategory {
  if (tool.group === 'diagnostics') return 'diagnostics';
  if (tool.group === 'export') return 'export';
  if (tool.group === 'bom' && tool.name.includes('sourcing')) return 'vendor-api';
  if (tool.group === 'drc-erc' || tool.group === 'pcb-constraints') return 'analysis';
  if (tool.group === 'pcb-write') return tool.confirmWrite ? 'bridge-write' : 'analysis';
  if (tool.confirmWrite) return 'bridge-write';
  return 'analysis';
}

function parseToolScopes(value: unknown): Set<string> | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '*') return null;

  return new Set(
    trimmed
      .split(/[\s,]+/)
      .map((scope) => scope.trim())
      .filter(Boolean),
  );
}

const STATIC_GROUP_SCOPES: Partial<Record<ToolDefinition['group'], string[]>> = {
  diagnostics: ['diagnostics:read'],
  'drc-erc': ['checks:read'],
  board: ['pcb:read'],
  'pcb-constraints': ['pcb:read'],
  'pcb-write': ['pcb:write'],
  export: ['export:write'],
  visual: ['schematic:read', 'pcb:read'],
  'design-rules': ['design-rules:read'],
  workflows: ['schematic:write'],
  simulation: ['simulation:read'],
};

function specialToolScopes(tool: ToolDefinition): string[] | undefined {
  // These reviewed schematic inspections use read-only native RPCs without
  // reserving a transaction. Preserve existing writer clients, but keep other
  // workflow tools (including confirmed autofix apply) behind their write scopes.
  if (
    (tool.name === 'easyeda_schematic_connectivity_fingerprint' ||
      tool.name === 'easyeda_schematic_layout_autofix') &&
    tool.risk === 'low' &&
    !tool.confirmWrite &&
    tool.annotations.readOnlyHint === true &&
    sideEffectForTool(tool) === 'read-only'
  ) {
    return ['schematic:read', READ_ALL_SCOPE, 'schematic:write'];
  }

  // Beginning a transaction reserves an exclusive document lock even before
  // the first native write. A read-only client must not be able to hold it.
  if (tool.name === 'easyeda_project_begin_transaction') return ['project:write'];
  if (tool.name === 'easyeda_execute') return ['bridge:execute'];
  if (tool.name === 'easyeda_dev_hot_swap') return ['bridge:execute'];
  if (tool.name === 'easyeda_live_write_regression') return ['diagnostics:write'];
  if (tool.name === 'easyeda_api_call') return ['api:write'];
  if (tool.name === 'easyeda_api_read') return ['api:read'];
  if (tool.name === 'easyeda_api_inventory' || tool.name === 'easyeda_component_probe') {
    return ['api:read'];
  }
  return undefined;
}

export function getRequiredToolScopes(tool: ToolDefinition): string[] {
  const special = specialToolScopes(tool);
  if (special) return special;
  const staticScopes = STATIC_GROUP_SCOPES[tool.group];
  if (staticScopes) {
    if (tool.confirmWrite) {
      return staticScopes.map((scope) =>
        scope.endsWith(':read') ? scope.replace(/:read$/, ':write') : scope,
      );
    }
    return staticScopes;
  }
  if (tool.group === 'schematic') {
    return [tool.confirmWrite ? 'schematic:write' : 'schematic:read'];
  }
  if (tool.group === 'bom') return [tool.name.includes('sourcing') ? 'bom:source' : 'bom:read'];
  if (tool.group === 'catalog') return [tool.confirmWrite ? 'catalog:write' : 'catalog:read'];
  if (tool.group === 'library') return [tool.confirmWrite ? 'library:write' : 'library:read'];
  if (tool.group === 'project') return [tool.confirmWrite ? 'project:write' : 'project:read'];
  return [tool.confirmWrite ? WRITE_ALL_SCOPE : READ_ALL_SCOPE];
}

function hasRequiredToolScopes(
  allowedScopes: Set<string> | null,
  requiredScopes: string[],
): boolean {
  if (allowedScopes === null) return true;
  if (allowedScopes.has('*')) return true;
  if (requiredScopes.some((scope) => allowedScopes.has(scope))) return true;
  if (
    requiredScopes.some((scope) => scope.endsWith(':write')) &&
    allowedScopes.has(WRITE_ALL_SCOPE)
  ) {
    return true;
  }
  return (
    allowedScopes.has(READ_ALL_SCOPE) && requiredScopes.every((scope) => scope.endsWith(':read'))
  );
}

/**
 * Build a structured error content block for MCP responses.
 */
/**
 * Apply the exact interactive registry scope parser to a particular tool,
 * avoiding a second grant parser in Tasks.
 */
export function isToolScopeAllowedByServer(
  tool: ToolDefinition,
  configuredScopes: string,
): boolean {
  return hasRequiredToolScopes(parseToolScopes(configuredScopes), getRequiredToolScopes(tool));
}

/** Shallow-copies `value` without `fields` — used to drop large duplicate
 *  payloads (e.g. a base64 image) from structuredContent/text once they've
 *  already been extracted into a dedicated content block. See
 *  `ToolDefinition.imageContentOmitFields`. */
function omitFields(value: unknown, fields: string[]): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const omit = new Set(fields);
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (!omit.has(key)) result[key] = val;
  }
  return result;
}

function structuredErrorResponse(error: StructuredError) {
  return {
    isError: true,
    structuredContent: error as unknown as Record<string, unknown>,
    content: [{ type: 'text' as const, text: `[${error.errorCode}] ${error.message}` }],
  };
}

// ── Bridge-disconnected helper ────────────────────────────────────────────

function bridgeDisconnectedResponse(
  host = '127.0.0.1',
  port = '49620',
): ReturnType<typeof structuredErrorResponse> {
  return structuredErrorResponse({
    errorCode: ErrorCodes.BRIDGE_DISCONNECTED,
    message: [
      `Bridge connection failed on ${host}:${port}`,
      '',
      'Possible causes:',
      '  1. EasyEDA Pro is not running',
      '  2. MCP Pro Bridge extension is not installed',
      '  3. Extension\'s "Allow External Interaction" is disabled',
      '  4. A firewall is blocking localhost connections',
      '',
      'Quick fix:',
      '  → Open EasyEDA Pro → Settings → Extensions → Extension Manager',
      '  → Import the extension file: easyeda-bridge-extension.eext',
      '  → Enable "Allow External Interaction"',
      '  → Click MCP Bridge → Connect in the menu bar',
    ].join('\n'),
    details: { host, port },
  });
}

type McpHandlerAuthInfo = {
  clientId?: string;
  scopes?: string[];
  expiresAt?: number;
  extra?: Record<string, unknown>;
};

type McpHandlerExtra = {
  // v1 and retained 2025-era context shape.
  authInfo?: McpHandlerAuthInfo;
  requestInfo?: { headers?: unknown };
  // SDK v2 exposes the HTTP request context under `http` while retaining
  // the same 2025-era wire lifecycle unless modern serving is explicitly enabled.
  http?: {
    authInfo?: McpHandlerAuthInfo;
    req?: { headers?: unknown };
  };
};

function readHeader(headers: unknown, name: string): string | undefined {
  const lower = name.toLowerCase();
  if (headers && typeof headers === 'object' && 'get' in headers) {
    const value = (headers as { get: (key: string) => string | null | undefined }).get(name);
    return value ?? undefined;
  }
  if (headers && typeof headers === 'object') {
    const record = headers as Record<string, unknown>;
    const value = record[name] ?? record[lower];
    const firstValue = Array.isArray(value) ? value[0] : value;
    if (typeof firstValue === 'string') return firstValue;
    if (typeof firstValue === 'number' || typeof firstValue === 'boolean')
      return String(firstValue);
  }
  return undefined;
}

function normalizeRemoteScope(scope: string): string {
  return scope
    .trim()
    .replace(/^easyeda:/, 'easyeda.')
    .replace('project-admin', 'project_admin');
}

function parseRemoteScopes(value: unknown): RemoteIdentity['scopes'] {
  if (typeof value !== 'string') return [];
  return value
    .split(/[\s,]+/)
    .map(normalizeRemoteScope)
    .filter(Boolean) as RemoteIdentity['scopes'];
}

function handlerAuthInfo(extra: McpHandlerExtra | undefined): McpHandlerAuthInfo | undefined {
  return extra?.authInfo ?? extra?.http?.authInfo;
}

function handlerHeaders(extra: McpHandlerExtra | undefined): unknown {
  return extra?.requestInfo?.headers ?? extra?.http?.req?.headers;
}

/** Explicit native workflows eligible for a temporary, verified project edit grant.
 *  Keep new tools fail-closed until their side effects have been reviewed. */
const ROUTINE_PROJECT_WRITES = new Set([
  'easyeda_schematic_place_component',
  'easyeda_schematic_add_wire',
  'easyeda_schematic_add_text',
  'easyeda_schematic_add_rectangle',
  'easyeda_schematic_add_circle',
  'easyeda_schematic_add_polygon',
  'easyeda_schematic_modify_primitive',
  'easyeda_schematic_set_pin_no_connect',
  'easyeda_schematic_create_net_flag',
  'easyeda_schematic_create_net_port',
  'easyeda_schematic_connect_pin_to_net',
  'easyeda_schematic_connect_pins_by_net',
  'easyeda_schematic_set_title_block',
  'easyeda_project_save',
  'easyeda_pcb_add_text',
  'easyeda_pcb_add_track',
  'easyeda_pcb_modify_component',
  'easyeda_pcb_add_silkscreen_line',
]);

// These exact bounded edits were already eligible for a verified native same-design
// grant. The MCP hint also covers overwriting existing fields; it is not itself
// a native authorization decision. Never extend this exception to deletions,
// external effects, unknown tools or high-risk operations.
const REVIEWED_ROUTINE_OVERWRITES = new Set([
  'easyeda_schematic_modify_primitive',
  'easyeda_schematic_set_pin_no_connect',
  'easyeda_schematic_set_title_block',
  'easyeda_project_save',
  'easyeda_pcb_modify_component',
]);

export function projectSessionConsentEligible(tool: ToolDefinition): boolean {
  if (tool.risk === 'high') return false;
  const effect = sideEffectForTool(tool);
  if (remoteRiskForTool(tool) === 'export') {
    return effect === 'artifact-write' && tool.annotations.destructiveHint !== true;
  }
  return (
    tool.risk === 'medium' &&
    tool.confirmWrite &&
    effect === 'design-mutation' &&
    ROUTINE_PROJECT_WRITES.has(tool.name) &&
    (tool.annotations.destructiveHint !== true || REVIEWED_ROUTINE_OVERWRITES.has(tool.name))
  );
}

/**
 * In Hosted Cloud the OAuth permission the owner granted, together with the AI
 * app's own tool permissions, authorizes these reviewed operations: EasyEDA does
 * not ask again. Deletions, raw API or code execution, closing a project, library
 * changes and external services are absent on purpose, and so is any new tool
 * until its effects have been reviewed.
 */
const CLIENT_CONSENT_OPERATIONS = new Set([
  ...ROUTINE_PROJECT_WRITES,
  'easyeda_document_activate',
  'easyeda_project_open',
  'easyeda_project_create',
  'easyeda_project_begin_transaction',
  'easyeda_project_commit_transaction',
  'easyeda_project_rollback_transaction',
  'easyeda_schematic_batch_write',
  'easyeda_schematic_layout_autofix_apply',
  'easyeda_schematic_sync_to_pcb',
  'easyeda_pcb_import_from_schematic',
  'easyeda_pcb_import_dxf_outline',
  'easyeda_pcb_set_board_outline',
  'easyeda_pcb_place_component',
  'easyeda_pcb_place_batch',
  'easyeda_pcb_place_component_group',
  'easyeda_pcb_floorplan',
  'easyeda_pcb_autoroute',
  'easyeda_pcb_route_path_plan',
  'easyeda_pcb_add_via',
  'easyeda_pcb_add_zone',
  'easyeda_pcb_add_region',
  'easyeda_pcb_rebuild_copper',
  'easyeda_catalog_verify_device',
  'easyeda_workflow_connector_breakout',
  'easyeda_workflow_decouple_ic',
  'easyeda_workflow_layout_section',
  'easyeda_workflow_led_blinker',
  'easyeda_workflow_ne555_astable',
  'easyeda_workflow_place_block',
  'easyeda_workflow_power_rail',
  'easyeda_workflow_rp2040_servo_module',
]);

/** A batch that removes something is a deletion, whatever else it does. */
function batchDeletes(input: unknown): boolean {
  const operations = rawRecord(input).operations;
  return (
    Array.isArray(operations) &&
    operations.some((operation) => rawRecord(operation).action === 'delete')
  );
}

export function hostedClientConsentSufficient(tool: ToolDefinition, input: unknown): boolean {
  const effect = sideEffectForTool(tool);
  if (effect === 'external-action') return false;
  // Analysis tools and exports change nothing in the design.
  if (effect === 'read-only' || effect === 'artifact-write') return true;
  if (tool.name === 'easyeda_schematic_batch_write' && batchDeletes(input)) return false;
  return CLIENT_CONSENT_OPERATIONS.has(tool.name);
}

function remoteIdentityFromExtra(extra: unknown): RemoteIdentity | undefined {
  const handlerExtra = extra as McpHandlerExtra | undefined;
  const auth = handlerAuthInfo(handlerExtra);
  if (auth) {
    const claims = auth.extra ?? {};
    let userId = auth.clientId;
    if (typeof claims.userId === 'string') userId = claims.userId;
    if (typeof claims.sub === 'string') userId = claims.sub;
    if (!userId) return undefined;
    return {
      userId,
      clientId: auth.clientId,
      hostedConsentEpoch:
        typeof claims.hostedConsentEpoch === 'string' ? claims.hostedConsentEpoch : undefined,
      hostedIssuedAt: typeof claims.iat === 'number' ? claims.iat : undefined,
      hostedTokenScopes: auth.scopes,
      scopes: (auth.scopes ?? []).map(normalizeRemoteScope) as RemoteIdentity['scopes'],
      expiresAt: auth.expiresAt ? new Date(auth.expiresAt * 1000) : undefined,
    };
  }

  const headers = handlerHeaders(handlerExtra);
  const userId = readHeader(headers, 'x-remote-user-id');
  if (!userId) return undefined;
  const expiresAtHeader = readHeader(headers, 'x-remote-expires-at');
  return {
    userId,
    // Self-hosted header identities do not prove a separate OAuth client;
    // retain per-action approval rather than guessing a trusted client ID.
    scopes: parseRemoteScopes(readHeader(headers, 'x-remote-scopes') ?? 'easyeda.read'),
    expiresAt: expiresAtHeader ? new Date(expiresAtHeader) : undefined,
  };
}

function rawRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function omitRemoteRelayControls(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const {
    remoteSessionId: _remoteSessionId,
    remoteApprovalId: _remoteApprovalId,
    ...domainInput
  } = input as Record<string, unknown>;
  return domainInput;
}

function domainInputForTool(context: ToolContext, input: unknown): unknown {
  return context.config.MCP_BRIDGE_BACKEND === 'remote_relay'
    ? omitRemoteRelayControls(input)
    : input;
}

export function sideEffectForTool(tool: ToolDefinition): ToolSideEffect {
  return tool.sideEffect ?? (tool.confirmWrite ? 'design-mutation' : 'read-only');
}

/** True only when the tool itself declares that it changes nothing; silence is not enough. */
function declaresReadOnly(tool: ToolDefinition): boolean {
  const declared = tool.sideEffect ?? (tool.annotations.readOnlyHint ? 'read-only' : undefined);
  return declared === 'read-only';
}

/** Resolve a tool's Remote Relay risk tier using explicit side-effect policy precedence. */
export function remoteRiskForTool(tool: ToolDefinition): RemoteRiskLevel {
  if (tool.name === 'easyeda_execute') return 'destructive';
  const sideEffect = sideEffectForTool(tool);
  if (sideEffect === 'artifact-write') return 'export';
  if (tool.risk === 'high') return 'destructive';
  if (
    sideEffect === 'design-mutation' ||
    sideEffect === 'local-state-write' ||
    sideEffect === 'external-action' ||
    tool.confirmWrite ||
    // A check that takes longer or needs care is still a read. Undeclared effects stay a write.
    (tool.risk === 'medium' && !declaresReadOnly(tool))
  ) {
    return 'write';
  }
  return 'read';
}

interface PreparedToolContext {
  context: ToolContext;
  release?: () => void;
  /** Critical relay failures must survive domain tools' best-effort read fallbacks. */
  getTerminalRelayFailure?: () => RemoteRelayRouteError | undefined;
}

const TERMINAL_RELAY_CODES = new Set([
  'IDENTITY_MISSING',
  'IDENTITY_EXPIRED',
  'SCOPE_MISSING',
  'SESSION_UNPAIRED',
  'SESSION_DISCONNECTED',
  'SESSION_EXPIRED',
  'SESSION_AMBIGUOUS',
  'PROJECT_INACTIVE',
  'PLAN_LIMIT_REACHED',
  'REMOTE_EXTENSION_TIMEOUT',
]);

function remoteResultOrThrow<TResult>(
  result: RemoteGatewayToolResult,
  recordTerminalFailure: (failure: RemoteRelayRouteError) => void,
): TResult {
  if (!result.ok) {
    const error = new RemoteRelayRouteError(result);
    if (TERMINAL_RELAY_CODES.has(result.code)) recordTerminalFailure(error);
    throw error;
  }
  return result.result as TResult;
}

async function contextForRemoteRelay(
  context: ToolContext,
  tool: ToolDefinition,
  raw: unknown,
  extra: unknown,
  parsed: unknown,
): Promise<PreparedToolContext> {
  if (context.config.MCP_BRIDGE_BACKEND !== 'remote_relay') return { context };
  const gateway = context.remote?.gateway;
  if (!gateway) {
    throw new Error('Remote relay backend requested but no RemoteGateway is configured.');
  }

  const controls = rawRecord(raw);
  const configuredSessionId =
    typeof context.config.MCP_REMOTE_SESSION_ID === 'string'
      ? context.config.MCP_REMOTE_SESSION_ID
      : '';
  let sessionId =
    typeof controls.remoteSessionId === 'string'
      ? controls.remoteSessionId
      : configuredSessionId || undefined;
  const approvalId =
    typeof controls.remoteApprovalId === 'string' ? controls.remoteApprovalId : undefined;
  const identity = remoteIdentityFromExtra(extra);
  const riskLevel = remoteRiskForTool(tool);
  const sampleBoard = gateway.usesSampleBoard(identity);
  let grantId: string | undefined;
  let dispatchRisk = riskLevel;
  let terminalRelayFailure: RemoteRelayRouteError | undefined;

  if (riskLevel !== 'read') {
    const authorization = await gateway.authorizeToolInvocation({
      identity,
      sessionId,
      toolName: tool.name,
      riskLevel,
      input: parsed,
      approvalId,
      sessionApprovalEligible: projectSessionConsentEligible(tool),
      clientConsentSufficient: hostedClientConsentSufficient(tool, parsed),
      readOnly: sideEffectForTool(tool) === 'read-only',
    });
    if (!authorization.ok) throw new RemoteRelayRouteError(authorization);
    sessionId = authorization.sessionId;
    grantId = authorization.grantId;
    // The gateway may rate a tool above its metadata. Native calls under the
    // grant, including reads and guards, have to carry that same tier.
    dispatchRisk = authorization.riskLevel;
  }

  // Pin the entire MCP invocation, not just each native sub-operation.
  // This prevents mixed-document reads when focus changes mid-workflow.
  let selectionGuard = gateway.captureFollowedSelection(identity);

  return {
    context: {
      ...context,
      bridge: {
        ...context.bridge,
        get connected() {
          // Ordinary tools still dispatch through the relay so its precise
          // SESSION_UNPAIRED/PROJECT_INACTIVE errors survive. Diagnostics must
          // not claim the editor is connected just because MCP OAuth succeeded.
          return tool.group === 'diagnostics'
            ? gateway.hasRoutableSession(identity, sessionId)
            : true;
        },
        call: async <TParams, TResult>(
          method: string,
          params?: TParams,
          opts?: { timeoutMs?: number; traceparent?: string },
        ): Promise<TResult> => {
          selectionGuard ??= gateway.captureFollowedSelection(identity);
          const result = await gateway.routeToolRequest({
            identity,
            selectionGuard,
            sampleBoard,
            sessionId,
            toolName: method,
            riskLevel: dispatchRisk,
            input: params,
            grantId,
            deadlineMs: opts?.timeoutMs,
          });
          return remoteResultOrThrow<TResult>(result, (error) => {
            terminalRelayFailure ??= error;
          });
        },
      },
    },
    release: grantId ? () => void gateway.revokeInvocationGrant(grantId) : undefined,
    getTerminalRelayFailure: () => terminalRelayFailure,
  };
}

function invalidWriteModeResponse(tool: ToolDefinition, error: ZodError) {
  return structuredErrorResponse({
    errorCode: ErrorCodes.INVALID_INPUT,
    message: `Invalid writeMode for "${tool.name}": ${error.message}`,
    details: { toolName: tool.name, issues: error.issues },
  });
}

function forbiddenScopeResponse(
  context: ToolContext,
  tool: ToolDefinition,
  requiredScopes: string[],
) {
  const allowedScopes = parseToolScopes(context.config.TOOL_SCOPES);
  if (hasRequiredToolScopes(allowedScopes, requiredScopes)) return undefined;
  return structuredErrorResponse({
    errorCode: ErrorCodes.FORBIDDEN_SCOPE,
    message: `Tool "${tool.name}" requires one of: ${requiredScopes.join(', ')}.`,
    details: {
      toolName: tool.name,
      requiredScopes,
      configuredScopes: allowedScopes ? Array.from(allowedScopes) : ['*'],
    },
  });
}

function writePlanningResponse(
  context: ToolContext,
  tool: ToolDefinition,
  raw: Record<string, unknown>,
  writeMode: WriteMode,
  requiredScopes: string[],
) {
  if (!tool.confirmWrite || writeMode === 'apply') return undefined;
  const domainInput = rawRecord(domainInputForTool(context, raw));
  const parsedPlan = tool.inputSchema.safeParse({ ...domainInput, confirmWrite: true });
  if (!parsedPlan.success) {
    return structuredErrorResponse({
      errorCode: ErrorCodes.INVALID_INPUT,
      message: `Invalid input for "${tool.name}": ${parsedPlan.error.message}`,
      details: { toolName: tool.name, issues: parsedPlan.error.issues },
    });
  }
  return writePlanResponse(tool, writeMode, omitWriteControls(parsedPlan.data), requiredScopes);
}

function confirmWriteResponse(tool: ToolDefinition, raw: Record<string, unknown>) {
  if (!tool.confirmWrite || raw.confirmWrite === true) return undefined;
  if (tool.confirmationPolicy === 'apply-mode' && raw.mode !== 'apply') return undefined;
  return structuredErrorResponse({
    errorCode: ErrorCodes.CONFIRM_WRITE_REQUIRED,
    message: `Tool "${tool.name}" can mutate design state and requires confirmWrite=true.`,
    details: { toolName: tool.name, toolGroup: tool.group, risk: tool.risk },
  });
}

function assertNoTerminalRelayFailure(prepared: PreparedToolContext): void {
  const failure = prepared.getTerminalRelayFailure?.();
  if (failure) throw failure;
}

async function executeToolWithMetrics(
  context: ToolContext,
  tool: ToolDefinition,
  raw: Record<string, unknown>,
  extra: unknown,
  parsed: unknown,
): Promise<unknown> {
  const startedAt = Date.now();
  let prepared: PreparedToolContext | undefined;
  try {
    prepared = await contextForRemoteRelay(context, tool, raw, extra, parsed);
    const controls = rawRecord(parsed);
    const expectedPcbUuid = controls.expectedPcbUuid;
    const expectedSchematicPageUuid = controls.expectedSchematicPageUuid;
    const expectedProjectUuid = controls.expectedProjectUuid;
    const bridge = prepared.context.bridge;
    if (expectedPcbUuid !== undefined || expectedSchematicPageUuid !== undefined) {
      const status = rawRecord(await bridge.call('system.getStatus', {}));
      if (status.documentTargetGuard !== true) {
        throw new Error(
          'TARGET_DOCUMENT_GUARD_UNAVAILABLE: active extension does not support focused-document write guards; update and restart the EasyEDA extension. No write attempted.',
        );
      }
      if (expectedProjectUuid !== undefined && status.documentProjectGuard !== true) {
        throw new Error(
          'TARGET_PROJECT_GUARD_UNAVAILABLE: active extension does not support focused-project guards; update and restart it. No write attempted.',
        );
      }
    }
    let targetDocument: unknown;
    const wrappedContext: ToolContext =
      expectedPcbUuid !== undefined || expectedSchematicPageUuid !== undefined
        ? {
            ...prepared.context,
            bridge: {
              ...prepared.context.bridge,
              call: async <TParams, TResult>(
                method: string,
                params?: TParams,
                opts?: { timeoutMs?: number; traceparent?: string },
              ): Promise<TResult> => {
                const bridgeParams = rawRecord(params);
                const pcbMatches = method.startsWith('pcb.') || method === 'api.call';
                const schematicMatches = method.startsWith('schematic.') || method === 'api.call';
                const result = await bridge.call<Record<string, unknown>, TResult>(
                  method,
                  {
                    ...bridgeParams,
                    ...(pcbMatches && expectedPcbUuid !== undefined ? { expectedPcbUuid } : {}),
                    ...(expectedProjectUuid !== undefined ? { expectedProjectUuid } : {}),
                    ...(schematicMatches && expectedSchematicPageUuid !== undefined
                      ? { expectedSchematicPageUuid }
                      : {}),
                  },
                  opts,
                );
                if (result && typeof result === 'object' && 'targetDocument' in result) {
                  targetDocument = verifiedTargetDocumentEvidence(
                    result.targetDocument,
                    expectedPcbUuid,
                    expectedSchematicPageUuid,
                    expectedProjectUuid,
                  );
                }
                return result;
              },
            },
          }
        : prepared.context;
    const result = await tool.handler(wrappedContext, handlerInput(tool, parsed));
    assertNoTerminalRelayFailure(prepared);
    const resultWithTarget =
      targetDocument && result && typeof result === 'object' && !Array.isArray(result)
        ? { ...result, targetDocument }
        : result;
    getGlobalMetricsCollector().recordTimed({
      category: categoryForTool(tool),
      name: tool.name,
      durationMs: Date.now() - startedAt,
      ok: true,
    });
    return resultWithTarget;
  } catch (err) {
    getGlobalMetricsCollector().recordTimed({
      category: categoryForTool(tool),
      name: tool.name,
      durationMs: Date.now() - startedAt,
      ok: false,
    });
    throw err;
  } finally {
    prepared?.release?.();
  }
}

function formatToolSuccess(tool: ToolDefinition, result: unknown) {
  const output = tool.outputSchema.safeParse(result);
  if (!output.success) {
    return structuredErrorResponse({
      errorCode: ErrorCodes.TOOL_OUTPUT_INVALID,
      message: `Tool "${tool.name}" returned output that does not match its declared outputSchema.`,
      details: { toolName: tool.name, issues: output.error.issues },
    });
  }

  const images = tool.imageContent?.(output.data) ?? [];
  const responseData =
    images.length > 0 && tool.imageContentOmitFields?.length
      ? omitFields(output.data, tool.imageContentOmitFields)
      : output.data;
  const structuredContent =
    typeof responseData === 'object' && responseData !== null
      ? (responseData as Record<string, unknown>)
      : { value: responseData };
  return {
    structuredContent,
    content: [
      { type: 'text' as const, text: JSON.stringify(responseData, null, 2) },
      ...images.map((image) => ({
        type: 'image' as const,
        data: image.data,
        mimeType: image.mimeType,
      })),
    ],
  };
}

function hostedOAuthScopes(tool: ToolDefinition): string[] {
  const scope = requiredScopeForRisk(remoteRiskForTool(tool));
  // Global Hosted Cloud auth also requires read permission for privileged tools.
  return scope === 'easyeda.read' ? [scope] : ['easyeda.read', scope];
}

function hostedOAuthMetadataUrl(context: ToolContext): string | undefined {
  const resource = context.config.hostedOAuthResource;
  if (typeof resource !== 'string') return undefined;
  try {
    const url = new URL(resource);
    return `${url.origin}/.well-known/oauth-protected-resource/mcp`;
  } catch {
    return undefined;
  }
}

function toolFailureResponse(tool: ToolDefinition, context: ToolContext, err: unknown) {
  if (err instanceof ZodError) {
    return structuredErrorResponse({
      errorCode: ErrorCodes.INVALID_INPUT,
      message: `Invalid input for "${tool.name}": ${err.message}`,
      details: { toolName: tool.name, issues: err.issues },
    });
  }

  if (err instanceof RemoteRelayRouteError) {
    // The gateway knows whether a non-read operation may have been dispatched.
    const outcomeUnknown = err.failure.outcomeUnknown === true;
    const response = structuredErrorResponse({
      errorCode: ErrorCodes.REMOTE_RELAY,
      message: err.message,
      details: {
        toolName: tool.name,
        remoteCode: err.failure.code,
        status: err.failure.status,
        approvalId: err.failure.approvalId,
        approvalExpiresAt: err.failure.approvalExpiresAt,
        ...(outcomeUnknown ? { outcomeUnknown: true } : {}),
      },
    });
    if (err.failure.code !== 'SCOPE_MISSING') return response;
    const metadataUrl = hostedOAuthMetadataUrl(context);
    if (!metadataUrl) return response;
    const requestedScopes = hostedOAuthScopes(tool);
    return {
      ...response,
      _meta: {
        'mcp/www_authenticate': [
          `Bearer resource_metadata="${metadataUrl}", scope="${requestedScopes.join(' ')}", error="insufficient_scope", error_description="Grant ${requestedScopes.at(-1)} to use this tool"`,
        ],
      },
    };
  }

  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('Bridge not connected') || msg.includes('Bridge disconnected')) {
    return bridgeDisconnectedResponse(context.config.bridgeHost, String(context.config.bridgePort));
  }

  return structuredErrorResponse({
    errorCode: ErrorCodes.TOOL_EXECUTION,
    message: `Tool "${tool.name}" failed: ${msg}`,
    details: { toolName: tool.name },
  });
}

/** Behind the relay, everything a tool keeps in memory belongs to the calling account. */
function runForCaller<T>(context: ToolContext, extra: unknown, run: () => T): T {
  if (context.config.MCP_BRIDGE_BACKEND !== 'remote_relay') return run();
  return runAsOwner(remoteIdentityFromExtra(extra)?.userId ?? '', run);
}

/** Labels every answer, so a sample finding is not taken for one on the user's board. */
export async function handleRegisteredToolCall(
  tool: ToolDefinition,
  context: ToolContext,
  input: unknown,
  extra: unknown,
) {
  const gateway = context.remote?.gateway;
  const sampleBoard =
    context.config.MCP_BRIDGE_BACKEND === 'remote_relay' &&
    gateway?.usesSampleBoard(remoteIdentityFromExtra(extra)) === true;
  const response = await runRegisteredToolCall(tool, context, input, extra);
  if (!sampleBoard) return response;
  return {
    ...response,
    content: [...response.content, { type: 'text' as const, text: SAMPLE_BOARD_NOTICE }],
  };
}

/** A call from a client whose short tool list lets it leave the project ID out. */
async function handleShortListToolCall(
  tool: ToolDefinition,
  context: ToolContext,
  input: unknown,
  extra: unknown,
) {
  let completeInput: unknown;
  try {
    completeInput = withOpenProject(tool, context, input, extra);
  } catch (err) {
    return toolFailureResponse(tool, context, err);
  }
  return handleRegisteredToolCall(tool, context, completeInput, extra);
}

async function runRegisteredToolCall(
  tool: ToolDefinition,
  context: ToolContext,
  input: unknown,
  extra: unknown,
) {
  try {
    const raw = getRawInput(input);
    const writeMode = parseWriteMode(raw);
    if (writeMode instanceof ZodError) return invalidWriteModeResponse(tool, writeMode);

    const requiredScopes = getRequiredToolScopes(tool);
    const scopeError = forbiddenScopeResponse(context, tool, requiredScopes);
    if (scopeError) return scopeError;

    const planned = writePlanningResponse(context, tool, raw, writeMode, requiredScopes);
    if (planned) return planned;

    const confirmError = confirmWriteResponse(tool, raw);
    if (confirmError) return confirmError;

    const parsed = tool.inputSchema.parse(domainInputForTool(context, input) ?? {});
    const refusal = tool.preflightRefusal?.(context, parsed);
    if (refusal !== undefined) return formatToolSuccess(tool, refusal);
    const result = await runForCaller(context, extra, () =>
      executeToolWithMetrics(context, tool, raw, extra, parsed),
    );
    return formatToolSuccess(tool, result);
  } catch (err) {
    return toolFailureResponse(tool, context, err);
  }
}

// ── Tool metadata snapshot ────────────────────────────────────────────────

export interface ToolMetadata {
  name: string;
  title: string;
  description: string;
  profile: ToolProfile;
  risk: 'low' | 'medium' | 'high';
  confirmWrite: boolean;
  group: string;
  version: string;
  evidence: ToolDefinition['evidence'];
  annotations: ToolDefinition['annotations'];
}

// ── Registry ──────────────────────────────────────────────────────────────

export class ToolRegistry {
  private readonly tools: Map<string, ToolDefinition> = new Map();
  private currentProfile: ToolProfile = 'core';

  setProfile(profile: ToolProfile): void {
    this.currentProfile = profile;
  }

  register<TInput extends z.ZodType, TOutput extends z.ZodType>(
    definition: ToolDefinition<TInput, TOutput>,
  ): void {
    if (this.tools.has(definition.name)) {
      throw new Error(`Tool "${definition.name}" is already registered.`);
    }
    const normalized = definition as unknown as ToolDefinition;
    const guarded =
      isDocumentWriteTool(normalized) && normalized.inputSchema instanceof z.ZodObject;
    const inputSchema = normalized.inputSchema;
    const outputSchema = normalized.outputSchema;
    if (!guarded || !(inputSchema instanceof z.ZodObject)) {
      this.tools.set(definition.name, normalized);
      return;
    }
    const registered: ToolDefinition = {
      ...normalized,
      inputSchema: inputSchema.safeExtend({
        expectedPcbUuid:
          inputSchema.shape.expectedPcbUuid ?? DOCUMENT_TARGET_CONTROLS.expectedPcbUuid,
        expectedSchematicPageUuid:
          inputSchema.shape.expectedSchematicPageUuid ??
          DOCUMENT_TARGET_CONTROLS.expectedSchematicPageUuid,
      }),
      outputSchema:
        outputSchema instanceof z.ZodObject
          ? outputSchema.safeExtend({ targetDocument: DOCUMENT_TARGET_RESULT.optional() })
          : outputSchema,
    };
    injectedTargetKeys.set(
      registered,
      Object.keys(DOCUMENT_TARGET_CONTROLS).filter((key) => !(key in inputSchema.shape)),
    );
    this.tools.set(definition.name, registered);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  getEnabledTools(): ToolDefinition[] {
    const enabledProfiles = new Set(getEnabledProfiles(this.currentProfile));
    return Array.from(this.tools.values()).filter((t) => enabledProfiles.has(t.profile));
  }

  getAllTools(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  /** Register all enabled tools onto an MCP server.
   *  Each handler is wrapped with:
   *    - confirmWrite gate  (rejects calls that omit the required acknowledgment)
   *    - structured error codes
   *    - bridge‑disconnected friendly error interception
   *  `only` shortens the list for one client; it is not an authorization check.
   *  That client may also leave out the project ID to mean the open project.
   */
  registerAllOnServer(
    server: McpServer,
    context: ToolContext,
    observeResult?: (extra: unknown, succeeded: boolean) => void,
    only?: ReadonlySet<string>,
  ): void {
    const hostedMetadata = hostedOAuthMetadataUrl(context);
    const inputSchemaFor = only ? openProjectInputSchema : registeredInputSchema;
    const handleCall = only ? handleShortListToolCall : handleRegisteredToolCall;
    for (const tool of this.getEnabledTools()) {
      if (only && !only.has(tool.name)) continue;
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema: withoutSchemaDialect(inputSchemaFor(tool, context)),
          outputSchema: withoutSchemaDialect(registeredOutputSchema(tool)),
          annotations: tool.annotations,
          ...(hostedMetadata
            ? { _meta: { securitySchemes: [{ type: 'oauth2', scopes: hostedOAuthScopes(tool) }] } }
            : {}),
        },
        async (input: unknown, ctx: unknown) => {
          const result = await handleCall(tool, context, input, ctx);
          observeResult?.(ctx, !('isError' in result && result.isError));
          return result;
        },
      );
    }
  }

  /** Return rich metadata for every enabled tool. */
  getToolDefinitions(): ToolMetadata[] {
    const enabled = this.getEnabledTools();
    return enabled.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      profile: t.profile,
      risk: t.risk,
      confirmWrite: t.confirmWrite,
      group: t.group,
      version: t.version,
      evidence: t.evidence,
      annotations: t.annotations,
    }));
  }

  /** Return a summary snapshot for diagnostics / health‑check endpoints. */
  getSummary(): { total: number; enabled: number; profile: ToolProfile; serverVersion: string } {
    return {
      total: this.tools.size,
      enabled: this.getEnabledTools().length,
      profile: this.currentProfile,
      serverVersion: SERVER_VERSION,
    };
  }
}
