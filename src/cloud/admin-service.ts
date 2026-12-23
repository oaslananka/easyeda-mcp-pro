import { createHmac } from 'node:crypto';
import type { RemoteGateway } from '../remote/gateway.js';
import type { HostedAdminConfig } from './admin-access.js';
import type { HostedAuth } from './hosted-auth.js';

export type AdminAction =
  'suspend' | 'restore' | 'sign-out' | 'revoke-app' | 'remove-editor' | 'delete';

export interface AdminActionEntry {
  at: number;
  action: AdminAction;
  actorId: string;
  /** First 12 characters of the account hash: names no one after deletion. */
  target: string;
  reason: string | null;
}

export class AdminError extends Error {
  constructor(
    readonly status: 400 | 403 | 404,
    readonly code:
      | 'BAD_REQUEST'
      | 'NOT_FOUND'
      | 'ADMIN_TARGET'
      | 'CONFIRMATION_MISMATCH'
      | 'FRESH_SIGN_IN_REQUIRED',
    message: string,
  ) {
    super(message);
  }
}

/** Every change an admin can make. Each is logged only after it succeeded. */
export class HostedAdminService {
  constructor(
    private readonly admin: HostedAdminConfig,
    private readonly auth: HostedAuth,
    private readonly gateway: RemoteGateway,
  ) {}

  suspend(actorId: string, targetId: string, reason?: string): void {
    this.target(actorId, targetId);
    this.admin.accounts.suspend(targetId, reason);
    this.gateway.disconnectOwner(targetId);
    this.record(actorId, 'suspend', targetId, reason);
  }

  restore(actorId: string, targetId: string): void {
    this.target(actorId, targetId);
    this.admin.accounts.restore(targetId);
    this.record(actorId, 'restore', targetId);
  }

  signOut(actorId: string, targetId: string): void {
    this.target(actorId, targetId);
    this.admin.accounts.signOutEverywhere(targetId);
    this.record(actorId, 'sign-out', targetId);
  }

  revokeClient(actorId: string, targetId: string, clientId: string): void {
    this.target(actorId, targetId);
    if (!this.admin.accounts.revokeClient(targetId, clientId)) {
      throw new AdminError(404, 'NOT_FOUND', 'This app has no access to the account.');
    }
    this.record(actorId, 'revoke-app', targetId);
  }

  /** The device id survives reconnects; a session id identifies only editors without one. */
  removeEditor(
    actorId: string,
    targetId: string,
    editor: { deviceId?: string; sessionId?: string },
  ): void {
    this.target(actorId, targetId);
    const owner = { userId: targetId, scopes: [] };
    const removed = editor.deviceId
      ? this.gateway.revokeHostedDevice(owner, editor.deviceId)
      : this.gateway.revokePairedExtension(owner, editor.sessionId ?? '');
    if (!removed) {
      throw new AdminError(404, 'NOT_FOUND', 'This editor is not linked to the account.');
    }
    this.record(actorId, 'remove-editor', targetId);
  }

  async deleteAccount(actorId: string, targetId: string, confirmEmail: string): Promise<void> {
    if (confirmEmail !== this.target(actorId, targetId).email) {
      throw new AdminError(400, 'CONFIRMATION_MISMATCH', 'Type the exact email of the account.');
    }
    await this.auth.deleteAccount(targetId);
    this.record(actorId, 'delete', targetId);
  }

  recentActions(limit = 20): AdminActionEntry[] {
    return this.admin.database
      .prepare(
        'SELECT "at", "action", "actorId", substr("targetHash", 1, 12) AS "target", "reason" ' +
          'FROM "hostedAdminAction" ORDER BY "id" DESC LIMIT ?',
      )
      .all(limit) as unknown as AdminActionEntry[];
  }

  /** Loads the account and refuses the acting admin and every listed admin. */
  private target(actorId: string, targetId: string): { email: string } {
    const row = this.admin.database
      .prepare('SELECT "email" FROM "user" WHERE "id" = ?')
      .get(targetId) as { email: string } | undefined;
    if (!row) throw new AdminError(404, 'NOT_FOUND', 'This account does not exist.');
    if (targetId === actorId || this.admin.adminEmails.has(row.email.toLowerCase())) {
      throw new AdminError(403, 'ADMIN_TARGET', 'An admin account cannot be changed here.');
    }
    return row;
  }

  private record(actorId: string, action: AdminAction, targetId: string, reason?: string): void {
    const targetHash = createHmac('sha256', this.admin.hashKey).update(targetId).digest('hex');
    this.admin.database
      .prepare(
        'INSERT INTO "hostedAdminAction" ("actorId","action","targetHash","reason","at") VALUES (?,?,?,?,?)',
      )
      .run(actorId, action, targetHash, reason ?? null, Date.now());
  }
}
