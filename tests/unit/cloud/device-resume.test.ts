import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { HostedDeviceResumeStore } from '../../../src/cloud/device-resume.js';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function openStore(now: () => number) {
  const dir = mkdtempSync(join(tmpdir(), 'easyeda-device-resume-'));
  tempDirs.push(dir);
  const path = join(dir, 'hosted.sqlite');
  const db = new DatabaseSync(path);
  return { db, path, store: new HostedDeviceResumeStore(db, now) };
}

describe('HostedDeviceResumeStore', () => {
  it('rotates single-use credentials across database reopen without revealing secrets in the owner UI', () => {
    const clock = { value: Date.parse('2026-11-16T09:00:00.000Z') };
    const one = openStore(() => clock.value);
    const token = one.store.issue('owner-one', 'sess_original', '1.15.6');
    expect(token).toMatch(/^ers_[a-f0-9]{64}$/);
    expect(JSON.stringify(one.store.list('owner-one'))).not.toContain(token);
    one.db.close();

    const reopenedDb = new DatabaseSync(one.path);
    const two = new HostedDeviceResumeStore(reopenedDb, () => clock.value);
    expect(two.list('owner-one')).toMatchObject([{ sessionId: 'sess_original', connected: false }]);
    expect(two.list('other-owner')).toEqual([]);
    expect(two.revoke('other-owner', 'sess_original')).toBe(false);

    const renewed = two.redeem(token, 'sess_after_restart', '1.15.6');
    expect(renewed?.userId).toBe('owner-one');
    expect(renewed?.credential).toMatch(/^ers_[a-f0-9]{64}$/);
    expect(renewed?.credential).not.toBe(token);
    expect(two.redeem(token, 'sess_replay', '1.15.6')).toBeUndefined();
    expect(two.list('owner-one')).toMatchObject([{ sessionId: 'sess_after_restart' }]);

    expect(two.revoke('owner-one', 'sess_after_restart')).toBe(true);
    expect(two.list('owner-one')).toEqual([]);
    expect(two.redeem(renewed!.credential, 'sess_after_revocation', '1.15.6')).toBeUndefined();
    reopenedDb.close();
  });

  it('refuses a blocked owner without losing or changing the association', () => {
    let blocked = false;
    const db = new DatabaseSync(':memory:');
    try {
      const store = new HostedDeviceResumeStore(db, Date.now, () => blocked);
      store.issue('u', 'sess_key', '1.30.3', 'key-1');
      const token = store.issue('u', 'sess_token', '1.30.3');
      blocked = true;
      expect(() => store.redeemKey('key-1', 'sess_next', '1.30.3')).toThrow('not available');
      expect(() => store.redeem(token, 'sess_next', '1.30.3')).toThrow('not available');
      expect(() => store.issue('u', 'sess_new', '1.30.3', 'key-2')).toThrow('not available');
      expect(
        store
          .list('u')
          .map((device) => device.sessionId)
          .sort(),
      ).toEqual(['sess_key', 'sess_token']);
      blocked = false;
      expect(store.redeemKey('key-1', 'sess_next', '1.30.3')).toEqual({
        userId: 'u',
        previousSessionId: 'sess_key',
      });
      expect(store.redeem(token, 'sess_after', '1.30.3')).toMatchObject({ userId: 'u' });
    } finally {
      db.close();
    }
  });

  it('allows revocation of an offline device before it reconnects after restart', () => {
    const clock = { value: Date.parse('2026-11-16T09:00:00.000Z') };
    const initial = openStore(() => clock.value);
    const credential = initial.store.issue('owner-a', 'sess_old', '1.15.6');
    initial.db.close();
    const reopenedDb = new DatabaseSync(initial.path);
    const reopened = new HostedDeviceResumeStore(reopenedDb, () => clock.value);
    expect(reopened.list('owner-a')).toHaveLength(1);
    expect(reopened.revoke('owner-b', 'sess_old')).toBe(false);
    expect(reopened.revoke('owner-a', 'sess_old')).toBe(true);
    expect(reopened.redeem(credential, 'sess_replay', '1.15.6')).toBeUndefined();
    expect(reopened.list('owner-a')).toEqual([]);
    reopenedDb.close();
  });

  it('revokes an owner device by its unchanged identity after session rotation and restart', () => {
    const clock = { value: Date.parse('2026-11-16T09:00:00.000Z') };
    const { db, path, store } = openStore(() => clock.value);
    const token = store.issue('owner-a', 'sess_original', '1.15.6');
    const deviceId = store.list('owner-a')[0]?.deviceId;
    expect(deviceId).toMatch(/^[0-9a-f-]{36}$/);
    const second = store.issue('owner-a', 'sess_other', '1.15.6');
    db.close();
    const reopenedDb = new DatabaseSync(path);
    try {
      const reopened = new HostedDeviceResumeStore(reopenedDb, () => clock.value);
      const resumed = reopened.redeem(token, 'sess_reconnected', '1.15.6')!;
      expect(reopened.list('owner-a')).toContainEqual(
        expect.objectContaining({
          deviceId,
          sessionId: 'sess_reconnected',
        }),
      );
      expect(reopened.revokeDevice('owner-b', deviceId!)).toBeUndefined();
      expect(reopened.revokeDevice('owner-a', deviceId!)).toBe('sess_reconnected');
      expect(reopened.revokeDevice('owner-a', deviceId!)).toBeUndefined();
      expect(reopened.redeem(resumed.credential, 'sess_denied', '1.15.6')).toBeUndefined();
      expect(reopened.redeem(second, 'sess_other_reconnected', '1.15.6')).toBeDefined();
      expect(reopened.list('owner-a')).toHaveLength(1);
    } finally {
      reopenedDb.close();
    }
  });

  it('keeps selection on the rotated device and invalidates grants on replacement or revocation', () => {
    const { db, store } = openStore(Date.now);
    try {
      const design = { projectId: 'project-a', documentId: 'document-a' };
      const grant = {
        ...design,
        clientId: 'client-a',
        consentEpoch: 'epoch-a',
        riskLevel: 'write' as const,
      };
      const token = store.issue('owner-a', 'session-a', 'fixture');
      store.issue('owner-a', 'session-b', 'fixture');
      expect(store.selectDesign('owner-b', 'session-a', design)).toBe(false);
      expect(store.allowRoutineConsent('owner-a', 'session-a', grant)).toBe(false);
      expect(store.selectDesign('owner-a', 'session-a', design)).toBe(true);
      expect(store.allowRoutineConsent('owner-a', 'session-a', grant)).toBe(true);
      expect(store.hasRoutineConsent('owner-a', 'session-b', grant)).toBe(false);
      expect(store.redeem(token, 'session-a-rotated', 'fixture')).toBeDefined();
      store.clearSelectedDesign('owner-a', 'session-a');
      expect(store.hasRoutineConsent('owner-a', 'session-a-rotated', grant)).toBe(true);
      expect(
        store.hasRoutineConsent('owner-a', 'session-a-rotated', {
          ...grant,
          consentEpoch: 'epoch-b',
        }),
      ).toBe(false);
      expect(store.selectDesign('owner-a', 'session-b', design)).toBe(true);
      expect(store.hasRoutineConsent('owner-a', 'session-a-rotated', grant)).toBe(false);
      expect(store.hasRoutineConsent('owner-a', 'session-b', grant)).toBe(false);
      expect(store.allowRoutineConsent('owner-a', 'session-b', grant)).toBe(true);
      expect(store.revoke('owner-a', 'session-b')).toBe(true);
      expect(store.getSelectedDesign('owner-a', 'session-b')).toBeUndefined();
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedRoutineConsent"').get()?.count).toBe(
        0,
      );
    } finally {
      db.close();
    }
  });

  it('invalidates an unfinished native dispatch during rotation, but keeps completed consent', () => {
    const { db, store } = openStore(Date.now);
    try {
      const design = { projectId: 'p', documentId: 'd' };
      const grant = {
        ...design,
        clientId: 'client',
        consentEpoch: 'epoch',
        riskLevel: 'write' as const,
      };
      const token = store.issue('owner', 's1', 'fixture');
      expect(store.selectDesign('owner', 's1', design)).toBe(true);
      expect(store.allowRoutineConsent('owner', 's1', grant)).toBe(true);
      expect(store.markPendingMutation('owner', 's1', 'req-1')).toBe(true);
      expect(store.markPendingMutation('owner', 's1', 'req-2')).toBe(false);
      store.completePendingMutation('other', 's1', 'req-1');
      store.completePendingMutation('owner', 's1', 'wrong');
      expect(store.markPendingMutation('owner', 's1', 'req-2')).toBe(false);
      store.completePendingMutation('owner', 's1', 'req-1');
      const rotated = store.redeem(token, 's2', 'fixture')!;
      expect(store.hasRoutineConsent('owner', 's2', grant)).toBe(true);
      expect(store.markPendingMutation('owner', 's2', 'req-2')).toBe(true);
      expect(store.selectDesign('owner', 's2', design)).toBe(true);
      expect(store.markPendingMutation('owner', 's2', 'req-3')).toBe(false);
      expect(store.redeem(rotated.credential, 's3', 'fixture')).toBeDefined();
      expect(store.getSelectedDesign('owner', 's3')).toBeUndefined();
      expect(store.hasRoutineConsent('owner', 's3', grant)).toBe(false);
      expect(db.prepare('SELECT COUNT(*) AS count FROM "hostedPendingMutation"').get()?.count).toBe(
        0,
      );
    } finally {
      db.close();
    }
  });

  it('follows only an authorized association, revokes native grants and rejects an unresolved mutation', () => {
    const { db, path, store } = openStore(Date.now);
    const a = { projectId: 'project-a', documentId: 'page-a' };
    const b = { projectId: 'project-b', documentId: 'page-b' };
    const grant = { ...a, clientId: 'client', consentEpoch: 'epoch', riskLevel: 'write' as const };
    const token = store.issue('owner', 'session-a', 'fixture');
    store.issue('owner', 'session-b', 'fixture');
    expect(store.selectDesign('owner', 'session-a', a)).toBe(true);
    expect(store.advanceFollowedDesign('owner', 'session-a', b)).toBe(false);
    expect(store.selectDesign('owner', 'session-a', { ...a, followActive: true })).toBe(true);
    expect(store.allowRoutineConsent('owner', 'session-a', grant)).toBe(true);
    expect(store.advanceFollowedDesign('outsider', 'session-a', b)).toBe(false);
    expect(store.advanceFollowedDesign('owner', 'session-b', b)).toBe(false);
    expect(store.advanceFollowedDesign('owner', 'session-a', b)).toBe(true);
    expect(store.getSelectedDesign('owner', 'session-a')).toEqual({ ...b, followActive: true });
    expect(store.hasRoutineConsent('owner', 'session-a', grant)).toBe(false);
    expect(store.hasRoutineConsent('owner', 'session-a', { ...grant, ...b })).toBe(false);
    db.close();
    const reopened = new DatabaseSync(path);
    try {
      const persisted = new HostedDeviceResumeStore(reopened);
      expect(persisted.redeem(token, 'rotated', 'fixture')).toBeDefined();
      expect(persisted.getSelectedDesign('owner', 'rotated')).toEqual({ ...b, followActive: true });
      expect(persisted.markPendingMutation('owner', 'rotated', 'pending')).toBe(true);
      expect(persisted.advanceFollowedDesign('owner', 'rotated', a)).toBe(false);
      expect(persisted.getSelectedDesign('owner', 'rotated')).toEqual({ ...b, followActive: true });
      expect(persisted.revoke('owner', 'rotated')).toBe(true);
      expect(persisted.advanceFollowedDesign('owner', 'rotated', a)).toBe(false);
    } finally {
      reopened.close();
    }
  });

  it('expires the association and rejects malformed credentials', () => {
    const clock = { value: Date.parse('2026-11-16T09:00:00.000Z') };
    const { db, store } = openStore(() => clock.value);
    const token = store.issue('owner-one', 'sess_one', '1.15.6');
    expect(store.redeem('ers_insecure', 'sess_invalid', '1.15.6')).toBeUndefined();
    clock.value += 24 * 60 * 60 * 1000 + 1;
    expect(store.redeem(token, 'sess_expired', '1.15.6')).toBeUndefined();
    expect(store.list('owner-one')).toEqual([]);
    db.close();
  });
});
