import { execFileSync } from 'node:child_process';
import { createHash, webcrypto } from 'node:crypto';
import { EasyedaApiMethodSchema } from '../../src/bridge/types.js';
import vm from 'node:vm';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { REGISTER_OPEN_CALLBACK_TIMEOUT_MS } from '../src/connection-policy.js';

// Regression test for a real bug: the second esbuild call in build.mjs used
// to pass a `define` object literal that REPLACED (rather than merged onto)
// commonOptions.define, silently dropping __MCP_DEV_HOTSWAP__ so hot-swap
// support was always compiled out regardless of MCP_DEV_HOTSWAP. Verified
// live: a dev build reported hotSwapCompiled:false in the running extension.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const buildScript = join(root, 'scripts', 'build.mjs');

function buildInto(outDir: string, env: Record<string, string>): string {
  execFileSync('node', [buildScript], {
    cwd: root,
    env: { ...process.env, MCP_BUILD_OUT_DIR: outDir, ...env },
    stdio: 'pipe',
  });
  return readFileSync(join(outDir, 'index.js'), 'utf8');
}

function compiledDispatcherMethodList(outDir: string): string[] {
  const context = vm.createContext({});
  vm.runInContext(readFileSync(join(outDir, 'dispatcher.js'), 'utf8'), context);
  const factory = (context as any).__mcpDispatcherFactory as (toolkit: object) => {
    methodList: string[];
  };
  const dispatcher = factory({
    getEda: () => undefined,
    getEDA: () => undefined,
    getApi: () => undefined,
    getGlobal: () => null,
    log: () => undefined,
    showToast: () => undefined,
    getBridgeMaxPayloadSize: () => 16 * 1024 * 1024,
    getBridgeVersion: () => 'test',
    getEasyedaVersion: () => undefined,
  });
  return [...dispatcher.methodList].sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));
}

describe('build.mjs hot-swap define', () => {
  const outDirs: string[] = [];

  afterEach(() => {
    for (const dir of outDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('compiles HOTSWAP_COMPILED to the literal true when MCP_DEV_HOTSWAP=true', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-dev-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: 'true' });
    expect(bundle).toMatch(/HOTSWAP_COMPILED\s*=\s*(?:true|!0)[,;]/);
    expect(bundle).not.toContain('__MCP_DEV_HOTSWAP__');
  }, 20_000);

  it('compiles HOTSWAP_COMPILED to the literal false when MCP_DEV_HOTSWAP is unset', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-prod-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });
    expect(bundle).toMatch(/HOTSWAP_COMPILED\s*=\s*(?:false|!1)[,;]/);
    expect(bundle).not.toContain('__MCP_DEV_HOTSWAP__');
  }, 20_000);

  it('sends the baked dispatcher hash and full 4.1.126 build on the first handshake without browser crypto globals', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-first-handshake-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });
    const methodList = compiledDispatcherMethodList(outDir);
    const expectedHash = createHash('sha256')
      .update(methodList.join(','))
      .digest('hex')
      .slice(0, 16);
    const meta = JSON.parse(readFileSync(join(outDir, 'dispatcher.meta.json'), 'utf8')) as {
      methodListHash?: string;
    };
    const handshakes: Array<Record<string, unknown>> = [];
    const environment = {
      version: '4.1.126.7f65b6ab',
      getEditorCurrentVersion() {
        if (this !== environment) throw new Error('lost native environment receiver');
        return this.version;
      },
    };

    class FirstHandshakeSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: ((error: unknown) => void) | null = null;

      constructor(_url: string) {
        queueMicrotask(() => this.onopen?.());
      }

      send(payload: string): void {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        if (parsed.type !== 'handshake') return;
        handshakes.push(parsed);
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              type: 'hello',
              contractVersion: 1,
              supportedProtocolVersions: ['1.0.0'],
            }),
          });
        });
      }

      close(): void {
        this.onclose?.();
      }
    }

    const context = vm.createContext({
      console,
      Promise,
      queueMicrotask,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => undefined,
      WebSocket: FirstHandshakeSocket,
      eda: {
        sys_Environment: environment,
        sys_Message: { showToastMessage: () => undefined },
      },
    });
    expect(vm.runInContext('typeof crypto', context)).toBe('undefined');
    expect(vm.runInContext('typeof TextEncoder', context)).toBe('undefined');

    vm.runInContext(bundle, context);
    await (context as any).edaEsbuildExportName.connect();

    expect(expectedHash).toMatch(/^[0-9a-f]{16}$/);
    expect(meta.methodListHash).toBe(expectedHash);
    expect(handshakes).toHaveLength(1);
    expect(handshakes[0]).toMatchObject({
      easyedaVersion: '4.1.126.7f65b6ab',
      methodListHash: expectedHash,
    });
    (context as any).edaEsbuildExportName.disconnect();
  }, 20_000);

  it('declares the startup activation event required by the EasyEDA loader', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'extension.json'), 'utf8')) as {
      activationEvents?: { onStartupFinished?: boolean };
    };

    expect(manifest.activationEvents?.onStartupFinished).toBe(true);
  });

  it('keeps Cloud and Local connection controls visible in home, schematic, PCB and 3D PCB', () => {
    const manifest = JSON.parse(readFileSync(join(root, 'extension.json'), 'utf8')) as {
      headerMenus?: Record<
        string,
        Array<{
          id: string;
          title: string;
          menuItems: Array<{ id: string; title: string; registerFn: string }>;
        }>
      >;
    };
    const allIds: string[] = [];
    const required = [
      'connect',
      'disconnect',
      'connectHostedCloud',
      'connectCustomRemote',
      'disconnectRemoteRelay',
      'showRemoteRelayStatus',
      'showStatus',
    ];
    for (const page of ['home', 'sch', 'pcb', 'pcbView']) {
      const menus = manifest.headerMenus?.[page] ?? [];
      expect(menus, `MCP Bridge should be available directly in the ${page} menu`).toHaveLength(1);
      const [menu] = menus;
      expect(menu.title).toBe('MCP Bridge');
      const actions = menu.menuItems.map((item) => item.registerFn);
      expect(actions).toEqual(expect.arrayContaining(required));
      allIds.push(menu.id, ...menu.menuItems.map((item) => item.id));
    }
    // EasyEDA treats menu IDs as global, not page-local. Reused IDs cause
    // only the first editor tab to show a plugin's menu.
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('reuses one persistent runtime and connects without the URL constructor', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-persistent-runtime-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });

    const storageState = { autoConnect: false };
    const toastMessages: string[] = [];
    const socketMessages = new Map<string, (data: string) => void>();
    let registerCalls = 0;
    const context = vm.createContext({
      console,
      crypto: webcrypto,
      TextEncoder,
      TextDecoder,
      // EasyEDA Pro 3.2.206 may expose SYS_WebSocket.register without global URL.
      URL: undefined,
      Promise,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => undefined,
      localStorage: {
        getItem: () => String(storageState.autoConnect),
        setItem: (_key: string, value: string) => {
          storageState.autoConnect = value !== 'false';
        },
      },
      eda: {
        sys_Storage: {
          getExtensionUserConfig: () => storageState.autoConnect,
          setExtensionUserConfig: async (_key: string, value: boolean) => {
            await Promise.resolve();
            storageState.autoConnect = value;
            return true;
          },
        },
        sys_Message: {
          showToastMessage: (message: string) => toastMessages.push(message),
        },
        sys_WebSocket: {
          register: (
            id: string,
            _url: string,
            onMessage: (data: string) => void,
            onOpen?: () => void,
          ) => {
            registerCalls += 1;
            socketMessages.set(id, onMessage);
            queueMicrotask(() => onOpen?.());
          },
          send: (id: string, payload: string) => {
            const parsed = JSON.parse(payload) as { type?: string };
            if (parsed.type === 'handshake') {
              queueMicrotask(() => {
                socketMessages.get(id)?.(
                  JSON.stringify({
                    type: 'hello',
                    contractVersion: 1,
                    supportedProtocolVersions: ['1.0.0'],
                  }),
                );
              });
            }
          },
          close: () => undefined,
        },
      },
    });

    vm.runInContext(bundle, context);
    expect((context as any).URL).toBeUndefined();
    const firstRuntime = (context as any).__easyedaMcpProBridgeRuntime_v8__;
    await (context as any).edaEsbuildExportName.enableAutoConnect();
    await (context as any).edaEsbuildExportName.enableAutoConnect();
    expect(storageState.autoConnect).toBe(true);
    expect(registerCalls).toBeGreaterThan(0);
    expect(toastMessages.at(-1)).toContain('Auto-Connect: ON');

    vm.runInContext(bundle, context);
    const secondRuntime = (context as any).__easyedaMcpProBridgeRuntime_v8__;
    expect(secondRuntime).toBe(firstRuntime);
    await (context as any).edaEsbuildExportName.disableAutoConnect();
    await (context as any).edaEsbuildExportName.disableAutoConnect();
    expect(storageState.autoConnect).toBe(false);
    expect(toastMessages.at(-1)).toContain('Auto-Connect: OFF');
  });

  it('falls back to sys_WebSocket.create when register never reports open', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-silent-register-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });

    const toastMessages: string[] = [];
    const registerClosedIds: string[] = [];
    const rawHandshakePayloads: Array<Record<string, unknown>> = [];
    let registerCalls = 0;
    let registerSendCalls = 0;
    let createCalls = 0;
    let createdSocket: FakeCreatedSocket | undefined;

    class FakeCreatedSocket {
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onclose: (() => void) | null = null;
      onerror: ((error: unknown) => void) | null = null;

      constructor() {
        createdSocket = this;
        queueMicrotask(() => this.onopen?.());
      }

      send(payload: string): void {
        const parsed = JSON.parse(payload) as Record<string, unknown>;
        rawHandshakePayloads.push(parsed);
        if (parsed.type === 'handshake') {
          queueMicrotask(() => {
            this.onmessage?.({
              data: JSON.stringify({
                type: 'hello',
                contractVersion: 1,
                supportedProtocolVersions: ['1.0.0'],
              }),
            });
          });
        }
      }

      close(): void {
        this.onclose?.();
      }
    }

    const nativeSetTimeout = setTimeout;
    const nativeClearTimeout = clearTimeout;
    const context = vm.createContext({
      console,
      crypto: webcrypto,
      TextEncoder,
      TextDecoder,
      URL,
      Promise,
      setTimeout: (callback: () => void, delayMs: number) => {
        if (delayMs === REGISTER_OPEN_CALLBACK_TIMEOUT_MS) return nativeSetTimeout(callback, 0);
        if (delayMs >= 8_000) return nativeSetTimeout(callback, 20);
        if (delayMs === 1_000) return nativeSetTimeout(callback, 10);
        return { ignored: true, delayMs };
      },
      clearTimeout: (handle: unknown) => {
        if (handle && typeof handle === 'object' && 'ignored' in handle) return;
        nativeClearTimeout(handle as ReturnType<typeof setTimeout>);
      },
      setInterval: () => ({ ignored: true }),
      clearInterval: () => undefined,
      localStorage: {
        getItem: () => 'false',
        setItem: () => undefined,
      },
      SYS_Message: {
        showToastMessage: (message: string) => toastMessages.push(message),
      },
      SYS_WebSocket: {
        register: () => {
          registerCalls += 1;
          // EasyEDA Pro 3.2.149 on macOS can accept register() without
          // invoking the optional connected callback.
        },
        send: () => {
          registerSendCalls += 1;
        },
        close: (id: string) => registerClosedIds.push(id),
        create: () => {
          createCalls += 1;
          return new FakeCreatedSocket();
        },
      },
    });

    vm.runInContext(bundle, context);
    await (context as any).edaEsbuildExportName.connect();

    expect(registerCalls).toBe(1);
    expect(registerSendCalls).toBe(0);
    expect(registerClosedIds).toHaveLength(1);
    expect(createCalls).toBe(1);
    expect(rawHandshakePayloads).toContainEqual(expect.objectContaining({ type: 'handshake' }));
    expect(toastMessages).toContain('MCP Bridge connected to local server');

    createdSocket?.onmessage?.({
      data: JSON.stringify({ type: 'heartbeat', source: 'server' }),
    });
    expect(rawHandshakePayloads).toContainEqual(
      expect.objectContaining({ type: 'heartbeat', source: 'extension' }),
    );

    createdSocket?.close();
    (context as any).edaEsbuildExportName.showStatus();
    expect(toastMessages.at(-1)).toContain('waiting for server');

    (context as any).edaEsbuildExportName.disconnect();
  });

  it.each(['missing', 'pending'] as const)(
    'advertises the baked registry on the first handshake with %s Web Crypto and a shadowed WebSocket',
    async (mode) => {
      const outDir = mkdtempSync(join(tmpdir(), 'ext-build-shadowed-websocket-'));
      outDirs.push(outDir);
      const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });

      const toastMessages: string[] = [];
      const handshakePayloads: Array<Record<string, unknown>> = [];
      let constructorCalls = 0;

      class FakeBrowserWebSocket {
        onopen: (() => void) | null = null;
        onmessage: ((event: { data: string }) => void) | null = null;
        onclose: (() => void) | null = null;
        onerror: ((error: unknown) => void) | null = null;

        constructor(_url: string) {
          constructorCalls += 1;
          queueMicrotask(() => this.onopen?.());
        }

        send(payload: string): void {
          const parsed = JSON.parse(payload) as Record<string, unknown>;
          handshakePayloads.push(parsed);
          if (parsed.type === 'handshake') {
            queueMicrotask(() => {
              this.onmessage?.({
                data: JSON.stringify({
                  type: 'hello',
                  contractVersion: 1,
                  supportedProtocolVersions: ['1.0.0'],
                }),
              });
            });
          }
        }

        close(): void {
          this.onclose?.();
        }
      }

      const context = vm.createContext({
        console,
        crypto:
          mode === 'missing' ? undefined : { subtle: { digest: () => new Promise(() => {}) } },
        TextEncoder,
        TextDecoder,
        URL,
        Promise,
        setTimeout,
        clearTimeout,
        setInterval: () => ({ ignored: true }),
        clearInterval: () => undefined,
        localStorage: {
          getItem: () => 'false',
          setItem: () => undefined,
        },
        SYS_Message: {
          showToastMessage: (message: string) => toastMessages.push(message),
        },
        WebSocket: FakeBrowserWebSocket,
      });

      vm.runInContext(
        `(function (WebSocket) {\n${bundle}\nglobalThis.__shadowedWebSocketExport = edaEsbuildExportName;\n}).call(globalThis, undefined);`,
        context,
      );
      await (context as any).__shadowedWebSocketExport.connect();

      expect(constructorCalls).toBe(1);
      const expectedHash = createHash('sha256')
        .update([...EasyedaApiMethodSchema.options].sort().join(','))
        .digest('hex')
        .slice(0, 16);
      expect(handshakePayloads.filter((message) => message.type === 'handshake')).toEqual([
        expect.objectContaining({ type: 'handshake', methodListHash: expectedHash }),
      ]);
      expect(toastMessages).toContain('MCP Bridge connected to local server');

      (context as any).__shadowedWebSocketExport.disconnect();
    },
  );

  it('reports the silent register phase when no alternate socket API is available', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-silent-register-offline-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });

    const toastMessages: string[] = [];
    const nativeSetTimeout = setTimeout;
    const nativeClearTimeout = clearTimeout;
    const context = vm.createContext({
      console,
      crypto: webcrypto,
      TextEncoder,
      TextDecoder,
      URL,
      Promise,
      setTimeout: (callback: () => void, delayMs: number) => {
        if (delayMs === REGISTER_OPEN_CALLBACK_TIMEOUT_MS) return nativeSetTimeout(callback, 0);
        if (delayMs >= 8_000) return nativeSetTimeout(callback, 4);
        if (delayMs === 1_000) return nativeSetTimeout(callback, 2);
        return { ignored: true, delayMs };
      },
      clearTimeout: (handle: unknown) => {
        if (handle && typeof handle === 'object' && 'ignored' in handle) return;
        nativeClearTimeout(handle as ReturnType<typeof setTimeout>);
      },
      setInterval: () => ({ ignored: true }),
      clearInterval: () => undefined,
      SYS_Message: {
        showToastMessage: (message: string) => toastMessages.push(message),
      },
      SYS_WebSocket: {
        register: () => undefined,
        send: () => undefined,
        close: () => undefined,
      },
    });

    vm.runInContext(bundle, context);
    await (context as any).edaEsbuildExportName.connect();

    expect(toastMessages.at(-1)).toContain('MCP Bridge offline: no local server found');
    expect(toastMessages.at(-1)).toContain('did not invoke its open callback');
    expect(toastMessages.at(-1)).toContain('port 49620');

    (context as any).edaEsbuildExportName.disconnect();
  });

  it('routes Remote Relay approval requests through the official EasyEDA confirmation dialog', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-remote-approval-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });

    const sent: Array<Record<string, unknown>> = [];
    const confirmations: Array<{
      content: string;
      title?: string;
      approveTitle?: string;
      rejectTitle?: string;
      callback?: (approved: boolean) => void;
    }> = [];
    let relaySocket: FakeRelaySocket | undefined;

    class FakeRelaySocket {
      static OPEN = 1;
      readyState = 0;
      onopen: (() => void) | null = null;
      onmessage: ((event: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;

      constructor(readonly url: string) {
        relaySocket = this;
        queueMicrotask(() => {
          this.readyState = FakeRelaySocket.OPEN;
          this.onopen?.();
        });
      }

      send(payload: string): void {
        sent.push(JSON.parse(payload) as Record<string, unknown>);
      }

      close(): void {
        this.readyState = 3;
        this.onclose?.();
      }

      receive(payload: Record<string, unknown>): void {
        this.onmessage?.({ data: JSON.stringify(payload) });
      }
    }

    const context = vm.createContext({
      console,
      crypto: webcrypto,
      TextEncoder,
      TextDecoder,
      URL,
      Promise,
      setTimeout,
      clearTimeout,
      setInterval: () => 0,
      clearInterval: () => undefined,
      WebSocket: FakeRelaySocket,
      document: { title: 'Fixture' },
      location: { href: 'https://pro.easyeda.com/editor/schematic' },
      localStorage: {
        getItem: () => 'false',
        setItem: () => undefined,
      },
      eda: {
        dmt_Project: {
          getCurrentProjectInfo: async () => ({ uuid: 'fixture-project', friendlyName: 'Fixture' }),
        },
        dmt_SelectControl: {
          getCurrentDocumentInfo: async () => ({
            uuid: 'fixture-schematic-page',
            parentProjectUuid: 'fixture-project',
            documentType: 1,
          }),
        },
        sys_Message: { showToastMessage: () => undefined },
        sys_Dialog: {
          showConfirmationMessage: (
            content: string,
            title?: string,
            approveTitle?: string,
            rejectTitle?: string,
            callback?: (approved: boolean) => void,
          ) => confirmations.push({ content, title, approveTitle, rejectTitle, callback }),
        },
      },
    });

    vm.runInContext(bundle, context);
    await (context as any).edaEsbuildExportName.connectRemoteRelay(
      'hosted',
      'wss://relay.example/session',
      '123456',
    );
    await Promise.resolve();
    await Promise.resolve();

    relaySocket?.receive({
      protocolVersion: '2026-07-remote-relay-v1',
      type: 'approval_request',
      messageId: 'approval-message',
      sessionId: 'session-1',
      timestamp: new Date().toISOString(),
      approvalId: 'approval-1',
      toolName: 'easyeda_schematic_add_text',
      riskLevel: 'write',
      actionSummary: 'write MCP tool easyeda_schematic_add_text on Fixture',
      inputHash: '1234567890abcdef',
      activeProject: {
        projectId: 'fixture-project',
        documentId: 'fixture-schematic-page',
        projectName: 'Fixture',
        documentType: 'schematic',
      },
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    await vi.waitFor(() => expect(confirmations).toHaveLength(1));
    expect(confirmations[0]).toMatchObject({
      title: 'Remote MCP Approval',
      approveTitle: 'Approve',
      rejectTitle: 'Reject',
    });
    expect(confirmations[0].content).toContain('easyeda_schematic_add_text');
    // The duration is a fixed window, not a live countdown. Late approval is ignored.
    expect(confirmations[0].content).toMatch(/Valid for \d+s\. Reject after expiry\./);
    expect(confirmations[0].content).not.toContain('Expires in ');

    confirmations[0].callback?.(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toContainEqual(
      expect.objectContaining({
        type: 'approval_result',
        approvalId: 'approval-1',
        result: 'approved',
      }),
    );
  });

  it('publishes EasyEDA lifecycle and menu exports through the official IIFE global', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ext-build-lifecycle-'));
    outDirs.push(outDir);
    const bundle = buildInto(outDir, { MCP_DEV_HOTSWAP: '' });

    expect(bundle).toMatch(/var\s+edaEsbuildExportName\s*=\s*\(\(\)\s*=>\s*\{/);
    for (const exportedName of [
      'activate',
      'deactivate',
      'connect',
      'disconnect',
      'showStatus',
      'enableAutoConnect',
      'disableAutoConnect',
      'toggleAutoConnect',
    ]) {
      expect(bundle).toMatch(new RegExp(`${exportedName}:\\s*\\(\\)\\s*=>\\s*${exportedName}`));
    }
  });
});
