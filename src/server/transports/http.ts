import { createHash, randomUUID } from 'node:crypto';
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import {
  NodeStreamableHTTPServerTransport,
  toNodeHandler,
  toWebRequest,
} from '@modelcontextprotocol/node';
import {
  createMcpHandler,
  isInitializeRequest,
  isLegacyRequest,
} from '@modelcontextprotocol/server';
import type { McpServer, AuthInfo } from '@modelcontextprotocol/server';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { type EnvConfig } from '../../config/env.js';
import { SERVER_VERSION } from '../../config/version.js';
import { getLogger } from '../../utils/logger.js';
import {
  createProtectedResourceMetadata,
  setProtectedResourceChallenge,
} from './oauth-resource-metadata.js';
import { RemoteGateway } from '../../remote/gateway.js';
import { mountHostedAuth } from '../../cloud/http-adapter.js';
import { mountTrustedIngress } from '../../cloud/trusted-ingress.js';
import { mountHostedPortal } from '../../cloud/portal.js';
import type { HostedAuth } from '../../cloud/hosted-auth.js';
import type { HostedProjectAllowance } from '../../cloud/project-usage.js';
import type { HostedUsageStore } from '../../cloud/usage.js';
import type { HostedAdminConfig } from '../../cloud/admin-access.js';
import { mountOpenAiDomainChallenge } from './openai-domain-challenge.js';
import { logMcpRequests } from './mcp-request-log.js';
import type { SessionServerContext } from '../factory.js';

export interface HttpTransportInstance {
  app: Express;
  transport: NodeStreamableHTTPServerTransport;
  readonly activeSessionCount: number;
  start: () => Promise<void>;
  close: () => Promise<void>;
  gateway: RemoteGateway;
}

export interface HttpTransportOptions {
  gateway?: RemoteGateway;
  serverFactory?: (request?: SessionServerContext) => McpServer;
  /** Optional first-party OAuth; Local mode never creates or mounts it. */
  hostedAuth?: HostedAuth;
  hostedUsage?: HostedUsageStore;
  /** Owner-only account routes; meaningful only with hostedAuth. */
  hostedAdmin?: HostedAdminConfig;
  /** Plan and payment routes; absent without a billing service. */
  hostedAllowance?: HostedProjectAllowance;
  /** Optional exact OpenAI-issued domain challenge. Hosted Cloud only; never synthesize it. */
  openAiDomainChallengeToken?: string;
  /** Commit the Hosted Cloud image was built from, to confirm a deployment. */
  buildRevision?: string;
}

interface McpHttpSession {
  server: McpServer;
  transport: NodeStreamableHTTPServerTransport;
  closing: boolean;
  /** Hosted legacy HTTP sessions belong to one OAuth user AND client. */
  oauthPrincipal?: string;
}

/**
 * Hosted MCP accepts only resource-bound OAuth access tokens. Better Auth's
 * session JWTs use the same signing keys, so accepting JWT/absent typ here would
 * allow a signed-in browser session to act as a consented MCP client.
 */
export function isOAuthAccessTokenTypeAllowed(typ: string | undefined, hosted: boolean): boolean {
  return hosted ? typ === 'at+jwt' : typ === 'JWT' || typ === undefined;
}

export function normalizeOAuthScope(scope: string): string {
  return scope
    .trim()
    .replace(/^easyeda:/, 'easyeda.')
    .replace('project-admin', 'project_admin');
}

/** Structured error responses for token validation failures. */
function tokenError(
  req: Request,
  res: Response,
  config: EnvConfig,
  message: string,
  code = 'invalid_token',
  canonicalOrigin?: string,
): void {
  setProtectedResourceChallenge(req, res, config, code, canonicalOrigin);
  res.status(401).json({ error: message, code });
}

function parseScopeList(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

function extractTokenScopes(payload: Record<string, unknown>): Set<string> {
  const scopes = new Set<string>();
  const addScope = (scope: unknown): void => {
    if (typeof scope === 'string') {
      for (const item of parseScopeList(scope)) scopes.add(item);
    }
  };

  addScope(payload.scope);
  addScope(payload.scp);

  for (const claimName of ['scp', 'permissions', 'roles']) {
    const claim = payload[claimName];
    if (Array.isArray(claim)) {
      for (const item of claim) addScope(item);
    }
  }

  return scopes;
}

type AuthenticatedExpressRequest = Request & { auth?: AuthInfo };

function hostedMcpPrincipal(req: Request): string | undefined {
  const claims = (req as AuthenticatedExpressRequest).auth?.extra;
  const subject = claims?.sub;
  const authorizedParty = claims?.azp;
  return typeof subject === 'string' &&
    subject.length > 0 &&
    typeof authorizedParty === 'string' &&
    authorizedParty.length > 0
    ? JSON.stringify([subject, authorizedParty])
    : undefined;
}

/** Keep issuer/audience/signature failures distinct from consent and scope failures. */
function rejectJwtValidationError(
  req: Request,
  res: Response,
  config: EnvConfig,
  error: unknown,
  canonicalOrigin?: string,
): void {
  const message = error instanceof Error ? error.message : String(error);
  getLogger().warn({ err: message }, 'OAuth token validation failed');

  // Preserve structured client errors without leaking token material.
  if (/["']exp["']/.test(message) || /expired|timestamp/i.test(message)) {
    tokenError(req, res, config, 'Token has expired', 'token_expired', canonicalOrigin);
  } else if (/["']iss["']/.test(message) || /issuer/i.test(message)) {
    tokenError(req, res, config, 'Invalid token issuer', 'invalid_issuer', canonicalOrigin);
  } else if (/["']aud["']/.test(message) || /audience/i.test(message)) {
    tokenError(req, res, config, 'Invalid token audience', 'invalid_audience', canonicalOrigin);
  } else if (/signature|key|JWT|JWS|malformed|parse/i.test(message)) {
    tokenError(req, res, config, 'Invalid token signature', 'invalid_signature', canonicalOrigin);
  } else {
    tokenError(
      req,
      res,
      config,
      'Token validation failed',
      'token_validation_failed',
      canonicalOrigin,
    );
  }
}

/** The signed OAuth authorized-party claim, not the shared owner, identifies
 *  an MCP client. Hosted access tokens without azp fail validation upstream. */
export function verifiedOAuthClientId(
  claims: Record<string, unknown>,
  hosted: boolean,
): string | undefined {
  if (hosted) {
    return typeof claims.azp === 'string' && claims.azp.trim() ? claims.azp : undefined;
  }
  if (typeof claims.client_id === 'string') return claims.client_id;
  return typeof claims.sub === 'string' ? claims.sub : 'oauth-client';
}

/** Enforce grant and scope policy after JWT signature, audience and type checks. */
function completeVerifiedOAuthRequest(
  req: Request,
  res: Response,
  next: NextFunction,
  config: EnvConfig,
  hostedAuth: HostedAuth | undefined,
  payload: JWTPayload,
  token: string,
  requiredScopes: string[],
  normalizedRequiredScopes: string[],
): void {
  const tokenScopes = extractTokenScopes(payload as Record<string, unknown>);
  const grantRequest = {
    ownerId: payload.sub ?? '',
    clientId: String(payload.azp),
    scopes: [...tokenScopes],
    issuedAt: payload.iat ?? 0,
    resource: config.OAUTH_AUDIENCE,
  };
  const hostedConsentEpoch = hostedAuth?.resolveAccessGrantEpoch?.(grantRequest);
  const currentGrant = hostedAuth?.resolveAccessGrantEpoch
    ? Boolean(hostedConsentEpoch)
    : hostedAuth?.checkAccessGrant(grantRequest);
  if (currentGrant === false) {
    // A revoked grant cannot be refreshed by reusing its old bearer token.
    // Treat it as invalid credentials so OAuth clients can relink.
    setProtectedResourceChallenge(req, res, config, 'invalid_token', hostedAuth?.origin);
    res.status(401).json({
      code: 'consent_revoked',
      error: 'The MCP client authorization is missing or was revoked. Reauthorize this client.',
    });
    return;
  }
  const normalizedTokenScopes = new Set([...tokenScopes].map(normalizeOAuthScope));
  const missingScopes = requiredScopes.filter(
    (_scope, idx) => !normalizedTokenScopes.has(normalizedRequiredScopes[idx] ?? ''),
  );
  if (missingScopes.length > 0) {
    // RFC 6750 uses 403 for insufficient_scope with a discoverable
    // WWW-Authenticate challenge, so MCP clients can request new scopes.
    setProtectedResourceChallenge(
      req,
      res,
      config,
      'insufficient_scope',
      hostedAuth?.origin,
      normalizedRequiredScopes.join(' '),
    );
    res.status(403).json({
      error: 'Token is missing required OAuth scope',
      code: 'insufficient_scope',
      requiredScopes,
      missingScopes,
    });
    return;
  }

  const claims = payload as Record<string, unknown>;
  const clientId = verifiedOAuthClientId(claims, Boolean(hostedAuth));
  if (!clientId) {
    tokenError(req, res, config, 'OAuth client identity was not verified.');
    return;
  }
  (req as AuthenticatedExpressRequest).auth = {
    token,
    clientId,
    scopes: [...tokenScopes],
    expiresAt: typeof claims.exp === 'number' ? claims.exp : undefined,
    // Override any similarly named token claim. Only the server-owned
    // consent lookup may supply this value.
    extra: { ...claims, hostedConsentEpoch },
  };
  res.locals.claims = { ...claims, hostedConsentEpoch };
  next();
}

function validateOAuthToken(config: EnvConfig, hostedAuth?: HostedAuth) {
  const hosted = Boolean(hostedAuth);
  const rejectToken = (req: Request, res: Response, message: string, code?: string): void =>
    tokenError(req, res, config, message, code, hostedAuth?.origin);
  if (!config.OAUTH_ENABLED || config.HTTP_AUTH_DISABLED) {
    return (_req: Request, _res: Response, next: NextFunction): void => next();
  }

  const requiredScopes = parseScopeList(config.OAUTH_REQUIRED_SCOPES);
  const normalizedRequiredScopes = requiredScopes.map(normalizeOAuthScope);

  // The config validator already ensures OAUTH_JWKS_URI is present when OAuth is enabled.
  // We cache the JWKSet for the lifetime of the server.
  const JWKSet = createRemoteJWKSet(new URL(config.OAUTH_JWKS_URI));

  return (req: Request, res: Response, next: NextFunction): void => {
    // ── 1. Extract Bearer token ───────────────────────────────────────────
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
      rejectToken(req, res, 'Missing or invalid Authorization header', 'missing_auth');
      return;
    }

    const token = auth.slice(7);
    if (!token) {
      rejectToken(req, res, 'Empty Bearer token', 'empty_token');
      return;
    }

    // ── 2. Verify JWT ─────────────────────────────────────────────────────
    jwtVerify(token, JWKSet, {
      issuer: config.OAUTH_ISSUER || undefined,
      audience: config.OAUTH_AUDIENCE || undefined,
      algorithms: ['EdDSA', 'RS256', 'RS384', 'RS512', 'ES256', 'ES384', 'ES512'],
      requiredClaims: hosted ? ['azp', 'sub', 'exp', 'iat'] : undefined,
    })
      .then(({ payload, protectedHeader }) => {
        // Validate token type (typ) — it lives in the protected header per JWT spec
        const typ = protectedHeader.typ;
        if (!isOAuthAccessTokenTypeAllowed(typ, hosted)) {
          rejectToken(req, res, `Unsupported token type: ${typ}`, 'unsupported_token_type');
          return;
        }

        // A client-authorized access token must identify the OAuth client.
        // DPoP-bound tokens require a separate request proof verifier; do not
        // silently treat them as ordinary bearer tokens.
        if (
          hosted &&
          (typeof payload.azp !== 'string' || !payload.azp.trim() || payload.cnf !== undefined)
        ) {
          rejectToken(req, res, 'Invalid or sender-constrained OAuth access token.');
          return;
        }

        completeVerifiedOAuthRequest(
          req,
          res,
          next,
          config,
          hostedAuth,
          payload,
          token,
          requiredScopes,
          normalizedRequiredScopes,
        );
      })
      .catch((err: unknown) => {
        rejectJwtValidationError(req, res, config, err, hostedAuth?.origin);
      });
  };
}

/** Check whether the given host is a loopback address. */
export function isLoopback(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function hostWithoutPort(hostHeader: string): string {
  if (hostHeader.startsWith('[')) {
    const end = hostHeader.indexOf(']');
    return end >= 0 ? hostHeader.slice(1, end) : hostHeader;
  }
  return hostHeader.split(':')[0] ?? hostHeader;
}

function isAllowedLoopbackOrigin(origin: string): boolean {
  if (origin === 'null') return false;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLoopback(url.hostname);
  } catch {
    return false;
  }
}

function configuredOriginMatch(allowedOrigins: Set<string>, origin: string): string | undefined {
  for (const allowedOrigin of allowedOrigins) {
    if (allowedOrigin === origin) return allowedOrigin;
  }
  return undefined;
}

function validateHostHeader(
  config: EnvConfig,
  host: string | undefined,
  canonicalOrigin?: string,
): boolean {
  if (!host) return true;
  if (canonicalOrigin && host.toLowerCase() === new URL(canonicalOrigin).host.toLowerCase()) {
    return true;
  }
  const hostname = hostWithoutPort(host).toLowerCase();
  const configuredHost = config.HTTP_HOST.toLowerCase();

  if (isLoopback(config.HTTP_HOST)) {
    return isLoopback(hostname);
  }

  const expectedHost = `${config.HTTP_HOST}:${config.HTTP_PORT}`;
  return (
    host === expectedHost ||
    host === config.HTTP_HOST ||
    hostname === configuredHost ||
    isLoopback(hostname)
  );
}

/**
 * Parse a comma-separated origin allowlist string into a Set.
 * Empty string returns an empty set. '*' returns a set containing '*' only.
 */
export function parseOriginAllowlist(raw: string): Set<string> {
  if (!raw) return new Set();
  const origins = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(origins);
}

function setAllowedCorsOrigin(res: Response, origin: string): void {
  res.setHeader('Access-Control-Allow-Origin', origin);
  // Browser MCP clients must see the protected-resource challenge to start OAuth.
  // Legacy clients also need to read session metadata; this grants no authorization.
  res.setHeader(
    'Access-Control-Expose-Headers',
    'WWW-Authenticate, MCP-Session-Id, MCP-Protocol-Version',
  );
}

/**
 * Create middleware for origin validation and CORS handling.
 *
 * - DNS rebinding protection: validates the Host header matches the configured
 *   HTTP_HOST when running on a non-loopback address.
 * - Origin validation: rejects requests whose `Origin` is not in the allowlist.
 * - CORS preflight: responds with appropriate headers for OPTIONS requests.
 * - No-origin requests (non-browser clients) are always allowed.
 */
export function createOriginValidator(config: EnvConfig, canonicalOrigin?: string) {
  const allowedOrigins = parseOriginAllowlist(config.ALLOWED_ORIGINS);
  const hasExplicitAllowlist = allowedOrigins.size > 0;
  const allowAll = allowedOrigins.has('*');
  const loopbackMode = isLoopback(config.HTTP_HOST);

  return (req: Request, res: Response, next: NextFunction): void => {
    // ── 1. DNS rebinding protection ───────────────────────────────────────
    // On non-loopback, verify the Host header matches our configured bind address.
    // This prevents an attacker from pointing a DNS name at our IP and bypassing
    // browser same-origin policy.
    if (!validateHostHeader(config, req.headers.host, canonicalOrigin)) {
      // Same forbidden outcome as invalid Origin: reject DNS rebinding at the
      // HTTP boundary without constructing or dispatching an MCP session.
      res.status(403).json({
        error: 'Invalid Host header',
        code: 'host_mismatch',
      });
      return;
    }

    // ── 2. Origin validation ──────────────────────────────────────────────
    const origin = req.headers.origin;

    // Non-browser requests without an Origin header are always allowed.
    if (!origin) {
      next();
      return;
    }

    // Wildcard allows everything.
    if (allowAll) {
      setAllowedCorsOrigin(res, '*');
      next();
      return;
    }

    // On loopback, accept a configured legacy origin or a validated localhost origin.
    if (loopbackMode) {
      if (config.CORS_ORIGIN && origin === config.CORS_ORIGIN) {
        setAllowedCorsOrigin(res, config.CORS_ORIGIN);
        next();
        return;
      }
      if (isAllowedLoopbackOrigin(origin)) {
        // The request origin has already been constrained to loopback/null above.
        // Use a literal response value so untrusted header input is never reflected.
        setAllowedCorsOrigin(res, '*');
        next();
        return;
      }
    }

    // Check the explicit allowlist and echo the configured value, not request input.
    const allowedOrigin = hasExplicitAllowlist
      ? configuredOriginMatch(allowedOrigins, origin)
      : undefined;
    if (allowedOrigin) {
      setAllowedCorsOrigin(res, allowedOrigin);
      next();
      return;
    }

    // ── 3. Reject unknown origins ─────────────────────────────────────────
    res.status(403).json({
      error: 'Origin not allowed',
      code: 'origin_not_allowed',
    });
  };
}

export function validateMcpProtocolVersion(config: EnvConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const requestPath = req.path || req.url || '';
    if (!requestPath.startsWith('/mcp')) {
      next();
      return;
    }

    const header = req.headers['mcp-protocol-version'];
    const requestedVersion = Array.isArray(header) ? header[0] : header;
    if (
      config.MCP_V2_EXPERIMENTAL ||
      requestedVersion === undefined ||
      requestedVersion === config.MCP_PROTOCOL_VERSION
    ) {
      next();
      return;
    }

    res.status(400).json({
      error: 'Unsupported MCP protocol version',
      code: 'unsupported_protocol_version',
      supportedVersion: config.MCP_PROTOCOL_VERSION,
      requestedVersion,
    });
  };
}

/** CORS preflight handler for OPTIONS requests. */
export function handleCorsPreflight(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') {
    // Vary: Origin tells caches that the response varies by the Origin header.
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, Mcp-Method, Mcp-Name',
    );
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
    return;
  }
  next();
}

function parseRemoteJsonBody(req: Request, res: Response, next: NextFunction): void {
  if (!req.path.startsWith('/remote') || req.method === 'GET' || req.method === 'HEAD') {
    next();
    return;
  }
  if (req.body !== undefined) {
    next();
    return;
  }
  const contentType = req.headers['content-type'] ?? '';
  if (!String(contentType).includes('application/json')) {
    req.body = {};
    next();
    return;
  }
  let raw = '';
  req.setEncoding('utf8');
  req.on('data', (chunk: string) => {
    raw += chunk;
    if (raw.length > 1_000_000) {
      res.status(413).json({ error: 'Request body too large', code: 'body_too_large' });
      req.destroy();
    }
  });
  req.on('end', () => {
    try {
      req.body = raw ? JSON.parse(raw) : {};
      next();
    } catch {
      res.status(400).json({ error: 'Invalid JSON body', code: 'invalid_json' });
    }
  });
}

function addSecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  next();
}

function mountBuildRevision(app: Express, options: HttpTransportOptions): void {
  const revision = options.buildRevision;
  if (!options.hostedAuth || !revision || !/^[0-9a-f]{40}$/.test(revision)) return;
  app.use((_req, res, next) => {
    res.setHeader('X-EasyEDA-Revision', revision);
    next();
  });
}

/** Hosted only, and before the limiter so refused requests are recorded too. */
function mountRequestLog(app: Express, hostedAuth?: HostedAuth): void {
  if (hostedAuth) app.use('/mcp', logMcpRequests(getLogger()));
}

function getMcpSessionId(req: Request): string | undefined {
  const header = req.headers['mcp-session-id'];
  return Array.isArray(header) ? header[0] : header;
}

function mcpSessionError(res: Response, status: number, message: string): void {
  res.status(status).json({
    jsonrpc: '2.0',
    error: { code: -32000, message },
    id: null,
  });
}

function registerHealthRoutes(app: Express): void {
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', version: SERVER_VERSION });
  });
  app.get('/readyz', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });
}

/** Only Hosted Cloud health probes bypass bearer auth; existing Local OAuth stays unchanged. */
function mountHealthAndOAuthRoutes(app: Express, config: EnvConfig, hostedAuth?: HostedAuth): void {
  if (hostedAuth) registerHealthRoutes(app);
  app.use(validateOAuthToken(config, hostedAuth));
  if (!hostedAuth) registerHealthRoutes(app);
}

/**
 * AI apps reach Hosted `/mcp` from a few shared addresses, so there a bearer
 * token gets its own budget. The address keeps a higher ceiling for callers
 * that keep changing made-up tokens. Every other route is counted per address:
 * a made-up token must not widen the budget of sign-in or account requests.
 */
const HOSTED_ADDRESS_CEILING = 10;

function mountRateLimit(app: Express, config: EnvConfig, hosted: boolean): void {
  const limiter = (limit: number, keyGenerator?: (req: Request) => string) =>
    rateLimit({
      windowMs: 60_000,
      limit,
      standardHeaders: false,
      legacyHeaders: true,
      ...(keyGenerator ? { keyGenerator } : {}),
      handler: (_req, res, _next, options) => {
        res.status(429).json({
          error: 'Too many requests',
          retryAfterMs:
            Math.max(0, Number(res.getHeader('X-RateLimit-Reset')) * 1000 - Date.now()) ||
            options.windowMs,
        });
      },
    });
  if (!hosted) {
    app.use(limiter(config.HTTP_RATE_LIMIT_MAX));
    return;
  }
  app.use(limiter(config.HTTP_RATE_LIMIT_MAX * HOSTED_ADDRESS_CEILING));
  app.use(
    limiter(config.HTTP_RATE_LIMIT_MAX, (req) => {
      const token =
        req.path === '/mcp'
          ? /^Bearer +(\S+)/i.exec(req.headers.authorization ?? '')?.[1]
          : undefined;
      return token
        ? `token:${createHash('sha256').update(token).digest('base64url')}`
        : ipKeyGenerator(req.ip ?? '');
    }),
  );
}

export function createHttpTransport(
  config: EnvConfig,
  options: HttpTransportOptions = {},
): HttpTransportInstance {
  if (options.hostedAuth && (!config.OAUTH_ENABLED || config.HTTP_AUTH_DISABLED)) {
    throw new Error('Hosted Cloud requires OAuth bearer-token validation.');
  }
  const logger = getLogger();
  const gateway = options.gateway ?? new RemoteGateway();
  if (options.hostedAuth) {
    const hostedAuth = options.hostedAuth;
    gateway.requireExplicitProjectSelection(
      hostedAuth.resolveAccessGrantEpoch
        ? (identity) =>
            Boolean(
              identity.clientId &&
              identity.hostedConsentEpoch &&
              identity.hostedIssuedAt !== undefined &&
              identity.hostedTokenScopes &&
              hostedAuth.resolveAccessGrantEpoch?.({
                ownerId: identity.userId,
                clientId: identity.clientId,
                issuedAt: identity.hostedIssuedAt,
                scopes: [...identity.hostedTokenScopes],
                resource: config.OAUTH_AUDIENCE,
              }) === identity.hostedConsentEpoch,
            )
        : undefined,
    );
  }
  const sessions = new Map<string, McpHttpSession>();
  const serverFactory = options.serverFactory;
  const modernHandler =
    config.MCP_V2_EXPERIMENTAL && serverFactory
      ? createMcpHandler((request) => serverFactory(request), {
          legacy: 'reject',
          onerror: (error) => logger.error({ err: error.message }, 'modern MCP HTTP handler error'),
        })
      : undefined;
  const modernNodeHandler = modernHandler
    ? toNodeHandler(modernHandler, {
        onerror: (error) => logger.error({ err: error.message }, 'modern MCP HTTP adapter error'),
      })
    : undefined;

  // Retained for compatibility with callers that explicitly attach one MCP
  // server. Production HTTP uses serverFactory and the session map below.
  const transport = new NodeStreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
  });

  const app = express();
  app.use(addSecurityHeaders);
  mountBuildRevision(app, options);
  mountTrustedIngress(app, options.hostedAuth);
  mountRequestLog(app, options.hostedAuth);
  // Apply a standard, CodeQL-recognized limiter before *all* hosted OAuth,
  // browser-session and MCP authorization routes. Keep existing 1-minute
  // request budget and legacy X-RateLimit-* response headers.
  mountRateLimit(app, config, Boolean(options.hostedAuth));

  // Origin validation and CORS preflight must run before OAuth so browser
  // preflight can complete without a bearer token while still enforcing origin.
  app.use(createOriginValidator(config, options.hostedAuth?.origin));
  app.use(handleCorsPreflight);

  // Mount the exact publisher challenge before Hosted OAuth and bearer guards.
  // All other account/MCP paths retain their normal authorization boundary.
  if (options.hostedAuth) {
    mountOpenAiDomainChallenge(app, options.openAiDomainChallengeToken);
    // The provider consumes raw POST bodies before express.json().
    mountHostedAuth(app, options.hostedAuth);
  }

  app.use(express.json({ limit: '1mb' }));
  if (options.hostedAuth) {
    mountHostedPortal(
      app,
      options.hostedAuth,
      gateway,
      options.hostedUsage,
      options.hostedAdmin,
      options.hostedAllowance,
    );
  }
  app.use(parseRemoteJsonBody);
  app.use(validateMcpProtocolVersion(config));

  if (!options.hostedAuth) {
    app.get('/.well-known/oauth-protected-resource', (req, res) => {
      res.json(createProtectedResourceMetadata(req, config));
    });

    app.get('/.well-known/oauth-protected-resource/mcp', (req, res) => {
      res.json(createProtectedResourceMetadata(req, config));
    });
  }

  mountHealthAndOAuthRoutes(app, config, options.hostedAuth);

  const forgetMcpSession = (session: McpHttpSession): void => {
    const sessionId = session.transport.sessionId;
    if (sessionId && sessions.get(sessionId) === session) {
      sessions.delete(sessionId);
      logger.debug({ sessionId, activeSessions: sessions.size }, 'MCP HTTP session closed');
    }
  };

  const closeMcpSession = async (session: McpHttpSession): Promise<void> => {
    if (session.closing) return;
    session.closing = true;
    forgetMcpSession(session);
    await session.server.close();
  };

  const belongsToMcpClient = (req: Request, res: Response, session: McpHttpSession): boolean => {
    if (!options.hostedAuth) return true;
    if (session.oauthPrincipal && session.oauthPrincipal === hostedMcpPrincipal(req)) return true;
    mcpSessionError(res, 403, 'MCP session belongs to a different authorized OAuth client.');
    return false;
  };

  const sessionForRequest = (req: Request, res: Response): McpHttpSession | undefined => {
    const sessionId = getMcpSessionId(req);
    if (!sessionId) {
      mcpSessionError(res, 400, 'Bad Request: Missing MCP session ID');
      return undefined;
    }
    const session = sessions.get(sessionId);
    if (!session) {
      mcpSessionError(res, 404, 'Session not found or expired');
      return undefined;
    }
    return belongsToMcpClient(req, res, session) ? session : undefined;
  };

  // A restart forgets every session, and some apps answer the 404 by signing in
  // again without their token. The token on this request already authorizes it,
  // so serve it on a one-off server instead of refusing the forgotten ID.
  const serveForgottenSession = async (
    req: Request,
    res: Response,
    serverFactory: (request?: SessionServerContext) => McpServer,
  ): Promise<void> => {
    const oneOff = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    const server = serverFactory({ authInfo: (req as AuthenticatedExpressRequest).auth });
    res.once('close', () => void server.close().catch(() => undefined));
    await server.connect(oneOff);
    await oneOff.handleRequest(req, res, req.body);
  };

  const createMcpSession = async (req: Request, res: Response): Promise<void> => {
    const serverFactory = options.serverFactory;
    if (!serverFactory) {
      await transport.handleRequest(req, res, req.body);
      return;
    }

    const sessionTransport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sessionId) => {
        sessions.set(sessionId, session);
        logger.debug({ sessionId, activeSessions: sessions.size }, 'MCP HTTP session initialized');
      },
    });
    const sessionServer = serverFactory({
      authInfo: (req as AuthenticatedExpressRequest).auth,
    });
    const session: McpHttpSession = {
      server: sessionServer,
      transport: sessionTransport,
      closing: false,
      oauthPrincipal: options.hostedAuth ? hostedMcpPrincipal(req) : undefined,
    };

    sessionTransport.onclose = () => {
      forgetMcpSession(session);
      if (!session.closing) {
        void closeMcpSession(session).catch((error: unknown) => {
          logger.error(
            { err: error instanceof Error ? error.message : String(error) },
            'MCP HTTP session server close failed',
          );
        });
      }
    };

    try {
      await sessionServer.connect(sessionTransport);
      await sessionTransport.handleRequest(req, res, req.body);
      if (!sessionTransport.sessionId) {
        await closeMcpSession(session);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error({ err: message }, 'MCP HTTP session initialization failed');
      await closeMcpSession(session).catch(() => undefined);
      if (!res.headersSent) {
        mcpSessionError(res, 500, 'Internal server error while initializing MCP session');
      }
    }
  };

  app.post('/mcp', async (req, res) => {
    if (modernNodeHandler) {
      if (!(await isLegacyRequest(await toWebRequest(req), req.body))) {
        await modernNodeHandler(req, res, req.body);
        return;
      }
    }

    if (!options.serverFactory) {
      await transport.handleRequest(req, res, req.body);
      return;
    }

    const sessionId = getMcpSessionId(req);
    if (sessionId) {
      if (options.hostedAuth && !sessions.has(sessionId)) {
        await serveForgottenSession(req, res, options.serverFactory);
        return;
      }
      const session = sessionForRequest(req, res);
      if (session) await session.transport.handleRequest(req, res, req.body);
      return;
    }

    if (!isInitializeRequest(req.body)) {
      mcpSessionError(res, 400, 'Bad Request: No valid MCP session ID provided');
      return;
    }

    await createMcpSession(req, res);
  });

  app.get('/mcp', async (req, res) => {
    if (!options.serverFactory) {
      await transport.handleRequest(req, res);
      return;
    }
    const session = sessionForRequest(req, res);
    if (session) await session.transport.handleRequest(req, res);
  });

  app.delete('/mcp', async (req, res) => {
    if (!options.serverFactory) {
      await transport.handleRequest(req, res);
      return;
    }
    const session = sessionForRequest(req, res);
    if (session) await session.transport.handleRequest(req, res);
  });

  gateway.registerHttpRoutes(app, config);

  let server: ReturnType<typeof app.listen> | undefined;

  const start = async () => {
    return new Promise<void>((resolve) => {
      server = app.listen(config.HTTP_PORT, config.HTTP_HOST, () => {
        if (server) {
          gateway.attachWebSocketServer(
            server,
            config,
            options.hostedAuth?.origin,
            options.hostedAuth?.trustedProxyIp,
          );
        }
        // Listener coordinates can originate in the process environment.
        logger.info('HTTP transport listening');
        resolve();
      });
    });
  };

  const close = async () => {
    logger.info('HTTP transport closing');
    const activeSessions = [...sessions.values()];
    await Promise.allSettled(activeSessions.map(closeMcpSession));
    await transport.close();
    await modernHandler?.close();
    const s = server;
    if (s) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  };

  return {
    app,
    transport,
    get activeSessionCount() {
      return sessions.size;
    },
    start,
    close,
    gateway,
  };
}
