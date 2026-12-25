import type { RemoteGateway } from '../remote/gateway.js';
import { forgetOwnerState } from '../tenancy/owner-state.js';

/**
 * Ends every editor association of an account that is being removed, by its
 * owner or by the admin. Throws if one cannot be revoked, so deletion stops.
 */
export function revokeHostedOwner(gateway: RemoteGateway, userId: string): void {
  const identity = { userId, scopes: [] };
  for (const session of gateway.listPairedExtensions(identity)) {
    if (!gateway.revokePairedExtension(identity, session.sessionId)) {
      throw new Error('An owned EasyEDA connection could not be revoked.');
    }
  }
  // Pending pairing codes and live sockets without an association go too.
  gateway.disconnectOwner(userId);
  // Transactions hold snapshots of this account's designs.
  forgetOwnerState(userId);
}
