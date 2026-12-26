import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import {
  StdioServerTransport,
  serveStdio,
  type StdioServerHandle,
} from '@modelcontextprotocol/server/stdio';
import { McpServer } from '@modelcontextprotocol/server';
import { type EnvConfig } from '../config/env.js';
import { type ToolProfile } from '../config/profiles.js';
import { SERVER_VERSION } from '../config/version.js';
import { PROJECT_ICONS } from '../config/project-icon.js';
import { createLogger } from '../utils/logger.js';
import { ToolRegistry } from '../tools/registry.js';
import { type ToolContext } from '../tools/types.js';
import { loadFeatureFlags } from '../config/feature-flags.js';
import { Storage } from '../storage/index.js';
import { type HttpTransportInstance } from './transports/http.js';
import { BridgeManager } from '../bridge/manager.js';
import { CdpBridgeManager } from '../bridge/cdp-manager.js';
import { startHotSwapWatcher } from '../bridge/hotswap-watcher.js';
import { registerBuiltinTools } from '../tools/register.js';
import { registerProjectResourcesAndPrompts } from './resources-prompts.js';
import { RemoteGateway } from '../remote/gateway.js';
import { maybeLoadBundledSkills } from './skills.js';
import { registerReadonlyAppIfEnabled } from './apps.js';
import { createHostedToolObserver, type HostedUsageStore } from '../cloud/usage.js';
import { hostedClientTools } from '../cloud/client-tools.js';

import { LcscClient } from '../vendors/lcsc/client.js';
import { JlcpcbClient } from '../vendors/jlcpcb/client.js';
import { MouserClient } from '../vendors/mouser/client.js';
import { DigiKeyClient } from '../vendors/digikey/client.js';
import { createFileVendorCache } from '../vendors/cache.js';
import { configureVendorRateLimit } from '../vendors/base-http-client.js';

export interface CreateServerOptions {
  remoteGateway?: RemoteGateway;
  /** Only the official Hosted Cloud advertises per-tool OAuth requirements. */
  hostedOAuthResource?: string;
  hostedUsage?: HostedUsageStore;
}

/** The part of the SDK's request context a session server depends on. */
export interface SessionServerContext {
  /** Set only after the bearer token was verified. */
  authInfo?: { clientId: string };
}

export interface McpServerInstance {
  server: McpServer;
  registry: ToolRegistry;
  transport: StdioServerTransport | NodeStreamableHTTPServerTransport;
  httpTransport?: HttpTransportInstance;
  context: ToolContext;
  storage?: Storage;
  bridge: BridgeManager | CdpBridgeManager;
  createSessionServer: (request?: SessionServerContext) => McpServer;
  startStdio: () => Promise<void>;
  shutdown: () => Promise<void>;
}

function hostedToolObserver(config: EnvConfig, options: CreateServerOptions) {
  if (config.TRANSPORT !== 'http' || !options.hostedOAuthResource || !options.hostedUsage) {
    return undefined;
  }
  const gateway = options.remoteGateway;
  return createHostedToolObserver(
    options.hostedUsage,
    (userId) => gateway?.usesSampleBoard({ userId, scopes: [] }) === true,
  );
}

async function connectLocalBridge(
  bridge: BridgeManager | CdpBridgeManager,
  logger: ReturnType<typeof createLogger>,
): Promise<void> {
  try {
    await bridge.connect();
  } catch (error) {
    const ownershipConflict =
      bridge instanceof BridgeManager ? bridge.ownershipConflict : undefined;
    if (!ownershipConflict) throw error;
    logger.info(
      { ownerPid: ownershipConflict.ownerPid, ownerPort: ownershipConflict.ownerPort },
      'another process owns the local EasyEDA bridge listener; continuing with degraded diagnostics',
    );
  }
}

export async function createServer(
  config: EnvConfig,
  options: CreateServerOptions = {},
): Promise<McpServerInstance> {
  const logger = createLogger(config);
  const flags = loadFeatureFlags(config);
  const remoteGateway =
    options.remoteGateway ??
    (config.MCP_BRIDGE_BACKEND === 'remote_relay' ? new RemoteGateway() : undefined);

  const localBridgeEnabled = config.MCP_BRIDGE_BACKEND !== 'remote_relay';

  // Startup diagnostics must not serialize environment-derived configuration.
  logger.info({ nodeVersion: process.version }, 'server initializing');

  const bridge =
    process.env.EASYEDA_BRIDGE === 'cdp' ? new CdpBridgeManager(config) : new BridgeManager(config);
  if (localBridgeEnabled) await connectLocalBridge(bridge, logger);
  const stopHotSwapWatcher =
    localBridgeEnabled && bridge instanceof BridgeManager
      ? startHotSwapWatcher(bridge, config)
      : undefined;

  const registry = new ToolRegistry();
  registry.setProfile(config.TOOL_PROFILE as ToolProfile);
  registerBuiltinTools(registry, config);

  configureVendorRateLimit(config.VENDOR_MIN_REQUEST_INTERVAL_MS);
  const vendorCache = createFileVendorCache(config.CACHE_DIR);

  const lcscClient = config.JLCSEARCH_ENABLED ? new LcscClient(config, vendorCache) : null;
  const jlcClient = config.JLCPCB_MODE === 'approved_api' ? new JlcpcbClient(config) : null;
  const mouserClient = config.MOUSER_ENABLED ? new MouserClient(config) : null;
  const digikeyClient = config.DIGIKEY_ENABLED ? new DigiKeyClient(config) : null;

  const storage = new Storage(config);
  storage.initialize();

  const context: ToolContext = {
    profile: config.TOOL_PROFILE as ToolProfile,
    bridge: {
      get connected() {
        return bridge.connected;
      },
      call: async (method, params, opts) => {
        logger.debug({ method }, 'bridge call');
        return bridge.call(method, params, opts);
      },
      get uptimeMs() {
        return bridge.uptimeMs;
      },
      get activePort() {
        return bridge.activePort;
      },
      get lastHeartbeatMs() {
        return bridge.lastHeartbeatMs;
      },
      get methodRegistryHash() {
        return bridge.methodRegistryHash;
      },
      get easyedaVersion() {
        return bridge.easyedaVersion;
      },
      get extensionVersion() {
        return bridge.extensionVersion;
      },
      get extensionVersionMismatch() {
        return bridge.extensionVersionMismatch;
      },
      get extensionMethodListHash() {
        return bridge.extensionMethodListHash;
      },
      get loaderVersion() {
        return bridge.loaderVersion;
      },
      get registryMismatch() {
        return bridge.registryMismatch;
      },
      get bridgeRole() {
        return bridge instanceof BridgeManager ? bridge.bridgeRole : undefined;
      },
      get ownerServerVersion() {
        return bridge instanceof BridgeManager ? bridge.ownerServerVersion : undefined;
      },
      get ownerVersionMismatch() {
        return bridge instanceof BridgeManager ? bridge.ownerVersionMismatch : undefined;
      },
      get ownershipConflict() {
        return bridge instanceof BridgeManager ? bridge.ownershipConflict : undefined;
      },
    },
    config: {
      bridgeTimeoutMs: config.BRIDGE_TIMEOUT_MS,
      artifactDir: config.ARTIFACT_DIR,
      bridgeHost: config.BRIDGE_HOST,
      bridgePort: bridge.activePort || config.BRIDGE_PORT,
      keylessSourcingEnabled: config.KEYLESS_SOURCING_ENABLED,
      TOOL_SCOPES: config.TOOL_SCOPES,
      MCP_BRIDGE_BACKEND: config.MCP_BRIDGE_BACKEND,
      MCP_REMOTE_SESSION_ID: config.MCP_REMOTE_SESSION_ID,
      BRIDGE_EXTENSION_RPC_TOPICS: config.BRIDGE_EXTENSION_RPC_TOPICS,
      BRIDGE_MAX_PAYLOAD_SIZE: config.BRIDGE_MAX_PAYLOAD_SIZE,
      hostedOAuthResource: options.hostedOAuthResource,
    },
    remote: remoteGateway ? { gateway: remoteGateway } : undefined,
    vendors: {
      lcsc: lcscClient,
      jlcpcb: jlcClient,
      mouser: mouserClient,
      digikey: digikeyClient,
    },
    storage,
  };

  // Load and validate packaged skills before accepting new MCP connections.
  const skillCatalog = await maybeLoadBundledSkills(config.MCP_SKILLS_ENABLED);

  const hostedObserver = hostedToolObserver(config, options);
  const createSessionServer = (request?: SessionServerContext): McpServer => {
    const only = options.hostedOAuthResource
      ? hostedClientTools(request?.authInfo?.clientId)
      : undefined;
    const sessionServer = new McpServer(
      {
        name: 'easyeda-mcp-pro',
        version: SERVER_VERSION,
        icons: PROJECT_ICONS,
      },
      {
        capabilities: {
          tools: {},
          resources: {},
          prompts: {},
          ...(flags.mcpTasksEnabled ? {} : undefined),
        },
      },
    );

    if (only) registry.registerAllOnServer(sessionServer, context, hostedObserver, only);
    else if (hostedObserver) registry.registerAllOnServer(sessionServer, context, hostedObserver);
    else registry.registerAllOnServer(sessionServer, context);
    registerProjectResourcesAndPrompts(sessionServer, context);
    skillCatalog?.attach(sessionServer);
    registerReadonlyAppIfEnabled(sessionServer, config.MCP_APPS_ENABLED && !only, {
      hostedOAuthResource: options.hostedOAuthResource,
      observeResult: hostedObserver,
    });
    sessionServer.server.onerror = (error) => {
      logger.error({ err: error }, 'server error');
    };
    return sessionServer;
  };

  const server = createSessionServer();
  const transport = new StdioServerTransport();
  let stdioHandle: StdioServerHandle | undefined;

  const startStdio = async () => {
    if (config.MCP_V2_EXPERIMENTAL) {
      stdioHandle = serveStdio(createSessionServer, {
        legacy: 'serve',
        onerror: (error) => logger.error({ err: error }, 'stdio server error'),
      });
      return;
    }
    await server.connect(transport);
  };

  const shutdown = async () => {
    logger.info('server shutting down');
    stopHotSwapWatcher?.();
    storage.close();
    if (localBridgeEnabled) bridge.disconnect('server shutdown');
    await stdioHandle?.close();
    await server.close();
  };

  return {
    server,
    registry,
    transport,
    context,
    storage,
    bridge,
    createSessionServer,
    startStdio,
    shutdown,
  };
}
