import { beforeEach, describe, expect, it } from 'vitest';
import { EnvSchema } from '../../../src/config/env.js';
import { resetGlobalMetricsCollector } from '../../../src/observability/index.js';
import { forgetOwnerState } from '../../../src/tenancy/owner-state.js';
import { registerBuiltinTools } from '../../../src/tools/register.js';
import { handleRegisteredToolCall, ToolRegistry } from '../../../src/tools/registry.js';
import type { ToolContext } from '../../../src/tools/types.js';
import { resetGlobalTransactionManagerForTests } from '../../../src/transactions/manager.js';

/** Hosted Cloud serves every account from one process, so tool state must not be shared. */
const registry = new ToolRegistry();
registry.setProfile('core');
registerBuiltinTools(registry, EnvSchema.parse({}));

const context = {
  profile: 'core',
  bridge: { connected: false, call: async () => ({}) },
  config: {
    bridgeTimeoutMs: 1000,
    artifactDir: '.easyeda-mcp-pro/artifacts',
    bridgeHost: '127.0.0.1',
    bridgePort: 49620,
    MCP_BRIDGE_BACKEND: 'remote_relay',
  },
  remote: {
    gateway: {
      authorizeToolInvocation: async () => ({ ok: true, sessionId: 'session' }),
      captureFollowedSelection: () => undefined,
      usesSampleBoard: () => false,
      hasRoutableSession: () => false,
    },
  },
} as unknown as ToolContext;

interface Result {
  isError?: boolean;
  structuredContent?: Record<string, any>;
}

async function call(userId: string, name: string, input: unknown): Promise<Result> {
  const tool = registry.get(name);
  if (!tool) throw new Error(`missing tool ${name}`);
  return (await handleRegisteredToolCall(tool, context, input, {
    authInfo: {
      clientId: 'fixture-client',
      scopes: ['easyeda:read', 'easyeda:write'],
      extra: { sub: userId },
    },
  })) as Result;
}

const begin = (userId: string) =>
  call(userId, 'easyeda_project_begin_transaction', { projectId: 'shared-project' });

describe('relay owner isolation', () => {
  beforeEach(() => {
    resetGlobalTransactionManagerForTests();
    resetGlobalMetricsCollector();
  });

  it('gives each account its own document lock', async () => {
    const first = await begin('owner-a');
    const second = await begin('owner-b');

    expect(second.structuredContent).toMatchObject({ success: true });
    expect(second.structuredContent?.transaction.id).not.toBe(
      first.structuredContent?.transaction.id,
    );
  });

  it('hides a transaction from every other account', async () => {
    const transactionId = (await begin('owner-a')).structuredContent?.transaction.id;

    const read = await call('owner-b', 'easyeda_project_get_transaction_status', {
      transactionId,
    });
    const commit = await call('owner-b', 'easyeda_project_commit_transaction', {
      transactionId,
      confirmWrite: true,
    });
    const own = await call('owner-a', 'easyeda_project_get_transaction_status', { transactionId });

    expect(read.structuredContent).toMatchObject({
      success: false,
      error_code: 'TRANSACTION_NOT_FOUND',
    });
    expect(commit.structuredContent).toMatchObject({
      success: false,
      error_code: 'TRANSACTION_NOT_FOUND',
    });
    expect(own.structuredContent?.transaction.state).toBe('active');
  });

  it('reports only the calling account’s own activity', async () => {
    await begin('owner-a');

    const report = await call('owner-b', 'easyeda_observability_report', {});

    expect(JSON.stringify(report.structuredContent)).not.toContain('begin_transaction');
  });

  it('drops an erased account’s transactions', async () => {
    const transactionId = (await begin('owner-a')).structuredContent?.transaction.id;

    forgetOwnerState('owner-a');
    const after = await call('owner-a', 'easyeda_project_get_transaction_status', {
      transactionId,
    });

    expect(after.structuredContent).toMatchObject({ error_code: 'TRANSACTION_NOT_FOUND' });
  });
});
