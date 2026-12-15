import { describe, expect, it, vi } from 'vitest';
import {
  HOSTED_DEVICE_TRUST_KEY,
  HOSTED_DEVICE_TRUST_MAX_AGE_MS,
  HostedDeviceTrust,
  createHostedDeviceKey,
  signHostedDeviceChallenge,
} from '../src/hosted-device-trust.js';

const TOKEN = 'ers_' + 'a'.repeat(64);

function makeStorage() {
  const records = new Map<string, unknown>();
  const storage = {
    getExtensionUserConfig: vi.fn((key: string) => records.get(key)),
    setExtensionUserConfig: vi.fn(async (key: string, value: unknown) => {
      records.set(key, value);
      return true;
    }),
    deleteExtensionUserConfig: vi.fn(async (key: string) => {
      records.delete(key);
      return true;
    }),
  };
  return { records, storage };
}

describe('explicit trusted Hosted Cloud device recovery', () => {
  it('fails closed if Web Crypto is unavailable or rejects a native signing operation', async () => {
    const key = await createHostedDeviceKey();
    expect(key).toBeDefined();
    try {
      vi.stubGlobal('crypto', undefined);
      expect(await createHostedDeviceKey()).toBeUndefined();
      expect(await signHostedDeviceChallenge(key!, 'a'.repeat(64))).toBeUndefined();
      vi.stubGlobal('crypto', {
        subtle: {
          generateKey: vi.fn().mockRejectedValue(Error('fixture crypto unavailable')),
          importKey: vi.fn().mockRejectedValue(Error('fixture import failed')),
        },
      });
      expect(await createHostedDeviceKey()).toBeUndefined();
      expect(await signHostedDeviceChallenge(key!, 'a'.repeat(64))).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rejects malformed keys and native storage failures without accepting a false save acknowledgement', async () => {
    const key = (await createHostedDeviceKey())!;
    const invalid = { ...key, publicKey: 'bad' };
    const { records, storage } = makeStorage();
    const trust = new HostedDeviceTrust(() => storage);
    expect(await trust.rememberKey(invalid)).toBe(false);
    expect(await signHostedDeviceChallenge(invalid, 'a'.repeat(64))).toBeUndefined();
    expect(await new HostedDeviceTrust(() => undefined).rememberKey(key)).toBe(false);
    storage.setExtensionUserConfig.mockResolvedValueOnce(false);
    expect(await trust.rememberKey(key)).toBe(false);
    storage.setExtensionUserConfig.mockResolvedValueOnce(true);
    expect(await trust.rememberKey(key)).toBe(false);
    records.set(HOSTED_DEVICE_TRUST_KEY, {
      ...key,
      privateKey: { ...key.privateKey, d: 'invalid' },
    });
    expect(trust.readKey()).toBeUndefined();
    storage.getExtensionUserConfig.mockImplementationOnce(() => {
      throw Error('fixture storage unavailable');
    });
    expect(trust.readKey()).toBeUndefined();
  });

  it('retains explicitly remembered signing keys without an elapsed-time deadline', async () => {
    const { records, storage } = makeStorage();
    let now = 1_000_000;
    const store = new HostedDeviceTrust(
      () => storage,
      () => now,
    );
    const key = await createHostedDeviceKey();
    expect(key?.publicKey).toMatch(/^04[a-f0-9]{128}$/);
    expect(await store.rememberKey(key!)).toBe(true);
    now += 45 * 24 * 60 * 60_000;
    const restarted = new HostedDeviceTrust(
      () => storage,
      () => now,
    );
    expect(restarted.readKey()).toEqual(key);
    expect(restarted.read()).toBeUndefined();
    expect(records.get(HOSTED_DEVICE_TRUST_KEY)).not.toHaveProperty('expiresAt');
    const signature = await signHostedDeviceChallenge(restarted.readKey()!, 'a'.repeat(64));
    expect(signature).toMatch(/^[a-f0-9]{128}$/);
    expect(await signHostedDeviceChallenge(restarted.readKey()!, 'b'.repeat(64))).not.toBe(
      signature,
    );
    expect(await signHostedDeviceChallenge(restarted.readKey()!, 'bad')).toBeUndefined();
    expect(await restarted.forget()).toBe(true);
    expect(restarted.readKey()).toBeUndefined();
  });

  it('retains one valid 23-hour, revocable credential across extension instances', async () => {
    const { records, storage } = makeStorage();
    const first = new HostedDeviceTrust(
      () => storage,
      () => 1_000_000,
    );
    expect(first.read()).toBeUndefined(); // No opt-in, no connection.
    expect(await first.remember(TOKEN, true)).toBe(true);
    const saved = records.get(HOSTED_DEVICE_TRUST_KEY);
    expect(saved).toMatchObject({
      version: 1,
      credential: TOKEN,
      expiresAt: 1_000_000 + HOSTED_DEVICE_TRUST_MAX_AGE_MS,
    });
    const restarted = new HostedDeviceTrust(
      () => storage,
      () => 1_000_002,
    );
    expect(restarted.read()).toBe(TOKEN);
    expect(await restarted.forget()).toBe(true);
    expect(records.has(HOSTED_DEVICE_TRUST_KEY)).toBe(false);
    expect(restarted.read()).toBeUndefined();
  });

  it('rejects malformed, expired and excessively long records before any network call', async () => {
    const { records, storage } = makeStorage();
    const now = 700_000_000;
    for (const invalid of [
      { version: 1, credential: 'EDA-AAAABBBB', expiresAt: now + 100 },
      { version: 1, credential: TOKEN, expiresAt: now - 1 },
      { version: 1, credential: TOKEN, expiresAt: now + HOSTED_DEVICE_TRUST_MAX_AGE_MS + 1 },
      { version: 2, credential: TOKEN, expiresAt: now + 100 },
      { version: 1, credential: TOKEN, expiresAt: Number.NaN },
      TOKEN,
    ]) {
      records.set(HOSTED_DEVICE_TRUST_KEY, invalid);
      const store = new HostedDeviceTrust(
        () => storage,
        () => now,
      );
      expect(store.read()).toBeUndefined();
      await store.settled();
      expect(records.has(HOSTED_DEVICE_TRUST_KEY)).toBe(false);
    }
  });

  it('rotates credentials without extending the original explicit 23-hour deadline', async () => {
    const { records, storage } = makeStorage();
    let now = 1_000_000;
    const trusted = new HostedDeviceTrust(
      () => storage,
      () => now,
    );
    expect(await trusted.remember(TOKEN, true)).toBe(true);
    const deadline = (records.get(HOSTED_DEVICE_TRUST_KEY) as { expiresAt: number }).expiresAt;
    now += 12 * 60 * 60 * 1000;
    expect(await trusted.remember('ers_' + 'b'.repeat(64), false)).toBe(true);
    expect(records.get(HOSTED_DEVICE_TRUST_KEY)).toMatchObject({
      credential: 'ers_' + 'b'.repeat(64),
      expiresAt: deadline,
    });
    now = deadline;
    expect(await trusted.remember('ers_' + 'c'.repeat(64), false)).toBe(false);
    expect(trusted.read()).toBeUndefined();
    await trusted.settled();
    expect(records.has(HOSTED_DEVICE_TRUST_KEY)).toBe(false);
    // Only another explicit user trust decision may start a new window.
    expect(await trusted.remember('ers_' + 'd'.repeat(64), true)).toBe(true);
    expect(records.get(HOSTED_DEVICE_TRUST_KEY)).toMatchObject({
      credential: 'ers_' + 'd'.repeat(64),
      expiresAt: now + HOSTED_DEVICE_TRUST_MAX_AGE_MS,
    });
  });

  it('never persists a one-time pairing code or malformed bearer', async () => {
    const { storage } = makeStorage();
    const trusted = new HostedDeviceTrust(() => storage);
    expect(await trusted.remember('EDA-12345678')).toBe(false);
    expect(await trusted.remember('ers_' + 'Z'.repeat(64))).toBe(false);
    expect(storage.setExtensionUserConfig).not.toHaveBeenCalled();
  });

  it('falls back to an invalid sentinel if the native delete API is unavailable', async () => {
    const { records, storage } = makeStorage();
    const limited = {
      getExtensionUserConfig: storage.getExtensionUserConfig,
      setExtensionUserConfig: storage.setExtensionUserConfig,
    };
    const trusted = new HostedDeviceTrust(() => limited);
    expect(await trusted.remember(TOKEN, true)).toBe(true);
    expect(await trusted.forget()).toBe(true);
    expect(records.get(HOSTED_DEVICE_TRUST_KEY)).toBeNull();
    expect(trusted.read()).toBeUndefined();
  });

  it('retries clearing with invalid sentinel when native deletion rejects', async () => {
    const { records, storage } = makeStorage();
    storage.deleteExtensionUserConfig.mockRejectedValueOnce(Error('native unavailable'));
    const trusted = new HostedDeviceTrust(() => storage);
    expect(await trusted.remember(TOKEN, true)).toBe(true);
    expect(await trusted.forget()).toBe(true);
    expect(records.get(HOSTED_DEVICE_TRUST_KEY)).toBeNull();
  });

  it('reports unusable storage without treating it as trusted authorization', async () => {
    const trusted = new HostedDeviceTrust(() => undefined);
    expect(trusted.read()).toBeUndefined();
    expect(await trusted.remember(TOKEN, true)).toBe(false);
    expect(await trusted.forget()).toBe(false);
  });

  it('does not accept a native clear acknowledgement when the old credential is still readable', async () => {
    const { records, storage } = makeStorage();
    const trust = new HostedDeviceTrust(() => storage);
    expect(await trust.remember(TOKEN, true)).toBe(true);
    storage.deleteExtensionUserConfig.mockResolvedValue(true);
    storage.setExtensionUserConfig.mockResolvedValue(true);
    expect(await trust.clearForNewConnection()).toBe(false);
    expect(records.get(HOSTED_DEVICE_TRUST_KEY)).toMatchObject({ credential: TOKEN });
  });

  it('allows session-only connection without native storage, but rejects an unreadable record', async () => {
    const { storage } = makeStorage();
    expect(await new HostedDeviceTrust(() => undefined).clearForNewConnection()).toBe(true);
    storage.getExtensionUserConfig.mockImplementation(() => {
      throw new Error('native storage unavailable');
    });
    expect(await new HostedDeviceTrust(() => storage).clearForNewConnection()).toBe(false);
  });

  it('serializes delayed save and subsequent disconnect so old credentials cannot reappear', async () => {
    const { records, storage } = makeStorage();
    let releaseSave: (() => void) | undefined;
    storage.setExtensionUserConfig.mockImplementationOnce(async (key, value) => {
      await new Promise<void>((resolve) => {
        releaseSave = resolve;
      });
      records.set(key, value);
      return true;
    });
    const trusted = new HostedDeviceTrust(() => storage);
    const save = trusted.remember(TOKEN, true);
    const forget = trusted.forget();
    await Promise.resolve();
    releaseSave?.();
    expect(await save).toBe(true);
    expect(await forget).toBe(true);
    expect(records.has(HOSTED_DEVICE_TRUST_KEY)).toBe(false);
  });
});
