/**
 * Explicit remembered-device key for official Hosted Cloud. The private
 * signing key is profile-scoped, NOT hardware-backed. Each authentication
 * signs a fresh socket challenge; no persistent bearer is issued for it.
 * Legacy v1 bearer records retain their original, bounded consent.
 */
export const HOSTED_DEVICE_TRUST_KEY = 'easyedaMcpProHostedDeviceTrustV1';
export const HOSTED_DEVICE_TRUST_MAX_AGE_MS = 23 * 60 * 60 * 1000;

export interface HostedDeviceTrustStorage {
  getExtensionUserConfig(key: string): unknown;
  setExtensionUserConfig(key: string, value: unknown): Promise<boolean>;
  deleteExtensionUserConfig?(key: string): Promise<boolean>;
}

interface StoredHostedDeviceTrust {
  version: 1;
  credential: string;
  expiresAt: number;
}

export interface HostedDeviceKey {
  version: 2;
  privateKey: JsonWebKey;
  publicKey: string;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validDeviceKey(value: unknown): value is HostedDeviceKey {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<HostedDeviceKey>;
  const key = item.privateKey;
  return (
    item.version === 2 &&
    typeof item.publicKey === 'string' &&
    /^04[a-f0-9]{128}$/.test(item.publicKey) &&
    Boolean(
      key &&
      key.kty === 'EC' &&
      key.crv === 'P-256' &&
      [key.x, key.y, key.d].every(
        (part) => typeof part === 'string' && /^[A-Za-z0-9_-]{43}$/.test(part),
      ),
    )
  );
}

// EasyEDA's extension sandbox can omit Web Crypto despite the DOM typings.
function nativeSubtleCrypto(): SubtleCrypto | undefined {
  return (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
}

export async function createHostedDeviceKey(): Promise<HostedDeviceKey | undefined> {
  const subtle = nativeSubtleCrypto();
  if (!subtle) return undefined;
  return generateDeviceKey(subtle).catch(() => undefined);
}

async function generateDeviceKey(subtle: SubtleCrypto): Promise<HostedDeviceKey | undefined> {
  const keys = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const privateKey = await subtle.exportKey('jwk', keys.privateKey);
  const publicKey = hex(new Uint8Array(await subtle.exportKey('raw', keys.publicKey)));
  const record: HostedDeviceKey = { version: 2, privateKey, publicKey };
  return validDeviceKey(record) ? record : undefined;
}

export async function signHostedDeviceChallenge(
  key: HostedDeviceKey,
  challenge: string,
): Promise<string | undefined> {
  if (!validDeviceKey(key) || !/^[a-f0-9]{64}$/.test(challenge)) return undefined;
  try {
    const subtle = nativeSubtleCrypto();
    if (!subtle) return undefined;
    const privateKey = await subtle.importKey(
      'jwk',
      key.privateKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign'],
    );
    const data = new TextEncoder().encode(
      'easyeda-hosted-device-v1:' + challenge + ':' + key.publicKey,
    );
    const signature = hex(
      new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data)),
    );
    return /^[a-f0-9]{128}$/.test(signature) ? signature : undefined;
  } catch {
    return undefined;
  }
}

const CREDENTIAL_PATTERN = /^ers_[a-f0-9]{64}$/;

function validRecord(value: unknown, now: number): value is StoredHostedDeviceTrust {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Partial<StoredHostedDeviceTrust>;
  return (
    item.version === 1 &&
    typeof item.credential === 'string' &&
    CREDENTIAL_PATTERN.test(item.credential) &&
    typeof item.expiresAt === 'number' &&
    Number.isSafeInteger(item.expiresAt) &&
    item.expiresAt > now &&
    item.expiresAt <= now + HOSTED_DEVICE_TRUST_MAX_AGE_MS
  );
}

export class HostedDeviceTrust {
  private operation: Promise<void> = Promise.resolve();

  constructor(
    private readonly getStorage: () => HostedDeviceTrustStorage | undefined,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Read only on extension activation, before opening a Cloud session.
   * Malformed / expired values never become authentication material.
   */
  read(): string | undefined {
    try {
      const data = this.getStorage()?.getExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY);
      if (validRecord(data, this.now())) return data.credential;
      if (validDeviceKey(data)) return undefined;
      if (data !== undefined) void this.forget();
    } catch {
      // Native storage failures are not authorization; Local mode remains available.
    }
    return undefined;
  }

  readKey(): HostedDeviceKey | undefined {
    try {
      const data = this.getStorage()?.getExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY);
      return validDeviceKey(data) ? data : undefined;
    } catch {
      return undefined;
    }
  }

  /** Only after a successful key-bound pairing with explicit owner opt-in. */
  rememberKey(key: HostedDeviceKey): Promise<boolean> {
    if (!validDeviceKey(key)) return Promise.resolve(false);
    return this.enqueue(async () => {
      const storage = this.getStorage();
      if (!storage?.setExtensionUserConfig) return false;
      if ((await storage.setExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY, key)) !== true)
        return false;
      const saved = storage.getExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY);
      return (
        validDeviceKey(saved) &&
        saved.publicKey === key.publicKey &&
        saved.privateKey.d === key.privateKey.d
      );
    });
  }

  /**
   * Serialized with forget() so a delayed persistence reply cannot resurrect
   * a device the user disconnected. Never log the bearer or storage payload.
   */
  remember(credential: string, freshOwnerConsent = false): Promise<boolean> {
    if (!CREDENTIAL_PATTERN.test(credential)) return Promise.resolve(false);
    return this.enqueue(async () => {
      const storage = this.getStorage();
      if (!storage?.setExtensionUserConfig) return false;
      const now = this.now();
      // Server token rotation is not permission to extend the native 23-hour
      // remember decision. Only a fresh, explicit owner choice restarts the clock.
      const current = storage.getExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY);
      if (!freshOwnerConsent && !validRecord(current, now)) return false;
      const record: StoredHostedDeviceTrust = {
        version: 1,
        credential,
        expiresAt: freshOwnerConsent
          ? now + HOSTED_DEVICE_TRUST_MAX_AGE_MS
          : (current as StoredHostedDeviceTrust).expiresAt,
      };
      return (await storage.setExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY, record)) === true;
    });
  }

  forget(): Promise<boolean> {
    return this.enqueue(async () => {
      const storage = this.getStorage();
      return storage ? this.removeStoredTrust(storage) : false;
    });
  }

  /**
   * Serialize a new explicit connection with any pending trust save/rotation.
   * Absence of native storage permits session-only use; an unreadable or
   * uncleared existing record does not permit a silent account/mode switch.
   */
  clearForNewConnection(): Promise<boolean> {
    return this.enqueue(async () => {
      const storage = this.getStorage();
      if (!storage) return true;
      const current = storage.getExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY);
      if (current === undefined || current === null) return true;
      return this.removeStoredTrust(storage);
    });
  }

  private async removeStoredTrust(storage: HostedDeviceTrustStorage): Promise<boolean> {
    const isCleared = (): boolean => {
      const value = storage.getExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY);
      return value === undefined || value === null;
    };
    if (typeof storage.deleteExtensionUserConfig === 'function') {
      try {
        if (
          (await storage.deleteExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY)) === true &&
          isCleared()
        )
          return true;
      } catch {
        // Some EasyEDA runtimes expose delete but reject its invocation.
      }
    }
    // Set an invalid sentinel if this build lacks a working native delete.
    return typeof storage.setExtensionUserConfig === 'function'
      ? (await storage.setExtensionUserConfig(HOSTED_DEVICE_TRUST_KEY, null)) === true &&
          isCleared()
      : false;
  }

  private enqueue(action: () => Promise<boolean>): Promise<boolean> {
    const result = this.operation.then(action).then(
      (succeeded) => succeeded === true,
      () => false, // fail closed without secret-bearing log events
    );
    this.operation = result.then(() => undefined);
    return result;
  }

  /** Allow tests to verify asynchronous EasyEDA native storage writes. */
  async settled(): Promise<void> {
    await this.operation;
  }
}
