/**
 * Tool state that must never cross accounts. A local server has one user and one
 * value; behind the relay one process serves many accounts, so each gets its own.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const activeOwner = new AsyncLocalStorage<string>();
const forgetters: Array<(ownerId: string) => void> = [];

export function runAsOwner<T>(ownerId: string, run: () => T): T {
  return activeOwner.run(ownerId, run);
}

export function ownerScoped<T>(create: () => T): { get(): T; reset(): T } {
  let shared = create();
  const byOwner = new Map<string, T>();
  forgetters.push((ownerId) => byOwner.delete(ownerId));
  return {
    get() {
      const ownerId = activeOwner.getStore();
      if (ownerId === undefined) return shared;
      let value = byOwner.get(ownerId);
      if (value === undefined) {
        value = create();
        byOwner.set(ownerId, value);
      }
      return value;
    },
    reset() {
      byOwner.clear();
      shared = create();
      return shared;
    },
  };
}

/** Drops everything held in memory for an erased account. */
export function forgetOwnerState(ownerId: string): void {
  for (const forget of forgetters) forget(ownerId);
}
