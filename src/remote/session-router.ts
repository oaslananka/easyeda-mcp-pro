import { randomUUID } from 'node:crypto';
import type { ActiveProject, RemoteDeploymentMode, RemoteRiskLevel } from './protocol.js';

export interface ExtensionSession {
  sessionId: string;
  connectionId: string;
  mode: Exclude<RemoteDeploymentMode, 'local'>;
  extensionVersion: string;
  userId?: string;
  activeProject?: ActiveProject;
  /** Set only when the owner generates a follow-active pairing request. */
  followOnPairing?: boolean;
  connected: boolean;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
}

export type ManagedExtensionSession = Pick<
  ExtensionSession,
  | 'sessionId'
  | 'mode'
  | 'extensionVersion'
  | 'activeProject'
  | 'connected'
  | 'lastSeenAt'
  | 'expiresAt'
> & {
  /** Stable Hosted association ID for owner revocation, never for tool routing. */
  deviceId?: string;
  rememberedDevice?: boolean;
};

interface PairingCode {
  code: string;
  userId: string;
  sessionId?: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt?: Date;
  followActive?: boolean;
}

export type SessionRouteResult =
  | { ok: true; session: ExtensionSession }
  | {
      ok: false;
      code:
        | 'SESSION_UNPAIRED'
        | 'SESSION_DISCONNECTED'
        | 'SESSION_EXPIRED'
        | 'SESSION_AMBIGUOUS'
        | 'PROJECT_INACTIVE';
      message: string;
    };

export class RemoteSessionRouter {
  private readonly sessions = new Map<string, ExtensionSession>();
  private readonly pairings = new Map<string, PairingCode>();
  private readonly pairingRequests = new Map<string, PairingCode>();

  constructor(
    private readonly now: () => Date = () => new Date(),
    private readonly makeId: () => string = () => randomUUID(),
  ) {}

  registerSession(input: {
    connectionId: string;
    mode: Exclude<RemoteDeploymentMode, 'local'>;
    extensionVersion: string;
    activeProject?: ActiveProject;
    ttlMs?: number;
  }): ExtensionSession {
    const now = this.now();
    const session: ExtensionSession = {
      sessionId: `sess_${this.makeId()}`,
      connectionId: input.connectionId,
      mode: input.mode,
      extensionVersion: input.extensionVersion,
      activeProject: input.activeProject,
      connected: true,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + (input.ttlMs ?? 2 * 60 * 60 * 1000)),
    };
    this.sessions.set(session.sessionId, session);
    return session;
  }

  createPairingCode(input: { userId: string; sessionId?: string; ttlMs?: number }): string {
    return this.issuePairingCode(input).code;
  }

  /** The tracking ID is independent of the redeemable code and grants no access. */
  createPairingRequest(userId: string, followActive = false): { code: string; requestId: string } {
    const pairing = this.issuePairingCode({ userId, followActive });
    const requestId = randomUUID();
    this.pairingRequests.set(requestId, pairing);
    return { code: pairing.code, requestId };
  }

  getPairingRequestStatus(userId: string, requestId: string): 'pending' | 'used' | 'unavailable' {
    const pairing = this.pairingRequests.get(requestId);
    if (
      !pairing ||
      pairing.userId !== userId ||
      pairing.expiresAt.getTime() <= this.now().getTime()
    )
      return 'unavailable';
    return pairing.usedAt ? 'used' : 'pending';
  }

  private issuePairingCode(input: {
    userId: string;
    sessionId?: string;
    ttlMs?: number;
    followActive?: boolean;
  }): PairingCode {
    const now = this.now();
    // Retain status only for the original lifetime of the one-time code.
    for (const [id, pairing] of this.pairingRequests) {
      if (pairing.expiresAt.getTime() <= now.getTime()) this.pairingRequests.delete(id);
    }
    for (const [code, pairing] of this.pairings) {
      if (pairing.expiresAt.getTime() <= now.getTime()) this.pairings.delete(code);
    }
    const code = `EDA-${this.makeId().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const pairing = {
      code,
      userId: input.userId,
      sessionId: input.sessionId,
      followActive: input.followActive,
      createdAt: now,
      expiresAt: new Date(now.getTime() + (input.ttlMs ?? 10 * 60 * 1000)),
    };
    this.pairings.set(code, pairing);
    return pairing;
  }

  completePairing(input: { code: string; userId: string; sessionId: string }): boolean {
    return this.completePairingInternal(input.code, input.userId, input.sessionId);
  }

  completePairingByCode(code: string, sessionId: string): boolean {
    const item = this.pairings.get(code);
    if (!item) return false;
    return this.completePairingInternal(code, item.userId, sessionId);
  }

  private completePairingInternal(code: string, userId: string, sessionId: string): boolean {
    const item = this.pairings.get(code);
    const session = this.sessions.get(sessionId);
    const now = this.now();
    if (!item || !session) return false;
    if (item.usedAt) return false;
    if (item.userId !== userId) return false;
    if (item.sessionId && item.sessionId !== sessionId) return false;
    if (item.expiresAt.getTime() <= now.getTime()) return false;
    if (!session.connected || session.expiresAt.getTime() <= now.getTime()) return false;
    if (session.userId && session.userId !== userId) return false;
    item.usedAt = now;
    session.userId = userId;
    if (item.followActive && session.mode === 'hosted') session.followOnPairing = true;
    session.lastSeenAt = now;
    return true;
  }

  /**
   * Bind a newly registered socket after the hosted store has atomically
   * redeemed a persisted owner/device credential. Never call from a relay
   * message before the store authenticates the credential.
   */
  bindResumedOwner(sessionId: string, ownerId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (
      !session ||
      session.userId ||
      !ownerId ||
      !session.connected ||
      session.expiresAt.getTime() <= this.now().getTime()
    )
      return false;
    session.userId = ownerId;
    session.lastSeenAt = this.now();
    return true;
  }

  heartbeat(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    const now = this.now();
    // A heartbeat proves socket liveness, not an extension of owner pairing.
    if (!session || !session.connected || session.expiresAt.getTime() <= now.getTime())
      return false;
    session.lastSeenAt = now;
    return true;
  }

  updateActiveProject(sessionId: string, activeProject?: ActiveProject): boolean {
    const session = this.sessions.get(sessionId);
    const now = this.now();
    if (!session || !session.connected || session.expiresAt.getTime() <= now.getTime())
      return false;
    session.activeProject = activeProject;
    session.lastSeenAt = now;
    return true;
  }

  disconnect(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.connected = false;
    session.lastSeenAt = this.now();
    return true;
  }

  resolve(input: {
    userId: string;
    riskLevel: RemoteRiskLevel;
    sessionId?: string;
  }): SessionRouteResult {
    const now = this.now();
    const candidates = [...this.sessions.values()].filter(
      (session) =>
        session.userId === input.userId &&
        (!input.sessionId || session.sessionId === input.sessionId),
    );
    if (candidates.length === 0) {
      return {
        ok: false,
        code: 'SESSION_UNPAIRED',
        message: 'No paired EasyEDA extension session.',
      };
    }
    const active = candidates.filter((session) => session.connected);
    if (active.length === 0) {
      return {
        ok: false,
        code: 'SESSION_DISCONNECTED',
        message: 'Paired EasyEDA extension is disconnected.',
      };
    }
    const unexpired = active.filter((session) => session.expiresAt.getTime() > now.getTime());
    if (unexpired.length === 0) {
      return {
        ok: false,
        code: 'SESSION_EXPIRED',
        message: 'Paired EasyEDA extension session expired.',
      };
    }
    if (!input.sessionId && unexpired.length > 1) {
      return {
        ok: false,
        code: 'SESSION_AMBIGUOUS',
        message: 'Multiple active EasyEDA sessions require explicit selection.',
      };
    }
    const session = unexpired[0];
    if (!session) {
      return {
        ok: false,
        code: 'SESSION_UNPAIRED',
        message: 'No paired EasyEDA extension session.',
      };
    }
    if (input.riskLevel !== 'read' && !session.activeProject) {
      return {
        ok: false,
        code: 'PROJECT_INACTIVE',
        message: 'No active EasyEDA project is visible.',
      };
    }
    return { ok: true, session };
  }

  listPairedSessions(userId: string): ManagedExtensionSession[] {
    return [...this.sessions.values()]
      .filter((session) => session.userId === userId)
      .map(
        ({
          sessionId,
          mode,
          extensionVersion,
          activeProject,
          connected,
          lastSeenAt,
          expiresAt,
        }) => ({
          sessionId,
          mode,
          extensionVersion,
          activeProject,
          // A socket may remain open after the immutable two-hour session TTL.
          // Never display that unroutable session as a connected device.
          connected: connected && expiresAt.getTime() > this.now().getTime(),
          lastSeenAt,
          expiresAt,
        }),
      );
  }

  ownerSessionIds(userId: string): string[] {
    return [...this.sessions.values()]
      .filter((session) => session.userId === userId)
      .map((session) => session.sessionId);
  }

  /** Voids the owner's unused pairing codes. */
  forgetPairings(userId: string): void {
    for (const map of [this.pairings, this.pairingRequests]) {
      for (const [key, pairing] of map) {
        if (pairing.userId === userId) map.delete(key);
      }
    }
  }

  forgetSession(sessionId: string): boolean {
    return this.sessions.delete(sessionId);
  }

  getSession(sessionId: string): ExtensionSession | undefined {
    return this.sessions.get(sessionId);
  }
}
