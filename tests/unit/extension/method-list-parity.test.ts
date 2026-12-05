import { describe, expect, it } from 'vitest';
import { EasyedaApiMethodSchema } from '../../../src/bridge/types.js';

import { METHOD_LIST } from '../../../easyeda-bridge-extension/src/method-list.mjs';

describe('extension dispatcher method registry parity', () => {
  it('matches the server EasyedaApiMethodSchema exactly', () => {
    const extensionMethods = [...METHOD_LIST];
    const serverMethods = [...EasyedaApiMethodSchema.options];

    expect(new Set(extensionMethods).size).toBe(extensionMethods.length);
    expect([...extensionMethods].sort()).toEqual([...serverMethods].sort());
  });
});
