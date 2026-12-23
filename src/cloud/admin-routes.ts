import type { Express, Request, RequestHandler, Response } from 'express';
import type { RemoteGateway } from '../remote/gateway.js';
import { isAdminSession, type HostedAdminConfig } from './admin-access.js';
import { HostedAdminDirectory } from './admin-directory.js';
import { sessionHeaders, type HostedAuth } from './hosted-auth.js';

type Answer = (req: Request, res: Response) => void;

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
  const adminOnly =
    (answer: Answer): RequestHandler =>
    (req, res, next) => {
      void auth
        .getSessionInfo(sessionHeaders(req))
        .then((session) => {
          if (!session || !isAdminSession(session, admin.accounts, admin.adminEmails)) {
            next();
            return;
          }
          res.setHeader('Cache-Control', 'no-store');
          answer(req, res);
        })
        .catch(next);
    };

  app.get(
    '/cloud/api/admin/overview',
    adminOnly((_req, res) => {
      res.json({ totals: directory.totals(), actions: [] });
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
      res.json({ ...account, editors: linkedEditors(gateway, id) });
    }),
  );
}
