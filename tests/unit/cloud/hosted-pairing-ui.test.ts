import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { CLOUD_JS } from '../../../src/cloud/portal-assets.js';

type ClickHandler = () => Promise<void>;

class TestElement {
  dataset: Record<string, string> = {};
  textContent = '';
  className = '';
  attributes: Record<string, string> = {};
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }
  disabled = false;
  hidden = false;
  children: TestElement[] = [];
  listeners = new Map<string, ClickHandler>();
  classList = {
    classes: new Set<string>(),
    add(name: string) {
      this.classes.add(name);
    },
    remove(name: string) {
      this.classes.delete(name);
    },
    contains(name: string) {
      return this.classes.has(name);
    },
  };

  addEventListener(name: string, handler: ClickHandler): void {
    this.listeners.set(name, handler);
  }

  appendChild(element: TestElement): void {
    this.children.push(element);
  }

  replaceChildren(...elements: TestElement[]): void {
    this.children = elements;
  }

  click(): Promise<void> {
    const handler = this.listeners.get('click');
    if (!handler) throw new Error('Missing click handler');
    return handler();
  }
}

const requestId = '8be5d73b-c182-40f1-8ad5-9e8cc6f1b5c5';
const statusUrl = '/cloud/api/extensions?pairingRequestId=' + requestId;

describe('Hosted Cloud pairing-code user experience', () => {
  it('moves keyboard focus to copy after generating a code, but restores it on failure without stealing', async () => {
    const elements = new Map<string, TestElement>();
    const get = (id: string): TestElement => {
      let element = elements.get(id);
      if (!element) {
        element = new TestElement();
        elements.set(id, element);
      }
      return element;
    };
    get('cloud-root').dataset.page = 'account';

    const body = {};
    const externalControl = {};
    let focused: unknown;
    let disabled = false;
    const generate = get('generate-pairing');
    const copy = get('copy-pairing');
    const generateFocus = vi.fn(() => {
      focused = generate;
    });
    const copyFocus = vi.fn(() => {
      focused = copy;
    });
    Object.assign(generate, { focus: generateFocus });
    Object.assign(copy, { focus: copyFocus });
    Object.defineProperty(generate, 'disabled', {
      get: () => disabled,
      set: (value: boolean) => {
        disabled = value;
        // Native browsers drop focus when a focused button becomes disabled.
        if (value && focused === generate) focused = body;
      },
    });

    let nextResponse: 'error' | 'success' | 'moved-focus' = 'error';
    const fetch = vi.fn(async (url: string) => {
      if (url === '/cloud/api/pairing-code') {
        if (nextResponse === 'moved-focus') focused = externalControl;
        if (nextResponse === 'error') {
          return { ok: false, status: 503, json: async () => ({ message: 'Try again' }) };
        }
        return {
          ok: true,
          json: async () => ({ code: 'EDA-A1B2C3D4', requestId, expiresInSeconds: 600 }),
        };
      }
      const result =
        url === '/cloud/api/me'
          ? { user: { name: 'Fixture owner' } }
          : url === '/cloud/api/extensions'
            ? { sessions: [], selection: null }
            : url === '/cloud/api/clients'
              ? { clients: [] }
              : null;
      if (!result) throw new Error('Unexpected request: ' + url);
      return { ok: true, json: async () => result };
    });

    runInNewContext(CLOUD_JS, {
      document: {
        body,
        get activeElement() {
          return focused;
        },
        getElementById: (id: string) => get(id),
        createElement: () => new TestElement(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      window: {
        location: { search: '', assign: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      fetch,
      Date,
      setInterval: () => 1,
      clearInterval: vi.fn(),
    });

    await vi.waitFor(() => expect(generate.listeners.has('click')).toBe(true));

    focused = generate;
    await generate.click();
    expect(get('notice').textContent).toBe('Try again');
    expect(focused).toBe(generate);
    expect(generateFocus).toHaveBeenCalledTimes(1);

    nextResponse = 'success';
    focused = generate;
    await generate.click();
    expect(get('pairing-code').textContent).toBe('EDA-A1B2C3D4');
    expect(copy.disabled).toBe(false);
    expect(copy.hidden).toBe(false);
    expect(focused).toBe(copy);
    expect(copyFocus).toHaveBeenCalledTimes(1);

    nextResponse = 'moved-focus';
    focused = generate;
    await generate.click();
    expect(focused).toBe(externalControl);
    expect(copyFocus).toHaveBeenCalledTimes(1);
    expect(generateFocus).toHaveBeenCalledTimes(1);
  });

  it('copies only a live code and removes it from the page when its lifetime ends', async () => {
    const elements = new Map<string, TestElement>();
    const get = (id: string): TestElement => {
      let element = elements.get(id);
      if (!element) {
        element = new TestElement();
        elements.set(id, element);
      }
      return element;
    };
    get('cloud-root').dataset.page = 'account';

    let clock = 10_000;
    let tick: (() => void) | undefined;
    const clipboard = vi.fn(async (_code: string) => {});
    const clipboardPayload = 'EDA-A1B2C3D4';
    let codeAttempts = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === '/cloud/api/pairing-code' && codeAttempts++ === 0) {
        return {
          ok: false,
          status: 503,
          json: async () => ({ message: 'Service temporarily unavailable' }),
        };
      }
      const result =
        url === '/cloud/api/me'
          ? { user: { name: 'Acceptance Owner' } }
          : url === '/cloud/api/extensions'
            ? { sessions: [], selection: null }
            : url === '/cloud/api/clients'
              ? { clients: [] }
              : url === '/cloud/api/pairing-code'
                ? { code: clipboardPayload, expiresInSeconds: 600, requestId }
                : null;
      if (!result) throw new Error('Unexpected request: ' + url);
      return { ok: true, json: async () => result };
    });

    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: (id: string) => get(id),
        createElement: () => new TestElement(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      window: {
        location: { search: '', assign: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      navigator: { clipboard: { writeText: clipboard } },
      fetch,
      Date: { now: () => clock },
      setInterval: (callback: () => void) => {
        tick = callback;
        return 1;
      },
      clearInterval: vi.fn(),
    });

    await vi.waitFor(() => expect(get('generate-pairing').listeners.has('click')).toBe(true));
    expect(get('workspace-grid').dataset.empty).toBe('true');
    expect(get('device-count').textContent).toBe('0 connected');
    await get('generate-pairing').click();
    expect(get('notice').classList.contains('error')).toBe(true);

    await get('generate-pairing').click();
    expect(get('notice').classList.contains('error')).toBe(false);
    expect(get('pairing-code').textContent).toBe(clipboardPayload);
    expect(get('copy-pairing').disabled).toBe(false);
    expect(get('copy-pairing').hidden).toBe(false);
    expect(get('pairing-hint').textContent).toContain('10:00');

    await get('copy-pairing').click();
    expect(clipboard).toHaveBeenCalledExactlyOnceWith(clipboardPayload);
    expect(get('notice').textContent).toContain('Code copied');

    clipboard.mockRejectedValueOnce(new Error('Clipboard permission denied'));
    await get('copy-pairing').click();
    expect(get('notice').textContent).toContain('Select the code and copy it yourself');

    clock += 600_001;
    tick?.();
    expect(get('pairing-code').textContent).toBe('Expired');
    expect(get('copy-pairing').disabled).toBe(true);
    expect(get('copy-pairing').hidden).toBe(true);
    expect(get('pairing-hint').textContent).toContain('This code has expired');

    await get('copy-pairing').click();
    expect(clipboard).toHaveBeenCalledTimes(2);
    expect(get('pairing-code').textContent).not.toContain(clipboardPayload);
  });

  it('shows a newly paired device automatically while the code remains valid without changing project selection', async () => {
    const elements = new Map<string, TestElement>();
    const get = (id: string): TestElement => {
      let element = elements.get(id);
      if (!element) {
        element = new TestElement();
        elements.set(id, element);
      }
      return element;
    };
    get('cloud-root').dataset.page = 'account';
    let clock = 10_000;
    let tick: (() => void) | undefined;
    let paired = false;
    let extensionFetches = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === '/cloud/api/extensions' || url === statusUrl) {
        extensionFetches++;
        return {
          ok: true,
          json: async () => ({
            sessions: [
              {
                sessionId: 'sess_existing',
                connected: true,
                mode: 'hosted',
                extensionVersion: '1.15.5',
                activeProject: {
                  projectId: 'existing-project',
                  documentId: 'pcb-p1',
                  projectName: 'Previously paired',
                  documentType: 'pcb',
                },
              },
              ...(paired
                ? [
                    {
                      sessionId: 'sess_new_disposable',
                      connected: true,
                      mode: 'hosted',
                      extensionVersion: '1.15.5',
                      activeProject: {
                        projectId: 'fixture-project',
                        documentId: 'schematic-p1',
                        projectName: 'Disposable',
                        documentType: 'schematic',
                      },
                    },
                  ]
                : []),
            ],
            selection: null,
            ...(url === statusUrl ? { pairingStatus: paired ? 'used' : 'pending' } : {}),
          }),
        };
      }
      const result =
        url === '/cloud/api/me'
          ? { user: { name: 'Acceptance Owner' } }
          : url === '/cloud/api/clients'
            ? { clients: [] }
            : url === '/cloud/api/pairing-code'
              ? { code: 'EDA-A1B2C3D4', expiresInSeconds: 600, requestId }
              : null;
      if (!result) throw Error('Unexpected request: ' + url);
      return { ok: true, json: async () => result };
    });
    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: (id: string) => get(id),
        createElement: () => new TestElement(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      window: {
        location: { search: '', assign: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      navigator: {},
      fetch,
      Date: { now: () => clock },
      setInterval: (callback: () => void) => {
        tick = callback;
        return 1;
      },
      clearInterval: vi.fn(() => {
        tick = undefined;
      }),
    });
    await vi.waitFor(() => expect(get('generate-pairing').listeners.has('click')).toBe(true));
    expect(extensionFetches).toBe(1);
    await get('generate-pairing').click();
    expect(get('pairing-code').textContent).toBe('EDA-A1B2C3D4');
    paired = true;
    clock += 4000;
    tick?.();
    expect(extensionFetches).toBe(1);
    clock += 1000;
    tick?.();
    await vi.waitFor(() => expect(get('device-count').textContent).toBe('2 connected'));
    expect(extensionFetches).toBe(2);
    expect(get('workspace-grid').dataset.empty).toBe('false');
    expect(
      get('extensions').children[1].children.some(
        (node) => node.textContent === 'Use only this schematic',
      ),
    ).toBe(true);
    expect(get('pairing-code').textContent).toBe('Code used');
    expect(get('copy-pairing').hidden).toBe(true);
    expect(get('copy-pairing').disabled).toBe(true);
    expect(get('pairing-hint').textContent).toContain('does not appear above');
    expect(fetch).not.toHaveBeenCalledWith('/cloud/api/selection', expect.anything());
    clock += 595_001;
    tick?.();
    expect(get('pairing-code').textContent).toBe('Code used');
    expect(extensionFetches).toBe(2);
  });

  it('never claims a code was used when an earlier session list failed to load', async () => {
    const elements = new Map<string, TestElement>();
    const get = (id: string): TestElement => {
      let element = elements.get(id);
      if (!element) {
        element = new TestElement();
        elements.set(id, element);
      }
      return element;
    };
    get('cloud-root').dataset.page = 'account';
    let clock = 10_000;
    let tick: (() => void) | undefined;
    let extensionFetches = 0;
    const fetch = vi.fn(async (url: string) => {
      if (url === '/cloud/api/extensions' || url === statusUrl) {
        extensionFetches++;
        if (extensionFetches === 1) throw new Error('Initial device list unavailable');
        return {
          ok: true,
          json: async () => ({
            sessions: [
              {
                sessionId: 'sess_preexisting',
                connected: true,
                extensionVersion: '1.15.5',
                activeProject: {
                  projectId: 'existing-project',
                  documentId: 'pcb-1',
                  projectName: 'Existing',
                  documentType: 'pcb',
                },
              },
            ],
            selection: null,
            ...(url === statusUrl ? { pairingStatus: 'pending' } : {}),
          }),
        };
      }
      const result =
        url === '/cloud/api/me'
          ? { user: { name: 'Acceptance Owner' } }
          : url === '/cloud/api/clients'
            ? { clients: [] }
            : url === '/cloud/api/pairing-code'
              ? { code: 'EDA-A1B2C3D4', expiresInSeconds: 600, requestId }
              : null;
      if (!result) throw Error('Unexpected request: ' + url);
      return { ok: true, json: async () => result };
    });
    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: (id: string) => get(id),
        createElement: () => new TestElement(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      window: {
        location: { search: '', assign: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      navigator: {},
      fetch,
      Date: { now: () => clock },
      setInterval: (callback: () => void) => {
        tick = callback;
        return 1;
      },
      clearInterval: vi.fn(),
    });
    await vi.waitFor(() => expect(get('generate-pairing').listeners.has('click')).toBe(true));
    expect(extensionFetches).toBe(1);
    await get('generate-pairing').click();
    clock += 5000;
    tick?.();
    await vi.waitFor(() => expect(get('device-count').textContent).toBe('1 connected'));
    expect(extensionFetches).toBe(2);
    // A formerly hidden existing session must never masquerade as the code's result.
    expect(get('pairing-code').textContent).toBe('EDA-A1B2C3D4');
    expect(get('copy-pairing').disabled).toBe(false);
    expect(get('pairing-hint').textContent).toContain('Expires in');
  });

  it('allows the owner to reselect a newly focused PCB within the same project', async () => {
    const elements = new Map<string, TestElement>();
    const get = (id: string): TestElement => {
      let element = elements.get(id);
      if (!element) {
        element = new TestElement();
        elements.set(id, element);
      }
      return element;
    };
    get('cloud-root').dataset.page = 'account';

    let activeProjectId = 'project-1';
    let activeDocumentId = 'pcb-1';
    let selectedProjectId = activeProjectId;
    let selectedDocumentId = activeDocumentId;
    const fetch = vi.fn(async (url: string, options?: { method?: string }) => {
      const result =
        url === '/cloud/api/me'
          ? { user: { name: 'Acceptance Owner' } }
          : url === '/cloud/api/extensions'
            ? {
                sessions: [
                  {
                    sessionId: 'sess_test',
                    connected: true,
                    mode: 'hosted',
                    extensionVersion: '1.15.4',
                    activeProject: {
                      projectId: activeProjectId,
                      documentId: activeDocumentId,
                      projectName: 'Disposable',
                      documentType: 'pcb',
                    },
                  },
                ],
                selection: {
                  sessionId: 'sess_test',
                  projectId: selectedProjectId,
                  documentId: selectedDocumentId,
                },
              }
            : url === '/cloud/api/clients'
              ? { clients: [] }
              : url === '/cloud/api/selection' && options?.method === 'PUT'
                ? {
                    selection: {
                      sessionId: 'sess_test',
                      projectId: activeProjectId,
                      documentId: activeDocumentId,
                    },
                  }
                : null;
      if (!result) throw new Error('Unexpected request: ' + url);
      if (url === '/cloud/api/selection') {
        selectedProjectId = activeProjectId;
        selectedDocumentId = activeDocumentId;
      }
      return { ok: true, json: async () => result };
    });

    runInNewContext(CLOUD_JS, {
      document: {
        getElementById: (id: string) => get(id),
        createElement: () => new TestElement(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      window: {
        location: { search: '', assign: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      navigator: {},
      fetch,
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
    });

    const button = (): TestElement => {
      const card = get('extensions').children[0];
      const choose = card?.children.find((child) => child.className === 'btn secondary');
      if (!choose) throw new Error('Expected a project/document selection button');
      return choose;
    };

    await vi.waitFor(() => expect(get('refresh-extensions').listeners.has('click')).toBe(true));
    expect(get('workspace-grid').dataset.empty).toBe('false');
    expect(get('device-count').textContent).toBe('1 connected');
    expect(button().textContent).toBe('Only this PCB is used');
    expect(button().disabled).toBe(true);

    // A new native document under the SAME project must not appear selected.
    activeDocumentId = 'pcb-2';
    await get('refresh-extensions').click();
    expect(button().textContent).toBe('Use only this PCB');
    expect(button().disabled).toBe(false);
    await button().click();
    expect(fetch).toHaveBeenCalledWith(
      '/cloud/api/selection',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          sessionId: 'sess_test',
          projectId: activeProjectId,
          documentId: activeDocumentId,
        }),
      }),
    );
    expect(button().textContent).toBe('Only this PCB is used');
    expect(button().disabled).toBe(true);
    expect(get('notice').textContent).toContain('now works on this design');

    // An unchanged document UUID in a DIFFERENT project is not selected either.
    activeProjectId = 'project-2';
    await get('refresh-extensions').click();
    expect(button().textContent).toBe('Use only this PCB');
    expect(button().disabled).toBe(false);
  });
});
