import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { ADMIN_JS, ADMIN_MARKUP } from '../../../src/cloud/portal-admin.js';

interface Posted {
  url: string;
  body: unknown;
}

function fakeElement(tag: string) {
  const listeners = new Map<string, Array<(event: object) => unknown>>();
  return {
    tag,
    id: '',
    type: '',
    value: '',
    className: '',
    textContent: '',
    disabled: false,
    hidden: false,
    children: [] as any[],
    focused: 0,
    scrolled: 0,
    focus() {
      this.focused += 1;
    },
    scrollIntoView() {
      this.scrolled += 1;
    },
    attributes: {} as Record<string, string>,
    appendChild(child: any) {
      this.children.push(child);
      return child;
    },
    replaceChildren(...nodes: any[]) {
      this.children = nodes;
    },
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
    addEventListener(name: string, callback: (event: object) => unknown) {
      listeners.set(name, [...(listeners.get(name) ?? []), callback]);
    },
    async fire(name: string, event: object = {}) {
      for (const callback of listeners.get(name) ?? []) await callback(event);
      await settle();
    },
  };
}
type Element = ReturnType<typeof fakeElement>;

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const text = (node: Element): string =>
  [node.textContent, ...node.children.map(text)].filter(Boolean).join(' ');
const find = (node: Element, match: (candidate: Element) => boolean): Element | undefined =>
  match(node) ? node : node.children.map((child) => find(child, match)).find(Boolean);

const hostileName = '<img src=x onerror=alert(1)>';
const row = {
  id: 'u1',
  name: hostileName,
  email: 'u1@example.test',
  suspended: false,
  editors: 1,
  apps: 1,
  calls: 3,
  lastSignInAt: '2026-01-02T03:04:05.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const detail = {
  ...row,
  protected: false,
  suspendedReason: null,
  emailVerified: true,
  providers: ['google'],
  sessions: [
    {
      createdAt: row.createdAt,
      expiresAt: row.createdAt,
      userAgent: '<b>agent</b>',
      ipAddress: null,
      provider: 'google',
    },
  ],
  clients: [{ clientId: 'https://c.example.test/x', name: 'App', scopes: ['easyeda.read'] }],
  editors: [
    {
      sessionId: 'sess_1',
      extensionVersion: '1.30.3',
      connected: false,
      lastSeenAt: row.createdAt,
    },
  ],
  usage: { lifetime: { total: 0 }, monthly: { total: 3 } },
};

async function run(
  options: {
    hash?: string;
    detail?: object;
    total?: number;
    fail?: string;
    failReadsAfterPost?: boolean;
  } = {},
) {
  const elements = new Map<string, Element>();
  const got: string[] = [];
  const posted: Posted[] = [];
  const byId = (id: string): Element => {
    for (const root of elements.values()) {
      const nested = find(root, (node) => node.id === id);
      if (nested) return nested;
    }
    const created = fakeElement('div');
    created.id = id;
    elements.set(id, created);
    return created;
  };
  const reply = (status: number, body: unknown) => ({
    ok: status < 400,
    status,
    json: async () => body,
  });
  const fetcher = async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'POST') {
      posted.push({ url, body: JSON.parse(init.body ?? 'null') });
      return options.fail ? reply(403, { message: options.fail }) : reply(204, null);
    }
    got.push(url);
    if (options.failReadsAfterPost && posted.length) return reply(429, { message: 'Slow down.' });
    if (url.endsWith('/overview'))
      return reply(200, {
        totals: { accounts: 2, editors: 1, callsThisMonth: 3, suspended: 0 },
        actions: [
          { at: 0, action: 'suspend', actorId: 'owner', target: 'abc123abc123', reason: 'abuse' },
        ],
      });
    if (url.includes('/accounts?'))
      return reply(200, {
        accounts: [row],
        page: Number(url.split('page=')[1]),
        pageSize: 25,
        total: options.total ?? 1,
      });
    return reply(200, options.detail ?? detail);
  };
  const window = {
    location: { hash: options.hash ?? '#admin-title' },
    addEventListener() {},
  };
  runInNewContext(ADMIN_JS, {
    document: { getElementById: byId, createElement: fakeElement },
    window,
    fetch: fetcher,
    setTimeout: (callback: () => void) => {
      callback();
      return 1;
    },
    clearTimeout() {},
  });
  await settle();
  const panel = () => byId('admin-detail');
  const button = (label: string) => {
    const found = find(panel(), (node) => node.tag === 'button' && node.textContent === label);
    if (!found) throw new Error('No button ' + label);
    return found;
  };
  const open = async () => {
    await find(byId('admin-accounts'), (node) => node.tag === 'button')!.fire('click');
  };
  return { byId, got, posted, panel, button, open };
}

const base = '/cloud/api/admin/accounts/u1/';

describe('Hosted admin view', () => {
  it('builds the page from text nodes only', () => {
    expect(ADMIN_JS).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
    for (const id of ['admin-totals', 'admin-search', 'admin-accounts', 'admin-prev'])
      expect(ADMIN_MARKUP).toContain(`id="${id}"`);
    for (const id of ['admin-next', 'admin-detail', 'admin-log', 'admin-status'])
      expect(ADMIN_MARKUP).toContain(`id="${id}"`);
    expect(ADMIN_MARKUP).toContain('data-workspace-view="admin-title"');
  });

  it('loads nothing until the admin view is shown', async () => {
    const view = await run({ hash: '#usage-title' });
    expect(view.got).toEqual([]);
    await view.byId('nav-admin').fire('click');
    expect(view.got).toEqual([
      '/cloud/api/admin/overview',
      '/cloud/api/admin/accounts?search=&page=1',
    ]);
  });

  it('shows totals, rows and the log, with markup kept as text', async () => {
    const view = await run();
    expect(text(view.byId('admin-totals'))).toContain('3 Tool calls this month');
    expect(text(view.byId('admin-accounts'))).toContain(hostileName);
    expect(text(view.byId('admin-log'))).toContain('suspend');
    expect(view.byId('admin-prev').disabled).toBe(true);
    expect(view.byId('admin-next').disabled).toBe(true);
    await view.open();
    expect(text(view.panel())).toContain('<b>agent</b>');
    expect(view.panel().hidden).toBe(false);
  });

  it('brings an opened account into view, but not on a later refresh', async () => {
    const view = await run();
    await view.open();
    const heading = find(view.panel(), (node) => node.tag === 'h3')!;
    expect(heading.focused).toBe(1);
    expect(view.panel().scrolled).toBe(1);
    await view.byId('admin-refresh').fire('click');
    expect(view.panel().scrolled).toBe(1);
  });

  it('labels each cell so the table can stack on a phone', async () => {
    const view = await run();
    const cells = view.byId('admin-accounts').children[0]!.children;
    expect(cells.map((cell: Element) => cell.attributes['data-label'])).toEqual([
      'Account',
      'Status',
      'Editors',
      'AI apps',
      'Calls this month',
      'Last sign-in',
      'Joined',
    ]);
  });

  it('searches with an encoded term and pages forward', async () => {
    const view = await run({ total: 30 });
    expect(view.byId('admin-next').disabled).toBe(false);
    await view.byId('admin-next').fire('click');
    expect(view.got.at(-1)).toBe('/cloud/api/admin/accounts?search=&page=2');
    view.byId('admin-search').value = ' a&b ';
    await view.byId('admin-search').fire('input');
    expect(view.got.at(-1)).toBe('/cloud/api/admin/accounts?search=a%26b&page=1');
  });

  it.each([
    ['Suspend', 'suspend', { reason: '' }],
    ['Sign out everywhere', 'sign-out', {}],
    ['Remove access', 'revoke-app', { clientId: 'https://c.example.test/x' }],
    ['Remove editor', 'remove-editor', { sessionId: 'sess_1' }],
  ])('needs a second, separate click to %s', async (label, action, body) => {
    const view = await run();
    await view.open();
    const control = view.button(label);
    await control.fire('click', { detail: 1 });
    await control.fire('click', { detail: 2 });
    expect(view.posted).toEqual([]);
    await control.fire('click', { detail: 1 });
    expect(view.posted).toEqual([{ url: base + action, body }]);
  });

  it('enables deletion only for the exact email', async () => {
    const view = await run();
    await view.open();
    const submit = view.byId('admin-delete-submit');
    const input = view.byId('admin-delete-email');
    expect(submit.disabled).toBe(true);
    input.value = 'U1@example.test';
    await input.fire('input');
    expect(submit.disabled).toBe(true);
    await submit.fire('click');
    expect(view.posted).toEqual([]);
    input.value = 'u1@example.test';
    await input.fire('input');
    expect(submit.disabled).toBe(false);
    await submit.fire('click');
    expect(view.posted).toEqual([{ url: base + 'delete', body: { email: 'u1@example.test' } }]);
    expect(view.panel().hidden).toBe(true);
    expect(view.byId('admin-status').textContent).toBe('Account deleted.');
  });

  it('shows the server message when an action is refused', async () => {
    const view = await run({ fail: 'Sign in again, then delete.' });
    await view.open();
    const control = view.button('Sign out everywhere');
    await control.fire('click');
    await control.fire('click');
    expect(view.byId('admin-status').textContent).toBe('Sign in again, then delete.');
    expect(view.byId('admin-status').className).toBe('error');
  });

  it('removes a remembered editor by its stable device id', async () => {
    const editor = { ...detail.editors[0], deviceId: 'dev-1' };
    const view = await run({ detail: { ...detail, editors: [editor] } });
    await view.open();
    const control = view.button('Remove editor');
    await control.fire('click');
    await control.fire('click');
    expect(view.posted).toEqual([{ url: base + 'remove-editor', body: { deviceId: 'dev-1' } }]);
  });

  it('reports a completed action even when the refresh fails', async () => {
    const view = await run({ failReadsAfterPost: true });
    await view.open();
    const input = view.byId('admin-delete-email');
    input.value = 'u1@example.test';
    await input.fire('input');
    await view.byId('admin-delete-submit').fire('click');
    expect(view.byId('admin-status').textContent).toContain('Account deleted.');
    expect(view.byId('admin-status').textContent).toContain('Reload');
  });

  it('reloads the account after a refused action', async () => {
    const view = await run({ fail: 'This editor is not linked to the account.' });
    await view.open();
    const before = view.got.filter((url) => url.endsWith('/accounts/u1')).length;
    const control = view.button('Remove editor');
    await control.fire('click');
    await control.fire('click');
    expect(view.got.filter((url) => url.endsWith('/accounts/u1')).length).toBe(before + 1);
    expect(view.byId('admin-status').textContent).toBe('This editor is not linked to the account.');
  });

  it('does not claim an account never signed in', async () => {
    const view = await run({ detail: { ...detail, lastSignInAt: null } });
    await view.open();
    expect(text(view.panel())).toContain('Last sign-in Not recorded');
  });

  it('offers no actions on an admin account', async () => {
    const view = await run({ detail: { ...detail, protected: true } });
    await view.open();
    expect(text(view.panel())).toContain('It cannot be changed here.');
    expect(find(view.panel(), (node) => node.tag === 'button')).toBeUndefined();
  });
});
