/**
 * One line per `/mcp` request, so a client that stops mid-conversation can be
 * told apart from a server that refused it. Only fixed-shape values are logged:
 * no tokens, session IDs, tool names, arguments or results.
 */
import type { NextFunction, Request, Response } from 'express';

interface InfoLogger {
  info(entry: Record<string, unknown>, message: string): void;
}

const RPC_METHOD = /^[a-zA-Z][a-zA-Z0-9_./-]{0,63}$/;
const PROTOCOL_VERSION = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BATCH = 5;

function rpcMethods(body: unknown): string | undefined {
  const messages: unknown[] = Array.isArray(body) ? body.slice(0, MAX_BATCH) : [body];
  const methods = messages.flatMap((message) => {
    const method = (message as { method?: unknown } | null | undefined)?.method;
    if (typeof method !== 'string') return [];
    return [RPC_METHOD.test(method) ? method : 'other'];
  });
  return methods.length ? methods.join(',') : undefined;
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export function logMcpRequests(logger: InfoLogger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = Date.now();
    res.once('finish', () => {
      const protocol = header(req, 'mcp-protocol-version');
      logger.info(
        {
          http: req.method,
          status: res.statusCode,
          rpc: rpcMethods(req.body),
          protocol: protocol && (PROTOCOL_VERSION.test(protocol) ? protocol : 'other'),
          session: header(req, 'mcp-session-id') !== undefined,
          bearer: header(req, 'authorization')?.startsWith('Bearer ') ?? false,
          client: header(req, 'user-agent')
            ?.replace(/[^\w./ ()+:;-]/g, '')
            .slice(0, 60),
          durationMs: Date.now() - startedAt,
        },
        'MCP request',
      );
    });
    next();
  };
}
