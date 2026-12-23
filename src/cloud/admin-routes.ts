import type { Express, Request, RequestHandler, Response } from 'express';
import type { RemoteGateway } from '../remote/gateway.js';
import { isAdminSession, type HostedAdminConfig } from './admin-access.js';
import { HostedAdminDirectory } from './admin-directory.js';
import { AdminError, HostedAdminService } from './admin-service.js';
import {
  DELETE_SESSION_MAX_AGE_MS,
  sessionHeaders,
  type HostedAuth,
  type HostedSessionInfo,
} from './hosted-auth.js';

type Answer = (req: Request, res: Response, session: HostedSessionInfo) => void | Promise<void>;
type Change = (req: Request, targetId: string, session: HostedSessionInfo) => void | Promise<void>;

/** A required (or optional) body field of bounded length. */
function bodyText(req: Request, field: string, limit: number, required = true): string | undefined {
  const body = new Map(Object.entries((req.body ?? {}) as Record<string, unknown>));
  const value = body.get(field);
  if (value === undefined && !required) return undefined;
  if (typeof value !== 'string' || value.length > limit || (required && !value)) {
    throw new AdminError(400, 'BAD_REQUEST', `The field ${field} is missing or too long.`);
  }
  return value;
}

const requiredText = (req: Request, field: string): string => bodyText(req, field, 2048) as string;

function changes(service: HostedAdminService): Record<string, Change> {
  return {
    suspend: (req, id, session) => {
      const reason = bodyText(req, 'reason', 200, false);
      service.suspend(session.userId, id, reason || undefined);
    },
    restore: (_req, id, session) => {
      service.restore(session.userId, id);
    },
    'sign-out': (_req, id, session) => {
      service.signOut(session.userId, id);
    },
    'revoke-app': (req, id, session) => {
      service.revokeClient(session.userId, id, requiredText(req, 'clientId'));
    },
    'remove-editor': (req, id, session) => {
      const deviceId = bodyText(req, 'deviceId', 2048, false);
      const editor = deviceId ? { deviceId } : { sessionId: requiredText(req, 'sessionId') };
      service.removeEditor(session.userId, id, editor);
    },
    delete: async (req, id, session) => {
      if (Date.now() - session.createdAt > DELETE_SESSION_MAX_AGE_MS) {
        throw new AdminError(403, 'FRESH_SIGN_IN_REQUIRED', 'Sign in again, then delete.');
      }
      await service.deleteAccount(session.userId, id, requiredText(req, 'email'));
    },
  };
}

function answerError(res: Response, error: unknown, next: (error: unknown) => void): void {
  if (!(error instanceof AdminError)) {
    next(error);
    return;
  }
  res.status(error.status).json({ code: error.code, message: error.message });
}

function positivePage(raw: unknown): number {
  const page = Number(raw);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

function linkedEditors(gateway: RemoteGateway, userId: string) {
  // Explicit fields: the open design and its names never reach the admin.
  return gateway.listPairedExtensions({ userId, scopes: [] }).map((editor) => ({
    sessionId: editor.sessionId,
    deviceId: editor.deviceId,
    extensionVersion: editor.extensionVersion,
    connected: editor.connected,
    lastSeenAt: editor.lastSeenAt.toISOString(),
  }));
}

/** Owner-only account routes. Everyone else falls through as if they were not mounted. */
export function mountHostedAdmin(
  app: Express,
  auth: HostedAuth,
  gateway: RemoteGateway,
  admin: HostedAdminConfig,
): void {
  const directory = new HostedAdminDirectory(admin);
  const service = new HostedAdminService(admin, auth, gateway);
  const adminOnly =
    (answer: Answer): RequestHandler =>
    (req, res, next) => {
      void (async () => {
        const session = await auth.getSessionInfo(sessionHeaders(req));
        if (!session || !isAdminSession(session, admin.accounts, admin.adminEmails)) {
          next();
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        await answer(req, res, session);
      })().catch((error: unknown) => {
        answerError(res, error, next);
      });
    };

  app.get(
    '/cloud/api/admin/overview',
    adminOnly((_req, res) => {
      res.json({ totals: directory.totals(), actions: service.recentActions() });
    }),
  );
  app.get(
    '/cloud/api/admin/accounts',
    adminOnly((req, res) => {
      const raw = req.query['search'];
      const search = typeof raw === 'string' ? raw.trim().slice(0, 200) : '';
      res.json(directory.list(search, positivePage(req.query['page'])));
    }),
  );
  app.get(
    '/cloud/api/admin/accounts/:id',
    adminOnly((req, res) => {
      const id = String(req.params['id']);
      const account = directory.detail(id);
      if (!account) {
        res.status(404).json({ code: 'NOT_FOUND', message: 'This account does not exist.' });
        return;
      }
      res.json({
        ...account,
        protected: admin.adminEmails.has(account.email.toLowerCase()),
        editors: linkedEditors(gateway, id),
      });
    }),
  );
  for (const [name, change] of Object.entries(changes(service))) {
    app.post(
      `/cloud/api/admin/accounts/:id/${name}`,
      adminOnly(async (req, res, session) => {
        if (req.get('origin') !== auth.origin) {
          res
            .status(403)
            .json({ code: 'ORIGIN_MISMATCH', message: 'This action must originate from Cloud.' });
          return;
        }
        await change(req, String(req.params['id']), session);
        res.status(204).end();
      }),
    );
  }
}
