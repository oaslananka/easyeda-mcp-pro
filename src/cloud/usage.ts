import type { DatabaseSync } from 'node:sqlite';
import { RemoteAuditLog, type RemoteAuditEvent } from '../remote/observability.js';

export interface HostedUsageTotals {
  total: number;
  succeeded: number;
  failed: number;
  lastCallAt: string | null;
}

export interface HostedMonthlyUsage extends HostedUsageTotals {
  period: string;
  resetsAt: string;
  referenceAllowance: number;
  enforcement: false;
}

const monthlyReferenceAllowance = 10_000;

function utcMonth(now: Date): { period: string; resetsAt: string } {
  return {
    period: now.toISOString().slice(0, 7),
    resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
  };
}

/**
 * Persistent, owner-scoped accounting for calls that actually reached the
 * native relay and produced an outcome. No tool arguments, designs, OAuth
 * tokens, session IDs or individual tool names are stored.
 */
export class HostedUsageStore {
  constructor(private readonly database: DatabaseSync) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS hosted_mcp_usage (
        user_id TEXT PRIMARY KEY,
        total INTEGER NOT NULL DEFAULT 0,
        succeeded INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        last_call_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hosted_mcp_call_usage_monthly (
        user_id TEXT NOT NULL,
        period TEXT NOT NULL,
        total INTEGER NOT NULL DEFAULT 0,
        succeeded INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        last_call_at TEXT NOT NULL,
        PRIMARY KEY (user_id, period)
      )
    `);
  }

  record(event: RemoteAuditEvent): HostedUsageTotals | undefined {
    if (
      event.mode !== 'hosted' ||
      event.sampleBoard ||
      !event.userId ||
      (event.event !== 'remote.tool.completed' && event.event !== 'remote.tool.failed')
    ) {
      return undefined;
    }

    const observed = new Date(event.observedAt);
    if (!Number.isFinite(observed.getTime())) return undefined;
    const timestamp = observed.toISOString();
    const success = event.event === 'remote.tool.completed' ? 1 : 0;
    this.database
      .prepare(
        'INSERT INTO hosted_mcp_usage (user_id, total, succeeded, failed, last_call_at) VALUES (?, 1, ?, ?, ?) ' +
          'ON CONFLICT (user_id) DO UPDATE SET total = total + 1, succeeded = succeeded + excluded.succeeded, ' +
          'failed = failed + excluded.failed, last_call_at = MAX(last_call_at, excluded.last_call_at)',
      )
      .run(event.userId, success, 1 - success, timestamp);
    return this.totals(event.userId);
  }

  totals(userId: string): HostedUsageTotals {
    const row = this.database
      .prepare(
        'SELECT total, succeeded, failed, last_call_at AS lastCallAt FROM hosted_mcp_usage WHERE user_id = ?',
      )
      .get(userId) as HostedUsageTotals | undefined;
    return row ?? { total: 0, succeeded: 0, failed: 0, lastCallAt: null };
  }

  /** Exactly one completed, SDK-dispatched tools/call per observer invocation.
   * Native relay sub-operations and local/self-hosted calls are separate. */
  recordMcpCall(userId: string, succeeded: boolean, observed = new Date()): void {
    if (!userId || !Number.isFinite(observed.getTime())) return;
    const { period } = utcMonth(observed);
    this.database
      .prepare(
        'INSERT INTO hosted_mcp_call_usage_monthly (user_id, period, total, succeeded, failed, last_call_at) VALUES (?, ?, 1, ?, ?, ?) ' +
          'ON CONFLICT (user_id, period) DO UPDATE SET total = total + 1, succeeded = succeeded + excluded.succeeded, ' +
          'failed = failed + excluded.failed, last_call_at = MAX(last_call_at, excluded.last_call_at)',
      )
      .run(userId, period, Number(succeeded), Number(!succeeded), observed.toISOString());
  }

  monthly(userId: string, now = new Date()): HostedMonthlyUsage {
    const { period, resetsAt } = utcMonth(now);
    const row = this.database
      .prepare(
        'SELECT total, succeeded, failed, last_call_at AS lastCallAt FROM hosted_mcp_call_usage_monthly WHERE user_id = ? AND period = ?',
      )
      .get(userId, period) as HostedUsageTotals | undefined;
    return {
      ...(row ?? { total: 0, succeeded: 0, failed: 0, lastCallAt: null }),
      period,
      resetsAt,
      referenceAllowance: monthlyReferenceAllowance,
      enforcement: false,
    };
  }
}

/** Only supplied to the official Hosted HTTP server factory. The SDK passes
 * verified authInfo through either transport generation. Never trust headers
 * or tool arguments as a billing identity. Accounting is preview telemetry:
 * a DB error must not cause a completed tool to be retried. */
export function createHostedToolObserver(
  usage: HostedUsageStore,
  usesSampleBoard: (userId: string) => boolean = () => false,
): (extra: unknown, succeeded: boolean) => void {
  return (extra, succeeded) => {
    const context = extra as
      | {
          authInfo?: { clientId?: string; extra?: Record<string, unknown> };
          http?: { authInfo?: { clientId?: string; extra?: Record<string, unknown> } };
        }
      | undefined;
    const auth = context?.authInfo ?? context?.http?.authInfo;
    const subject = auth?.extra?.sub;
    if (typeof subject !== 'string' || !subject || !auth.clientId) return;
    try {
      if (usesSampleBoard(subject)) return;
      usage.recordMcpCall(subject, succeeded);
    } catch {
      process.stderr.write('[Cloud MCP] Tool-call accounting unavailable.\\n');
    }
  };
}

/** One safe terminal line and a durable counter per completed Hosted MCP relay call. */
export function createHostedUsageAuditLog(
  usage: HostedUsageStore,
  registeredTools: ReadonlySet<string> = new Set(),
): RemoteAuditLog {
  return new RemoteAuditLog(200, (event) => {
    if (
      event.mode !== 'hosted' ||
      (event.event !== 'remote.tool.completed' && event.event !== 'remote.tool.failed')
    ) {
      return;
    }
    try {
      const totals = usage.record(event);
      if (!totals) return;
      // Remote toolName originates in the client's request. Only display a
      // name from this server's registered MCP tool list, never arbitrary
      // caller-controlled text, OAuth credentials or design payloads.
      const tool =
        event.toolName &&
        registeredTools.has(event.toolName) &&
        /^[a-zA-Z0-9_.-]{1,100}$/.test(event.toolName)
          ? event.toolName
          : 'unknown-tool';
      const ok = event.event === 'remote.tool.completed';
      const duration = Math.max(0, Math.floor(event.durationMs ?? 0));
      const color = process.stderr.isTTY ? (ok ? '\x1b[32m' : '\x1b[31m') : '';
      const reset = process.stderr.isTTY ? '\x1b[0m' : '';
      process.stderr.write(
        `[Cloud MCP] ${color}${ok ? '✓' : '!'} ${ok ? 'OK' : 'ERROR'}${reset} · ${tool} · ${duration}ms · call #${totals.total}\n`,
      );
    } catch {
      // A telemetry failure must never turn an already executed native
      // mutation into an error that a caller might retry.
      process.stderr.write('[Cloud MCP] Usage tracking unavailable for a completed call.\n');
    }
  });
}
